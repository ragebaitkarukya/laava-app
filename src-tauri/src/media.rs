//! What is playing on the computer, the play/pause/next/previous that the
//! media keys do, and starting a song in Spotify by name.
//!
//! "What is playing" comes from Windows' own record of media sessions (the one
//! behind the media keys and the volume flyout), so it covers Spotify, a video
//! in the browser and any other player alike, and it is how AskLaava checks
//! that music really started before saying so.
//!
//! Playing a song by name needs no account of AskLaava's own: the Spotify app
//! is sent to its search for the name, and the top result's own Play button is
//! pressed through Windows' accessibility interface (no pointer, no keys). It
//! plays as whoever is signed in to Spotify on this computer.

use serde::Serialize;

#[derive(Clone, Debug, Serialize)]
pub struct MediaSession {
  /// The app, as Windows identifies it ("Chrome", "SpotifyAB.SpotifyMusic_...!Spotify").
  pub app: String,
  /// "playing", "paused", "stopped" or "other".
  pub status: String,
  pub title: String,
  pub artist: String,
}

/// Whether a search result called `name` is about what was asked for: they share a word of three
/// letters or more ("Apocalypse" for "apocalypse cigarettes after sex"), ignoring case and
/// punctuation. Words like "the" do not count.
pub fn is_about(name: &str, query: &str) -> bool {
  const FILLER: &[&str] = &["the", "and", "for", "with", "from", "feat", "play", "song", "music", "album", "playlist", "artist"];
  let words = |text: &str| -> Vec<String> { crate::desktop::simplify(text).split(' ').filter(|w| w.chars().count() >= 3 && !FILLER.contains(w)).map(str::to_string).collect() };
  let wanted = words(query);
  words(name).iter().any(|word| wanted.contains(word))
}

#[cfg(windows)]
mod win {
  use super::{MediaSession, is_about};
  use crate::desktop::{open_windows, spotify_search_uri};
  use std::time::{Duration, Instant};
  use windows::Media::Control::{GlobalSystemMediaTransportControlsSession as Session, GlobalSystemMediaTransportControlsSessionManager as Manager, GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status};
  use windows::Win32::Foundation::HWND;
  use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx};
  use windows::Win32::System::Variant::VARIANT;
  use windows::Win32::UI::Accessibility::{
    CUIAutomation, IUIAutomation, IUIAutomationElement, IUIAutomationInvokePattern, TreeScope_Descendants, UIA_ButtonControlTypeId, UIA_ControlTypePropertyId, UIA_InvokePatternId, UIA_ValueValuePropertyId,
  };
  use windows::Win32::UI::Shell::ShellExecuteW;
  use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
  use windows::core::{BSTR, HSTRING, w};

  const POLL: Duration = Duration::from_millis(250);
  /// How long Spotify has to show the results for a search.
  const RESULTS_WITHIN: Duration = Duration::from_secs(12);
  /// How long after Play was pressed Windows has to report the song as playing.
  const PLAYING_WITHIN: Duration = Duration::from_secs(8);

  fn err(what: &str, e: windows::core::Error) -> String {
    format!("{what}: {}", e.message())
  }

  fn manager() -> Result<Manager, String> {
    Manager::RequestAsync().and_then(|op| op.join()).map_err(|e| err("Could not ask Windows what is playing", e))
  }

  fn describe(session: &Session) -> Option<MediaSession> {
    let app = session.SourceAppUserModelId().ok()?.to_string();
    let status = match session.GetPlaybackInfo().and_then(|info| info.PlaybackStatus()).ok()? {
      Status::Playing => "playing",
      Status::Paused => "paused",
      Status::Stopped | Status::Closed => "stopped",
      _ => "other",
    };
    let props = session.TryGetMediaPropertiesAsync().and_then(|op| op.join()).ok();
    let title = props.as_ref().and_then(|p| p.Title().ok()).map(|s| s.to_string()).unwrap_or_default();
    let artist = props.as_ref().and_then(|p| p.Artist().ok()).map(|s| s.to_string()).unwrap_or_default();
    Some(MediaSession { app, status: status.into(), title, artist })
  }

  fn sessions() -> Result<Vec<Session>, String> {
    let list = manager()?.GetSessions().map_err(|e| err("Could not read what is playing", e))?;
    Ok(list.into_iter().collect())
  }

  pub fn now() -> Result<Vec<MediaSession>, String> {
    Ok(sessions()?.iter().filter_map(describe).collect())
  }

  /// The session to act on: the named app's, else the one that is playing, else the one Windows treats as current.
  fn pick(app: Option<&str>) -> Result<Session, String> {
    let all = sessions()?;
    if let Some(wanted) = app.map(|a| a.to_lowercase()).filter(|a| !a.is_empty()) {
      return all
        .into_iter()
        .find(|s| s.SourceAppUserModelId().map(|id| id.to_string().to_lowercase().contains(&wanted)).unwrap_or(false))
        .ok_or_else(|| format!("{wanted} has nothing playing or paused right now."));
    }
    if let Some(playing) = all.iter().find(|s| describe(s).is_some_and(|d| d.status == "playing")) {
      return Ok(playing.clone());
    }
    manager()?.GetCurrentSession().map_err(|_| "Nothing is playing or paused on this computer right now.".to_string())
  }

  pub fn control(action: &str, app: Option<&str>) -> Result<MediaSession, String> {
    let session = pick(app)?;
    let before = describe(&session);
    let accepted = match action {
      "play" => session.TryPlayAsync(),
      "pause" => session.TryPauseAsync(),
      "next" => session.TrySkipNextAsync(),
      "previous" => session.TrySkipPreviousAsync(),
      other => return Err(format!("\"{other}\" is not something the media controls do. Use play, pause, next or previous.")),
    }
    .and_then(|op| op.join())
    .map_err(|e| err("The player did not take the command", e))?;
    if !accepted {
      return Err(format!("The player refused to {action}."));
    }
    // Look until the player shows the change, so what is reported is what happened.
    let asked = Instant::now();
    loop {
      std::thread::sleep(POLL);
      let after = describe(&session).ok_or("The player went away.")?;
      let changed = match action {
        "play" => after.status == "playing",
        "pause" => after.status != "playing",
        _ => before.as_ref().is_none_or(|b| b.title != after.title),
      };
      if changed {
        return Ok(after);
      }
      if asked.elapsed() > Duration::from_secs(4) {
        return Err(match action {
          "play" => "The player took the command but nothing started playing.".into(),
          "pause" => "The player took the command but is still playing.".into(),
          _ => format!("The player took the command but is still on \"{}\".", after.title),
        });
      }
    }
  }

  fn spotify_session() -> Option<MediaSession> {
    now().ok()?.into_iter().find(|s| s.app.to_lowercase().contains("spotify"))
  }

  fn spotify_window() -> Option<isize> {
    open_windows().into_iter().find(|w| w.app == "spotify").map(|w| w.hwnd)
  }

  /// The Play button of the first result for `query` on Spotify's search page, once the page shows
  /// that search (its search box holds the query then) and has a result about it.
  fn find_play(automation: &IUIAutomation, window: isize, query: &str) -> Option<IUIAutomationElement> {
    unsafe {
      let root = automation.ElementFromHandle(HWND(window as *mut _)).ok()?;
      let everything = automation.CreateTrueCondition().ok()?;
      let all = root.FindAll(TreeScope_Descendants, &everything).ok()?;
      let wanted = query.trim().to_lowercase();
      let mut showing_query = false;
      for i in 0..all.Length().ok()? {
        let element = all.GetElement(i).ok()?;
        if let Ok(value) = element.GetCurrentPropertyValue(UIA_ValueValuePropertyId) {
          if BSTR::try_from(&value).is_ok_and(|text| text.to_string().trim().to_lowercase() == wanted) {
            showing_query = true;
            break;
          }
        }
      }
      if !showing_query {
        return None;
      }
      // A Play button counts only if it belongs to a result that is about what was asked for:
      // "Play Apocalypse", or a plain "Play" inside the row named "Apocalypse". While the app is
      // starting, or the last search's results are still up, the page is full of other Play buttons
      // (the home page's cards, the transport bar); pressing one of those plays the wrong thing.
      let buttons = root.FindAll(TreeScope_Descendants, &automation.CreatePropertyCondition(UIA_ControlTypePropertyId, &VARIANT::from(UIA_ButtonControlTypeId.0)).ok()?).ok()?;
      let walker = automation.ControlViewWalker().ok()?;
      for i in 0..buttons.Length().ok()? {
        let button = buttons.GetElement(i).ok()?;
        let name = button.CurrentName().map(|n| n.to_string()).unwrap_or_default();
        if let Some(what) = name.strip_prefix("Play ") {
          if is_about(what, query) {
            return Some(button);
          }
          continue;
        }
        if name != "Play" {
          continue;
        }
        let mut parent = walker.GetParentElement(&button).ok();
        for _ in 0..3 {
          let Some(element) = parent else { break };
          if element.CurrentName().is_ok_and(|n| is_about(&n.to_string(), query)) {
            return Some(button);
          }
          parent = walker.GetParentElement(&element).ok();
        }
      }
      None
    }
  }

  pub fn spotify_play(query: &str) -> Result<MediaSession, String> {
    let query = query.trim();
    if query.is_empty() {
      return Err("Say what to play.".into());
    }
    unsafe {
      // Fine if this thread already has COM set up another way.
      let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
      let opened = ShellExecuteW(None, w!("open"), &HSTRING::from(spotify_search_uri(query)), None, None, SW_SHOWNORMAL);
      if opened.0 as usize <= 32 {
        return Err("Spotify could not be opened. Is the Spotify app installed on this computer?".into());
      }
    }
    let automation: IUIAutomation = unsafe { CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER) }.map_err(|e| err("Could not reach Windows' accessibility interface", e))?;

    let started = Instant::now();
    let play = loop {
      if let Some(button) = spotify_window().and_then(|window| find_play(&automation, window, query)) {
        break button;
      }
      if started.elapsed() > RESULTS_WITHIN {
        return Err(match spotify_window() {
          None => "Spotify did not open. If it is asking you to sign in, sign in once and ask again.".to_string(),
          Some(_) => format!("Spotify opened, but its search showed nothing called \"{query}\" to play. If it is asking you to sign in, sign in once and ask again."),
        });
      }
      std::thread::sleep(POLL);
    };
    unsafe {
      play
        .GetCurrentPatternAs::<IUIAutomationInvokePattern>(UIA_InvokePatternId)
        .and_then(|pattern| pattern.Invoke())
        .map_err(|e| err("Spotify's Play button could not be pressed", e))?;
    }

    // What was playing before does not count: wait for Spotify to be playing something about the request.
    let pressed = Instant::now();
    loop {
      std::thread::sleep(POLL);
      let session = spotify_session().filter(|s| s.status == "playing");
      if let Some(session) = session.filter(|s| is_about(&s.title, query) || is_about(&s.artist, query) || pressed.elapsed() > Duration::from_secs(5)) {
        return Ok(session);
      }
      if pressed.elapsed() > PLAYING_WITHIN {
        return Err(format!("Spotify found \"{query}\" and Play was pressed, but nothing started playing."));
      }
    }
  }
}

#[cfg(not(windows))]
mod win {
  use super::MediaSession;
  const ONLY_WINDOWS: &str = "This is only built for Windows so far.";
  pub fn now() -> Result<Vec<MediaSession>, String> {
    Err(ONLY_WINDOWS.into())
  }
  pub fn control(_: &str, _: Option<&str>) -> Result<MediaSession, String> {
    Err(ONLY_WINDOWS.into())
  }
  pub fn spotify_play(_: &str) -> Result<MediaSession, String> {
    Err(ONLY_WINDOWS.into())
  }
}

/// Everything that is playing or paused, per app.
#[tauri::command(async)]
pub fn media_now() -> Result<Vec<MediaSession>, String> {
  win::now()
}

/// Play, pause, next or previous, as the media keys do; returns what the player shows afterwards.
#[tauri::command(async)]
pub fn media_control(action: String, app: Option<String>) -> Result<MediaSession, String> {
  win::control(action.trim().to_lowercase().as_str(), app.as_deref())
}

/// Plays the best match for `query` in the Spotify app; returns what Windows then reports as playing.
#[tauri::command(async)]
pub fn spotify_play(query: String) -> Result<MediaSession, String> {
  win::spotify_play(&query)
}

#[cfg(test)]
mod tests {
  use super::is_about;

  #[test]
  fn a_result_is_about_the_request_when_they_share_a_real_word() {
    assert!(is_about("Apocalypse", "apocalypse"));
    assert!(is_about("Apocalypse", "apocalypse cigarettes after sex"));
    assert!(is_about("Cigarettes After Sex", "apocalypse cigarettes after sex"));
    assert!(is_about("Blinding Lights", "blinding lights the weeknd"));
    assert!(is_about("lofi beats", "lofi beats to study"));
    assert!(is_about("The Weeknd", "the weeknd"));
  }

  #[test]
  fn whatever_else_is_on_the_page_is_not() {
    // What was pressed on 2026-11-11 when Spotify had only just started: a card from its home page.
    assert!(!is_about("Save Your Tears", "apocalypse"));
    assert!(!is_about("Blinding Lights", "apocalypse"));
    assert!(!is_about("Liked Songs", "apocalypse"));
    assert!(!is_about("The Weeknd", "the beatles"));
    assert!(!is_about("", "apocalypse"));
    assert!(!is_about("Play", "play some music"));
  }
}
