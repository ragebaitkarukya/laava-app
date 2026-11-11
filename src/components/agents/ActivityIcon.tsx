/**
 * The small drawing beside a job: what it is doing right now, in ink.
 *
 * AskLaava draws; so its agents' icons are drawn too. Each one is a few pen
 * strokes on a 24-unit grid in one hand (1.7 wide, round ends, no fills but
 * the odd dot), and it is drawn afresh, stroke after stroke, each time the
 * work changes. While the work goes on, one part of the drawing keeps moving
 * in the way the work does: the magnifier wanders, the pen writes its line,
 * the sheet travels, the bin's lid lifts, the bars play.
 *
 * The kind comes from the tool that is running (each tool declares it, see
 * lib/agents/tools.ts), never from a model.
 *
 * Motion: the strokes draw with stroke-dashoffset (once, about 0.4 s); the
 * loops only move transforms and opacity. Styles are in laava-tokens.css
 * under "Ink".
 */

import React from 'react';
import type { AgentJob } from '../../lib/agents/agent-hub';
import type { ActivityKind } from '../../lib/agents/tools';

/** A kind of work, or where a job stands when no tool is running. */
export type IconKind = ActivityKind | 'think' | 'done' | 'failed' | 'stopped';

/** What a job's drawing shows: the step under way, the pause between steps, or how it ended. */
export function jobActivity(job: AgentJob): IconKind {
  if (job.status !== 'running') return job.status;
  const step = job.steps[job.steps.length - 1];
  return step?.status === 'running' && step.kind ? step.kind : 'think';
}

/** A rounded rectangle as a path, so every stroke can be drawn the same way. */
const box = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;

const RING = 'M21 12a9 9 0 1 1-18 0a9 9 0 0 1 18 0z';
const SHEET = 'M7.5 3h6L18 7.5V19a2 2 0 0 1-2 2H7.5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z';
const FOLDER = 'M3 8.2a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.6.8l.9 1.2H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z';
const WINDOW = box(3, 4.5, 18, 15, 3.2);

/** One pen stroke; `i` is its turn (each starts a little after the one before). */
function Ink({ d, i = 0, className = '' }: { d: string; i?: number; className?: string }) {
  return <path d={d} pathLength={1} className={`ink ${className}`} style={{ '--i': i } as React.CSSProperties} />;
}

const DRAWINGS: Record<IconKind, React.ReactNode> = {
  // A window, and its content coming up inside it.
  app: (
    <>
      <Ink d={WINDOW} />
      <Ink d="M3 9h18" i={1} />
      <circle cx="6.3" cy="6.8" r="0.9" className="dot" />
      <path d={box(7, 12, 10, 4.2, 1.3)} className="part filled loop-fill" />
    </>
  ),
  // The same window, crossed, drawing itself smaller.
  close: (
    <g className="part loop-shrink">
      <Ink d={WINDOW} />
      <Ink d="M3 9h18" i={1} />
      <Ink d="M9.9 12l4.2 4.2" i={2} />
      <Ink d="M14.1 12l-4.2 4.2" i={3} />
    </g>
  ),
  // Lines of what was found, and a glass going over them.
  search: (
    <>
      <Ink d="M3.5 6.2h9" />
      <Ink d="M3.5 10.6h4.2" i={1} />
      <Ink d="M3.5 15h3" i={2} />
      <g className="part loop-wander">
        <Ink d="M18.9 13.4a4.7 4.7 0 1 1-9.4 0a4.7 4.7 0 0 1 9.4 0z" i={2} />
        <Ink d="M17.6 16.8l3.1 3.1" i={3} />
        <path d="M12.3 12.6a2.1 2.1 0 0 1 1.5-1.5" className="glint" />
      </g>
    </>
  ),
  // A folder whose contents are counted off, one by one.
  look: (
    <>
      <Ink d={FOLDER} />
      {[8.5, 12, 15.5].map((x, n) => (
        <circle key={x} cx={x} cy="14" r="1.05" className="dot loop-count" style={{ '--n': n } as React.CSSProperties} />
      ))}
    </>
  ),
  // A sheet read line by line.
  read: (
    <>
      <Ink d={SHEET} />
      <Ink d="M13.5 3.2v4.3H18" i={1} />
      {['M8.8 12h6.4', 'M8.8 15h6.4', 'M8.8 18h3.8'].map((d, n) => (
        <path key={d} d={d} className="loop-count" style={{ '--n': n } as React.CSSProperties} />
      ))}
    </>
  ),
  // A sheet, a line being written on it, and the pen that writes it.
  write: (
    <>
      <Ink d={box(3.5, 4, 13, 16, 2.2)} />
      <Ink d="M6.8 9h6.4" i={1} />
      <path d="M6.8 12.6h6.4" className="part loop-line" />
      <g className="part loop-pen">
        <path d="M11.2 19.2l.9-3.3 6-6 2.4 2.4-6 6z" className="backed" />
        <path d="M16.6 11.4l2.4 2.4" />
      </g>
    </>
  ),
  // A folder with a plus that settles into it.
  folder: (
    <>
      <Ink d={FOLDER} />
      <g className="part loop-pulse">
        <Ink d="M12 11.3v5.4" i={1} />
        <Ink d="M9.3 14h5.4" i={2} />
      </g>
    </>
  ),
  // A sheet carried along an arrow.
  move: (
    <>
      <Ink d="M4 18.6h15" />
      <Ink d="M16.3 15.9l2.7 2.7-2.7 2.7" i={1} />
      <path d={box(4, 5.4, 7, 8.6, 1.6)} className="part loop-travel" />
    </>
  ),
  // One sheet, and a second that slides out from behind it.
  copy: (
    <>
      <Ink d={box(4.5, 3.8, 10, 12.2, 2.2)} />
      <path d={box(9.5, 8, 10, 12.2, 2.2)} className="part backed loop-slide" />
    </>
  ),
  // A bin whose lid lifts.
  bin: (
    <>
      <Ink d="M6.8 9l.9 9.6A1.6 1.6 0 0 0 9.3 20h5.4a1.6 1.6 0 0 0 1.6-1.4L17.2 9" />
      <Ink d="M10.4 12.2v4.4" i={2} />
      <Ink d="M13.6 12.2v4.4" i={3} />
      <g className="part loop-lid">
        <Ink d="M4.8 8h14.4" i={1} />
        <Ink d="M9.6 8V6.3a1.2 1.2 0 0 1 1.2-1.2h2.4a1.2 1.2 0 0 1 1.2 1.2V8" i={1} />
      </g>
    </>
  ),
  // A frame, and an arrow leaving it for the user's screen.
  open: (
    <>
      <Ink d="M12.5 5H7.2A2.2 2.2 0 0 0 5 7.2v9.6A2.2 2.2 0 0 0 7.2 19h9.6a2.2 2.2 0 0 0 2.2-2.2v-5.3" />
      <g className="part loop-nudge">
        <Ink d="M12.5 11.5l7-7" i={1} />
        <Ink d="M14.5 4.5h5v5" i={2} />
      </g>
    </>
  ),
  // A globe, turning.
  web: (
    <>
      <Ink d="M20.5 12a8.5 8.5 0 1 1-17 0a8.5 8.5 0 0 1 17 0z" />
      <Ink d="M3.5 12h17" i={1} />
      <path d="M12 3.5c2.2 2.3 3.4 5.3 3.4 8.5s-1.2 6.2-3.4 8.5c-2.2-2.3-3.4-5.3-3.4-8.5S9.8 5.8 12 3.5z" className="part loop-turn" />
    </>
  ),
  // A screen with its play mark, and the time running under it.
  video: (
    <>
      <Ink d={box(3, 4, 18, 12.6, 3.2)} />
      <path d="M10.5 7.6v5.4l4.6-2.7z" className="part filled loop-pulse" />
      <path d="M5 20.4h14" className="part loop-progress" />
    </>
  ),
  // Sound, as four bars that play.
  music: (
    <>
      {[
        ['M6 19v-6', 0],
        ['M10 19V8', 1],
        ['M14 19v-8', 2],
        ['M18 19V6', 3],
      ].map(([d, n]) => (
        <path key={d} d={d as string} className="part bar loop-bar" style={{ '--n': n } as React.CSSProperties} />
      ))}
    </>
  ),
  // An envelope whose flap works.
  mail: (
    <>
      <Ink d={box(3, 6, 18, 13, 2.6)} />
      <g className="part loop-flap">
        <Ink d="M3.8 8.4l8.2 5.8 8.2-5.8" i={1} />
      </g>
    </>
  ),
  // Between steps: a thought, rising from two small bubbles, its dots counted off as it is worked out.
  think: (
    <>
      <Ink d={box(4.5, 3, 16.5, 11, 5.5)} />
      <Ink d="M8.4 17.6a1.5 1.5 0 1 1-3 0a1.5 1.5 0 0 1 3 0z" i={1} />
      <circle cx="3.6" cy="20.9" r="0.85" className="dot" />
      {[9.2, 12.75, 16.3].map((x, n) => (
        <circle key={x} cx={x} cy="8.5" r="1.05" className="dot loop-count" style={{ '--n': n } as React.CSSProperties} />
      ))}
    </>
  ),
  done: (
    <>
      <Ink d={RING} />
      <Ink d="M7.7 12.4l3 3 5.7-6.2" i={2} />
    </>
  ),
  failed: (
    <>
      <Ink d={RING} />
      <Ink d="M12 7.6v5.2" i={2} />
      <circle cx="12" cy="16.2" r="1" className="dot" />
    </>
  ),
  stopped: (
    <>
      <Ink d={RING} />
      <path d={box(9, 9, 6, 6, 1.4)} className="filled" />
    </>
  ),
};

export interface ActivityIconProps {
  kind: IconKind;
  /** The work is going on: the drawing keeps moving. */
  live?: boolean;
  /** Draw it stroke by stroke as it appears (the default); false for a mark that should simply be there. */
  drawn?: boolean;
  size?: number;
  className?: string;
}

export const ActivityIcon: React.FC<ActivityIconProps> = ({ kind, live = false, drawn = true, size = 24, className = '' }) => (
  // Keyed by kind: a change of work is a new drawing, drawn from its first stroke.
  <svg key={kind} viewBox="0 0 24 24" width={size} height={size} className={`laava-ink ${className}`} data-kind={kind} data-live={live} data-drawn={drawn} aria-hidden focusable="false">
    {DRAWINGS[kind]}
  </svg>
);
