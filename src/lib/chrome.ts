/**
 * The user's own Chrome, for research: searches and pages opened there by the AskLaava extension
 * (extension/chrome), through the shell (src-tauri/src/chrome.rs). Search pages that turn away a program reading
 * them from this PC let the user's own browser in.
 *
 * Every call rejects at once when the extension is not connected (or in a browser), so the caller goes on to
 * its own way of reading the web.
 */

import { callShell, isDesktopShell } from './desktop-shell';

export interface WebResult {
  title: string;
  url: string;
  snippet: string;
}

/** A browser that searches and reads pages for AskLaava. */
export interface WebBrowser {
  search(query: string, signal?: AbortSignal): Promise<WebResult[]>;
  /** The page's HTML as it stood once loaded. */
  read(url: string, signal?: AbortSignal): Promise<string>;
}

/** What Settings > Integrations shows about Chrome. `code` is the pairing code ("K7M-4QX"); `folder` the extension's. */
export interface ChromeStatus {
  connected: boolean;
  paired: boolean;
  code: string;
  folder: string | null;
}

/** Resolves with `work`, or rejects as soon as `signal` is aborted (the shell's call itself cannot be stopped). */
function untilAborted<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  if (signal.aborted) return Promise.reject(signal.reason ?? new Error('Stopped.'));
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(signal.reason ?? new Error('Stopped.'));
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

export const chromeBrowser: WebBrowser = {
  search: (query, signal) => untilAborted(callShell<WebResult[]>('chrome_search', { query }), signal),
  read: async (url, signal) => (await untilAborted(callShell<{ html: string; url: string }>('chrome_read', { url }), signal)).html,
};

/** Whether Chrome is connected, and how to connect it. Null in a browser, or if the shell does not answer. */
export async function chromeStatus(): Promise<ChromeStatus | null> {
  if (!isDesktopShell) return null;
  try {
    return await callShell<ChromeStatus>('chrome_status');
  } catch {
    return null;
  }
}

/** Shows the extension's folder in File Explorer. */
export function showChromeExtensionFolder(): Promise<void> {
  return callShell('chrome_show_folder');
}
