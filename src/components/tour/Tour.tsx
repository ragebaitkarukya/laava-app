/**
 * The introduction tour: the owner's recorded voice walks through AskLaava while AskLaava's own cursor
 * (AskLaavaCursor) acts out each line on the real island and the real screen: it rests on the island and the
 * island opens, the island listens, a part of the screen is marked, a drawing is made, an agent opens YouTube
 * and plays the video the owner chose, Integrations is shown, a question asking for the user's OK appears in the island, and
 * Gmail opens a draft to the owner. All of it is scripted: no model is asked, nothing is counted against the
 * plan, and the user's own mouse stays theirs throughout.
 *
 * Every step is pinned to a line of the script (tour-script.ts): "line 4, 0.8 s in". When the recording is
 * replaced, the line times are measured again from it and every step moves with them.
 */

import { useEffect, useRef, useState } from 'react';
import type { IslandTab } from '../island/Island';
import { AskLaavaCursor, type CursorHandle } from './AskLaavaCursor';
import { ActivityIcon } from '../agents/ActivityIcon';
import { TOUR_AUDIO, TOUR_LENGTH, TOUR_LINES, TOUR_VIDEO, tourLineAt } from './tour-script';
import heart from './heart.ndjson?raw';

/** What the tour does through the app itself (DesktopCompanion gives these). */
export interface TourControls {
  /** Opens the island on a tab, as resting the pointer on it does (the keyboard stays where it is). */
  open(tab: IslandTab): void;
  close(): void;
  setTab(tab: IslandTab): void;
  /** The island shows "Listening…" with its bars moving (no microphone is used). */
  listening(on: boolean): void;
  /** A drawing card draws these lines, as it would a model's. */
  draw(lines: readonly string[]): void;
  closeDrawings(): void;
  /** A real job: the video opens in the browser, shown as a job on Home. */
  youtube(video: { channel: string; url: string }): void;
  /** The island shows an example of a question asking for the user's OK (as its notice), or stops showing it. */
  ask(on: boolean): void;
  /** Settings, at Integrations. */
  integrations(): void;
  /** Gmail opens in the browser with a draft to the owner (not sent). */
  gmail(): void;
}

const HEART_LINES = heart.split('\n').filter((line) => line.trim());

const W = () => window.innerWidth;
const H = () => window.innerHeight;
/** The middle of an element on screen, or null when it is not there (yet). */
function centreOf(selector: string, match?: (el: Element) => boolean): [number, number] | null {
  const all = [...document.querySelectorAll(selector)].filter((el) => !match || match(el));
  const el = all.find((e) => e.getBoundingClientRect().width > 0) ?? null;
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return [r.left + r.width / 2, r.top + r.height / 2];
}
const ISLAND = (): [number, number] => [W() / 2, 8];

interface Step {
  line: number;
  /** Seconds after the line starts. */
  after: number;
  run: (c: TourControls, cursor: CursorHandle) => void | Promise<void>;
}

/** The tour, step by step (line numbers are the script's, from 1). */
const STEPS: Step[] = [
  // 1. Hello: the island starts closed (it may have been open on Settings), the cursor appears beside it and waves.
  { line: 1, after: 0, run: (c) => (c.setTab('home'), c.close()) },
  { line: 1, after: 0.2, run: (_c, k) => (k.show(W() / 2 + 300, 70), k.wave()) },
  // 2. "AskLaava will show you around itself": it glides in under the island.
  { line: 2, after: 2.5, run: (_c, k) => k.move(W() / 2 + 40, 150, 1100) },
  // 3. "That little island at the top": a slow loop around it.
  { line: 3, after: 0.6, run: (_c, k) => k.trace([[W() / 2 - 70, 40], [W() / 2 - 20, 26], [W() / 2 + 40, 28], [W() / 2 + 80, 44], [W() / 2 + 30, 60], [W() / 2 - 40, 58]], 1600) },
  // 4. "Rest your mouse on it, and it opens."
  { line: 4, after: 0.1, run: (_c, k) => k.move(...ISLAND(), 600) },
  { line: 4, after: 0.9, run: (c) => c.open('home') },
  // 5. "Ask it anything": to Chat, then to where the question is typed.
  {
    line: 5,
    after: 0.4,
    run: async (c, k) => {
      const tab = centreOf('[data-layer][data-active="true"] [role="tab"][aria-label="Chat"]');
      if (tab) await k.move(...tab, 600);
      k.press();
      c.setTab('chat');
      await new Promise((r) => setTimeout(r, 900));
      const field = centreOf('[data-layer="chat"] textarea');
      if (field) await k.move(field[0] - 120, field[1], 700);
    },
  },
  // 6. "Hold Alt and Space, and just talk": the island closes and listens.
  { line: 6, after: 0.2, run: (c, k) => (c.close(), k.move(W() / 2 + 230, 60, 600)) },
  { line: 6, after: 1.4, run: (c) => c.listening(true) },
  { line: 7, after: 0.1, run: (c) => c.listening(false) },
  // 7. "Hold Alt and draw around it": a loop marked on the screen.
  {
    line: 7,
    after: 1.2,
    run: (_c, k) => {
      const [cx, cy, rx, ry] = [W() * 0.36, H() * 0.48, W() * 0.12, H() * 0.12];
      const loop = Array.from({ length: 26 }, (_, i) => {
        const a = (i / 25) * Math.PI * 2 - Math.PI / 2;
        return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry] as [number, number];
      });
      return k.move(...loop[0], 450).then(() => k.trace(loop, 1700));
    },
  },
  // 8. "It draws one for you": a drawing card draws the heart.
  { line: 8, after: 0.4, run: (c) => c.draw(HEART_LINES) },
  { line: 8, after: 0.9, run: (_c, k) => k.move(W() * 0.7, H() * 0.55, 1100) },
  // 10. "Hey AskLaava, open YouTube and play the latest video from Parrot."
  { line: 10, after: 0.2, run: (c) => c.closeDrawings() },
  { line: 10, after: 0.6, run: (c, k) => (k.move(...ISLAND(), 800), c.open('home')) },
  { line: 10, after: 4.0, run: (c) => c.youtube(TOUR_VIDEO) },
  { line: 10, after: 4.5, run: (_c, k) => { const card = centreOf('[data-layer="home"] .laava-deck-card[data-front="true"]'); return card ? k.move(...card, 700) : undefined; } },
  // 12. "Connect Gmail, Calendar, Slack or Notion": Integrations, and the cursor on Gmail.
  { line: 12, after: 0.3, run: (c) => c.integrations() },
  {
    line: 12,
    after: 1.6,
    run: (_c, k) => {
      const gmail = centreOf('.laava-app-row, .laava-app-card', (el) => /\bGmail\b/.test(el.textContent ?? ''));
      return gmail ? k.move(gmail[0] + 160, gmail[1], 800) : undefined;
    },
  },
  // 13. "It asks you first": a question for the user's OK, in the island, and the cursor on "Don't".
  { line: 13, after: 0.2, run: (c) => (c.close(), c.ask(true)) },
  { line: 13, after: 2.4, run: (_c, k) => { const no = centreOf('.laava-island [role="alertdialog"] .laava-ask-no'); return no ? k.move(...no, 700).then(() => k.press()) : undefined; } },
  { line: 14, after: 0.2, run: (c) => c.ask(false) },
  // 14. "Just Gmail me": a draft to the owner opens in the browser.
  { line: 14, after: 2.6, run: (c) => c.gmail() },
  // 15. Goodbye: a wave, and the cursor goes.
  { line: 15, after: 0.3, run: (_c, k) => k.move(W() / 2 + 260, 70, 900) },
  { line: 15, after: 1.6, run: (_c, k) => k.wave() },
  { line: 15, after: 2.9, run: (_c, k) => k.hide() },
];

/** When each step happens, in seconds from the start of the recording. */
export const stepTimes = () => STEPS.map((s) => TOUR_LINES[s.line - 1].at + s.after);

export function Tour({ controls, onDone }: { controls: TourControls; onDone: () => void }) {
  const cursor = useRef<CursorHandle>(null);
  const [line, setLine] = useState(0);
  const done = useRef(onDone);
  done.current = onDone;
  const c = useRef(controls);
  c.current = controls;

  useEffect(() => {
    const audio = new Audio(TOUR_AUDIO);
    let heard = false;
    let over = false;
    audio.play().then(
      () => (heard = true),
      () => {} // no recording yet, or sound blocked: the clock carries the tour
    );
    const began = performance.now();
    const times = stepTimes();
    let next = 0;
    let frame = 0;
    const tick = () => {
      const t = heard && !audio.paused ? audio.currentTime : (performance.now() - began) / 1000;
      setLine(tourLineAt(t));
      while (next < STEPS.length && times[next] <= t) {
        const step = STEPS[next++];
        if (cursor.current) void Promise.resolve(step.run(c.current, cursor.current)).catch(() => {});
      }
      if (!over && (heard ? audio.ended : t >= TOUR_LENGTH)) {
        over = true;
        cursor.current?.hide();
        done.current();
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      audio.pause();
    };
  }, []);

  return (
    <div className="laava-tour" aria-live="polite">
      <AskLaavaCursor ref={cursor} />
      <p key={line} className="laava-tour-line">
        {TOUR_LINES[line].text}
      </p>
    </div>
  );
}

/** The tour's example of a question asking for the user's OK, shown in the island exactly as a real one is. */
export function TourAskNotice() {
  return (
    <div role="alertdialog" aria-label="An example of AskLaava asking first" className="flex size-full items-center gap-3 py-3 pl-4 pr-3">
      <span className="shrink-0">
        <ActivityIcon kind="mail" size={26} live />
      </span>
      <p className="min-w-0 flex-1 line-clamp-2 text-[13px] font-medium leading-[1.35]">Send &ldquo;See you at 6&rdquo; to Riya on WhatsApp?</p>
      <span className="laava-ask-yes grid place-items-center">Send</span>
      <span className="laava-ask-no grid place-items-center">Don&rsquo;t</span>
    </div>
  );
}
