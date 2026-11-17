/*
 * A page Chrome never shows: it turns search results pages, fetched quietly by background.js, into results, with
 * the same readers a visible tab would use (extract.js). A service worker has no DOM to read HTML with.
 */
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !message || message.target !== 'offscreen') return false;
  try {
    const doc = new DOMParser().parseFromString(String(message.html || ''), 'text/html');
    const read = message.kind === 'google' ? asklaavaGoogleResults : asklaavaBingResults;
    reply({ ok: true, ...read(message.max, doc) });
  } catch (err) {
    reply({ ok: false, error: String((err && err.message) || err) });
  }
  return false;
});
