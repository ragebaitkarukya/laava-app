//! Other apps' controls: what is in a window (its buttons, fields and text, as Windows'
//! accessibility interface describes them) and pressing, typing into or scrolling one of them.
//!
//! This is done by agent-desktop (vercel-labs/agent-desktop, Apache-2.0), shipped beside the app
//! as `resources/agent-desktop.exe` (see `resources/agent-desktop-NOTICE.txt`). It is asked one
//! thing at a time and answers with one JSON document. It acts through the accessibility
//! interface, so the user's pointer and keyboard are normally not taken.
//!
//! What the shell allows here, whatever the page asks:
//!   - only looking, pressing, typing, scrolling, and key combos sent to one named window (never
//!     to whatever happens to have the keyboard; no launching, no clipboard, no dragging);
//!   - "headed" mode (a real click or real keystrokes, aimed at one control of one window) only
//!     for pressing and typing: some controls take nothing else (Notepad's text area refused
//!     typing any other way, 2026-11-13). The page asks for it only after the quiet way was
//!     refused;
//!   - nothing that writes a file;
//!   - a time limit, so a window that does not answer cannot hang a job.

use std::time::Duration;
use tauri::Manager;

/// The requests the page may make of agent-desktop.
const ALLOWED: [&str; 7] = ["list-windows", "snapshot", "click", "type", "scroll", "focus-window", "press"];
/// Options that write files to disk or read from a pipe, and the one that overrides agent-desktop's own refusal of
/// dangerous shortcuts.
const REFUSED_OPTIONS: [&str; 6] = ["--screenshot", "--trace", "--trace-strict", "--debug", "--stdin", "--force"];
/// The only requests that may use the real mouse or keyboard.
const MAY_BE_HEADED: [&str; 3] = ["click", "type", "press"];
const TIME_LIMIT: Duration = Duration::from_secs(25);

/// Whether these arguments are a request the shell will pass on.
pub fn is_allowed(args: &[String]) -> Result<(), String> {
  let Some(command) = args.first() else { return Err("nothing was asked".into()) };
  if !ALLOWED.contains(&command.as_str()) {
    return Err(format!("\"{command}\" is not something AskLaava does in other apps"));
  }
  if let Some(option) = args.iter().find(|a| REFUSED_OPTIONS.iter().any(|r| a.as_str() == *r || a.starts_with(&format!("{r}=")))) {
    return Err(format!("the option {option} is not allowed"));
  }
  if args.iter().any(|a| a == "--headed") && !MAY_BE_HEADED.contains(&command.as_str()) {
    return Err("the real mouse and keyboard are used only to press or to type".into());
  }
  // Keys go to one window the page named, never to whatever happens to have the keyboard.
  if command == "press" && !args.iter().any(|a| a == "--window-id") {
    return Err("keys are sent only to a named window".into());
  }
  Ok(())
}

#[cfg(windows)]
fn run(exe: std::path::PathBuf, args: Vec<String>) -> Result<String, String> {
  use std::io::Read;
  use std::os::windows::process::CommandExt;
  use std::process::Stdio;
  const CREATE_NO_WINDOW: u32 = 0x0800_0000;
  let mut child = std::process::Command::new(&exe)
    .args(&args)
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::null())
    .creation_flags(CREATE_NO_WINDOW)
    .spawn()
    .map_err(|e| format!("Could not start the helper that works other apps' controls: {e}."))?;
  // Read on another thread so a long answer cannot fill the pipe and stall the helper, and so the time limit holds.
  let mut out = child.stdout.take().ok_or("no output from the helper")?;
  let reader = std::thread::spawn(move || {
    let mut text = String::new();
    let _ = out.read_to_string(&mut text);
    text
  });
  let started = std::time::Instant::now();
  loop {
    match child.try_wait() {
      Ok(Some(_)) => break,
      Ok(None) if started.elapsed() > TIME_LIMIT => {
        let _ = child.kill();
        return Err("The other app did not answer in time.".into());
      }
      Ok(None) => std::thread::sleep(Duration::from_millis(20)),
      Err(e) => return Err(e.to_string()),
    }
  }
  let text = reader.join().map_err(|_| "could not read the helper's answer".to_string())?;
  // It answers in JSON whether it succeeded or not; an empty answer is the only failure here.
  if text.trim().is_empty() {
    return Err("The helper that works other apps' controls gave no answer.".into());
  }
  Ok(text)
}

#[cfg(not(windows))]
fn run(_exe: std::path::PathBuf, _args: Vec<String>) -> Result<String, String> {
  Err("Working other apps' controls is only built for Windows so far.".into())
}

/// One request to agent-desktop; its JSON answer, as text.
#[tauri::command]
pub async fn desktop_ui(app: tauri::AppHandle, args: Vec<String>) -> Result<String, String> {
  is_allowed(&args)?;
  let exe = app
    .path()
    .resolve("resources/agent-desktop.exe", tauri::path::BaseDirectory::Resource)
    .map_err(|e| format!("The helper that works other apps' controls is missing: {e}."))?;
  tauri::async_runtime::spawn_blocking(move || run(exe, args)).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
  use super::is_allowed;
  fn args(list: &[&str]) -> Vec<String> {
    list.iter().map(|s| s.to_string()).collect()
  }

  #[test]
  fn only_looking_pressing_typing_and_scrolling_are_passed_on_and_never_the_real_mouse() {
    assert!(is_allowed(&args(&["snapshot", "--window-id", "w-1", "-i", "--compact"])).is_ok());
    assert!(is_allowed(&args(&["click", "@s1:e4"])).is_ok());
    assert!(is_allowed(&args(&["type", "@s1:e4", "hello"])).is_ok());
    assert!(is_allowed(&args(&["scroll", "@s1:e4", "--direction", "down"])).is_ok());
    // Key combos: to one named window only, and never past agent-desktop's own refusal of dangerous shortcuts.
    assert!(is_allowed(&args(&["press", "ctrl+k", "--window-id", "w-1"])).is_ok());
    assert!(is_allowed(&args(&["press", "return", "--window-id", "w-1", "--headed"])).is_ok());
    assert!(is_allowed(&args(&["press", "ctrl+k", "--window-id", "w-1", "--force"])).is_err());
    for refused in [&["launch", "cmd"][..], &["press", "ctrl+a"], &["clipboard-get"], &["drag", "@a", "@b"], &["mouse-click", "10", "10"], &["sandbox", "exec"], &[]] {
      assert!(is_allowed(&args(refused)).is_err(), "{refused:?}");
    }
    // The real mouse or keyboard: to press or type into one control, and for nothing else.
    assert!(is_allowed(&args(&["click", "@s1:e4", "--headed"])).is_ok());
    assert!(is_allowed(&args(&["type", "@s1:e4", "hi", "--headed", "--interval-ms", "18"])).is_ok());
    assert!(is_allowed(&args(&["scroll", "@s1:e4", "--headed"])).is_err());
    assert!(is_allowed(&args(&["snapshot", "--headed"])).is_err());
    assert!(is_allowed(&args(&["snapshot", "--screenshot=C:\\x.html"])).is_err());
    assert!(is_allowed(&args(&["type", "@s1:e4", "--stdin"])).is_err());
  }
}
