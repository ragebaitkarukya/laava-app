//! The way back from signing in on this computer itself: what a development build uses, and what the sign-in
//! page (auth.asklaava.com) offers when its asklaava:// link did not open the installed app.
//! Google sign-in happens in the user's own browser; when it is
//! done the browser is sent to an address on this computer, and this is what answers there: it
//! hands the page the query it came with (a one-time code) and shows the person a page telling
//! them to go back to AskLaava. It listens only on 127.0.0.1, only while a sign-in is under way,
//! and for five minutes at most. The code alone signs nobody in: it must be exchanged by the
//! page that started the sign-in (PKCE).

use std::io::{Read, Write};
use std::net::TcpListener;
use std::time::{Duration, Instant};

/// Must match `DESKTOP_CALLBACK` in src/lib/supabase.ts.
const PORT: u16 = 47813;
const WAIT: Duration = Duration::from_secs(300);

const DONE_PAGE: &str = "<!doctype html><meta charset=utf-8><title>AskLaava</title><body style=\"margin:0;height:100vh;display:grid;place-items:center;background:#000;color:#fff;font-family:'Segoe UI',system-ui,sans-serif\"><div style=\"text-align:center\"><h1 style=\"font-size:28px;margin:0 0 8px\">You're signed in.</h1><p style=\"color:#a1a1a8;margin:0\">You can close this tab and go back to AskLaava.</p></div></body>";

/// The query of the first request to /callback, without its question mark.
fn callback_query(request: &str) -> Option<String> {
  let path = request.lines().next()?.split_whitespace().nth(1)?;
  let rest = path.strip_prefix("/callback")?;
  Some(rest.strip_prefix('?').unwrap_or("").to_string())
}

fn wait_for_callback() -> Result<String, String> {
  let listener = TcpListener::bind(("127.0.0.1", PORT)).map_err(|e| format!("could not listen for the sign-in: {e}"))?;
  listener.set_nonblocking(true).map_err(|e| e.to_string())?;
  let started = Instant::now();
  while started.elapsed() < WAIT {
    let Ok((mut stream, _)) = listener.accept() else {
      std::thread::sleep(Duration::from_millis(80));
      continue;
    };
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let mut buffer = [0u8; 4096];
    let read = stream.read(&mut buffer).unwrap_or(0);
    let query = callback_query(&String::from_utf8_lossy(&buffer[..read]));
    // Anything else that knocks (a favicon request) is told there is nothing here.
    let (status, body) = if query.is_some() { ("200 OK", DONE_PAGE) } else { ("404 Not Found", "") };
    let _ = write!(stream, "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
    if let Some(query) = query {
      return Ok(query);
    }
  }
  Err("the sign-in was not finished in time".into())
}

/// Waits for the browser to come back from signing in and gives the query it came back with.
#[tauri::command]
pub async fn await_sign_in() -> Result<String, String> {
  tauri::async_runtime::spawn_blocking(wait_for_callback).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
  use super::callback_query;

  #[test]
  fn reads_the_code_from_the_callback_and_nothing_from_any_other_request() {
    assert_eq!(callback_query("GET /callback?code=abc123 HTTP/1.1\r\nHost: 127.0.0.1\r\n"), Some("code=abc123".into()));
    assert_eq!(callback_query("GET /callback HTTP/1.1\r\n"), Some(String::new()));
    assert_eq!(callback_query("GET /favicon.ico HTTP/1.1\r\n"), None);
    assert_eq!(callback_query(""), None);
  }
}
