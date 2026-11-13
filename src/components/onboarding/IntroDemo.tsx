/**
 * What the screen shows while the introduction is spoken: for each line, the
 * thing it talks about, acted out. The pictures are the app's own interface
 * (public/onboarding/*.png, made by scripts/record-assets.mjs); the rest is a
 * small stage of the screen drawn here: the island at its top, a pointer, the
 * colour trail of Alt and the brush.
 *
 * Each scene loops while its lines are said, and a new scene comes up as the
 * last one goes. Only transforms, opacity and clip-path move.
 */

import React from 'react';

export type Scene = 'mark' | 'top' | 'hover' | 'ask' | 'draw' | 'brush' | 'jobs' | 'careful' | 'end';

/** The scene for each line of INTRO_LINES (intro.ts), in order. */
export const SCENE_OF_LINE: readonly Scene[] = [
  'mark', 'mark', 'mark', // hello, the voice, one minute
  'top', 'top', // it lives up here, out of the way
  'hover', 'hover', // rest the pointer and it opens; move away and it tucks back
  'ask', 'ask', 'ask', // ask anything, type or talk, however it comes out
  'draw', 'draw', // when words are not enough it draws, a heart part by part
  'brush', 'brush', 'brush', // stuck on something? Alt and brush; only that part
  'jobs', 'jobs', 'jobs', 'jobs', // it does things; ask and get on; it tells you when done
  'careful', 'careful', // it can make mistakes
  'end', // it's all yours
];

export const sceneAt = (line: number): Scene => SCENE_OF_LINE[Math.min(line, SCENE_OF_LINE.length - 1)] ?? 'end';

/** A small screen: a dark frame with the island's bar at the top. */
function Screen({ children, open = false }: { children?: React.ReactNode; open?: boolean }) {
  return (
    <div className="demo-screen" aria-hidden>
      <span className="demo-island" data-open={open} />
      {children}
    </div>
  );
}

function Pointer({ className }: { className: string }) {
  return (
    <svg className={`demo-pointer ${className}`} viewBox="0 0 22 26" width="18" height="22" aria-hidden>
      <path d="M2 2l0 19 5-4.6 3.4 7.6 3-1.4-3.4-7.4 7 0z" fill="#fff" stroke="#111" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

export const IntroDemo: React.FC<{ scene: Scene }> = ({ scene }) => (
  <div className="demo" key={scene} data-scene={scene}>
    {scene === 'top' && (
      <Screen>
        <span className="demo-arrow">↑</span>
      </Screen>
    )}
    {scene === 'hover' && (
      <Screen open>
        <Pointer className="demo-pointer-hover" />
      </Screen>
    )}
    {scene === 'ask' && <img className="demo-shot" src="/onboarding/island-chat-answer.png" alt="" />}
    {scene === 'draw' && <img className="demo-shot demo-shot-draw" src="/onboarding/drawing-heart-card.png" alt="" />}
    {scene === 'brush' && (
      <Screen>
        <span className="demo-key">Alt</span>
        <svg className="demo-trail" viewBox="0 0 300 120" aria-hidden>
          <defs>
            <linearGradient id="demo-trail-colours" x1="0" x2="1">
              <stop offset="0" stopColor="#faedcb" />
              <stop offset="0.35" stopColor="#c9e4de" />
              <stop offset="0.7" stopColor="#c6def1" />
              <stop offset="1" stopColor="#f2c6de" />
            </linearGradient>
          </defs>
          <path d="M40 80 C 80 30, 140 30, 170 60 S 250 100, 262 44" pathLength={1} />
        </svg>
        <span className="demo-marked" />
      </Screen>
    )}
    {scene === 'jobs' && <img className="demo-shot" src="/onboarding/island-home-deck.png" alt="" />}
    {scene === 'careful' && <p className="demo-careful">AskLaava is AI and can make mistakes.</p>}
  </div>
);
