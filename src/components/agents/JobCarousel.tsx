/**
 * The jobs in hand, on Home, as a deck of cards: one in front, the ones asked
 * before and after it leaning out behind it on either side. A new job comes to
 * the front; a click on a card behind (or on its dot) brings that one forward.
 * Only transforms and opacity move, so turning the deck lays nothing out again.
 */

import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import type { AgentHub, AgentJob } from '../../lib/agents/agent-hub';
import { JobCard } from './JobTrack';
import { jobColour, jobTitle } from './useAgents';

gsap.registerPlugin(useGSAP);

/** How far the front card leans towards the pointer, in degrees: enough to feel like a thing with thickness, no more. */
const TILT = { side: 9, up: 7 };

export const JobCarousel: React.FC<{ hub: AgentHub; jobs: readonly AgentJob[] }> = ({ hub, jobs }) => {
  const newest = jobs[jobs.length - 1]?.id;
  const [frontId, setFrontId] = useState(newest);
  useEffect(() => setFrontId(newest), [newest]);
  // The card in front may have left Home (its minute was up): the newest takes its place.
  const at = jobs.findIndex((job) => job.id === frontId);
  const front = at < 0 ? jobs.length - 1 : at;

  // The front card leans towards the pointer while the pointer is over the deck, and comes back to rest when it leaves.
  // Only for a real pointer, and not for someone who asked for less motion. It follows the hand, so it must be
  // interruptible at every frame: GSAP's quickTo retargets from wherever the card is.
  const deckRef = useRef<HTMLDivElement>(null);
  useGSAP(
    () => {
      const deck = deckRef.current;
      const card = deck?.querySelector<HTMLElement>('.laava-deck-card[data-front="true"] .laava-card');
      if (!deck || !card) return;
      if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      gsap.set(card, { transformPerspective: 800 });
      const lean = { duration: 0.45, ease: 'power3.out' };
      const sideways = gsap.quickTo(card, 'rotationY', lean);
      const upDown = gsap.quickTo(card, 'rotationX', lean);
      const follow = (event: PointerEvent) => {
        const box = card.getBoundingClientRect();
        const x = gsap.utils.clamp(-0.5, 0.5, (event.clientX - box.left) / box.width - 0.5);
        const y = gsap.utils.clamp(-0.5, 0.5, (event.clientY - box.top) / box.height - 0.5);
        sideways(x * 2 * TILT.side);
        upDown(-y * 2 * TILT.up);
      };
      const rest = () => {
        sideways(0);
        upDown(0);
      };
      deck.addEventListener('pointermove', follow);
      deck.addEventListener('pointerleave', rest);
      return () => {
        deck.removeEventListener('pointermove', follow);
        deck.removeEventListener('pointerleave', rest);
      };
    },
    { dependencies: [jobs[front]?.id], scope: deckRef, revertOnUpdate: true }
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={deckRef} className="laava-deck" role="list" aria-label="Jobs">
        {jobs.map((job, i) => (
          <div
            key={job.id}
            role="listitem"
            className="laava-deck-card"
            data-front={i === front}
            data-near={Math.abs(i - front) <= 1}
            style={{ '--o': i - front, '--d': Math.abs(i - front) } as React.CSSProperties}
            onClick={i === front ? undefined : () => setFrontId(job.id)}
          >
            <JobCard hub={hub} job={job} front={i === front} />
          </div>
        ))}
      </div>
      {jobs.length > 1 && (
        <div className="laava-deck-dots">
          {jobs.map((job, i) => (
            <button key={job.id} type="button" aria-label={`Show: ${jobTitle(job)}`} aria-current={i === front} style={{ '--job': jobColour(job) } as React.CSSProperties} onClick={() => setFrontId(job.id)} />
          ))}
        </div>
      )}
    </div>
  );
};
