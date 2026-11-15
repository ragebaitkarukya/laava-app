//! Other apps' windows: which one is in front, which are open, asking one to
//! close, and checking that an app that was started really has a window.
//!
//! AskLaava says "opened" or "closed" only after looking: a start that leaves
//! no window, or a window that is still there after it was asked to close, is
//! reported as what it is.
//!
//! Limits, enforced here: a window is only ever *asked* to close (the same
//! message as its own X button, so an app with unsaved work can still ask the
//! user); no process is ever ended. AskLaava's own window, the desktop and the
//! taskbar are never candidates.

use std::time::{Duration, Instant};

use serde::Serialize;

/// A window the user can see, as told to the page and the models.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct OpenWindow {
  /// The window's handle, for this module only.
  #[serde(skip)]
  pub hwnd: isize,
  pub title: String,
  /// The program it belongs to, by file name without ".exe", in lower case ("chrome", "spotify").
  pub app: String,
}

/// How long a started app has to show a window.
const WINDOW_APPEARS_WITHIN: Duration = Duration::from_secs(8);
/// A new window must still be there this long after it appeared: some starts flash a window and exit.
const WINDOW_MUST_STAY: Duration = Duration::from_millis(2500);
/// How long a window has to go away after being asked to close.
const WINDOW_CLOSES_WITHIN: Duration = Duration::from_secs(4);
const POLL: Duration = Duration::from_millis(120);

// ---------------------------------------------------------------------------
// Matching a spoken app name to a window (no Windows calls: tested below)
// ---------------------------------------------------------------------------

/// Lower case, with everything but letters and digits turned into single spaces.
pub fn simplify(text: &str) -> String {
  let mut out = String::new();
  for c in text.chars() {
    if c.is_alphanumeric() {
      out.extend(c.to_lowercase());
    } else if !out.ends_with(' ') && !out.is_empty() {
      out.push(' ');
    }
  }
  out.trim_end().to_string()
}

/// The part of a title that names the app: what follows the last dash ("Untitled - Notepad" gives "notepad").
fn app_part(title: &str) -> String {
  let after_last_dash = [" - ", " – ", " — "].iter().filter_map(|dash| title.rfind(dash).map(|at| at + dash.len())).max();
  simplify(&title[after_last_dash.unwrap_or(0)..])
}

/// What people call an app, for the file name of its program.
fn program_for(name: &str) -> Option<&'static str> {
  Some(match name {
    "vs code" | "vscode" | "visual studio code" => "code",
    "word" | "microsoft word" => "winword",
    "excel" | "microsoft excel" => "excel",
    "powerpoint" | "microsoft powerpoint" => "powerpnt",
    "edge" | "microsoft edge" => "msedge",
    "chrome" | "google chrome" => "chrome",
    "file explorer" | "explorer" | "files" | "file manager" => "explorer",
    "command prompt" | "cmd" => "cmd",
    "terminal" | "windows terminal" => "windowsterminal",
    "calc" => "calculatorapp",
    _ => return None,
  })
}

/// Whether a window belongs to the app the user named. Deliberately narrow: the name must be the
/// program's own name or the app part of the title, not just a word somewhere in a document's name
/// ("close chrome" must not match a note called "chrome ideas").
pub fn window_is_app(wanted: &str, title: &str, app: &str) -> bool {
  let said = simplify(wanted);
  let said = said.strip_prefix("the ").unwrap_or(&said);
  let said = said.strip_suffix(" app").unwrap_or(said);
  if said.is_empty() {
    return false;
  }
  let program = simplify(app);
  let squeezed = |s: &str| s.replace(' ', "");
  if program == said || squeezed(&program) == squeezed(said) || program_for(said) == Some(program.as_str()) {
    return true;
  }
  // "Blender 5.1" in the Start menu, "blender" as the program.
  if program.len() >= 3 && said.starts_with(&format!("{program} ")) {
    return true;
  }
  let part = app_part(title);
  part == said || part.starts_with(&format!("{said} ")) || part.ends_with(&format!(" {said}"))
}

/// The address that opens Spotify's search for `query`. Everything but letters and digits is
/// percent-encoded, so nothing in a song name can turn into another address.
pub fn spotify_search_uri(query: &str) -> String {
  let mut uri = String::from("spotify:search:");
  for byte in query.trim().bytes() {
    if byte.is_ascii_alphanumeric() {
      uri.push(byte as char);
    } else {
      uri.push_str(&format!("%{byte:02X}"));
    }
  }
  uri
}

// ---------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------

#[cfg(windows)]
mod win {
  use super::OpenWindow;
  use std::ffi::c_void;
  use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, WPARAM};
  use windows::Win32::Graphics::Dwm::{DWMWA_CLOAKED, DwmGetWindowAttribute};
  use windows::Win32::System::Threading::{OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW};
  use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_MENU, VK_RBUTTON};
  use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GWL_EXSTYLE, GetClassNameW, GetForegroundWindow, GetShellWindow, GetWindowLongW, GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindow, IsWindowVisible, PostMessageW, SetForegroundWindow, SetWindowLongW, WM_CLOSE, WS_EX_TOOLWINDOW,
  };
  use windows::core::{BOOL, PWSTR};

  pub fn handle(hwnd: isize) -> HWND {
    HWND(hwnd as *mut c_void)
  }

  /// The desktop and the taskbar: windows of the shell itself, never an app.
  const SHELL_CLASSES: &[&str] = &["Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Windows.UI.Core.CoreWindow", "XamlExplorerHostIslandWindow"];

  fn text(hwnd: HWND) -> String {
    let mut buffer = [0u16; 512];
    let len = unsafe { GetWindowTextW(hwnd, &mut buffer) };
    String::from_utf16_lossy(&buffer[..len.max(0) as usize])
  }

  fn class(hwnd: HWND) -> String {
    let mut buffer = [0u16; 256];
    let len = unsafe { GetClassNameW(hwnd, &mut buffer) };
    String::from_utf16_lossy(&buffer[..len.max(0) as usize])
  }

  fn process_id(hwnd: HWND) -> u32 {
    let mut pid = 0u32;
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
    pid
  }

  /// The program a process runs, by file name without extension, in lower case.
  fn program(pid: u32) -> String {
    unsafe {
      let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return String::new() };
      let mut buffer = [0u16; 1024];
      let mut len = buffer.len() as u32;
      let ok = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(buffer.as_mut_ptr()), &mut len).is_ok();
      let _ = CloseHandle(process);
      if !ok {
        return String::new();
      }
      let path = String::from_utf16_lossy(&buffer[..len as usize]);
      std::path::Path::new(&path).file_stem().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default()
    }
  }

  /// A window hidden by Windows itself (another virtual desktop, a suspended Store app).
  fn cloaked(hwnd: HWND) -> bool {
    let mut value = 0u32;
    unsafe { DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, &mut value as *mut u32 as *mut c_void, 4).is_ok() && value != 0 }
  }

  /// One window as the user knows it, or None for anything that is not an app's own visible window.
  pub fn describe(hwnd: HWND) -> Option<OpenWindow> {
    unsafe {
      if !IsWindowVisible(hwnd).as_bool() || cloaked(hwnd) {
        return None;
      }
      if GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW.0 != 0 {
        return None;
      }
    }
    let title = text(hwnd);
    if title.trim().is_empty() || SHELL_CLASSES.contains(&class(hwnd).as_str()) {
      return None;
    }
    let pid = process_id(hwnd);
    if pid == std::process::id() {
      return None;
    }
    Some(OpenWindow { hwnd: hwnd.0 as isize, title, app: program(pid) })
  }

  unsafe extern "system" fn collect(hwnd: HWND, list: LPARAM) -> BOOL {
    let list = unsafe { &mut *(list.0 as *mut Vec<HWND>) };
    list.push(hwnd);
    BOOL(1)
  }

  /// Every app window the user can see, the one in front first.
  pub fn open_windows() -> Vec<OpenWindow> {
    let mut handles: Vec<HWND> = Vec::new();
    unsafe {
      let _ = EnumWindows(Some(collect), LPARAM(&mut handles as *mut Vec<HWND> as isize));
    }
    handles.into_iter().filter_map(describe).collect()
  }

  pub fn is_open(hwnd: isize) -> bool {
    unsafe { IsWindow(Some(handle(hwnd))).as_bool() && IsWindowVisible(handle(hwnd)).as_bool() }
  }

  pub fn is_minimised(hwnd: isize) -> bool {
    unsafe { IsIconic(handle(hwnd)).as_bool() }
  }

  /// The desktop itself: where the keyboard goes when no app's window is open to take it.
  pub fn desktop_window() -> Option<isize> {
    let hwnd = unsafe { GetShellWindow() };
    (!hwnd.0.is_null()).then_some(hwnd.0 as isize)
  }

  /// Whether Alt is held down right now, whichever app has the keyboard.
  pub fn alt_down() -> bool {
    (unsafe { GetAsyncKeyState(VK_MENU.0 as i32) } as u16) & 0x8000 != 0
  }

  /// Whether a mouse button is held down right now. Both main buttons: these are the physical buttons, and either
  /// may be the primary one.
  pub fn mouse_button_down() -> bool {
    [VK_LBUTTON, VK_RBUTTON].iter().any(|key| (unsafe { GetAsyncKeyState(key.0 as i32) } as u16) & 0x8000 != 0)
  }

  /// Whatever has the keyboard, as a bare handle (0 for nothing): cheap enough to look at many times a second.
  pub fn foreground_handle() -> isize {
    unsafe { GetForegroundWindow() }.0 as isize
  }

  /// The window that has the keyboard, if it is an app's window and not AskLaava's own.
  pub fn foreground() -> Option<isize> {
    let hwnd = unsafe { GetForegroundWindow() };
    if hwnd.0.is_null() || process_id(hwnd) == std::process::id() {
      return None;
    }
    describe(hwnd).map(|w| w.hwnd)
  }

  pub fn own_window_is_foreground() -> bool {
    let hwnd = unsafe { GetForegroundWindow() };
    !hwnd.0.is_null() && process_id(hwnd) == std::process::id()
  }

  pub fn give_keyboard_to(hwnd: isize) -> bool {
    unsafe { SetForegroundWindow(handle(hwnd)).as_bool() }
  }

  /// Marks AskLaava's overlay as a tool window, again whenever its styles were rewritten (tao rewrites them each time
  /// clicks start or stop passing through). Browsers (Chrome, Edge, Firefox) work out whether a page is covered by
  /// another window and stop drawing a video that is; they leave tool windows out of that, as AskLaava's mostly
  /// see-through overlay must be. Without it, holding Alt (the overlay then takes the mouse, so it is no longer
  /// see-through to Windows) and clicking made YouTube underneath look blurred.
  pub fn keep_tool_window(hwnd: isize) {
    unsafe {
      let style = GetWindowLongW(handle(hwnd), GWL_EXSTYLE);
      if style & WS_EX_TOOLWINDOW.0 as i32 == 0 {
        SetWindowLongW(handle(hwnd), GWL_EXSTYLE, style | WS_EX_TOOLWINDOW.0 as i32);
      }
    }
  }

  /// Asks a window to close, exactly as its own X button does.
  pub fn ask_to_close(hwnd: isize) {
    unsafe {
      let _ = PostMessageW(Some(handle(hwnd)), WM_CLOSE, WPARAM(0), LPARAM(0));
    }
  }
}

#[cfg(not(windows))]
mod win {
  use super::OpenWindow;
  pub fn open_windows() -> Vec<OpenWindow> {
    Vec::new()
  }
  pub fn is_open(_: isize) -> bool {
    false
  }
  pub fn is_minimised(_: isize) -> bool {
    false
  }
  pub fn desktop_window() -> Option<isize> {
    None
  }
  pub fn alt_down() -> bool {
    false
  }
  pub fn mouse_button_down() -> bool {
    false
  }
  pub fn foreground_handle() -> isize {
    0
  }
  pub fn foreground() -> Option<isize> {
    None
  }
  pub fn own_window_is_foreground() -> bool {
    false
  }
  pub fn give_keyboard_to(_: isize) -> bool {
    false
  }
  pub fn keep_tool_window(_: isize) {}
  pub fn ask_to_close(_: isize) {}
}

pub use win::{alt_down, foreground, foreground_handle, give_keyboard_to, is_open, keep_tool_window, mouse_button_down, open_windows, own_window_is_foreground};

/// The app window the user was last in (AskLaava's own window does not count), kept by the shell's loop.
#[derive(Default)]
pub struct LastForeground(pub std::sync::Mutex<Option<isize>>);

/// Where the keyboard goes back to: the window the user is working in (see `front`), or the desktop
/// when every window is minimised (found 2026-11-12: with nothing to hand it to, the invisible
/// overlay simply kept the keyboard).
pub fn users_window(last: &LastForeground) -> Option<isize> {
  front(last).map(|window| window.hwnd).or_else(win::desktop_window)
}

/// The window the user is working in: the one that last had the keyboard, else the one on top
/// (AskLaava may have been started before it ever saw another app with the keyboard).
fn front(last: &LastForeground) -> Option<OpenWindow> {
  let windows = open_windows();
  let remembered = *last.0.lock().unwrap();
  windows.iter().find(|w| Some(w.hwnd) == remembered && !win::is_minimised(w.hwnd)).or_else(|| windows.iter().find(|w| !win::is_minimised(w.hwnd))).cloned()
}

#[derive(Serialize)]
pub struct ScreenWindows {
  /// The window the user is working in, when there is one.
  front: Option<OpenWindow>,
  /// The other windows that are open, top first.
  others: Vec<OpenWindow>,
}

/// What is open on the screen, by window title: the dependable way to know what the user is
/// looking at (a browser tab's title is the page's or the video's own title).
#[tauri::command(async)]
pub fn screen_windows(last: tauri::State<LastForeground>) -> ScreenWindows {
  let front = front(&last);
  let others = open_windows().into_iter().filter(|w| Some(w.hwnd) != front.as_ref().map(|f| f.hwnd)).take(12).collect();
  ScreenWindows { front, others }
}

/// Whether the page wants the keyboard right now (the island is open, or the user is in one of
/// AskLaava's controls). While it does not, the shell's loop gives the keyboard back to the app
/// the user was in: an invisible window must not keep the user's keys.
#[derive(Default)]
pub struct WantsKeyboard(pub std::sync::atomic::AtomicBool);

#[tauri::command]
pub fn set_wants_keyboard(wants: bool, state: tauri::State<WantsKeyboard>) {
  state.0.store(wants, std::sync::atomic::Ordering::Relaxed);
}

#[derive(Debug, Serialize)]
pub struct Launched {
  /// The title of the window that is now open.
  pub window: String,
  /// True when the app was already running and only came forward.
  pub already_open: bool,
}

/// Waits for the app called `name` to have a window, and for a new window to still be there a
/// moment later. `before` is what was open before the start. Returns what was found, or says
/// plainly that nothing appeared or that it closed again.
pub fn await_window(name: &str, before: &[OpenWindow]) -> Result<Launched, String> {
  let started = Instant::now();
  let existed = |w: &OpenWindow| before.iter().any(|b| b.hwnd == w.hwnd);
  let found = loop {
    let now = open_windows();
    if let Some(window) = now.iter().find(|w| window_is_app(name, &w.title, &w.app)) {
      break window.clone();
    }
    if started.elapsed() > WINDOW_APPEARS_WITHIN {
      // Some apps show a window that does not carry their name; a window that was not there before counts.
      match now.iter().find(|w| !existed(w)) {
        Some(window) => break window.clone(),
        None => return Err(format!("Windows was asked to start {name}, but no window appeared within {} seconds.", WINDOW_APPEARS_WITHIN.as_secs())),
      }
    }
    std::thread::sleep(POLL);
  };
  if existed(&found) {
    return Ok(Launched { window: found.title, already_open: true });
  }
  let appeared = Instant::now();
  while appeared.elapsed() < WINDOW_MUST_STAY {
    std::thread::sleep(POLL);
    if !is_open(found.hwnd) {
      // A splash screen may give way to the real window: look once more before calling it gone.
      std::thread::sleep(Duration::from_millis(600));
      if let Some(window) = open_windows().into_iter().find(|w| window_is_app(name, &w.title, &w.app)) {
        return Ok(Launched { window: window.title, already_open: false });
      }
      return Err(format!("{name} started and then closed itself after {:.1} seconds, so it is not open.", started.elapsed().as_secs_f32()));
    }
  }
  Ok(Launched { window: found.title, already_open: false })
}

#[derive(Serialize)]
pub struct Closed {
  /// Titles of the windows that are gone.
  closed: Vec<String>,
  /// Titles of the windows that were asked to close and are still there (probably asking about unsaved work).
  still_open: Vec<String>,
}

/// Asks every window of the app called `name` to close, and waits to see whether they did.
#[tauri::command(async)]
pub fn app_close(name: String) -> Result<Closed, String> {
  let all = open_windows();
  let targets: Vec<OpenWindow> = all.iter().filter(|w| window_is_app(&name, &w.title, &w.app)).cloned().collect();
  if targets.is_empty() {
    let open: Vec<String> = all.iter().map(|w| w.title.clone()).take(10).collect();
    return Err(format!("{name} is not open, so there was nothing to close. Open windows: {}.", if open.is_empty() { "none".into() } else { open.join("; ") }));
  }
  for window in &targets {
    win::ask_to_close(window.hwnd);
  }
  let asked = Instant::now();
  while asked.elapsed() < WINDOW_CLOSES_WITHIN && targets.iter().any(|w| is_open(w.hwnd)) {
    std::thread::sleep(POLL);
  }
  let (still_open, closed): (Vec<&OpenWindow>, Vec<&OpenWindow>) = targets.iter().partition(|w| is_open(w.hwnd));
  Ok(Closed { closed: closed.into_iter().map(|w| w.title.clone()).collect(), still_open: still_open.into_iter().map(|w| w.title.clone()).collect() })
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn a_window_is_matched_by_its_program_or_by_the_app_part_of_its_title() {
    assert!(window_is_app("Spotify", "Cigarettes After Sex - Apocalypse", "spotify"));
    assert!(window_is_app("spotify", "Spotify Premium", "spotify"));
    assert!(window_is_app("Calculator", "Calculator", "applicationframehost"));
    assert!(window_is_app("notepad", "Untitled - Notepad", "notepad"));
    assert!(window_is_app("chrome", "Big Buck Bunny - YouTube - Google Chrome", "chrome"));
    assert!(window_is_app("Google Chrome", "New Tab - Google Chrome", "chrome"));
    assert!(window_is_app("vs code", "lib.rs - laava-app - Visual Studio Code", "code"));
    assert!(window_is_app("Visual Studio Code", "lib.rs - laava-app - Visual Studio Code", "code"));
    assert!(window_is_app("the settings app", "Settings", "applicationframehost"));
    assert!(window_is_app("Word", "Document1 - Word", "winword"));
    assert!(window_is_app("file explorer", "Downloads", "explorer"));
    assert!(window_is_app("Blender 5.1", "Blender 5.1", "blender"));
  }

  #[test]
  fn a_word_in_a_documents_name_is_not_the_app() {
    assert!(!window_is_app("chrome", "chrome ideas.txt - Notepad", "notepad"));
    assert!(!window_is_app("spotify", "How Spotify works - Google Chrome", "chrome"));
    assert!(!window_is_app("notepad", "Calculator", "applicationframehost"));
    assert!(!window_is_app("", "Calculator", "applicationframehost"));
    assert!(!window_is_app("code", "Morse code - Wikipedia - Google Chrome", "chrome"));
  }

  #[test]
  fn names_are_compared_without_case_or_punctuation() {
    assert_eq!(simplify("  Visual-Studio  Code! "), "visual studio code");
    assert_eq!(simplify("WhatsApp"), "whatsapp");
    assert_eq!(app_part("Untitled - Notepad"), "notepad");
    assert_eq!(app_part("Calculator"), "calculator");
  }

  #[test]
  fn a_song_name_cannot_become_another_address() {
    assert_eq!(spotify_search_uri("apocalypse"), "spotify:search:apocalypse");
    assert_eq!(spotify_search_uri(" blinding lights "), "spotify:search:blinding%20lights");
    assert_eq!(spotify_search_uri("x\" & calc.exe"), "spotify:search:x%22%20%26%20calc%2Eexe");
    assert_eq!(spotify_search_uri("a:b/c?d"), "spotify:search:a%3Ab%2Fc%3Fd");
  }
}
