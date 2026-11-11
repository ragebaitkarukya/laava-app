//! What agents may do on the computer itself: start installed apps, and work
//! with files and folders.
//!
//! Agents act without asking first, so the limits live here, in the shell,
//! where no model output can talk its way past them:
//!
//! - Files and folders are reachable only inside the user's own folder (and
//!   their Desktop, Documents, Downloads, Pictures, Music and Videos if those
//!   were moved elsewhere). App data and dot-folders are off limits: that is
//!   where browser profiles, saved logins and keys are kept.
//! - Deleting moves to the Recycle Bin. Nothing here erases anything.
//! - Opening a file hands it to its default app, except programs and scripts:
//!   an agent can write any file, so opening those would let it run anything.
//! - Apps are started only by picking one from the Start menu's own list.

use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

/// A folder listing or search returns at most this many entries.
const MAX_ENTRIES: usize = 200;
/// A text file is read up to this many bytes: enough for notes and source files, small enough to hand to a model.
const MAX_READ_BYTES: usize = 60_000;
const MAX_FIND_RESULTS: usize = 25;
const MAX_FIND_DEPTH: usize = 7;
const FIND_TIME_LIMIT: Duration = Duration::from_secs(4);
/// File types that run when opened. Agents may create them but never open them.
const RUNNABLE: &[&str] = &[
  "exe", "com", "scr", "msi", "msix", "appx", "bat", "cmd", "ps1", "psm1", "vbs", "vbe", "js", "jse", "wsf", "wsh", "hta", "reg", "lnk", "url", "cpl", "jar", "py", "pyw", "pif", "application", "gadget", "msc", "inf", "scf",
];

// ---------------------------------------------------------------------------
// Where agents may go
// ---------------------------------------------------------------------------

fn known_folder(name: &str) -> Option<PathBuf> {
  match name.to_ascii_lowercase().as_str() {
    "home" | "~" => dirs::home_dir(),
    "desktop" => dirs::desktop_dir(),
    "documents" => dirs::document_dir(),
    "downloads" => dirs::download_dir(),
    "pictures" => dirs::picture_dir(),
    "music" => dirs::audio_dir(),
    "videos" => dirs::video_dir(),
    _ => None,
  }
}

/// The user's folder first, then any known folder that was moved outside it.
fn allowed_roots() -> Vec<PathBuf> {
  let mut roots: Vec<PathBuf> = Vec::new();
  for name in ["home", "desktop", "documents", "downloads", "pictures", "music", "videos"] {
    if let Some(dir) = known_folder(name) {
      if !roots.iter().any(|root| within(&dir, root).is_some()) {
        roots.push(dir);
      }
    }
  }
  roots
}

/// `path` relative to `base` if it is inside it. Windows paths compare without regard to case.
fn within(path: &Path, base: &Path) -> Option<PathBuf> {
  let mut rest = path.components();
  for expected in base.components() {
    let got = rest.next()?;
    if !got.as_os_str().eq_ignore_ascii_case(expected.as_os_str()) {
      return None;
    }
  }
  Some(rest.as_path().to_path_buf())
}

/// Removes `.` and `..` without touching the disk. `..` above the drive root is an error.
fn normalise(path: &Path) -> Result<PathBuf, String> {
  let mut out = PathBuf::new();
  for part in path.components() {
    match part {
      Component::CurDir => {}
      Component::ParentDir => {
        if !out.pop() {
          return Err("That path points above the top of the drive.".into());
        }
      }
      other => out.push(other.as_os_str()),
    }
  }
  Ok(out)
}

/// App data and dot-folders: browser profiles, saved logins, keys, tool settings.
fn is_private(relative_to_root: &Path) -> bool {
  match relative_to_root.components().next() {
    Some(Component::Normal(first)) => {
      let first = first.to_string_lossy().to_ascii_lowercase();
      first == "appdata" || first.starts_with('.') || first.starts_with("ntuser")
    }
    _ => false,
  }
}

/// Checks a path that is already absolute and free of `..` against the roots.
fn check_allowed(path: &Path, roots: &[PathBuf]) -> Result<(), String> {
  let relative = roots.iter().find_map(|root| within(path, root)).ok_or_else(|| {
    format!("{} is outside your own folders. AskLaava only works with files inside your user folder (Desktop, Documents, Downloads and so on).", path.display())
  })?;
  if is_private(&relative) {
    return Err(format!("{} is in a private settings folder (app data, saved logins, keys). AskLaava does not go in there.", path.display()));
  }
  Ok(())
}

/// Turns what a model wrote ("Desktop/notes.txt", "~/Music", "C:\\Users\\me\\x") into a real path
/// agents are allowed to use, or says why not. A path that does not start with a drive or a
/// known folder name is taken to be inside the user's folder.
fn resolve_in(input: &str, home: &Path, roots: &[PathBuf], known: &dyn Fn(&str) -> Option<PathBuf>) -> Result<PathBuf, String> {
  let cleaned = input.trim().trim_matches('"').replace('/', "\\");
  if cleaned.is_empty() {
    return Err("The path is empty.".into());
  }
  let raw = Path::new(&cleaned);
  let joined = if raw.is_absolute() {
    raw.to_path_buf()
  } else {
    let mut parts = raw.components();
    match parts.next() {
      Some(Component::Normal(first)) => match known(&first.to_string_lossy()) {
        Some(base) => base.join(parts.as_path()),
        None => home.join(raw),
      },
      _ => home.join(raw),
    }
  };
  let path = normalise(&joined)?;
  check_allowed(&path, roots)?;

  // A link or junction inside an allowed folder must not lead out of it: check where the
  // deepest part that exists really is.
  let mut existing = path.as_path();
  while !existing.exists() {
    match existing.parent() {
      Some(parent) => existing = parent,
      None => break,
    }
  }
  if roots.iter().any(|root| within(existing, root).is_some()) {
    if let Ok(real) = existing.canonicalize() {
      let real_roots: Vec<PathBuf> = roots.iter().filter_map(|root| root.canonicalize().ok()).collect();
      check_allowed(&real, &real_roots)?;
    }
  }
  Ok(path)
}

fn resolve(input: &str) -> Result<PathBuf, String> {
  let home = dirs::home_dir().ok_or("Could not find your user folder.")?;
  resolve_in(input, &home, &allowed_roots(), &known_folder)
}

/// The known folders themselves (and the user's folder) are never moved, renamed or deleted.
fn refuse_root(path: &Path, verb: &str) -> Result<(), String> {
  let is_root = ["home", "desktop", "documents", "downloads", "pictures", "music", "videos"]
    .iter()
    .filter_map(|name| known_folder(name))
    .any(|dir| within(path, &dir).is_some_and(|rest| rest.as_os_str().is_empty()));
  if is_root {
    return Err(format!("AskLaava will not {verb} {} itself.", path.display()));
  }
  Ok(())
}

fn io_error(what: &str, path: &Path, err: std::io::Error) -> String {
  use std::io::ErrorKind::*;
  let why = match err.kind() {
    NotFound => "it does not exist".to_string(),
    PermissionDenied => "Windows denied access (it may be open in another app)".to_string(),
    AlreadyExists => "something with that name is already there".to_string(),
    _ => err.to_string(),
  };
  format!("Could not {what} {}: {why}.", path.display())
}

// ---------------------------------------------------------------------------
// Files and folders
// ---------------------------------------------------------------------------

#[derive(Serialize)]
pub struct Entry {
  name: String,
  path: String,
  /// "folder" or "file"
  kind: &'static str,
  /// Bytes; 0 for folders.
  size: u64,
  /// Seconds since 1970, when known.
  modified: Option<u64>,
}

fn entry_for(path: &Path) -> Option<Entry> {
  let meta = fs::metadata(path).ok()?;
  Some(Entry {
    name: path.file_name()?.to_string_lossy().into_owned(),
    path: path.display().to_string(),
    kind: if meta.is_dir() { "folder" } else { "file" },
    size: if meta.is_dir() { 0 } else { meta.len() },
    modified: meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_secs()),
  })
}

#[derive(Serialize)]
pub struct Listing {
  path: String,
  entries: Vec<Entry>,
  /// How many entries the folder really has (the list is cut at 200).
  total: usize,
}

#[tauri::command(async)]
pub fn fs_list(path: String) -> Result<Listing, String> {
  let dir = resolve(&path)?;
  let roots = allowed_roots();
  let mut entries: Vec<Entry> = fs::read_dir(&dir)
    .map_err(|e| io_error("open the folder", &dir, e))?
    .filter_map(|item| item.ok())
    .map(|item| item.path())
    .filter(|p| check_allowed(p, &roots).is_ok())
    .filter_map(|p| entry_for(&p))
    .collect();
  entries.sort_by(|a, b| (a.kind == "file").cmp(&(b.kind == "file")).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
  let total = entries.len();
  entries.truncate(MAX_ENTRIES);
  Ok(Listing { path: dir.display().to_string(), entries, total })
}

#[derive(Serialize)]
pub struct FoundFiles {
  matches: Vec<Entry>,
  /// False when the search stopped early (time or result limit), so there may be more.
  complete: bool,
}

/// Files and folders whose name contains `name`, anywhere under `within` (the user's folder by default).
#[tauri::command(async)]
pub fn fs_find(name: String, within: Option<String>) -> Result<FoundFiles, String> {
  let needle = name.trim().to_lowercase();
  if needle.is_empty() {
    return Err("Say what name to look for.".into());
  }
  let start = resolve(within.as_deref().unwrap_or("home"))?;
  let roots = allowed_roots();
  let deadline = Instant::now() + FIND_TIME_LIMIT;
  let mut matches = Vec::new();
  let mut queue = vec![(start, 0usize)];
  // Breadth first, so a match near the top is found before the time runs out.
  let mut next = 0;
  while next < queue.len() {
    let (dir, depth) = queue[next].clone();
    next += 1;
    let Ok(items) = fs::read_dir(&dir) else { continue };
    for item in items.filter_map(|i| i.ok()) {
      if Instant::now() > deadline || matches.len() >= MAX_FIND_RESULTS {
        return Ok(FoundFiles { matches, complete: false });
      }
      let path = item.path();
      let file_name = item.file_name().to_string_lossy().to_lowercase();
      if check_allowed(&path, &roots).is_err() || file_name == "node_modules" || file_name == "target" {
        continue;
      }
      if file_name.contains(&needle) {
        matches.extend(entry_for(&path));
      }
      // Real folders only: a link is not followed.
      if depth < MAX_FIND_DEPTH && item.file_type().is_ok_and(|t| t.is_dir()) {
        queue.push((path, depth + 1));
      }
    }
  }
  Ok(FoundFiles { matches, complete: true })
}

#[derive(Serialize)]
pub struct TextFile {
  path: String,
  text: String,
  /// True when the file is longer than what was read.
  truncated: bool,
}

#[tauri::command(async)]
pub fn fs_read_text(path: String) -> Result<TextFile, String> {
  let file = resolve(&path)?;
  let bytes = fs::read(&file).map_err(|e| io_error("read", &file, e))?;
  let truncated = bytes.len() > MAX_READ_BYTES;
  let text = String::from_utf8_lossy(&bytes[..bytes.len().min(MAX_READ_BYTES)]).into_owned();
  if text.chars().filter(|c| *c == '\u{FFFD}' || *c == '\0').count() > text.chars().count() / 20 {
    return Err(format!("{} is not a text file, so it cannot be read as text.", file.display()));
  }
  Ok(TextFile { path: file.display().to_string(), text, truncated })
}

#[derive(Serialize)]
pub struct Written {
  path: String,
  bytes: usize,
  /// True when a file was already there and was replaced.
  replaced: bool,
}

#[tauri::command(async)]
pub fn fs_write_text(path: String, content: String, overwrite: bool) -> Result<Written, String> {
  let file = resolve(&path)?;
  let existed = file.exists();
  if existed && file.is_dir() {
    return Err(format!("{} is a folder, not a file.", file.display()));
  }
  if existed && !overwrite {
    return Err(format!("{} already exists. Pass overwrite to replace it, or choose another name.", file.display()));
  }
  if let Some(parent) = file.parent() {
    fs::create_dir_all(parent).map_err(|e| io_error("create the folder", parent, e))?;
  }
  fs::write(&file, content.as_bytes()).map_err(|e| io_error("write", &file, e))?;
  Ok(Written { path: file.display().to_string(), bytes: content.len(), replaced: existed })
}

#[derive(Serialize)]
pub struct MadeFolder {
  path: String,
  /// True when the folder was already there.
  existed: bool,
}

#[tauri::command(async)]
pub fn fs_make_dir(path: String) -> Result<MadeFolder, String> {
  let dir = resolve(&path)?;
  let existed = dir.is_dir();
  fs::create_dir_all(&dir).map_err(|e| io_error("create the folder", &dir, e))?;
  Ok(MadeFolder { path: dir.display().to_string(), existed })
}

#[derive(Serialize)]
pub struct Moved {
  from: String,
  to: String,
}

/// Where `from` lands for a move or copy to `to`: inside `to` when that is an existing folder, otherwise `to` itself.
fn destination(from: &Path, to: &Path) -> Result<PathBuf, String> {
  let target = if to.is_dir() { to.join(from.file_name().ok_or("That has no name to keep.")?) } else { to.to_path_buf() };
  if target.exists() {
    return Err(format!("{} already exists; nothing was replaced.", target.display()));
  }
  if let Some(parent) = target.parent() {
    fs::create_dir_all(parent).map_err(|e| io_error("create the folder", parent, e))?;
  }
  Ok(target)
}

/// Moves or renames a file or folder. Nothing is ever replaced.
#[tauri::command(async)]
pub fn fs_move(from: String, to: String) -> Result<Moved, String> {
  let source = resolve(&from)?;
  refuse_root(&source, "move")?;
  if !source.exists() {
    return Err(format!("{} does not exist.", source.display()));
  }
  let target = destination(&source, &resolve(&to)?)?;
  fs::rename(&source, &target).map_err(|e| io_error("move", &source, e))?;
  Ok(Moved { from: source.display().to_string(), to: target.display().to_string() })
}

fn copy_tree(from: &Path, to: &Path, copied: &mut usize) -> std::io::Result<()> {
  if from.is_dir() {
    fs::create_dir_all(to)?;
    for item in fs::read_dir(from)? {
      let item = item?;
      copy_tree(&item.path(), &to.join(item.file_name()), copied)?;
    }
  } else {
    fs::copy(from, to)?;
    *copied += 1;
  }
  Ok(())
}

/// Copies a file, or a folder with everything in it. Nothing is ever replaced.
#[tauri::command(async)]
pub fn fs_copy(from: String, to: String) -> Result<Moved, String> {
  let source = resolve(&from)?;
  if !source.exists() {
    return Err(format!("{} does not exist.", source.display()));
  }
  let target = destination(&source, &resolve(&to)?)?;
  if within(&target, &source).is_some() {
    return Err("A folder cannot be copied into itself.".into());
  }
  let mut copied = 0;
  copy_tree(&source, &target, &mut copied).map_err(|e| io_error("copy", &source, e))?;
  Ok(Moved { from: source.display().to_string(), to: target.display().to_string() })
}

/// Moves a file or folder to the Recycle Bin, where the user can restore it.
#[tauri::command(async)]
pub fn fs_trash(path: String) -> Result<String, String> {
  let target = resolve(&path)?;
  refuse_root(&target, "delete")?;
  if !target.exists() {
    return Err(format!("{} does not exist.", target.display()));
  }
  trash::delete(&target).map_err(|e| format!("Could not move {} to the Recycle Bin: {e}.", target.display()))?;
  Ok(target.display().to_string())
}

/// Opens a folder in File Explorer, or a file in its default app. Programs and scripts are refused.
#[tauri::command(async)]
pub fn path_open(path: String) -> Result<String, String> {
  let target = resolve(&path)?;
  if !target.exists() {
    return Err(format!("{} does not exist.", target.display()));
  }
  let extension = target.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
  if target.is_file() && RUNNABLE.contains(&extension.as_str()) {
    return Err(format!("{} is a program or script. AskLaava does not run files it finds in folders; ask for an installed app by name instead.", target.display()));
  }
  tauri_plugin_opener::open_path(&target, None::<&str>).map_err(|e| format!("Could not open {}: {e}.", target.display()))?;
  Ok(target.display().to_string())
}

// ---------------------------------------------------------------------------
// Apps
// ---------------------------------------------------------------------------

/// An app as the Start menu lists it. `id` is what Windows starts it by.
#[derive(Clone, Serialize, Deserialize)]
pub struct InstalledApp {
  #[serde(alias = "Name")]
  name: String,
  #[serde(alias = "AppID")]
  id: String,
}

/// The Start menu's app list, kept from the last time it was read (reading it takes about 0.6 s).
#[derive(Default)]
pub struct InstalledApps(Mutex<Vec<InstalledApp>>);

#[cfg(windows)]
fn read_start_apps() -> Result<Vec<InstalledApp>, String> {
  use std::os::windows::process::CommandExt;
  const CREATE_NO_WINDOW: u32 = 0x0800_0000;
  let output = std::process::Command::new("powershell.exe")
    .args([
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "[Console]::OutputEncoding=[Text.Encoding]::UTF8; ConvertTo-Json -Compress -InputObject @(Get-StartApps | Select-Object Name,AppID)",
    ])
    .creation_flags(CREATE_NO_WINDOW)
    .output()
    .map_err(|e| format!("Could not ask Windows for the list of apps: {e}."))?;
  let json = String::from_utf8_lossy(&output.stdout);
  serde_json::from_str(json.trim().trim_start_matches('\u{FEFF}')).map_err(|e| format!("Could not read the list of apps: {e}."))
}

#[cfg(not(windows))]
fn read_start_apps() -> Result<Vec<InstalledApp>, String> {
  Err("Starting apps is only built for Windows so far.".into())
}

/// The installed apps. `refresh` reads the Start menu again (an app may have been installed since).
#[tauri::command(async)]
pub fn apps_list(refresh: bool, state: tauri::State<InstalledApps>) -> Result<Vec<InstalledApp>, String> {
  let mut cached = state.0.lock().unwrap();
  if refresh || cached.is_empty() {
    *cached = read_start_apps()?;
  }
  Ok(cached.clone())
}

#[derive(Serialize)]
pub struct StartedApp {
  name: String,
  /// The title of its window, seen on screen after the start.
  window: String,
  /// True when it was already running and only came forward.
  already_open: bool,
}

/// Starts an app by its id and waits until its window is really there (and, for a new window,
/// still there a moment later). The id must be one `apps_list` returned: nothing else can be
/// started this way. An app whose window never shows, or closes again at once, is an error.
#[tauri::command(async)]
pub fn app_launch(id: String, state: tauri::State<InstalledApps>) -> Result<StartedApp, String> {
  let app = state.0.lock().unwrap().iter().find(|app| app.id == id).cloned().ok_or("That is not an app from the installed list.")?;
  let before = crate::desktop::open_windows();
  std::process::Command::new("explorer.exe")
    .arg(format!("shell:AppsFolder\\{}", app.id))
    .spawn()
    .map_err(|e| format!("Could not start {}: {e}.", app.name))?;
  let seen = crate::desktop::await_window(&app.name, &before)?;
  Ok(StartedApp { name: app.name, window: seen.window, already_open: seen.already_open })
}

#[cfg(test)]
mod tests {
  use super::*;

  fn resolve_test(input: &str) -> Result<PathBuf, String> {
    let home = PathBuf::from(r"C:\Users\me");
    let known = |name: &str| match name.to_ascii_lowercase().as_str() {
      "home" | "~" => Some(PathBuf::from(r"C:\Users\me")),
      "desktop" => Some(PathBuf::from(r"C:\Users\me\Desktop")),
      "documents" => Some(PathBuf::from(r"D:\Docs")),
      _ => None,
    };
    resolve_in(input, &home, &[home.clone(), PathBuf::from(r"D:\Docs")], &known)
  }

  #[test]
  fn known_folders_and_plain_names_land_in_the_users_folder() {
    assert_eq!(resolve_test("Desktop/notes.txt").unwrap(), PathBuf::from(r"C:\Users\me\Desktop\notes.txt"));
    assert_eq!(resolve_test("desktop").unwrap(), PathBuf::from(r"C:\Users\me\Desktop"));
    assert_eq!(resolve_test("~/Projects/site").unwrap(), PathBuf::from(r"C:\Users\me\Projects\site"));
    assert_eq!(resolve_test("Projects").unwrap(), PathBuf::from(r"C:\Users\me\Projects"));
    assert_eq!(resolve_test(r#""C:\Users\me\Music\a.mp3""#).unwrap(), PathBuf::from(r"C:\Users\me\Music\a.mp3"));
    assert_eq!(resolve_test(r"c:\users\ME\Desktop\x").unwrap(), PathBuf::from(r"c:\users\ME\Desktop\x"));
  }

  #[test]
  fn a_known_folder_moved_to_another_drive_is_still_reachable() {
    assert_eq!(resolve_test("Documents/cv.docx").unwrap(), PathBuf::from(r"D:\Docs\cv.docx"));
    assert!(resolve_test(r"D:\Games\save.dat").is_err());
  }

  #[test]
  fn nothing_outside_the_users_folder() {
    for path in [r"C:\Windows\System32\drivers\etc\hosts", r"C:\Users\someone-else\Desktop", r"C:\Users\me\..\Public", "Desktop/../../../Windows", r"\\server\share\x", "C:autoexec.bat", r"C:\"] {
      assert!(resolve_test(path).is_err(), "{path} should be refused");
    }
  }

  #[test]
  fn nothing_in_app_data_or_dot_folders() {
    for path in [r"C:\Users\me\AppData\Local\Google\Chrome\User Data", "appdata/Roaming", "~/.ssh/id_rsa", ".aws/credentials", "Home/.gitconfig", r"C:\Users\me\NTUSER.DAT", "Desktop/../.ssh"] {
      let err = resolve_test(path).unwrap_err();
      assert!(err.contains("private settings folder"), "{path}: {err}");
    }
    // A dot-file deeper down is an ordinary project file.
    assert!(resolve_test("Projects/site/.gitignore").is_ok());
  }

  #[test]
  fn an_empty_path_is_refused() {
    assert!(resolve_test("  ").is_err());
  }
}
