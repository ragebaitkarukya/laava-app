//! Research in the user's own Chrome, through the AskLaava extension (extension/chrome in the repo, shipped
//! beside the app as `chrome-extension/`).
//!
//! Search pages turn away a program that reads them from this PC (Brave answered HTTP 429 after about eleven
//! searches, DuckDuckGo a bot check, 2026-11-16); the user's own Chrome, with their own session, is let in. So
//! when the extension is connected, searches and pages are opened there, in a minimized window, and closed as
//! soon as they are read (`web.rs` remains for when it is not).
//!
//! The extension connects to a WebSocket here. Who may connect:
//! - only from this PC: the server listens on 127.0.0.1;
//! - only a Chrome extension: a web page cannot set its own `Origin`, and every one that is not
//!   `chrome-extension://<id>` is refused during the handshake;
//! - only the extension the user paired: AskLaava shows a short code in Settings > Integrations, the user types
//!   it into the extension once, and the extension is given a token (kept in Chrome) that works from that
//!   extension only. A wrong code is answered after a second, one attempt at a time, so it cannot be guessed.
//!
//! The extension only answers: AskLaava asks it to search or to read a page, and it replies. Pages on this PC
//! or its network are refused at both ends (`web::may_read` here, `mayRead` in the extension).

use std::collections::HashMap;
use std::io::ErrorKind;
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};
use tungstenite::handshake::server::{ErrorResponse, Request, Response};
use tungstenite::protocol::WebSocketConfig;
use tungstenite::{Message, WebSocket};

/// Must match `ADDRESS` in extension/chrome/background.js. Nothing else in AskLaava uses it (sign-in is 47813).
pub const PORT: u16 = 47815;
/// How long a search may take in Chrome: Google, then Bing if Google gave nothing, with a queue of at most a few.
const SEARCH_WAIT: Duration = Duration::from_secs(40);
/// How long a page may take: loading (15 s at most), a few seconds for pages that build themselves, a queue.
const READ_WAIT: Duration = Duration::from_secs(45);
/// The extension says something at least every 20 s; silent for this long, it is taken to be gone.
const SILENCE_LIMIT: Duration = Duration::from_secs(70);
/// Time for a new connection to say who it is.
const HELLO_WAIT: Duration = Duration::from_secs(5);
/// A wrong pairing code is answered this much later, so codes cannot be tried quickly.
const WRONG_CODE_PAUSE: Duration = Duration::from_secs(1);
/// The most of one page that is taken (as `web.rs`).
const MAX_PAGE_BYTES: usize = 3 * 1024 * 1024;
/// Pairing codes use letters and digits that cannot be mistaken for one another (no 0/O, 1/I/L).
const CODE_LETTERS: &[u8] = b"ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH: usize = 6;

/// Whether a connection comes from a Chrome extension (`chrome-extension://` and a 32-letter id, a to p).
pub fn allowed_origin(origin: Option<&str>) -> bool {
  origin
    .and_then(|o| o.strip_prefix("chrome-extension://"))
    .is_some_and(|id| id.len() == 32 && id.bytes().all(|b| (b'a'..=b'p').contains(&b)))
}

/// A code as the user typed it: letters and digits only, in capitals ("k7m-4qx" is "K7M4QX").
fn normalise_code(typed: &str) -> String {
  typed.chars().filter(|c| c.is_ascii_alphanumeric()).map(|c| c.to_ascii_uppercase()).collect()
}

/// Two secrets compared in the same time whatever they hold.
fn same_secret(a: &str, b: &str) -> bool {
  a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn random_bytes<const N: usize>() -> [u8; N] {
  let mut bytes = [0u8; N];
  getrandom::fill(&mut bytes).expect("Windows gave no random numbers");
  bytes
}

fn new_code() -> String {
  let mut code = String::new();
  while code.len() < CODE_LENGTH {
    for byte in random_bytes::<16>() {
      // Only bytes below a multiple of the alphabet's size, so every letter is equally likely.
      if (byte as usize) < CODE_LETTERS.len() * (256 / CODE_LETTERS.len()) && code.len() < CODE_LENGTH {
        code.push(CODE_LETTERS[byte as usize % CODE_LETTERS.len()] as char);
      }
    }
  }
  code
}

fn new_token() -> String {
  random_bytes::<32>().iter().map(|b| format!("{b:02x}")).collect()
}

/// The paired extension: which one, and the token it was given.
#[derive(Clone, Serialize, Deserialize)]
struct Paired {
  origin: String,
  token: String,
}

/// The code shown in Settings and the extension paired with it, kept in a file so pairing is done once.
pub struct Pairing {
  code: String,
  paired: Option<Paired>,
  file: Option<PathBuf>,
}

impl Pairing {
  pub fn load(file: Option<PathBuf>) -> Self {
    let paired = file.as_ref().and_then(|f| std::fs::read_to_string(f).ok()).and_then(|text| serde_json::from_str(&text).ok());
    Pairing { code: new_code(), paired, file }
  }

  pub fn code(&self) -> &str {
    &self.code
  }

  /// The extension at `origin` typed `typed`: if it is the code, it becomes the paired extension (any earlier one
  /// is forgotten) and gets its token; a new code is shown for next time.
  pub fn pair(&mut self, origin: &str, typed: &str) -> Option<String> {
    if !allowed_origin(Some(origin)) || !same_secret(&normalise_code(typed), &self.code) {
      return None;
    }
    let paired = Paired { origin: origin.to_string(), token: new_token() };
    if let Some(file) = &self.file {
      if let Some(dir) = file.parent() {
        let _ = std::fs::create_dir_all(dir);
      }
      if let Err(e) = std::fs::write(file, serde_json::to_string(&paired).unwrap_or_default()) {
        log::warn!("could not keep the Chrome pairing: {e}");
      }
    }
    self.code = new_code();
    let token = paired.token.clone();
    self.paired = Some(paired);
    Some(token)
  }

  /// Whether this is the paired extension with its own token.
  pub fn knows(&self, origin: &str, token: &str) -> bool {
    self.paired.as_ref().is_some_and(|p| p.origin == origin && same_secret(&p.token, token))
  }

  pub fn is_paired(&self) -> bool {
    self.paired.is_some()
  }
}

/// The connected extension: which connection it is, and the way to send it a request.
struct Link {
  conn: u64,
  send: mpsc::Sender<String>,
}

/// A request sent and not yet answered, and the connection it went to.
struct Waiting {
  conn: u64,
  reply: mpsc::Sender<Result<Value, String>>,
}

#[derive(Default)]
struct Inner {
  pairing: Mutex<Option<Pairing>>,
  /// Held while a pairing code is checked: one attempt at a time.
  attempt: Mutex<()>,
  link: Mutex<Option<Link>>,
  waiting: Mutex<HashMap<u64, Waiting>>,
  next: AtomicU64,
}

/// The connection to the extension, shared by the server's threads and the commands.
#[derive(Clone, Default)]
pub struct ChromeBridge(Arc<Inner>);

impl ChromeBridge {
  pub fn new(pairing_file: Option<PathBuf>) -> Self {
    let bridge = ChromeBridge::default();
    *bridge.0.pairing.lock().unwrap() = Some(Pairing::load(pairing_file));
    bridge
  }

  fn with_pairing<T>(&self, f: impl FnOnce(&mut Pairing) -> T) -> T {
    let mut guard = self.0.pairing.lock().unwrap();
    f(guard.get_or_insert_with(|| Pairing::load(None)))
  }

  pub fn code(&self) -> String {
    self.with_pairing(|p| p.code().to_string())
  }

  pub fn is_paired(&self) -> bool {
    self.with_pairing(|p| p.is_paired())
  }

  pub fn connected(&self) -> bool {
    self.0.link.lock().unwrap().is_some()
  }

  /// Listens on 127.0.0.1:`PORT` for the extension, on a thread of its own.
  pub fn listen(&self) {
    match TcpListener::bind(("127.0.0.1", PORT)) {
      Ok(listener) => self.serve(listener),
      Err(e) => log::warn!("Chrome research is off: could not listen on 127.0.0.1:{PORT} ({e})"),
    }
  }

  /// Accepts connections from `listener` (tests give one on a free port).
  pub fn serve(&self, listener: TcpListener) {
    let bridge = self.clone();
    std::thread::spawn(move || {
      for stream in listener.incoming().flatten() {
        let bridge = bridge.clone();
        std::thread::spawn(move || bridge.connection(stream));
      }
    });
  }

  /// One connection: the handshake, who it is, then requests out and replies in until it closes.
  fn connection(&self, stream: TcpStream) {
    let _ = stream.set_read_timeout(Some(HELLO_WAIT));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(10)));
    let mut origin = String::new();
    let check = |request: &Request, response: Response| -> Result<Response, ErrorResponse> {
      let sent = request.headers().get("origin").and_then(|o| o.to_str().ok());
      if !allowed_origin(sent) {
        let mut refusal = ErrorResponse::new(Some("Only the AskLaava Chrome extension may connect here.".into()));
        *refusal.status_mut() = tungstenite::http::StatusCode::FORBIDDEN;
        return Err(refusal);
      }
      origin = sent.unwrap_or_default().to_string();
      Ok(response)
    };
    // A page is at most 3 MB; written as JSON it can be somewhat larger.
    let config = WebSocketConfig::default().max_message_size(Some(8 << 20)).max_frame_size(Some(8 << 20));
    let Ok(mut ws) = tungstenite::accept_hdr_with_config(stream, check, Some(config)) else { return };
    if !self.introduce(&mut ws, &origin) {
      let _ = ws.close(None);
      let _ = ws.flush();
      return;
    }
    if ws.get_ref().set_nonblocking(true).is_err() {
      return;
    }

    let conn = self.0.next.fetch_add(1, Ordering::Relaxed) + 1;
    let (send, outbox) = mpsc::channel::<String>();
    // A new connection from the paired extension replaces the old one (a service worker that woke up again).
    *self.0.link.lock().unwrap() = Some(Link { conn, send });
    log::info!("Chrome connected");
    self.exchange(&mut ws, outbox);

    let mut link = self.0.link.lock().unwrap();
    if link.as_ref().is_some_and(|l| l.conn == conn) {
      *link = None;
      log::info!("Chrome disconnected");
    }
    drop(link);
    // Whatever was waiting on this connection is told at once (its reply channel closes).
    self.0.waiting.lock().unwrap().retain(|_, w| w.conn != conn);
  }

  /// The first message: the paired extension's token, or a pairing code. Says whether to go on.
  fn introduce(&self, ws: &mut WebSocket<TcpStream>, origin: &str) -> bool {
    let Ok(Message::Text(first)) = ws.read() else { return false };
    let hello: Value = serde_json::from_str(first.as_str()).unwrap_or(Value::Null);
    let text = |key: &str| hello.get(key).and_then(Value::as_str).unwrap_or("").to_string();
    let answer = match text("type").as_str() {
      "hello" if self.with_pairing(|p| p.knows(origin, &text("token"))) => json!({ "type": "welcome" }),
      "hello" => json!({ "type": "refused", "reason": "unpaired" }),
      "pair" => {
        let _one_at_a_time = self.0.attempt.lock().unwrap();
        match self.with_pairing(|p| p.pair(origin, &text("code"))) {
          Some(token) => json!({ "type": "paired", "token": token }),
          None => {
            std::thread::sleep(WRONG_CODE_PAUSE);
            json!({ "type": "refused", "reason": "wrong code" })
          }
        }
      }
      _ => json!({ "type": "refused", "reason": "unknown" }),
    };
    let welcome = answer["type"] != "refused";
    let _ = ws.send(Message::text(answer.to_string()));
    welcome
  }

  /// Sends the requests put in `outbox` and hands each reply to whoever is waiting for it.
  fn exchange(&self, ws: &mut WebSocket<TcpStream>, outbox: mpsc::Receiver<String>) {
    let blocked = |e: &tungstenite::Error| matches!(e, tungstenite::Error::Io(io) if io.kind() == ErrorKind::WouldBlock);
    let mut heard = Instant::now();
    loop {
      let mut busy = false;
      match ws.read() {
        Ok(Message::Text(text)) => {
          busy = true;
          heard = Instant::now();
          self.on_reply(text.as_str());
        }
        Ok(Message::Close(_)) => return,
        Ok(_) => heard = Instant::now(),
        Err(e) if blocked(&e) => {}
        Err(_) => return,
      }
      loop {
        match outbox.try_recv() {
          Ok(request) => {
            busy = true;
            match ws.send(Message::text(request)) {
              Ok(()) => {}
              Err(e) if blocked(&e) => {}
              Err(_) => return,
            }
          }
          Err(mpsc::TryRecvError::Empty) => break,
          // Replaced by a newer connection from the extension.
          Err(mpsc::TryRecvError::Disconnected) => {
            let _ = ws.close(None);
            let _ = ws.flush();
            return;
          }
        }
      }
      match ws.flush() {
        Ok(()) => {}
        Err(e) if blocked(&e) => {}
        Err(_) => return,
      }
      if heard.elapsed() > SILENCE_LIMIT {
        return;
      }
      if !busy {
        std::thread::sleep(Duration::from_millis(15));
      }
    }
  }

  /// A reply from the extension: `{id, ok: true, ...}` or `{id, ok: false, error}`.
  fn on_reply(&self, text: &str) {
    let Ok(reply) = serde_json::from_str::<Value>(text) else { return };
    let Some(id) = reply.get("id").and_then(Value::as_u64) else { return }; // a ping
    let Some(waiting) = self.0.waiting.lock().unwrap().remove(&id) else { return }; // too late: given up on
    let answer = if reply.get("ok").and_then(Value::as_bool) == Some(true) {
      Ok(reply)
    } else {
      Err(reply.get("error").and_then(Value::as_str).unwrap_or("Chrome could not do it.").to_string())
    };
    let _ = waiting.reply.send(answer);
  }

  /// Asks the extension and waits for its reply (blocking: call off the main thread).
  pub fn ask(&self, mut request: Value, wait: Duration) -> Result<Value, String> {
    let id = self.0.next.fetch_add(1, Ordering::Relaxed) + 1;
    request["id"] = json!(id);
    let (reply, answer) = mpsc::channel();
    {
      let link = self.0.link.lock().unwrap();
      let Some(link) = link.as_ref() else { return Err("Chrome is not connected to AskLaava.".into()) };
      self.0.waiting.lock().unwrap().insert(id, Waiting { conn: link.conn, reply });
      if link.send.send(request.to_string()).is_err() {
        self.0.waiting.lock().unwrap().remove(&id);
        return Err("Chrome is not connected to AskLaava.".into());
      }
    }
    match answer.recv_timeout(wait) {
      Ok(result) => result,
      Err(mpsc::RecvTimeoutError::Timeout) => {
        self.0.waiting.lock().unwrap().remove(&id);
        Err("Chrome took too long.".into())
      }
      Err(mpsc::RecvTimeoutError::Disconnected) => Err("Chrome disconnected.".into()),
    }
  }

  async fn ask_off_thread(&self, request: Value, wait: Duration) -> Result<Value, String> {
    let bridge = self.clone();
    tauri::async_runtime::spawn_blocking(move || bridge.ask(request, wait)).await.map_err(|e| e.to_string())?
  }
}

/// One search result, as `searchWeb` gives them.
#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct Found {
  title: String,
  url: String,
  #[serde(default)]
  snippet: String,
}

/// The results in an answer to `search`: web addresses only, at most ten.
fn results_of(answer: &Value) -> Vec<Found> {
  let list = answer.get("results").and_then(Value::as_array).cloned().unwrap_or_default();
  list
    .into_iter()
    .filter_map(|r| serde_json::from_value::<Found>(r).ok())
    .filter(|r| r.url.starts_with("https://") || r.url.starts_with("http://"))
    .take(10)
    .collect()
}

/// A page read in Chrome: its HTML as it stood once loaded, and the address it ended up at.
#[derive(Serialize)]
pub struct ChromePage {
  html: String,
  url: String,
}

/// What Settings shows: whether Chrome is connected, whether an extension was ever paired, the code to pair
/// with, and where the extension's folder is (to load it in Chrome).
#[derive(Serialize)]
pub struct ChromeStatus {
  connected: bool,
  paired: bool,
  code: String,
  folder: Option<String>,
}

fn extension_folder(app: &AppHandle) -> Option<PathBuf> {
  app.path().resolve("chrome-extension", tauri::path::BaseDirectory::Resource).ok().filter(|p| p.join("manifest.json").exists())
}

#[tauri::command]
pub fn chrome_status(app: AppHandle, bridge: tauri::State<ChromeBridge>) -> ChromeStatus {
  let code = bridge.code();
  ChromeStatus {
    connected: bridge.connected(),
    paired: bridge.is_paired(),
    code: format!("{}-{}", &code[..3], &code[3..]),
    folder: extension_folder(&app).map(|p| p.display().to_string().trim_start_matches(r"\\?\").to_string()),
  }
}

/// Shows the extension's folder in File Explorer (it can be dragged onto chrome://extensions from there).
#[tauri::command]
pub fn chrome_show_folder(app: AppHandle) -> Result<(), String> {
  let folder = extension_folder(&app).ok_or("The extension's folder is missing from AskLaava's files.")?;
  tauri_plugin_opener::reveal_item_in_dir(&folder).map_err(|e| e.to_string())
}

/// Opens Chrome's own extensions page (chrome://extensions), where the extension is added. A web page cannot link
/// there, and the default browser may not be Chrome, so Chrome itself is started with it.
#[tauri::command]
pub fn chrome_open_extensions() -> Result<(), String> {
  let mut places: Vec<PathBuf> = Vec::new();
  for var in ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"] {
    if let Ok(base) = std::env::var(var) {
      places.push(PathBuf::from(base).join(r"Google\Chrome\Application\chrome.exe"));
    }
  }
  let chrome = places.into_iter().find(|p| p.exists()).ok_or("Chrome is not installed on this PC.")?;
  let mut command = std::process::Command::new(chrome);
  // With several profiles, Chrome started bare shows its profile picker and then forgets the page it was asked for
  // (owner, 2026-11-16): it is told which profile, the one open now or else the one used last, so the page opens in it.
  if let Some(profile) = std::env::var("LOCALAPPDATA").ok().and_then(|base| {
    let state = std::fs::read_to_string(PathBuf::from(base).join(r"Google\Chrome\User Data\Local State")).ok()?;
    chrome_profile(&state)
  }) {
    command.arg(format!("--profile-directory={profile}"));
  }
  command.arg("chrome://extensions/").spawn().map(|_| ()).map_err(|e| format!("Could not open Chrome: {e}"))
}

/// The Chrome profile to open, from Chrome's own "Local State": the first one open right now, else the one used last.
fn chrome_profile(local_state: &str) -> Option<String> {
  let state: Value = serde_json::from_str(local_state).ok()?;
  let profile = state.get("profile")?;
  let open = profile.get("last_active_profiles").and_then(Value::as_array).and_then(|list| list.iter().find_map(Value::as_str));
  let last = profile.get("last_used").and_then(Value::as_str);
  open.or(last).filter(|name| !name.is_empty() && !name.contains(['"', '\\', '/'])).map(str::to_string)
}

/// A search in the user's Chrome: the results on Google's page (Bing's when Google asks for a check).
#[tauri::command]
pub async fn chrome_search(query: String, bridge: tauri::State<'_, ChromeBridge>) -> Result<Vec<Found>, String> {
  let query: String = query.trim().chars().take(400).collect();
  if query.is_empty() {
    return Err("Nothing to search for.".into());
  }
  let answer = bridge.ask_off_thread(json!({ "type": "search", "query": query }), SEARCH_WAIT).await?;
  Ok(results_of(&answer))
}

/// A web page read in the user's Chrome. Only web pages, never this PC's or its network's (as `web_get`).
#[tauri::command]
pub async fn chrome_read(url: String, bridge: tauri::State<'_, ChromeBridge>) -> Result<ChromePage, String> {
  crate::web::may_read(&url)?;
  let answer = bridge.ask_off_thread(json!({ "type": "read", "url": url }), READ_WAIT).await?;
  let landed = answer.get("url").and_then(Value::as_str).unwrap_or(&url).to_string();
  crate::web::may_read(&landed)?;
  let mut html = answer.get("html").and_then(Value::as_str).unwrap_or("").to_string();
  if html.len() > MAX_PAGE_BYTES {
    let mut cut = MAX_PAGE_BYTES;
    while !html.is_char_boundary(cut) {
      cut -= 1;
    }
    html.truncate(cut);
  }
  Ok(ChromePage { html, url: landed })
}

#[cfg(test)]
mod tests {
  use super::*;
  use tungstenite::client::IntoClientRequest;

  const EXTENSION: &str = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
  const OTHER_EXTENSION: &str = "chrome-extension://ponmlkjihgfedcbaponmlkjihgfedcba";

  #[test]
  fn opens_chrome_in_the_profile_open_now_else_the_one_used_last() {
    assert_eq!(chrome_profile(r#"{"profile":{"last_used":"Profile 2","last_active_profiles":["Profile 3","Default"]}}"#).as_deref(), Some("Profile 3"));
    assert_eq!(chrome_profile(r#"{"profile":{"last_used":"Profile 2","last_active_profiles":[]}}"#).as_deref(), Some("Profile 2"));
    assert_eq!(chrome_profile(r#"{"profile":{}}"#), None);
    assert_eq!(chrome_profile(r#"{"profile":{"last_used":"..\\evil"}}"#), None);
    assert_eq!(chrome_profile("not json"), None);
  }

  #[test]
  fn only_a_chrome_extension_may_connect() {
    assert!(allowed_origin(Some(EXTENSION)));
    for refused in [None, Some(""), Some("null"), Some("https://example.com"), Some("http://127.0.0.1:47815"), Some("chrome-extension://"), Some("chrome-extension://abcdefghijklmnopabcdefghijklmnoz"), Some("chrome-extension://abcdefghijklmnop"), Some("moz-extension://abcdefghijklmnopabcdefghijklmnop"), Some("chrome-extension://abcdefghijklmnopabcdefghijklmnop/x")] {
      assert!(!allowed_origin(refused), "{refused:?}");
    }
  }

  #[test]
  fn codes_are_six_clear_letters_and_are_read_however_they_are_typed() {
    let code = new_code();
    assert_eq!(code.len(), 6);
    assert!(code.bytes().all(|b| CODE_LETTERS.contains(&b)));
    assert_eq!(normalise_code(" k7m-4qx "), "K7M4QX");
    assert_ne!(new_token(), new_token());
    assert_eq!(new_token().len(), 64);
  }

  #[test]
  fn pairing_takes_the_right_code_once_and_the_token_works_only_for_that_extension() {
    let file = std::env::temp_dir().join(format!("asklaava-chrome-pairing-{}.json", new_token()));
    let mut pairing = Pairing::load(Some(file.clone()));
    assert!(!pairing.is_paired());
    let code = pairing.code().to_string();
    assert!(pairing.pair(EXTENSION, "WRONG1").is_none());
    assert!(pairing.pair("https://example.com", &code).is_none(), "a web page cannot pair");
    let typed = format!("{}-{}", &code[..3], code[3..].to_lowercase());
    let token = pairing.pair(EXTENSION, &typed).expect("the shown code pairs");
    assert!(pairing.knows(EXTENSION, &token));
    assert!(!pairing.knows(OTHER_EXTENSION, &token), "the token is that extension's alone");
    assert!(!pairing.knows(EXTENSION, "0".repeat(64).as_str()));
    assert_ne!(pairing.code(), code, "a new code after pairing");
    assert!(pairing.pair(OTHER_EXTENSION, &code).is_none(), "a used code does not pair again");

    // Kept for the next start of AskLaava (with a new code).
    let again = Pairing::load(Some(file.clone()));
    assert!(again.knows(EXTENSION, &token));
    let _ = std::fs::remove_file(file);
  }

  fn dial(port: u16, origin: &str) -> Result<WebSocket<TcpStream>, String> {
    let mut request = format!("ws://127.0.0.1:{port}/").into_client_request().unwrap();
    request.headers_mut().insert("Origin", origin.parse().unwrap());
    let stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
    stream.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
    tungstenite::client(request, stream).map(|(ws, _)| ws).map_err(|e| e.to_string())
  }

  fn say(ws: &mut WebSocket<TcpStream>, message: Value) -> Value {
    ws.send(Message::text(message.to_string())).unwrap();
    let Message::Text(text) = ws.read().unwrap() else { panic!("not text") };
    serde_json::from_str(text.as_str()).unwrap()
  }

  #[test]
  fn the_extension_pairs_reconnects_and_answers_requests_and_nothing_else_gets_in() {
    let bridge = ChromeBridge::new(None);
    let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let port = listener.local_addr().unwrap().port();
    bridge.serve(listener);

    assert!(bridge.ask(json!({ "type": "search", "query": "x" }), Duration::from_secs(1)).unwrap_err().contains("not connected"));
    assert!(dial(port, "https://example.com").is_err(), "a web page is refused at the handshake");
    assert!(dial(port, "null").is_err());

    let mut stranger = dial(port, EXTENSION).unwrap();
    assert_eq!(say(&mut stranger, json!({ "type": "hello", "token": "guess" }))["reason"], "unpaired");
    let mut guesser = dial(port, EXTENSION).unwrap();
    assert_eq!(say(&mut guesser, json!({ "type": "pair", "code": "AAAAAA" }))["reason"], "wrong code");
    assert!(!bridge.connected());

    let mut chrome = dial(port, EXTENSION).unwrap();
    let paired = say(&mut chrome, json!({ "type": "pair", "code": bridge.code() }));
    assert_eq!(paired["type"], "paired");
    let token = paired["token"].as_str().unwrap().to_string();
    std::thread::sleep(Duration::from_millis(100));
    assert!(bridge.connected());

    // Another extension with the stolen token is refused.
    let mut other = dial(port, OTHER_EXTENSION).unwrap();
    assert_eq!(say(&mut other, json!({ "type": "hello", "token": token }))["reason"], "unpaired");

    // A request goes to Chrome, and its reply comes back to whoever asked.
    let fake = std::thread::spawn(move || {
      let Message::Text(text) = chrome.read().unwrap() else { panic!() };
      let request: Value = serde_json::from_str(text.as_str()).unwrap();
      assert_eq!(request["type"], "search");
      assert_eq!(request["query"], "global warming");
      let results = json!([{ "title": "Evidence", "url": "https://climate.nasa.gov/evidence/", "snippet": "How we know." }, { "title": "Bad", "url": "javascript:alert(1)" }]);
      chrome.send(Message::text(json!({ "id": request["id"], "ok": true, "results": results }).to_string())).unwrap();
      let Message::Text(text) = chrome.read().unwrap() else { panic!() };
      let request: Value = serde_json::from_str(text.as_str()).unwrap();
      chrome.send(Message::text(json!({ "id": request["id"], "ok": false, "error": "HTTP 404 from example.com" }).to_string())).unwrap();
      chrome
    });
    let answer = bridge.ask(json!({ "type": "search", "query": "global warming" }), Duration::from_secs(5)).unwrap();
    assert_eq!(results_of(&answer), vec![Found { title: "Evidence".into(), url: "https://climate.nasa.gov/evidence/".into(), snippet: "How we know.".into() }]);
    assert_eq!(bridge.ask(json!({ "type": "read", "url": "https://example.com/" }), Duration::from_secs(5)).unwrap_err(), "HTTP 404 from example.com");
    let chrome = fake.join().unwrap();

    // Gone: requests fail at once instead of waiting.
    drop(chrome);
    std::thread::sleep(Duration::from_millis(200));
    assert!(!bridge.connected());
    assert!(bridge.ask(json!({ "type": "search", "query": "x" }), Duration::from_secs(5)).unwrap_err().contains("not connected"));

    // Back again with its token, no code needed.
    let mut back = dial(port, EXTENSION).unwrap();
    assert_eq!(say(&mut back, json!({ "type": "hello", "token": token }))["type"], "welcome");
    std::thread::sleep(Duration::from_millis(100));
    assert!(bridge.connected());
  }

  /// With a real Chrome (tests/live/chrome-extension.live.mjs starts one with the extension and pairs it):
  /// listens on the real port, prints the code, and searches and reads once the extension is connected.
  /// `cargo test --lib live_chrome -- --ignored --nocapture`
  #[test]
  #[ignore]
  fn live_chrome() {
    let bridge = ChromeBridge::new(None);
    bridge.listen();
    println!("CODE {}", bridge.code());
    let started = Instant::now();
    while !bridge.connected() {
      assert!(started.elapsed() < Duration::from_secs(120), "the extension did not connect");
      std::thread::sleep(Duration::from_millis(200));
    }
    println!("CONNECTED");
    let answer = bridge.ask(json!({ "type": "search", "query": "global warming evidence" }), SEARCH_WAIT).unwrap();
    let found = results_of(&answer);
    println!("SEARCH on {} ({}): {} results: {:#?}", answer["engine"], answer["note"], found.len(), found.iter().take(3).collect::<Vec<_>>());
    assert!(!found.is_empty());
    let page = bridge.ask(json!({ "type": "read", "url": "https://en.wikipedia.org/wiki/Global_warming" }), READ_WAIT).unwrap();
    let html = page["html"].as_str().unwrap_or("");
    println!("READ {} chars from {}", html.len(), page["url"]);
    assert!(html.len() > 10_000 && !html.contains("<script>"));
    let three: Vec<_> = ["https://example.com/", "https://www.iana.org/help/example-domains", "https://www.w3.org/", "https://www.rfc-editor.org/"]
      .into_iter()
      .map(|url| {
        let bridge = bridge.clone();
        std::thread::spawn(move || bridge.ask(json!({ "type": "read", "url": url }), READ_WAIT).map(|p| p["url"].clone()))
      })
      .collect();
    for read in three {
      println!("READ AT ONCE {:?}", read.join().unwrap());
    }
    let refused = bridge.ask(json!({ "type": "read", "url": "http://127.0.0.1:47815/" }), READ_WAIT);
    println!("LOCAL {refused:?}");
    assert!(refused.is_err());
    println!("DONE");
  }
}
