/**
 * The jobs in hand, on Home, as a Cover Flow (owner, 2026-11-15): the job in front faces you, the ones asked before
 * and after it turn away on either side and sink into the island's dark. A new job comes to the front; drag, scroll
 * sideways, use the arrow keys, click a card behind or its dot to bring that one forward. Each cover is the job's
 * live card, so its buttons (Stop, Allow) work where it stands (components/ui/cover-flow.tsx draws no picture for it).
 */

import React, { useEffect, useMemo, useState } from 'react';
import type { AgentHub, AgentJob } from '../../lib/agents/agent-hub';
import { CoverFlow } from '../ui/cover-flow';
import { JobCard } from './JobTrack';
import { jobColour, jobTitle } from './useAgents';

/** The island's own dark where the deck stands (the bottom of its gradient, --laava-panel): the covers sink into it. */
const STAGE = '#171718';

const STATE: Record<AgentJob['status'], string> = { running: 'Working', done: 'Done', failed: "Couldn't finish", stopped: 'Stopped' };

export const JobCarousel: React.FC<{ hub: AgentHub; jobs: readonly AgentJob[] }> = ({ hub, jobs }) => {
  const newest = jobs[jobs.length - 1]?.id;
  const [frontId, setFrontId] = useState(newest);
  useEffect(() => setFrontId(newest), [newest]);
  // The card in front may have left Home (its minute was up): the newest takes its place.
  const at = jobs.findIndex((job) => job.id === frontId);
  const front = at < 0 ? jobs.length - 1 : at;

  const items = useMemo(
    () =>
      jobs.map((job, i) => ({
        key: job.id,
        title: jobTitle(job),
        subtitle: STATE[job.status],
        content: <JobCard hub={hub} job={job} front={i === front} />,
      })),
    [jobs, hub, front]
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1">
        <CoverFlow
          items={items}
          index={front}
          onIndexChange={(i) => setFrontId(jobs[i]?.id)}
          loop={false}
          showCaptions={false}
          wheel={false}
          sway={0.5}
          stageColor={STAGE}
          // No grey panel behind the cards (owner, 2026-11-16): they stand on the island itself.
          stage={false}
          pageColor="transparent"
          accent="rgb(255 255 255 / 55%)"
          ariaLabel="Jobs"
          style={{ minHeight: 0, aspectRatio: 'auto' }}
        />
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
