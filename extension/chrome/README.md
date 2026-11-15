# AskLaava for Chrome

Lets AskLaava's research use the user's own Chrome. Search pages turn away a program that reads them from a PC
(Brave answered HTTP 429 after about eleven searches, Bing gave junk for some questions and DuckDuckGo a bot
check, 2026-11-16); the user's own Chrome, with their own session, is let in.

Plain JavaScript, no build step. This folder is shipped beside the app as `chrome-extension/`
(`bundle.resources` in `src-tauri/tauri.conf.json`).

## Adding it (for now: unpacked)

1. In Chrome, open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and choose this folder. AskLaava's Settings > Integrations > Chrome has a
   **Show folder** button (the folder can also be dragged onto the extensions page).
3. Click AskLaava in Chrome's extensions menu (the puzzle piece) and type the code AskLaava shows there.

That is all: from then on it connects by itself whenever both are running.

## What it does

AskLaava (src-tauri/src/chrome.rs) asks, the extension answers. Nothing else.

- `search {query}`: opens `https://www.google.com/search?q=…&hl=en`, reads the organic results (title,
  address, snippet; no adverts, no Google pages), closes the tab. If Google shows its consent page or
  "unusual traffic" check, or finds nothing, the same on Bing.
- `read {url}`: opens the page, waits for it to load (15 s at most) and, for a page that builds itself with
  scripts, until its text stops growing (8 s at most); hands back its HTML (without scripts and styles, links
  as full addresses, 3 MB at most) and where it ended up; closes the tab. An error page (HTTP 400 and up) is
  reported as such.

The tabs open in a minimized window (made when first needed, closed with its last tab), muted, at most three
at a time, each closed as soon as it is read, and every one closed again if Chrome stops the extension half-way.
Only http and https; never pages on this PC or its local network (localhost, 10.x, 192.168.x, *.local …), the
same rule as AskLaava's own reader (`may_read` in src-tauri/src/web.rs); addresses that are files (.pdf,
.zip, .docx …) are left to AskLaava, so Chrome downloads nothing for it. Time limits on everything.

## The connection

A WebSocket to `ws://127.0.0.1:47815`, AskLaava on the same PC. AskLaava listens on 127.0.0.1 only and accepts a
connection only from a `chrome-extension://` origin (a web page cannot pretend to be one). The first time, the
extension sends the code typed into its popup; AskLaava answers with a token, which the extension keeps
(`chrome.storage.local`) and sends each time it connects. The token works only from this extension. A wrong code
is answered after a second, one try at a time, so codes cannot be guessed.

Chrome puts an extension's background worker to sleep when it is idle. While connected, the extension says
something every 20 seconds, which keeps the connection open; when AskLaava is not running, an alarm wakes it
every 30 seconds to try again. (Chrome's extensions page may list those failed tries under "Errors"; they are
harmless.)

## Permissions, and why

- `scripting`: to read the results and the page text inside the tab it opened.
- host permissions `http://*/*` and `https://*/*`: reading a page needs permission for that page's site, and
  research reads pages on any site. This is the narrowest that works: an extension cannot be allowed "only the
  sites a search turns up" in advance. It covers only web pages, not files or Chrome's own pages. Chrome
  describes it as "Read and change all your data on all websites"; the extension only reads, and only the tabs
  it opened itself, never the user's own tabs.
- `storage`: to keep the token (and, for a session, which tabs it has open).
- `alarms`: to reconnect after Chrome put the extension to sleep.

Not asked for: `tabs` (opening, watching and closing its own tabs needs no permission, and the host permissions
already let it see where those tabs went), history, cookies, downloads, or anything about the user's own tabs.

## A Chrome Web Store release would need

- A developer account, the listing (description, screenshots, a 128 px icon, a privacy policy page) and Google's
  review; broad host permissions get an in-depth review and a written justification (the text above).
- The extension's id fixed by the store; AskLaava could then accept only that id (in `allowed_origin`), and
  Settings could link to the store page instead of "Load unpacked".
- Version numbers raised for every update (the store updates users by itself).
