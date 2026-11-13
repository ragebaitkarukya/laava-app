//! AskLaava desktop shell.
//!
//! One transparent, always-on-top window covers the primary monitor and hosts
//! the companion UI (mascot, chat panel, drawing cards). Everywhere the UI is
//! not, mouse input passes straight through to the user's desktop: the page
//! reports the rectangles its surfaces occupy, and a small loop here turns
//! click-through off only while the cursor is over one of them.
//!
//! The window covers the whole screen and sits above everything, so it is
//! shown only while the page keeps reporting. If the page stops (it failed to
//! load, crashed, or shows an error page) the window is hidden: whatever is
//! wrong with the page, it cannot cover the user's screen.
//!
//! Also here: the global summon shortcut (Alt+Space), a real screenshot of the
//! primary monitor for "look at my screen" questions, and a tray icon.
//!
//! Agents reach the web through two plugins: `http` (requests the page cannot
//! make itself because of CORS) and `opener` (a URL in the user's browser);
//! what each may touch is listed in `capabilities/default.json`. What agents
//! may do on the computer itself (apps, files, folders) is in `computer.rs`; what the shell
//! can see and ask of other apps' windows is in `desktop.rs`, and what is playing in `media.rs`.

mod computer;
mod desktop;
mod media;
mod screen_text;
mod signin;
mod ui;
mod web;

use std::sync::Mutex;
use std::time::{Duration, Instant};

use base64::Engine;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const WINDOW: &str = "main";
/// Sent to the page when Alt goes down or up, with which: while it is down the user can mark a part
/// of the screen by brushing over it (see FocusArea.tsx), and the window takes the mouse everywhere.
const FOCUS_KEY_EVENT: &str = "laava://focus-key";
/// Sent to the page when the user summons AskLaava from outside it (shortcut or tray).
const SUMMON_EVENT: &str = "laava://summon";
/// Screenshots are scaled down to this width: enough for a model to read a screen, small enough to send.
const SCREENSHOT_MAX_WIDTH: u32 = 1600;

/// How often the loop looks at where the pointer is. A click that lands on AskLaava sooner than
/// this after the pointer arrived would go to the app underneath.
const POINTER_CHECK_EVERY: Duration = Duration::from_millis(15);

/// How long AskLaava's window may hold the keyboard before the page has said it wants it: long
/// enough for a click on the island to be handled by the page, short enough not to be noticed.
const KEYBOARD_GRACE: Duration = Duration::from_millis(350);

/// The page reports at least once a second (see `trackHitRegions`); silent for this long, it is taken to be gone.
const PAGE_SILENCE_LIMIT: Duration = Duration::from_secs(4);

/// What the page last reported: where the UI is, as `[x, y, width, height]` in CSS pixels
/// relative to the window, and when it said so (`None` until its first report).
#[derive(Default)]
struct PageReport {
  regions: Vec<[f64; 4]>,
  at: Option<Instant>,
}

#[derive(Default)]
struct HitRegions(Mutex<PageReport>);

/// Whether AskLaava shows in screenshots, recordings and screen sharing (a switch in Settings; off unless the user
/// turns it on). Off, Windows leaves AskLaava's window out of every capture.
#[derive(Default)]
struct CaptureVisible(std::sync::atomic::AtomicBool);

#[tauri::command]
fn set_capture_visible(visible: bool, app: AppHandle, state: tauri::State<CaptureVisible>) {
  state.0.store(visible, std::sync::atomic::Ordering::Relaxed);
  if let Some(window) = app.get_webview_window(WINDOW) {
    let _ = window.set_content_protected(!visible);
  }
}

#[tauri::command]
fn set_hit_regions(regions: Vec<[f64; 4]>, state: tauri::State<HitRegions>) {
  *state.0.lock().unwrap() = PageReport { regions, at: Some(Instant::now()) };
}

/// A JPEG of the primary monitor as a data URL, or of one part of it: `region` is
/// `[x, y, width, height]` in the screen's own pixels (the part the user marked).
///
/// AskLaava itself is never in it: when the user lets AskLaava show in captures, it is hidden from capture for the
/// moment of the shot, so what it reads is the screen beneath it.
#[tauri::command]
async fn capture_screen(region: Option<[f64; 4]>, app: AppHandle) -> Result<String, String> {
  let shot = grab_without_overlay(&app, region).await?;
  to_jpeg_url(&shot.picture)
}

/// What `look_at_screen` saw: the picture for the model, every word on it with its exact box, and where the
/// picture sits on the screen. Boxes are in the picture's pixels; `origin` and `size` in the screen's own pixels.
#[derive(serde::Serialize)]
struct ScreenLook {
  image: String,
  words: Vec<screen_text::Word>,
  origin: [u32; 2],
  size: [u32; 2],
}

/// Words are read from a picture enlarged this much first: small print (11-12 px) is read far better, and the
/// boxes stay within a pixel of the letters (tests/desktop/measure_ocr.mjs: about 0.18 s for a whole screen).
const READ_UPSCALE: f32 = 2.0;

/// A look at the screen for a question about it: the picture the model gets (as `capture_screen`) and every word
/// on the screen with its box, both from the same instant. The words are how marks drawn on the screen land
/// exactly on what they mark. The picture is kept until the next look, so `watch_screen` can tell when the screen
/// under the marks has moved since.
#[tauri::command]
async fn look_at_screen(region: Option<[f64; 4]>, app: AppHandle) -> Result<ScreenLook, String> {
  let Shot { picture, origin } = grab_without_overlay(&app, region).await?;
  let (picture, words) = tauri::async_runtime::spawn_blocking(move || {
    // A screen Windows cannot read (a language without a reader, a failure) still gets its picture looked at.
    let words = screen_text::read_words(&picture, READ_UPSCALE).unwrap_or_else(|e| {
      log::warn!("reading the screen's text failed: {e}");
      Vec::new()
    });
    (picture, words)
  })
  .await
  .map_err(|e| e.to_string())?;
  let image = to_jpeg_url(&picture)?;
  let size = [picture.width(), picture.height()];
  *app.state::<LastLook>().0.lock().unwrap() = Some(Shot { picture, origin });
  Ok(ScreenLook { image, words, origin, size })
}

/// A screenshot and where on the primary monitor its top-left corner is (not 0, 0 for a marked part).
struct Shot {
  picture: xcap::image::RgbaImage,
  origin: [u32; 2],
}

/// The last look at the screen, kept while marks drawn from it may still be on the screen.
#[derive(Default)]
struct LastLook(Mutex<Option<Shot>>);

/// Takes the shot with AskLaava's own window left out of it (see `capture_screen`).
async fn grab_without_overlay(app: &AppHandle, region: Option<[f64; 4]>) -> Result<Shot, String> {
  let shown = app.state::<CaptureVisible>().0.load(std::sync::atomic::Ordering::Relaxed);
  let window = app.get_webview_window(WINDOW);
  if shown {
    if let Some(w) = &window {
      let _ = w.set_content_protected(true);
    }
    std::thread::sleep(std::time::Duration::from_millis(80)); // one frame for the window to leave the picture
  }
  let shot = tauri::async_runtime::spawn_blocking(move || capture_primary_monitor(region))
    .await
    .map_err(|e| e.to_string())?;
  if shown && app.state::<CaptureVisible>().0.load(std::sync::atomic::Ordering::Relaxed) {
    if let Some(w) = &window {
      let _ = w.set_content_protected(false);
    }
  }
  shot
}

fn primary_monitor() -> Result<xcap::Monitor, String> {
  let monitors = xcap::Monitor::all().map_err(|e| e.to_string())?;
  let index = monitors.iter().position(|m| m.is_primary().unwrap_or(false)).unwrap_or(0);
  monitors.into_iter().nth(index).ok_or_else(|| "no monitor found".into())
}

fn capture_primary_monitor(region: Option<[f64; 4]>) -> Result<Shot, String> {
  use xcap::image;

  let mut shot = primary_monitor()?.capture_image().map_err(|e| e.to_string())?;
  let mut origin = [0, 0];
  // A marked part is cut out before any scaling, so it reaches the model as sharp as it is on screen.
  if let Some([x, y, width, height]) = region {
    let (full_w, full_h) = shot.dimensions();
    let x = (x.max(0.0) as u32).min(full_w.saturating_sub(1));
    let y = (y.max(0.0) as u32).min(full_h.saturating_sub(1));
    let width = (width.max(1.0) as u32).min(full_w - x);
    let height = (height.max(1.0) as u32).min(full_h - y);
    shot = image::imageops::crop_imm(&shot, x, y, width, height).to_image();
    origin = [x, y];
  }
  Ok(Shot { picture: shot, origin })
}

/// The picture scaled down to what a model needs, as a JPEG data URL.
fn to_jpeg_url(shot: &xcap::image::RgbaImage) -> Result<String, String> {
  use xcap::image::{self, imageops::FilterType};

  let (w, h) = shot.dimensions();
  let scale = (SCREENSHOT_MAX_WIDTH as f32 / w as f32).min(1.0);
  let resized = image::imageops::resize(shot, (w as f32 * scale) as u32, (h as f32 * scale) as u32, FilterType::Triangle);
  let rgb = image::DynamicImage::ImageRgba8(resized).to_rgb8();

  let mut jpeg = Vec::new();
  image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, 75)
    .encode_image(&rgb)
    .map_err(|e| e.to_string())?;
  Ok(format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(jpeg)))
}

/// Sent to the page when what is under the marks on the screen is no longer what they were drawn on (the page
/// scrolled, another window came up) or the user pressed Esc: the marks are taken away.
const SCREEN_MOVED_EVENT: &str = "laava://screen-moved";

/// Which watch is the current one: starting a watch, or stopping, ends every older one.
#[derive(Default)]
struct ScreenWatch(std::sync::atomic::AtomicU64);

/// How often Esc is looked at, and every how many of those the screen is compared.
const WATCH_TICK: Duration = Duration::from_millis(50);
const WATCH_COMPARE_EVERY: u32 = 5;

/// Watches the part of the screen under the marks (`area`: `[x, y, width, height]`, the screen's own pixels) and
/// tells the page once when it has moved, or Esc was pressed. It is compared with the last look at the screen
/// (`since_look`), so a page that scrolled while the marks were still being worked out is caught before they
/// are drawn; or, when AskLaava shows in captures (its marks are then in every shot), with the screen as it is
/// when the watch starts, after the marks are drawn. Two changed comparisons in a row are needed, so a link
/// lighting up under the pointer or a blinking caret does not count.
#[tauri::command]
fn watch_screen(area: [f64; 4], since_look: bool, app: AppHandle, state: tauri::State<ScreenWatch>) -> u64 {
  use std::sync::atomic::Ordering::SeqCst;
  let id = state.0.fetch_add(1, SeqCst) + 1;
  std::thread::spawn(move || {
    let watch = app.state::<ScreenWatch>();
    let current = || watch.0.load(SeqCst) == id;
    let Ok(monitor) = primary_monitor() else { return };
    let (mw, mh) = (monitor.width().unwrap_or(0), monitor.height().unwrap_or(0));
    if mw == 0 || mh == 0 {
      return;
    }
    let x = (area[0].max(0.0) as u32).min(mw - 1);
    let y = (area[1].max(0.0) as u32).min(mh - 1);
    let w = (area[2].max(1.0) as u32).min(mw - x);
    let h = (area[3].max(1.0) as u32).min(mh - y);
    let baseline = if since_look {
      let look = app.state::<LastLook>();
      let look = look.0.lock().unwrap();
      look.as_ref().and_then(|shot| {
        let (lx, ly) = (x.checked_sub(shot.origin[0])?, y.checked_sub(shot.origin[1])?);
        let (sw, sh) = shot.picture.dimensions();
        (lx + w <= sw && ly + h <= sh).then(|| thumbnail(&xcap::image::imageops::crop_imm(&shot.picture, lx, ly, w, h).to_image()))
      })
    } else {
      None
    };
    let Some(baseline) = baseline.or_else(|| monitor.capture_region(x, y, w, h).ok().map(|p| thumbnail(&p))) else { return };
    let mut esc_was_down = esc_down();
    let mut changed_in_a_row = 0;
    let mut tick = 0u32;
    while current() {
      std::thread::sleep(WATCH_TICK);
      let esc = esc_down();
      let why = if esc && !esc_was_down {
        Some("esc")
      } else {
        tick += 1;
        if tick % WATCH_COMPARE_EVERY == 0 {
          let moved = monitor.capture_region(x, y, w, h).map(|p| differs(&baseline, &thumbnail(&p))).unwrap_or(false);
          changed_in_a_row = if moved { changed_in_a_row + 1 } else { 0 };
        }
        (changed_in_a_row >= 2).then_some("moved")
      };
      esc_was_down = esc;
      if let Some(why) = why {
        if watch.0.compare_exchange(id, id + 1, SeqCst, SeqCst).is_ok() {
          let _ = app.emit(SCREEN_MOVED_EVENT, serde_json::json!({ "id": id, "why": why }));
        }
        return;
      }
    }
  });
  id
}

/// Ends the current watch (the marks were taken away for another reason).
#[tauri::command]
fn stop_watching_screen(state: tauri::State<ScreenWatch>) {
  state.0.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
}

#[cfg(windows)]
fn esc_down() -> bool {
  use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_ESCAPE};
  // SAFETY: only reads the key's state.
  (unsafe { GetAsyncKeyState(VK_ESCAPE.0 as i32) } as u16 & 0x8000) != 0
}

#[cfg(not(windows))]
fn esc_down() -> bool {
  false
}

/// A small grey copy, for comparing two moments of the same part of the screen.
fn thumbnail(picture: &xcap::image::RgbaImage) -> xcap::image::GrayImage {
  use xcap::image::{self, imageops::FilterType};
  let (w, h) = picture.dimensions();
  let scale = (240.0 / w.max(h) as f32).min(1.0);
  let small = image::imageops::resize(picture, ((w as f32 * scale) as u32).max(1), ((h as f32 * scale) as u32).max(1), FilterType::Triangle);
  image::DynamicImage::ImageRgba8(small).to_luma8()
}

/// Whether enough of the picture changed to say the screen moved: a scroll changes most of it, the pointer or a
/// caret a few percent.
fn differs(a: &xcap::image::GrayImage, b: &xcap::image::GrayImage) -> bool {
  if a.dimensions() != b.dimensions() {
    return true;
  }
  let changed = a.pixels().zip(b.pixels()).filter(|(p, q)| p.0[0].abs_diff(q.0[0]) > 40).count();
  changed as f32 > a.len() as f32 * 0.06
}

/// Quits AskLaava (the Quit button in Settings; the tray menu has the same).
#[tauri::command]
fn quit_app(app: AppHandle) {
  app.exit(0);
}

/// Brings AskLaava forward and tells the page it was summoned. The payload says whether
/// AskLaava already had the keyboard: then the shortcut means "put it away", otherwise "come here".
///
/// Only the keyboard moves here. Whether the window takes the mouse is decided in one place, the
/// loop in `run`: changing it here as well once left the whole screen dead to clicks after a summon.
fn summon(app: &AppHandle) {
  let mut had_focus = false;
  if let Some(window) = app.get_webview_window(WINDOW) {
    had_focus = window.is_focused().unwrap_or(false);
    let _ = window.set_focus();
  }
  let _ = app.emit(SUMMON_EVENT, had_focus);
}

/// For the checks in `tests/desktop`: summons AskLaava exactly as the shortcut does, so a check can
/// put the keyboard in AskLaava without pressing the user's keys. Does nothing in a release build.
#[tauri::command]
fn debug_summon(app: AppHandle) {
  if cfg!(debug_assertions) {
    summon(&app);
  }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .manage(HitRegions::default())
    .manage(CaptureVisible::default())
    .manage(LastLook::default())
    .manage(ScreenWatch::default())
    .manage(computer::InstalledApps::default())
    .manage(desktop::LastForeground::default())
    .manage(desktop::WantsKeyboard::default())
    .plugin(tauri_plugin_http::init())
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_updater::Builder::new().build())
    // Start with Windows (a switch in Settings, on by default): the island is there from login.
    .plugin(tauri_plugin_autostart::Builder::new().args(["--autostart"]).build())
    .plugin(tauri_plugin_process::init())
    .plugin(
      tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, _shortcut, event| {
          if event.state() == ShortcutState::Pressed {
            summon(app);
          }
        })
        .build(),
    )
    .invoke_handler(tauri::generate_handler![
      set_hit_regions,
      set_capture_visible,
      capture_screen,
      look_at_screen,
      watch_screen,
      stop_watching_screen,
      quit_app,
      debug_summon,
      computer::apps_list,
      computer::app_launch,
      computer::fs_list,
      computer::fs_find,
      computer::fs_read_text,
      computer::fs_write_text,
      computer::fs_make_dir,
      computer::fs_move,
      computer::fs_copy,
      computer::fs_trash,
      computer::path_open,
      desktop::screen_windows,
      desktop::set_wants_keyboard,
      desktop::app_close,
      media::media_now,
      media::media_control,
      media::spotify_play,
      signin::await_sign_in,
      ui::desktop_ui,
      web::web_get,
    ])
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build())?;
      }

      // Cover the primary monitor. One pixel short of its height, so Windows does not treat
      // the overlay as a full-screen app (which would push the taskbar behind it).
      // The window is made here rather than from the config alone so that the page's request for the
      // microphone (dictation) is answered by the shell. The webview's own prompt would sit in a window
      // that passes clicks through, where it could never be answered.
      let config = app.config().app.windows.iter().find(|w| w.label == WINDOW).ok_or("main window missing from the config")?.clone();
      let window = tauri::WebviewWindowBuilder::from_config(app.handle(), &config)?
        .on_permission_request(|_, kind| match kind {
          tauri::webview::PermissionKind::Microphone => tauri::webview::PermissionResponse::Allow,
          _ => tauri::webview::PermissionResponse::Default,
        })
        .build()?;
      if let Some(monitor) = window.primary_monitor()? {
        let size = monitor.size();
        let origin = monitor.position();
        window.set_position(PhysicalPosition::new(origin.x, origin.y))?;
        window.set_size(PhysicalSize::new(size.width, size.height.saturating_sub(1)))?;
      }
      // Not shown yet: the loop below shows it once the page reports in.
      window.set_ignore_cursor_events(true)?;

      match app.global_shortcut().register(Shortcut::new(Some(Modifiers::ALT), Code::Space)) {
        Ok(()) => log::info!("Alt+Space registered"),
        Err(err) => log::warn!("could not register Alt+Space (another app may own it): {err}"),
      }

      // Tray: the way back to AskLaava when nothing of it is on screen, and the way to quit.
      let open = MenuItem::with_id(app, "open", "Open AskLaava (Alt+Space)", true, None::<&str>)?;
      let quit = MenuItem::with_id(app, "quit", "Quit AskLaava", true, None::<&str>)?;
      let menu = Menu::with_items(app, &[&open, &quit])?;
      let mut tray = TrayIconBuilder::new().tooltip("AskLaava").menu(&menu).on_menu_event(|app, event| match event.id.as_ref() {
        "open" => summon(app),
        "quit" => app.exit(0),
        _ => {}
      });
      if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
      }
      tray.build(app)?;

      // Show the window only while the page is alive, and accept the mouse only while it is
      // over one of the page's surfaces.
      let handle = app.handle().clone();
      std::thread::spawn(move || {
        let mut shown = false;
        let mut ignoring = true;
        let mut foreground = 0isize;
        // Since when AskLaava's window has held the keyboard without the page wanting it.
        let mut unwanted_since: Option<Instant> = None;
        let mut alt = false;
        loop {
          std::thread::sleep(POINTER_CHECK_EVERY);
          let Some(window) = handle.get_webview_window(WINDOW) else { break };

          // Remember which app the user is in, so AskLaava can say what is in front of them and
          // hand the keyboard back when it is put away.
          let now = desktop::foreground_handle();
          if now != foreground {
            foreground = now;
            if let Some(app_window) = desktop::foreground() {
              *handle.state::<desktop::LastForeground>().0.lock().unwrap() = Some(app_window);
            }
          }

          let alive = handle.state::<HitRegions>().0.lock().unwrap().at.is_some_and(|at| at.elapsed() < PAGE_SILENCE_LIMIT);
          if alive != shown {
            shown = alive;
            if alive {
              let _ = window.show();
            } else {
              log::warn!("the page stopped reporting; hiding the overlay until it is back");
              let _ = window.hide();
            }
          }
          if !shown {
            continue;
          }

          // The window is invisible outside AskLaava's own surfaces, so it may hold the keyboard
          // only while the page wants it (the island is open, or the user is in one of its
          // controls). Otherwise the keyboard goes back to the app the user was in: after the
          // island is put away, after a summon that closed it, and after the window is first shown.
          let wanted = handle.state::<desktop::WantsKeyboard>().0.load(std::sync::atomic::Ordering::Relaxed);
          if !wanted && desktop::own_window_is_foreground() {
            let since = *unwanted_since.get_or_insert_with(Instant::now);
            if since.elapsed() > KEYBOARD_GRACE {
              if let Some(app_window) = desktop::users_window(&handle.state::<desktop::LastForeground>()) {
                desktop::give_keyboard_to(app_window);
              }
              unwanted_since = None;
            }
          } else {
            unwanted_since = None;
          }

          // Alt held: the page is told (it does not have the keyboard), and the mouse is AskLaava's everywhere.
          let alt_now = desktop::alt_down();
          if alt_now != alt {
            alt = alt_now;
            let _ = handle.emit(FOCUS_KEY_EVENT, alt);
          }

          let (Ok(cursor), Ok(origin), Ok(scale)) = (window.cursor_position(), window.outer_position(), window.scale_factor()) else { continue };
          let x = (cursor.x - origin.x as f64) / scale;
          let y = (cursor.y - origin.y as f64) / scale;
          let over_ui = handle
            .state::<HitRegions>()
            .0
            .lock()
            .unwrap()
            .regions
            .iter()
            .any(|r| x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3])
            || alt;
          if over_ui == ignoring {
            ignoring = !over_ui;
            let _ = window.set_ignore_cursor_events(ignoring);
          }
          // Kept a tool window (the line above rewrites the window's styles), so a browser underneath never counts
          // AskLaava as covering its page; see desktop::keep_tool_window.
          if let Ok(hwnd) = window.hwnd() {
            desktop::keep_tool_window(hwnd.0 as isize);
          }
        }
      });
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
