/**
 * The jobs in hand, on Home, as a deck of cards: one in front, the ones asked
 * before and after it leaning out behind it on either side. A new job comes to
 * the front; a click on a card behind (or on its dot) brings that one forward.
 * Only transforms and opacity move, so turning the deck lays nothing out again.
 */

import React, { useEffect, useState } from 'react';
import type { AgentHub, AgentJob } from '../../lib/agents/agent-hub';
import { JobCard } from './JobTrack';
import { jobColour, jobTitle } from './useAgents';

export const JobCarousel: React.FC<{ hub: AgentHub; jobs: readonly AgentJob[] }> = ({ hub, jobs }) => {
  const newest = jobs[jobs.length - 1]?.id;
  const [frontId, setFrontId] = useState(newest);
  useEffect(() => setFrontId(newest), [newest]);
  // The card in front may have left Home (its minute was up): the newest takes its place.
  const at = jobs.findIndex((job) => job.id === frontId);
  const front = at < 0 ? jobs.length - 1 : at;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="laava-deck" role="list" aria-label="Jobs">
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
