/*
 * AskLaava for Chrome: the background service worker.
 *
 * It connects to AskLaava on this PC (a WebSocket on 127.0.0.1, see src-tauri/src/chrome.rs) and does two
 * things when AskLaava asks, for its research:
 *   search {query}  Google's results page (Bing's when Google asks for a check or finds nothing), read for
 *                   its results: title, address, snippet. Fetched quietly in the background and read in a page
 *                   Chrome never shows (offscreen.html); a tab only when that gives nothing.
 *   read {url}      a web page's HTML: fetched quietly in the background (with the user's own Chrome session) when
 *                   that gives the page; only a page that builds itself with scripts is opened in a tab.
 * Research stays out of the user's way (owner, 2026-11-17: "the user can use their PC normally"): the tabs it needs
 * open in ONE window of its own, minimized and never focused, kept while it works and closed a little after; never
 * in the user's own windows. At most three tabs at a time, muted, each closed as soon as it is read. Only web pages:
 * never this PC's or its local network's, never files.
 *
 * Pairing: AskLaava shows a code (Settings > Integrations > Chrome); the user types it into this extension's
 * popup once. AskLaava answers with a token, kept in chrome.storage.local, and the extension reconnects with it
 * whenever it starts, and every 30 seconds while AskLaava is not running.
 */

importScripts('extract.js');

/** Must match PORT in src-tauri/src/chrome.rs. */
const ADDRESS = 'ws://127.0.0.1:47815';
const MAX_TABS = 3;
const RESULTS = 8;
/** Longest wait for a results page, and for any other page, to load (it is read as it stands after that). */
const SEARCH_LOAD_MS = 12000;
const READ_LOAD_MS = 15000;
/** Longest wait for a page that builds itself with scripts to finish. */
const SETTLE_MS = 8000;
/** Longest an injected script may take beyond its own waiting. */
const SCRIPT_MS = 10000;
/** A request that waited this long for a free tab is given up (AskLaava will have stopped waiting for it). */
const QUEUE_MS = 20000;
const MAX_CHARS = 3 * 1024 * 1024;
/** Said to AskLaava while connected: it keeps the connection (and this worker) alive. */
const PING_MS = 20000;
const RETRY_MS = 5000;
/** A page fetched in the background is used when it carries at least this much text; a thinner one is opened in a tab. */
const ENOUGH_TEXT = 1500;
/** The work window is closed this long after its last tab. */
const WINDOW_IDLE_MS = 45000;
/** Addresses that are files, not pages: opening them in Chrome would download them. AskLaava reads those itself. */
const FILE = /\.(?:pdf|zip|rar|7z|gz|tgz|tar|exe|msi|dmg|pkg|apk|iso|img|bin|docx?|xlsx?|pptx?|odt|ods|csv|mp3|mp4|m4a|mov|avi|mkv|wav|flac|jpe?g|png|gif|webp|svg)$/i;

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

/** The minimized window the tabs open in: made when first needed, kept (with a blank tab) while research goes on. */
let workWindow = null;
let idleTimer = 0;
/** Every tab this extension opened and has not closed yet. */
const opened = new Set();
let opening = Promise.resolve();

async function remember() {
  try {
    await chrome.storage.session.set({ opened: [...opened] });
  } catch {
    // Not kept: only matters if Chrome stops this worker half-way through a page.
  }
}

/** Tabs left open when Chrome stopped this worker half-way through a page are closed when it starts again. */
async function closeLeftovers() {
  try {
    const { opened: left = [] } = await chrome.storage.session.get('opened');
    for (const id of left) if (!opened.has(id)) await chrome.tabs.remove(id).catch(() => {});
    await remember();
  } catch {
    // Nothing kept.
  }
}

chrome.windows.onRemoved.addListener((id) => {
  if (id === workWindow) workWindow = null;
});

/**
 * The work window, made once: minimized and never focused, holding a blank tab so it does not close (and come back
 * up) between pages. Never one of the user's own windows: if Chrome will not make it, the page is not opened.
 */
async function workWindowId() {
  clearTimeout(idleTimer);
  if (workWindow !== null) {
    try {
      const win = await chrome.windows.get(workWindow);
      if (win.state !== 'minimized') await chrome.windows.update(workWindow, { state: 'minimized' }).catch(() => {});
      return workWindow;
    } catch {
      workWindow = null;
    }
  }
  const win = await chrome.windows.create({ url: 'about:blank', focused: false, state: 'minimized' });
  workWindow = win.id;
  // Chrome does not always honour "minimized" on a new window (owner's PC, 2026-11-17): it is asked again.
  await chrome.windows.update(win.id, { state: 'minimized' }).catch(() => {});
  return workWindow;
}

/** Opens `url` in a tab of the work window, out of the user's way. */
function openTab(url) {
  const made = opening.then(async () => (await chrome.tabs.create({ windowId: await workWindowId(), url, active: false })).id);
  opening = made.catch(() => {});
  return made.then(async (id) => {
    opened.add(id);
    await remember();
    chrome.tabs.update(id, { muted: true }).catch(() => {});
    return id;
  });
}

async function closeTab(id) {
  opened.delete(id);
  await chrome.tabs.remove(id).catch(() => {});
  await remember();
  // The research may go on: the window stays a little while, then goes.
  if (opened.size === 0 && workWindow !== null) {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (opened.size === 0 && workWindow !== null) void chrome.windows.remove(workWindow).catch(() => {});
    }, WINDOW_IDLE_MS);
  }
}

/** Resolves once the tab has loaded, or after `ms` whatever its state (the page is then read as it stands). */
function loaded(tabId, ms) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(updated);
      chrome.tabs.onRemoved.removeListener(removed);
      resolve();
    };
    const updated = (id, change) => {
      if (id === tabId && change.status === 'complete') finish();
    };
    const removed = (id) => {
      if (id === tabId) finish();
    };
    const timer = setTimeout(finish, ms);
    chrome.tabs.onUpdated.addListener(updated);
    chrome.tabs.onRemoved.addListener(removed);
    chrome.tabs.get(tabId).then(
      (tab) => {
        if (tab.status === 'complete' && tab.url && tab.url !== 'about:blank') finish();
      },
      finish
    );
  });
}

let busy = 0;
const queue = [];
function takeTab() {
  if (busy < MAX_TABS) {
    busy++;
    return Promise.resolve();
  }
  return new Promise((resolve) => queue.push(resolve));
}
function giveBackTab() {
  const next = queue.shift();
  if (next) next();
  else busy--;
}

/** Opens `url`, waits for it, hands the tab to `work`, and closes it whatever happens. At most three at once. */
async function inTab(url, loadMs, work) {
  const asked = Date.now();
  await takeTab();
  let tabId = null;
  try {
    if (Date.now() - asked > QUEUE_MS) throw new Error('Chrome was busy with other pages.');
    tabId = await openTab(url);
    await loaded(tabId, loadMs);
    const tab = await chrome.tabs.get(tabId);
    const landed = tab.url || tab.pendingUrl || url;
    if (!asklaavaMayRead(landed)) throw new Error('The page went to an address on this computer or its network, so it was not read.');
    return await work(tabId, landed);
  } finally {
    if (tabId !== null) await closeTab(tabId);
    giveBackTab();
  }
}

/** Runs one of extract.js's functions in the tab and gives back what it returned. */
async function inPage(tabId, func, args, ms) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('The page did not answer in time.')), ms);
  });
  try {
    const [first] = await Promise.race([chrome.scripting.executeScript({ target: { tabId }, func, args }), late]);
    return first ? first.result : null;
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// What AskLaava asks for
// ---------------------------------------------------------------------------

/** Reads a fetched results page in the page Chrome never shows. */
async function parseResults(kind, html) {
  const open = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (!open.length) await chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['DOM_PARSER'], justification: 'Read search results fetched in the background, so research opens no tabs.' }).catch(() => {});
  const answer = await chrome.runtime.sendMessage({ target: 'offscreen', kind, html, max: RESULTS });
  return answer && answer.ok ? answer : null;
}

/** A results page fetched in the background, with the user's own session, and read; null when it gives nothing. */
async function quietResults(kind, address) {
  try {
    const res = await fetch(address, { credentials: 'include', redirect: 'follow', signal: AbortSignal.timeout(SEARCH_LOAD_MS) });
    if (!res.ok || /\/sorry\/|consent\.google\./.test(res.url || '')) return null;
    const found = await parseResults(kind, await res.text());
    return found && !found.blocked && found.results.length ? found : null;
  } catch {
    return null;
  }
}

async function search(query) {
  if (!query.trim()) throw new Error('Nothing to search for.');
  const q = encodeURIComponent(query.trim());
  // Quietly first: no tab, nothing on the user's screen.
  const quietGoogle = await quietResults('google', `https://www.google.com/search?q=${q}&hl=en`);
  if (quietGoogle) return { engine: 'google', results: quietGoogle.results };
  const quietBing = await quietResults('bing', `https://www.bing.com/search?q=${q}&setlang=en`);
  if (quietBing) return { engine: 'bing', results: quietBing.results };
  let why;
  try {
    const google = await inTab(`https://www.google.com/search?q=${q}&hl=en`, SEARCH_LOAD_MS, (tabId) => inPage(tabId, asklaavaGoogleResults, [RESULTS], SCRIPT_MS));
    if (google && !google.blocked && google.results.length) return { engine: 'google', results: google.results };
    why = google && google.blocked ? 'Google asked for a check' : 'Google found nothing';
  } catch (err) {
    why = `Google failed (${(err && err.message) || err})`;
  }
  const bing = await inTab(`https://www.bing.com/search?q=${q}&setlang=en`, SEARCH_LOAD_MS, (tabId) => inPage(tabId, asklaavaBingResults, [RESULTS], SCRIPT_MS));
  if (bing && bing.results.length) return { engine: 'bing', note: why, results: bing.results };
  throw new Error(`${why}, and Bing found nothing.`);
}

/** Roughly how much readable text an HTML page carries (scripts, styles and tags left out). */
const textIn = (html) => html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').length;

/** The page fetched in the background, with the user's own session, or null when it needs a tab (scripts, a check). */
async function fetched(url) {
  try {
    const res = await fetch(url, { credentials: 'include', redirect: 'follow', signal: AbortSignal.timeout(READ_LOAD_MS), headers: { Accept: 'text/html,application/xhtml+xml' } });
    if (!asklaavaMayRead(res.url || url)) throw new Error('The page went to an address on this computer or its network, so it was not read.');
    if (res.status >= 400) return null;
    if (!/html/i.test(res.headers.get('content-type') || '')) return null;
    const html = (await res.text()).slice(0, MAX_CHARS);
    return textIn(html) >= ENOUGH_TEXT ? { html, url: res.url || url } : null;
  } catch (err) {
    if (err && /this computer/.test(err.message)) throw err;
    return null;
  }
}

async function read(url) {
  if (!asklaavaMayRead(url)) throw new Error('Only web pages are read, never ones on this computer or its network.');
  if (FILE.test(new URL(url).pathname)) throw new Error('That is a file, not a page.');
  const quiet = await fetched(url);
  if (quiet) return quiet;
  return inTab(url, READ_LOAD_MS, async (tabId, landed) => {
    const page = await inPage(tabId, asklaavaPageSnapshot, [SETTLE_MS, MAX_CHARS], SETTLE_MS + SCRIPT_MS);
    if (!page || !page.html) throw new Error('The page gave nothing to read.');
    if (page.status >= 400) throw new Error(`HTTP ${page.status} from ${new URL(landed).hostname}`);
    const where = page.url || landed;
    if (!asklaavaMayRead(where)) throw new Error('The page went to an address on this computer or its network, so it was not read.');
    return { html: page.html, url: where };
  });
}

async function serve(ws, request) {
  let reply;
  try {
    if (request.type === 'search') reply = { ok: true, ...(await search(String(request.query || ''))) };
    else if (request.type === 'read') reply = { ok: true, ...(await read(String(request.url || ''))) };
    else throw new Error('AskLaava asked for something this extension does not do.');
  } catch (err) {
    reply = { ok: false, error: String((err && err.message) || err) };
  }
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id: request.id, ...reply }));
}

// ---------------------------------------------------------------------------
// The connection to AskLaava
// ---------------------------------------------------------------------------

let socket = null;
let connected = false;
let pingTimer = 0;
let retryTimer = 0;

function later() {
  clearTimeout(retryTimer);
  retryTimer = setTimeout(connect, RETRY_MS);
}

/**
 * Opens a connection and says `first` (the token, or a pairing code). Resolves with AskLaava's answer:
 * welcome, paired, refused, or closed (AskLaava is not running).
 */
function open(first) {
  return new Promise((resolve) => {
    let answered = false;
    let giveUp = 0;
    const answer = (reply) => {
      if (answered) return;
      answered = true;
      clearTimeout(giveUp);
      resolve(reply);
    };
    let ws;
    try {
      ws = new WebSocket(ADDRESS);
    } catch {
      answer({ type: 'closed' });
      return;
    }
    socket = ws;
    giveUp = setTimeout(() => {
      answer({ type: 'closed' });
      ws.close();
    }, 10000);
    ws.onopen = () => ws.send(JSON.stringify(first));
    ws.onmessage = (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message.type === 'welcome' || message.type === 'paired') {
        if (message.type === 'paired') void chrome.storage.local.set({ token: message.token });
        connected = true;
        clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) ws.send('{"type":"ping"}');
        }, PING_MS);
        answer(message);
      } else if (message.type === 'refused') {
        // AskLaava no longer knows this token (paired with another Chrome, or set up again): pair again.
        if (message.reason === 'unpaired') void chrome.storage.local.remove('token');
        answer(message);
        ws.close();
      } else if (message.id !== undefined) {
        void serve(ws, message);
      }
    };
    ws.onclose = () => {
      if (socket === ws) {
        socket = null;
        connected = false;
        clearInterval(pingTimer);
        later();
      }
      answer({ type: 'closed' });
    };
  });
}

/** Connects with the kept token, unless already connected (or connecting), or never paired. */
async function connect() {
  if (socket) return;
  const { token } = await chrome.storage.local.get('token');
  if (!token || socket) return;
  await open({ type: 'hello', token, version: chrome.runtime.getManifest().version });
}

async function pair(code) {
  if (socket) {
    const old = socket;
    socket = null;
    connected = false;
    clearInterval(pingTimer);
    old.close();
  }
  const answer = await open({ type: 'pair', code: String(code || '') });
  if (answer.type === 'paired') return { ok: true };
  if (answer.type === 'refused' && answer.reason === 'wrong code') return { ok: false, error: 'That is not the code AskLaava shows. It is in AskLaava: Settings > Integrations > Chrome.' };
  if (answer.type === 'refused') return { ok: false, error: 'AskLaava did not accept the connection.' };
  return { ok: false, error: 'AskLaava is not running on this PC. Open it and try again.' };
}

async function status() {
  const { token } = await chrome.storage.local.get('token');
  if (token && !socket) void connect();
  return { paired: !!token, connected };
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !message) return false;
  if (message.type === 'status') {
    status().then(reply);
    return true;
  }
  if (message.type === 'pair') {
    pair(message.code).then(reply);
    return true;
  }
  return false;
});

// Woken by Chrome starting, the extension being installed or updated, or the alarm: connect if not connected.
chrome.runtime.onStartup.addListener(() => void connect());
chrome.runtime.onInstalled.addListener(() => void connect());
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'reconnect') void connect();
});
chrome.alarms.get('reconnect').then((alarm) => {
  if (!alarm) chrome.alarms.create('reconnect', { periodInMinutes: 0.5 });
});
void closeLeftovers();
void connect();
