/**
 * How much of the month's free plan is left: a small ring in the island's bar
 * (how much of the messages are used), and, while the pointer rests on it or
 * it has the keyboard, a card under it with both counts and when they start
 * again. The numbers are the server's (the model route's /usage), asked for
 * when the island opens on it and each time the card is shown.
 *
 * The card hangs below the island, outside the shape the island is cut to, so
 * it is put on the page itself and placed under the ring.
 *
 * It shows on the first hover, every time (owner, 2026-11-13: it sometimes did not until the island had been
 * opened again): at once, with the last numbers known (kept on this PC) or "Checking…", while the server is
 * asked again; it follows the ring while the island is still opening; and the numbers are asked for again as
 * soon as the sign-in is ready, so the very first hover after starting has them.
 */

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FREELLMAPI_CONFIG, FREE_PLAN, learnRouter } from '../../lib/freellmapi';
import { supabase } from '../../lib/supabase';

const CACHE = 'laava.usage';
const cached = (): Usage | null => {
  try {
    return JSON.parse(localStorage.getItem(CACHE) ?? 'null') as Usage | null;
  } catch {
    return null;
  }
};

export interface Usage {
  /** Agent messages: typed replies, sketches, 3D models, background jobs. */
  tasks: { used: number; limit: number };
  /** Voice messages: replies said aloud (missing from a count saved before 0.4.1). */
  voice?: { used: number; limit: number };
  /** Deep research: one a week; `backAt` is when the next may start (missing from a count saved before 0.4.7). */
  research?: { used: number; limit: number; backAt: string | null };
  resetsAt: string;
}

/** "23d 4h", "5h 12m", "8m": how long until the counts start again. */
export function untilReset(resetsAt: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((new Date(resetsAt).getTime() - now) / 60_000));
  const [d, h, m] = [Math.floor(minutes / 1440), Math.floor((minutes % 1440) / 60), minutes % 60];
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export async function fetchUsage(): Promise<Usage | null> {
  if (!FREELLMAPI_CONFIG.apiKey) return null; // nobody is signed in
  try {
    const res = await fetch(`${FREELLMAPI_CONFIG.baseUrl}/usage`, { headers: { Authorization: `Bearer ${FREELLMAPI_CONFIG.apiKey}` } });
    learnRouter(res);
    return res.ok ? ((await res.json()) as Usage) : null;
  } catch {
    return null;
  }
}

function Meter({ label, used, limit, per = 'month' }: { label: string; used: number; limit: number; per?: 'month' | 'week' }) {
  const spent = used >= limit;
  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-[0.09em] text-[var(--laava-muted)]">{label}</p>
      <p className="mt-1 text-[12.5px] text-[var(--laava-muted)]">
        <span className="text-[19px] font-bold tabular-nums text-white">{used}</span> / {limit} this {per}
      </p>
      <div className="laava-usage-bar" data-spent={spent} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={used}>
        <span style={{ transform: `scaleX(${Math.min(1, used / limit)})` }} />
      </div>
    </div>
  );
}

/** The plan's counts: the last ones known at once (kept on this PC), then the server's, again on every sign-in. */
export function useUsage(): { usage: Usage | null; refresh: () => void } {
  const [usage, setUsage] = useState<Usage | null>(cached);
  const refresh = useCallback(
    () =>
      void fetchUsage().then((u) => {
        if (!u) return;
        setUsage(u);
        try {
          localStorage.setItem(CACHE, JSON.stringify(u));
        } catch {
          /* kept for this session only */
        }
      }),
    []
  );
  useEffect(() => {
    refresh();
    // The sign-in may be read after this first asked: ask again as soon as it is there (and on every sign-in).
    const { data } = supabase.auth.onAuthStateChange((_event, session) => session && refresh());
    return () => data.subscription.unsubscribe();
  }, [refresh]);
  return { usage, refresh };
}

export const UsageRing: React.FC = () => {
  const { usage, refresh } = useUsage();
  const [shown, setShown] = useState(false);
  const [at, setAt] = useState({ x: 0, y: 0 });
  const ring = useRef<HTMLButtonElement>(null);

  const place = useCallback(() => {
    const box = ring.current?.getBoundingClientRect();
    if (box && box.width) setAt({ x: box.left + box.width / 2, y: box.bottom + 10 });
  }, []);
  // While shown, the card follows the ring for a moment: the island may still be springing open under it.
  useLayoutEffect(() => {
    if (!shown) return;
    let frame = 0;
    let n = 0;
    const follow = () => {
      place();
      if (n++ < 30) frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [shown, place]);

  const show = () => {
    if (shown) return;
    place();
    setShown(true);
    refresh();
  };

  // The ring is the Asks (agent messages), what nearly everything uses; Talk-backs (voice messages) are in the card.
  const part = usage ? Math.min(1, usage.tasks.used / usage.tasks.limit) : 0;
  const spent = usage ? usage.tasks.used >= usage.tasks.limit : false;
  const label = usage ? `${usage.tasks.limit - usage.tasks.used} of ${usage.tasks.limit} Asks left this month` : 'Asks left this month';
  return (
    <>
      {/* Move as well as enter: a ring that appears under a pointer already resting there gets no "enter" until it moves. */}
      <button ref={ring} type="button" className="laava-usage-ring" aria-label={label} aria-expanded={shown} onPointerEnter={show} onPointerMove={show} onPointerLeave={() => setShown(false)} onFocus={show} onBlur={() => setShown(false)} onClick={show}>
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
          <circle cx="10" cy="10" r="7" fill="none" stroke="rgb(255 255 255 / 22%)" strokeWidth="2.6" />
          {/* What is used, clockwise from the top. */}
          <circle cx="10" cy="10" r="7" fill="none" stroke={spent ? 'var(--laava-status-error)' : '#fff'} strokeWidth="2.6" strokeLinecap="round" pathLength={1} strokeDasharray={`${part} 1`} transform="rotate(-90 10 10)" />
        </svg>
      </button>
      {shown &&
        createPortal(
          <div className="laava-usage-card" role="status" style={{ left: at.x, top: at.y }}>
            {usage ? (
              <>
                <Meter label="Asks" used={usage.tasks.used} limit={usage.tasks.limit} />
                <div className="my-3 h-px bg-[var(--laava-border)]" />
                <Meter label="Talk-backs" used={usage.voice?.used ?? 0} limit={usage.voice?.limit ?? FREE_PLAN.voice} />
                <div className="my-3 h-px bg-[var(--laava-border)]" />
                <Meter label="Deep research" used={usage.research?.used ?? 0} limit={usage.research?.limit ?? FREE_PLAN.research} per="week" />
                {usage.research?.backAt && <p className="mt-1.5 text-[11.5px] text-[var(--laava-muted)]">Next one in {untilReset(usage.research.backAt)}</p>}
                <p className="mt-3 text-[11.5px] text-[var(--laava-muted)]">Starts again in {untilReset(usage.resetsAt)}</p>
              </>
            ) : (
              <p className="text-[12.5px] text-[var(--laava-muted)]">Checking what is left this month…</p>
            )}
          </div>,
          document.body
        )}
    </>
  );
};
