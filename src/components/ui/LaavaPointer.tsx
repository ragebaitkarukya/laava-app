/**
 * AskLaava's cursor, wherever it appears (the introduction, the SlipPad's pen, the pen on the screen): an equilateral
 * triangle with rounded corners and gently bowed sides, pointing up and to the left, in a glossy pearl with no outline that "pops out
 * shiny" (owner, 2026-11-14 and 2026-11-16). One cursor everywhere, so a lesson moving from the screen to the SlipPad
 * is visibly the same hand.
 */

import { useId } from 'react';

/** Where the tip is inside the 24 x 24 drawing: that point is where the cursor is. */
export const POINTER_TIP = { x: 4, y: 4 };

const SHAPE = 'M5.13 3.57 Q11.89 4.55 18.23 7.07 Q20.36 7.64 18.8 9.2 Q14.57 14.57 9.2 18.8 Q7.64 20.36 7.07 18.23 Q4.55 11.89 3.57 5.13 Q3 3 5.13 3.57 Z';

export function LaavaPointer({ size = 24 }: { size?: number }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" style={{ overflow: 'visible', filter: 'drop-shadow(0 1px 1.5px rgb(0 0 0 / 30%)) drop-shadow(0 2px 5px rgb(0 0 0 / 22%))' }} aria-hidden>
      <defs>
        {/* Pearl: white at the tip, rose, then sky at the far corners. */}
        <linearGradient id={`${id}-pearl`} x1="3" y1="3" x2="19" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.4" stopColor="#f7b6d6" />
          <stop offset="1" stopColor="#7fbdf0" />
        </linearGradient>
        {/* The shine: a soft white sheen along the upper edge. */}
        <linearGradient id={`${id}-shine`} x1="4" y1="4" x2="12" y2="12" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* No outline (owner, 2026-11-16: "do not add black borders around it"): the soft shadow keeps it visible on white. */}
      <path d={SHAPE} fill={`url(#${id}-pearl)`} />
      <path d="M6.2 5.1 Q11 5.9 15.6 7.7 Q11.2 9.4 7.6 12.8 Q6.6 8.9 6.2 5.1 Z" fill={`url(#${id}-shine)`} />
      <circle cx="6.4" cy="6.2" r="0.9" fill="#ffffff" opacity="0.9" />
    </svg>
  );
}
