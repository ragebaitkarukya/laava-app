/*
 * What the AskLaava extension runs inside a page it opened, and its rule for which pages it may open.
 *
 * Each `asklaava...` function below is handed to chrome.scripting.executeScript, which sends the function's own
 * source into the page: so each one is self-contained (no helpers from outside it). `doc` is only for the tests
 * (tests/unit/chrome-extension.test.ts); in a page it is the page's own document.
 */

/* exported asklaavaMayRead, asklaavaGoogleResults, asklaavaBingResults, asklaavaPageSnapshot */

/**
 * Whether the extension may open this address: a web page (http or https), never one on this PC or its local
 * network (as `may_read` in AskLaava's src-tauri/src/web.rs).
 */
function asklaavaMayRead(address) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return false;
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const a = Number(v4[1]);
    const b = Number(v4[2]);
    if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return false;
  }
  if (host.includes(':') && (host === '::' || host === '::1' || host.startsWith('::ffff:'))) return false;
  return true;
}

/**
 * The organic results on a Google results page: title, address and the snippet under it (no adverts, no
 * Google pages). `blocked` when Google showed its consent page or its "unusual traffic" check instead.
 */
function asklaavaGoogleResults(max, doc) {
  doc = doc || document;
  const here = (doc.location && doc.location.href) || '';
  const blocked = /consent\.google\.|\/sorry\//.test(here) || !!doc.querySelector('#captcha-form, form[action*="consent.google"], iframe[src*="recaptcha"]');
  const clean = (text) => (text || '').replace(/\s+/g, ' ').trim();
  const realAddress = (href) => {
    try {
      let url = new URL(href, 'https://www.google.com/');
      // Links through Google's redirect carry the real address in `q` (or `url`).
      if (/(^|\.)google\.[a-z.]+$/.test(url.hostname) && url.pathname === '/url') {
        const target = url.searchParams.get('q') || url.searchParams.get('url');
        if (!target) return null;
        url = new URL(target);
      }
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
      if (/(^|\.)google\.[a-z.]+$|(^|\.)googleadservices\.com$|(^|\.)googleusercontent\.com$/.test(url.hostname)) return null;
      return url.href;
    } catch {
      return null;
    }
  };
  const root = doc.querySelector('#rso') || doc.querySelector('#search') || doc.body;
  const out = [];
  if (!root) return { results: out, blocked };
  for (const heading of root.querySelectorAll('a[href] h3')) {
    const link = heading.closest('a');
    if (!link || link.closest('#tads, #bottomads, [data-text-ad]')) continue;
    const url = realAddress(link.getAttribute('href') || '');
    const title = clean(heading.textContent);
    if (!url || !title || out.some((r) => r.url === url)) continue;
    // The result's own box: the largest one round the link that holds no other result.
    let box = link;
    while (box.parentElement && box.parentElement !== root && box.parentElement.querySelectorAll('a[href] h3').length === 1) box = box.parentElement;
    let snippet = clean((box.querySelector('.VwiC3b, [data-sncf], .IsZvec, [style*="line-clamp"]') || {}).textContent);
    if (!snippet) {
      const copy = box.cloneNode(true);
      for (const el of copy.querySelectorAll('a, cite, style, script, [role="button"]')) el.remove();
      snippet = clean(copy.textContent).slice(0, 300);
    }
    out.push({ title, url, snippet });
    if (out.length >= max) break;
  }
  return { results: out, blocked };
}

/** The web results on a Bing results page, through its redirect links (the real address is in `u`, base64). */
function asklaavaBingResults(max, doc) {
  doc = doc || document;
  const clean = (text) => (text || '').replace(/\s+/g, ' ').trim();
  const realAddress = (href) => {
    try {
      const url = new URL(href, 'https://www.bing.com/');
      const u = url.searchParams.get('u');
      const real = new URL(u && u.startsWith('a1') ? atob(u.slice(2).replace(/-/g, '+').replace(/_/g, '/')) : url.href);
      if (real.protocol !== 'https:' && real.protocol !== 'http:') return null;
      if (/(^|\.)bing\.com$|(^|\.)microsoft\.com$/.test(real.hostname)) return null;
      return real.href;
    } catch {
      return null;
    }
  };
  const out = [];
  for (const result of doc.querySelectorAll('li.b_algo')) {
    const link = result.querySelector('h2 a');
    const url = link ? realAddress(link.getAttribute('href') || '') : null;
    if (!link || !url || out.some((r) => r.url === url)) continue;
    out.push({ title: clean(link.textContent) || url, url, snippet: clean((result.querySelector('.b_caption p, p') || {}).textContent) });
    if (out.length >= max) break;
  }
  return { results: out, blocked: false };
}

/**
 * The page as it stands once loaded, for AskLaava to read: its HTML (without scripts and styles, with every
 * link made a full address), where it ended up, and the HTTP status it came with. A page that builds itself
 * with scripts is given up to `settleMs` to finish: until its text stops growing.
 */
async function asklaavaPageSnapshot(settleMs, maxChars, doc) {
  doc = doc || document;
  const textLength = () => (doc.body ? doc.body.innerText || doc.body.textContent || '' : '').length;
  const started = Date.now();
  let last = -1;
  let steadySince = Date.now();
  while (Date.now() - started < settleMs) {
    const now = textLength();
    if (now !== last) {
      last = now;
      steadySince = Date.now();
    } else if (now > 500 && Date.now() - steadySince >= 800) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  const copy = doc.documentElement.cloneNode(true);
  // Links as full addresses: the page may have ended up somewhere other than where it was asked for.
  const live = doc.querySelectorAll('a[href]');
  const copied = copy.querySelectorAll('a[href]');
  for (let i = 0; i < copied.length && i < live.length; i++) {
    if (live[i].href) copied[i].setAttribute('href', live[i].href);
  }
  // Kept: the text, the links, the page's dates (meta tags and its ld+json). Left out: what only runs or styles it.
  for (const el of copy.querySelectorAll('script:not([type="application/ld+json"]), style, link, noscript, svg, iframe, template, canvas, video, audio')) el.remove();
  let html = '<!doctype html>' + copy.outerHTML;
  if (html.length > maxChars) html = html.slice(0, maxChars);
  let status = 0;
  try {
    const entry = performance.getEntriesByType('navigation')[0];
    status = (entry && entry.responseStatus) || 0;
  } catch {
    status = 0;
  }
  return { html, url: (doc.location && doc.location.href) || '', status };
}
