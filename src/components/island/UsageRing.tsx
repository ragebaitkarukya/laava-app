/**
 * How much of the month's free plan is left: a small ring in the island's bar
 * (how much of the messages are used), and, while the pointer rests on it or
 * it has the keyboard, a card under it with both counts and when they start
 * again. The numbers are the server's (the model route's /usage), asked for
 * when the island opens on it and each time the card is shown.
 *
 * The card hangs below the island, outside the shape the island is cut to, so
 * it is put on the page itself and placed under the ring.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FREELLMAPI_CONFIG } from '../../lib/freellmapi';

export interface Usage {
  messages: { used: number; limit: number };
  tasks: { used: number; limit: number };
  resetsAt: string;
}

/** "23d 4h", "5h 12m", "8m": how long until the counts start again. */
export function untilReset(resetsAt: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((new Date(resetsAt).getTime() - now) / 60_000));
  const [d, h, m] = [Math.floor(minutes / 1440), Math.floor((minutes % 1440) / 60), minutes % 60];
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
}

async function fetchUsage(): Promise<Usage | null> {
  if (!FREELLMAPI_CONFIG.apiKey) return null; // nobody is signed in
  try {
    const res = await fetch(`${FREELLMAPI_CONFIG.baseUrl}/usage`, { headers: { Authorization: `Bearer ${FREELLMAPI_CONFIG.apiKey}` } });
    return res.ok ? ((await res.json()) as Usage) : null;
  } catch {
    return null;
  }
}

function Meter({ label, used, limit }: { label: string; used: number; limit: number }) {
  const spent = used >= limit;
  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-[0.09em] text-[var(--laava-muted)]">{label}</p>
      <p className="mt-1 text-[12.5px] text-[var(--laava-muted)]">
        <span className="text-[19px] font-bold tabular-nums text-white">{used}</span> / {limit} this month
      </p>
      <div className="laava-usage-bar" data-spent={spent} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={used}>
        <span style={{ transform: `scaleX(${Math.min(1, used / limit)})` }} />
      </div>
    </div>
  );
}

export const UsageRing: React.FC = () => {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [shown, setShown] = useState(false);
  const [at, setAt] = useState({ x: 0, y: 0 });
  const ring = useRef<HTMLButtonElement>(null);

  const refresh = useCallback(() => void fetchUsage().then((u) => u && setUsage(u)), []);
  useEffect(refresh, [refresh]);

  const show = () => {
    const box = ring.current?.getBoundingClientRect();
    if (box) setAt({ x: box.left + box.width / 2, y: box.bottom + 10 });
    setShown(true);
    refresh();
  };

  const part = usage ? Math.min(1, usage.messages.used / usage.messages.limit) : 0;
  const spent = usage ? usage.messages.used >= usage.messages.limit : false;
  const label = usage ? `${usage.messages.limit - usage.messages.used} of ${usage.messages.limit} messages left this month` : 'Messages left this month';
  return (
    <>
      <button ref={ring} type="button" className="laava-usage-ring" aria-label={label} aria-expanded={shown} onPointerEnter={show} onPointerLeave={() => setShown(false)} onFocus={show} onBlur={() => setShown(false)}>
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
          <circle cx="10" cy="10" r="7" fill="none" stroke="rgb(255 255 255 / 22%)" strokeWidth="2.6" />
          {/* What is used, clockwise from the top. */}
          <circle cx="10" cy="10" r="7" fill="none" stroke={spent ? 'var(--laava-status-error)' : '#fff'} strokeWidth="2.6" strokeLinecap="round" pathLength={1} strokeDasharray={`${part} 1`} transform="rotate(-90 10 10)" />
        </svg>
      </button>
      {shown &&
        usage &&
        createPortal(
          <div className="laava-usage-card" role="status" style={{ left: at.x, top: at.y }}>
            <Meter label="Messages" used={usage.messages.used} limit={usage.messages.limit} />
            <div className="my-3 h-px bg-[var(--laava-border)]" />
            <Meter label="Agent tasks" used={usage.tasks.used} limit={usage.tasks.limit} />
            <p className="mt-3 text-[11.5px] text-[var(--laava-muted)]">Starts again in {untilReset(usage.resetsAt)}</p>
          </div>,
          document.body
        )}
    </>
  );
};
