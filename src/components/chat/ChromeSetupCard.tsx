/**
 * Research needs the AskLaava extension in Chrome (owner, 2026-11-16: before researching, AskLaava says so and how to
 * add it). Until the extension is on the Chrome Web Store it is added by hand, so this card makes each step one click
 * where it can: Chrome's extensions page opened in Chrome, the folder's path copied to paste, the pairing code shown.
 * It watches for the extension to connect, then offers to run the research that was asked for.
 */

import { useEffect, useState } from 'react';
import { Check, Copy, FolderOpen, Globe, Search } from 'lucide-react';
import { chromeStatus, openChromeExtensionsPage, showChromeExtensionFolder, type ChromeStatus } from '../../lib/chrome';
import { actionButton } from './jobCardStyles';

export function ChromeSetupCard({ request, onResearch }: { request: string; onResearch: (request: string) => void }) {
  const [status, setStatus] = useState<ChromeStatus | null>(null);
  const [copied, setCopied] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);

  // Connected is noticed by itself: the card looks every second and a half until it is.
  useEffect(() => {
    let live = true;
    const look = () => void chromeStatus().then((s) => live && setStatus(s));
    look();
    const timer = window.setInterval(look, 1500);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, []);

  const tryIt = (work: () => Promise<void>) => () => {
    setTrouble(null);
    void work().catch((e: unknown) => setTrouble(e instanceof Error ? e.message : String(e)));
  };
  const copyFolder = async () => {
    if (!status?.folder) throw new Error("The extension's folder is missing from AskLaava's files.");
    await navigator.clipboard.writeText(status.folder);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const connected = status?.connected ?? false;
  return (
    <div role="group" aria-label="Add AskLaava to Chrome" data-chrome-setup className="laava-enter w-full max-w-[94%] rounded-[var(--laava-radius-card)] border border-[var(--laava-border)] bg-[var(--laava-panel-raised)] px-3.5 py-3 text-[13px] leading-[1.5]">
      <p className="flex items-center gap-2 text-[13.5px] font-semibold">
        <img src="/integrations/chrome.svg" alt="" className="size-4" />
        Add AskLaava to Chrome
        <span className={`ml-auto flex items-center gap-1 text-[12px] font-medium ${connected ? 'text-[var(--laava-status-working)]' : 'text-[var(--laava-muted)]'}`}>
          {connected ? <Check className="size-3.5" /> : <span className="size-1.5 animate-pulse rounded-full bg-current" />}
          {connected ? 'Connected' : 'Waiting for Chrome'}
        </span>
      </p>
      {!connected && (
        <ol className="mt-2 list-decimal space-y-2 pl-4 marker:text-[var(--laava-muted)]">
          <li>
            Open Chrome's extensions page.
            <div className="mt-1">
              <button type="button" className={actionButton} onClick={tryIt(openChromeExtensionsPage)}>
                <Globe className="size-3.5" /> Open in Chrome
              </button>
            </div>
          </li>
          <li>Turn on Developer mode, top right of that page.</li>
          <li>
            Click Load unpacked. In the window that opens, paste this folder's path at the top and press Select Folder.
            <div className="mt-1 flex flex-wrap gap-2">
              <button type="button" className={actionButton} onClick={tryIt(copyFolder)}>
                {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? 'Copied' : 'Copy folder path'}
              </button>
              <button type="button" className={actionButton} onClick={tryIt(showChromeExtensionFolder)}>
                <FolderOpen className="size-3.5" /> Show folder
              </button>
            </div>
          </li>
          <li>
            Click the puzzle piece in Chrome's toolbar, choose AskLaava, type this code and press Connect:
            <span className="mt-1 block select-text text-[17px] font-semibold tracking-[0.14em]">{status?.code ?? '…'}</span>
          </li>
        </ol>
      )}
      {trouble && <p className="mt-2 text-[12px] text-[var(--laava-status-error)]">{trouble}</p>}
      {connected && (
        <div className="mt-2">
          <p className="text-[var(--laava-muted)]">Done. Research now runs in your Chrome, in a small window that closes itself.</p>
          {!asked && (
            <button
              type="button"
              className={`${actionButton} mt-2`}
              onClick={() => {
                setAsked(true);
                onResearch(request);
              }}
            >
              <Search className="size-3.5" /> Research it now
            </button>
          )}
        </div>
      )}
    </div>
  );
}
