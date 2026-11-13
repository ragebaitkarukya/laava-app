//! Measures Windows' text reader on saved screenshots (tests/desktop/measure_ocr.mjs runs it):
//!
//!   cargo run --example ocr_probe -- <picture.png> [upscale]
//!
//! Prints the words it read and their boxes as JSON, and how long reading took.

#[path = "../src/screen_text.rs"]
mod screen_text;

fn main() {
  let mut args = std::env::args().skip(1);
  let path = args.next().expect("usage: ocr_probe <picture.png> [upscale]");
  let upscale: f32 = args.next().map(|s| s.parse().expect("upscale is a number")).unwrap_or(1.0);
  let shot = image::open(&path).expect("could not open the picture").to_rgba8();
  let started = std::time::Instant::now();
  let words = screen_text::read_words(&shot, upscale).expect("reading failed");
  let ms = started.elapsed().as_millis();
  println!("{}", serde_json::json!({ "ms": ms, "words": words }));
}
