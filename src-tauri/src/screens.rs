//! Which monitor AskLaava is on.
//!
//! The one overlay window covers one monitor at a time (the primary one at start). When the user calls AskLaava
//! (Alt + Space, the tray) or holds Alt to mark a part of the screen, the window first moves to the monitor the
//! pointer is on, so the island, the SlipPad, the marks and the Alt brush are where the user is looking.
//!
//! Screenshots and the words read off them are of that same monitor. The window's top-left corner is the
//! monitor's, so a point on the page times the page's pixel ratio is a pixel of the picture on any monitor: the
//! page needs no offsets of its own.
//!
//! One window that moves rather than one per monitor: the page (the conversation, dictation, the pen) is one, and
//! moving the window keeps all of it.

use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

/// Sent to the page when AskLaava's window has moved to another monitor, with that monitor.
const SCREEN_EVENT: &str = "laava://screen";

/// A monitor, in the desktop's physical pixels (the primary monitor's top-left corner is 0, 0; one to its left or
/// above it has negative coordinates), and its scale (1.5 at 150 %).
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Screen {
  pub x: i32,
  pub y: i32,
  pub width: u32,
  pub height: u32,
  pub scale: f64,
}

impl Screen {
  pub fn of(monitor: &tauri::Monitor) -> Self {
    let (position, size) = (monitor.position(), monitor.size());
    Screen { x: position.x, y: position.y, width: size.width, height: size.height, scale: monitor.scale_factor() }
  }

  pub fn contains(&self, x: f64, y: f64) -> bool {
    let (left, top) = (self.x as f64, self.y as f64);
    x >= left && y >= top && x < left + self.width as f64 && y < top + self.height as f64
  }

  pub fn centre(&self) -> (i32, i32) {
    (self.x + (self.width / 2) as i32, self.y + (self.height / 2) as i32)
  }

  /// Where the overlay goes to cover this monitor: all of it but its bottom row, so Windows does not take the
  /// overlay for a full-screen app (which would push the taskbar behind it).
  pub fn overlay(&self) -> (PhysicalPosition<i32>, PhysicalSize<u32>) {
    (PhysicalPosition::new(self.x, self.y), PhysicalSize::new(self.width, self.height.saturating_sub(1)))
  }
}

/// The monitor a point (in the desktop's physical pixels) is on.
pub fn screen_at(screens: &[Screen], x: f64, y: f64) -> Option<Screen> {
  screens.iter().find(|s| s.contains(x, y)).copied()
}

/// The monitor AskLaava's window covers now (None only before the window is first placed).
#[derive(Default)]
pub struct OverlayScreen(Mutex<Option<Screen>>);

impl OverlayScreen {
  pub fn get(&self) -> Option<Screen> {
    *self.0.lock().unwrap()
  }
}

/// Puts the window over `screen` and remembers it.
pub fn cover(app: &AppHandle, window: &WebviewWindow, screen: Screen) -> tauri::Result<()> {
  // Remembered first, so a change of scale on the way (see `keep_covering`) puts the window over this monitor.
  // The lock is never held across a call to the window: some wait for the main thread, which may be waiting here.
  *app.state::<OverlayScreen>().0.lock().unwrap() = Some(screen);
  let (position, size) = screen.overlay();
  window.set_position(position)?;
  window.set_size(size)
}

/// A window that reaches a monitor of another scale is resized by Windows (tao, answering WM_DPICHANGED) to keep its
/// size in logical pixels. When the move takes it there, `cover`'s resize comes after and puts that right; when the
/// resize is what takes it there, nothing would. So after every change of scale the window is put back over the
/// whole of its monitor.
pub fn keep_covering(app: &AppHandle, window: &WebviewWindow) {
  let app = app.clone();
  let label = window.label().to_string();
  window.on_window_event(move |event| {
    if !matches!(event, tauri::WindowEvent::ScaleFactorChanged { .. }) {
      return;
    }
    // From another thread: the window's setters are then queued behind the resize Windows may still have to make,
    // where on the main thread they would run at once, before it.
    let (app, label) = (app.clone(), label.clone());
    std::thread::spawn(move || {
      let (Some(window), Some(screen)) = (app.get_webview_window(&label), app.state::<OverlayScreen>().get()) else { return };
      if let Err(err) = cover(&app, &window, screen) {
        log::warn!("could not cover the monitor again after its scale changed: {err}");
      }
    });
  });
}

/// Moves AskLaava's window to the monitor the pointer is on, if it is not there already, and tells the page.
pub fn follow_pointer(app: &AppHandle, window: &WebviewWindow) {
  let Ok(pointer) = window.cursor_position() else { return };
  let here = app.state::<OverlayScreen>().get();
  if here.is_some_and(|s| s.contains(pointer.x, pointer.y)) {
    return;
  }
  let screens: Vec<Screen> = window.available_monitors().unwrap_or_default().iter().map(Screen::of).collect();
  let Some(screen) = screen_at(&screens, pointer.x, pointer.y) else { return };
  match cover(app, window, screen) {
    Ok(()) => {
      log::info!("moved to the monitor at {},{} ({}x{}, scale {})", screen.x, screen.y, screen.width, screen.height, screen.scale);
      let _ = app.emit(SCREEN_EVENT, screen);
    }
    Err(err) => log::warn!("could not move to the monitor the pointer is on: {err}"),
  }
}

/// The monitor AskLaava's window covers, for the page; it hears of later moves from `SCREEN_EVENT`.
#[tauri::command]
pub fn overlay_screen(state: tauri::State<OverlayScreen>) -> Option<Screen> {
  state.get()
}

#[cfg(test)]
mod tests {
  use super::*;

  const fn screen(x: i32, y: i32, width: u32, height: u32, scale: f64) -> Screen {
    Screen { x, y, width, height, scale }
  }

  /// The owner's kind of desk: a 1080p main screen, and a 4K one at 150 % to its left, a little higher.
  const MAIN: Screen = screen(0, 0, 1920, 1080, 1.0);
  const LEFT: Screen = screen(-3840, -200, 3840, 2160, 1.5);

  #[test]
  fn the_pointer_picks_the_monitor_it_is_on() {
    let desk = [MAIN, LEFT];
    assert_eq!(screen_at(&desk, 960.0, 540.0), Some(MAIN));
    assert_eq!(screen_at(&desk, -1.0, 0.0), Some(LEFT));
    assert_eq!(screen_at(&desk, -3840.0, -200.0), Some(LEFT));
    // The right and bottom edges belong to the next monitor, not this one.
    assert_eq!(screen_at(&desk, 0.0, 0.0), Some(MAIN));
    assert_eq!(screen_at(&desk, 1919.5, 1079.5), Some(MAIN));
    assert_eq!(screen_at(&desk, 1920.0, 500.0), None);
    assert_eq!(screen_at(&desk, -100.0, 1960.0), None);
  }

  #[test]
  fn one_monitor_is_always_the_one() {
    for (x, y) in [(0.0, 0.0), (1919.0, 1079.0), (960.0, 1079.9)] {
      assert_eq!(screen_at(&[MAIN], x, y), Some(MAIN));
    }
  }

  #[test]
  fn the_overlay_covers_the_monitor_but_its_bottom_row() {
    let (position, size) = LEFT.overlay();
    assert_eq!((position.x, position.y), (-3840, -200));
    assert_eq!((size.width, size.height), (3840, 2159));
    let (position, size) = MAIN.overlay();
    assert_eq!((position.x, position.y, size.width, size.height), (0, 0, 1920, 1079));
  }

  #[test]
  fn the_centre_is_inside_the_monitor() {
    assert_eq!(LEFT.centre(), (-1920, 880));
    assert!(LEFT.contains(LEFT.centre().0 as f64, LEFT.centre().1 as f64));
  }
}
