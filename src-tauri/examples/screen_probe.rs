//! A screenshot of the primary monitor at its own resolution, the way the app takes one (xcap), saved as PNG
//! (tests/desktop/check_screen_marks.mjs runs it). AskLaava's window is in it only while AskLaava lets itself
//! show in captures.
//!
//!   cargo run --release --example screen_probe -- <out.png>

fn main() {
  let out = std::env::args().nth(1).expect("usage: screen_probe <out.png>");
  let monitors = xcap::Monitor::all().expect("no monitors");
  let index = monitors.iter().position(|m| m.is_primary().unwrap_or(false)).unwrap_or(0);
  let shot = monitors[index].capture_image().expect("capture failed");
  shot.save(&out).expect("could not save the picture");
  println!("{}x{}", shot.width(), shot.height());
}
