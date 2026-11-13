//! The words on the screen and exactly where each one is, read by Windows' own text reader
//! (Windows.Media.Ocr, part of Windows; nothing leaves the PC for this).
//!
//! Marks drawn on the screen (an underline under a word, a ring around a button's label) are placed
//! from these boxes, never from a position a model guessed from a picture: a model only says which
//! words, and the box comes from here.
//!
//! Small text is read better when the picture is enlarged first, so the picture is enlarged by
//! `upscale` before reading and every box is scaled back to the screen's own pixels.

use image::RgbaImage;
use serde::Serialize;

/// One word: its text and its box in the picture's own pixels, and which line it is on (0, 1, ...).
#[derive(Debug, Clone, Serialize)]
pub struct Word {
  pub text: String,
  pub x: f32,
  pub y: f32,
  pub w: f32,
  pub h: f32,
  pub line: u32,
}

/// Every word Windows can read in `shot`, line by line, top to bottom as Windows orders them.
#[cfg(windows)]
pub fn read_words(shot: &RgbaImage, upscale: f32) -> Result<Vec<Word>, String> {
  use image::imageops::{self, FilterType};
  use windows::Graphics::Imaging::{BitmapAlphaMode, BitmapPixelFormat, SoftwareBitmap};
  use windows::Media::Ocr::OcrEngine;
  use windows::Storage::Streams::DataWriter;

  let err = |what: &str, e: windows::core::Error| format!("{what}: {e}");
  let limit = OcrEngine::MaxImageDimension().map_err(|e| err("Windows' text reader is missing", e))? as f32;
  let (w, h) = shot.dimensions();
  // Never past what the reader takes (10,000 px on Windows 11).
  let scale = upscale.max(1.0).min(limit / w.max(h) as f32);
  let picture = if scale > 1.01 {
    imageops::resize(shot, (w as f32 * scale).round() as u32, (h as f32 * scale).round() as u32, FilterType::CatmullRom)
  } else {
    shot.clone()
  };
  let (pw, ph) = picture.dimensions();

  // Windows takes blue-green-red-alpha.
  let mut bgra = picture.into_raw();
  for px in bgra.chunks_exact_mut(4) {
    px.swap(0, 2);
  }
  let writer = DataWriter::new().map_err(|e| err("could not prepare the picture", e))?;
  writer.WriteBytes(&bgra).map_err(|e| err("could not prepare the picture", e))?;
  let buffer = writer.DetachBuffer().map_err(|e| err("could not prepare the picture", e))?;
  let bitmap = SoftwareBitmap::CreateCopyWithAlphaFromBuffer(&buffer, BitmapPixelFormat::Bgra8, pw as i32, ph as i32, BitmapAlphaMode::Premultiplied)
    .map_err(|e| err("could not prepare the picture", e))?;

  let engine = OcrEngine::TryCreateFromUserProfileLanguages().map_err(|e| err("Windows has no text reader for this language", e))?;
  let result = engine.RecognizeAsync(&bitmap).and_then(|op| op.join()).map_err(|e| err("Windows could not read the screen", e))?;

  let mut words = Vec::new();
  let lines = result.Lines().map_err(|e| err("Windows could not read the screen", e))?;
  for (index, line) in lines.into_iter().enumerate() {
    let Ok(line_words) = line.Words() else { continue };
    for word in line_words {
      let (Ok(text), Ok(rect)) = (word.Text(), word.BoundingRect()) else { continue };
      words.push(Word {
        text: text.to_string_lossy(),
        x: rect.X / scale,
        y: rect.Y / scale,
        w: rect.Width / scale,
        h: rect.Height / scale,
        line: index as u32,
      });
    }
  }
  Ok(words)
}

#[cfg(not(windows))]
pub fn read_words(_shot: &RgbaImage, _upscale: f32) -> Result<Vec<Word>, String> {
  Err("Reading the screen's text needs Windows".into())
}
