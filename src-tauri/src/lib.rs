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
//! may do on the computer itself (apps, files, folders) is in `computer.rs`.

mod computer;

use std::sync::Mutex;
use std::time::{Duration, Instant};

use base64::Engine;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const WINDOW: &str = "main";
/// Sent to the page when the user summons AskLaava from outside it (shortcut or tray).
const SUMMON_EVENT: &str = "laava://summon";
/// Screenshots are scaled down to this width: enough for a model to read a screen, small enough to send.
const SCREENSHOT_MAX_WIDTH: u32 = 1600;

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

#[tauri::command]
fn set_hit_regions(regions: Vec<[f64; 4]>, state: tauri::State<HitRegions>) {
  *state.0.lock().unwrap() = PageReport { regions, at: Some(Instant::now()) };
}

/// A JPEG of the primary monitor as a data URL.
#[tauri::command]
async fn capture_screen() -> Result<String, String> {
  tauri::async_runtime::spawn_blocking(capture_primary_monitor)
    .await
    .map_err(|e| e.to_string())?
}

fn capture_primary_monitor() -> Result<String, String> {
  use xcap::image::{self, imageops::FilterType};

  let monitors = xcap::Monitor::all().map_err(|e| e.to_string())?;
  let monitor = monitors
    .iter()
    .find(|m| m.is_primary().unwrap_or(false))
    .or_else(|| monitors.first())
    .ok_or("no monitor found")?;
  let shot = monitor.capture_image().map_err(|e| e.to_string())?;

  let (w, h) = shot.dimensions();
  let scale = (SCREENSHOT_MAX_WIDTH as f32 / w as f32).min(1.0);
  let resized = image::imageops::resize(&shot, (w as f32 * scale) as u32, (h as f32 * scale) as u32, FilterType::Triangle);
  let rgb = image::DynamicImage::ImageRgba8(resized).to_rgb8();

  let mut jpeg = Vec::new();
  image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, 75)
    .encode_image(&rgb)
    .map_err(|e| e.to_string())?;
  Ok(format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(jpeg)))
}

/// Quits AskLaava (the Quit button in Settings; the tray menu has the same).
#[tauri::command]
fn quit_app(app: AppHandle) {
  app.exit(0);
}

/// Brings AskLaava forward and tells the page it was summoned. The payload says whether
/// AskLaava already had the keyboard: then the shortcut means "put it away", otherwise "come here".
fn summon(app: &AppHandle) {
  let mut had_focus = false;
  if let Some(window) = app.get_webview_window(WINDOW) {
    had_focus = window.is_focused().unwrap_or(false);
    let _ = window.set_ignore_cursor_events(false);
    let _ = window.set_focus();
  }
  let _ = app.emit(SUMMON_EVENT, had_focus);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .manage(HitRegions::default())
    .manage(computer::InstalledApps::default())
    .plugin(tauri_plugin_http::init())
    .plugin(tauri_plugin_opener::init())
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
      capture_screen,
      quit_app,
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
    ])
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build())?;
      }

      // Cover the primary monitor. One pixel short of its height, so Windows does not treat
      // the overlay as a full-screen app (which would push the taskbar behind it).
      let window = app.get_webview_window(WINDOW).ok_or("main window missing")?;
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
        loop {
          std::thread::sleep(Duration::from_millis(30));
          let Some(window) = handle.get_webview_window(WINDOW) else { break };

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
            .any(|r| x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]);
          if over_ui == ignoring {
            ignoring = !over_ui;
            let _ = window.set_ignore_cursor_events(ignoring);
          }
        }
      });
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
