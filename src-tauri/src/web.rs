//! Reading a web page for an agent's research, the way a browser would ask for it.
//!
//! The page's own `fetch` cannot read other sites (CORS), and the HTTP plugin adds an `Origin`
//! header that some sites refuse (DuckDuckGo answered 403, 2026-11-13). This asks with a plain
//! browser's headers instead. Only GET, only http and https, a size cap and a time limit:
//! nothing is ever sent to a site but the request for the page.

use std::time::Duration;
use tauri_plugin_http::reqwest;

/// The most of one page that is read (a long article is well under this).
const MAX_BYTES: usize = 3 * 1024 * 1024;

/// Whether this is an address an agent may read: a web page, not a file or anything on this PC's network.
pub fn may_read(url: &str) -> Result<reqwest::Url, String> {
  let parsed = reqwest::Url::parse(url).map_err(|_| format!("\"{url}\" is not a web address."))?;
  if parsed.scheme() != "https" && parsed.scheme() != "http" {
    return Err("Only web pages (http and https) can be read.".into());
  }
  let host = parsed.host_str().unwrap_or("").to_ascii_lowercase();
  let private = host == "localhost"
    || host.ends_with(".local")
    || host.ends_with(".localhost")
    || host.parse::<std::net::IpAddr>().map(|ip| match ip {
      std::net::IpAddr::V4(v4) => v4.is_private() || v4.is_loopback() || v4.is_link_local() || v4.is_unspecified(),
      std::net::IpAddr::V6(v6) => v6.is_loopback() || v6.is_unspecified(),
    }).unwrap_or(false);
  if host.is_empty() || private {
    return Err("Pages on this computer or its local network are not read.".into());
  }
  Ok(parsed)
}

/// The text of a web page (HTML as it came), for an agent's research.
#[tauri::command]
pub async fn web_get(url: String) -> Result<String, String> {
  let address = may_read(&url)?;
  let client = reqwest::Client::builder()
    .timeout(Duration::from_secs(20))
    .redirect(reqwest::redirect::Policy::limited(8))
    .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36")
    .build()
    .map_err(|e| e.to_string())?;
  let host = address.host_str().unwrap_or("the site").to_string();
  let res = client
    .get(address)
    .header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
    .header("Accept-Language", "en-US,en;q=0.9")
    .send()
    .await
    .map_err(|e| format!("Could not reach {host}: {e}"))?;
  if !res.status().is_success() {
    return Err(format!("HTTP {} from {host}", res.status().as_u16()));
  }
  let bytes = res.bytes().await.map_err(|e| format!("Could not read {host}: {e}"))?;
  let cut = &bytes[..bytes.len().min(MAX_BYTES)];
  Ok(String::from_utf8_lossy(cut).into_owned())
}

#[cfg(test)]
mod tests {
  use super::may_read;

  #[test]
  fn reads_web_pages_and_nothing_on_this_computer_or_its_network() {
    assert!(may_read("https://climate.nasa.gov/evidence/").is_ok());
    assert!(may_read("http://example.com/a?b=1").is_ok());
    for refused in ["file:///C:/Users/x/secret.txt", "ftp://example.com/", "http://localhost:31415/v1", "http://127.0.0.1:47813/callback", "http://192.168.1.1/", "http://10.0.0.5/", "http://printer.local/", "not a url"] {
      assert!(may_read(refused).is_err(), "{refused}");
    }
  }
}
