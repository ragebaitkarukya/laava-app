import { describe, it, expect } from 'vitest';
import { CLOSE_AFTER_MS, HOME_HEIGHT, homeHeight, islandView, OPEN_AFTER_MS, SHAPES } from '../../src/components/island/Island.tsx';
import { HOME_ROWS_MAX, homeJobs } from '../../src/components/island/IslandViews.tsx';
import { jobActivity } from '../../src/components/agents/ActivityIcon.tsx';
import { jobTitle } from '../../src/components/agents/useAgents.ts';
import type { AgentJob, AgentStep } from '../../src/lib/agents/agent-hub.ts';
import { GROW, SHRINK, stepSpring } from '../../src/components/island/islandMotion.ts';
import { DEFAULT_SETTINGS, readSettings } from '../../src/lib/settings.ts';

describe('which view the island shows', () => {
  const closed = { surface: 'hidden' as const, tab: 'home' as const, notice: false, busy: false };

  it('is only the bead when nothing is going on', () => {
    expect(islandView(closed)).toBe('bead');
  });

  it('shows one line of status while something is at work, even after it was put away', () => {
    expect(islandView({ ...closed, busy: true })).toBe('pill');
    expect(islandView({ ...closed, surface: 'capsule' })).toBe('pill');
  });

  it('shows a finished job in place of the status line', () => {
    expect(islandView({ ...closed, busy: true, notice: true })).toBe('notice');
  });

  it('once open, shows the view it was last on, whatever else is happening', () => {
    expect(islandView({ surface: 'expanded', tab: 'settings', notice: true, busy: true })).toBe('settings');
    expect(islandView({ ...closed, surface: 'expanded' })).toBe('home');
    expect(islandView({ ...closed, surface: 'expanded', tab: 'chat' })).toBe('chat');
  });

  it('waits for the pointer to rest before opening, and for a second after it leaves before closing', () => {
    expect(OPEN_AFTER_MS).toBeGreaterThanOrEqual(200); // passing over the bar must not open it
    expect(OPEN_AFTER_MS).toBeLessThanOrEqual(350);
    expect(CLOSE_AFTER_MS).toBeGreaterThanOrEqual(800);
  });
});

describe('how a job is named', () => {
  const named = (request: string) => jobTitle({ request } as AgentJob);

  it('uses what was asked, without the greeting, as one short line', () => {
    expect(named('hey laava, open chrome and play the latest video by wemmbu')).toBe('Open chrome and play the latest video by wemmbu');
    expect(named('Laava: make a folder')).toBe('Make a folder');
    expect(named('open spotify')).toBe('Open spotify');
    expect(named('find every pdf in my downloads folder and move them all into a new folder')).toBe('Find every pdf in my downloads folder and move them…');
  });

});

/** Runs a spring from one value to another at 100 frames a second and reports how it travelled. */
function travel(from: number, to: number, spring: typeof GROW) {
  let value = from;
  let velocity = 0;
  let furthest = from;
  let settledAt: number | null = null;
  let at300ms = from;
  for (let frame = 1; frame <= 200; frame++) {
    [value, velocity] = stepSpring(value, velocity, to, spring, 0.01);
    furthest = to > from ? Math.max(furthest, value) : Math.min(furthest, value);
    if (settledAt === null && Math.abs(to - value) < 0.5 && Math.abs(velocity) < 4) settledAt = frame * 10;
    if (frame === 30) at300ms = value;
  }
  return { end: value, overshoot: Math.abs(furthest - to), settledAt, offBy: Math.abs(to - at300ms) };
}

describe("the island's springs", () => {
  it('opens from the bead to the chat quickly, with at most a hint of settle', () => {
    const height = travel(SHAPES.bead.h, SHAPES.chat.h, GROW);
    expect(height.end).toBeCloseTo(SHAPES.chat.h, 1);
    expect(height.settledAt).toBeLessThanOrEqual(350); // ms
    expect(height.overshoot).toBeLessThan(SHAPES.chat.h * 0.02); // under 2% past its size
  });

  it('closes without going past the bead (a 9 px bar must never turn inside out)', () => {
    const height = travel(SHAPES.settings.h, SHAPES.bead.h, SHRINK);
    expect(height.end).toBeCloseTo(SHAPES.bead.h, 1);
    expect(height.overshoot).toBeLessThan(0.5);
    expect(height.offBy).toBeLessThan(3); // to the eye it has arrived by 0.3 s
    expect(height.settledAt).toBeLessThanOrEqual(500);
  });

  it('carries on from where it is when the target changes half-way', () => {
    let value = SHAPES.bead.w;
    let velocity = 0;
    for (let i = 0; i < 8; i++) [value, velocity] = stepSpring(value, velocity, SHAPES.settings.w, GROW, 0.01);
    expect(velocity).toBeGreaterThan(0);
    // The speed it had is not thrown away: the next frame is further out than it would be from a standstill.
    const [next] = stepSpring(value, velocity, SHAPES.bead.w, SHRINK, 0.01);
    const [fromRest] = stepSpring(value, 0, SHAPES.bead.w, SHRINK, 0.01);
    expect(next).toBeGreaterThan(fromRest);
  });
});

describe('saved settings', () => {
  it('fall back to the defaults when nothing or nonsense was saved', () => {
    expect(readSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(readSettings('nonsense')).toEqual(DEFAULT_SETTINGS);
  });

  it('keep what is of the right kind and drop what is not', () => {
    const settings = readSettings({ userName: 'Manas', openOnHover: false, notifyWhenDone: 'yes', agentsEnabled: { no: 1 }, somethingOld: 'light' });
    expect(settings).toEqual({ ...DEFAULT_SETTINGS, userName: 'Manas', openOnHover: false });
  });

  it('pick up the name given during onboarding', () => {
    expect(readSettings({ companionName: 'AskLaava', keybind: 'Alt + Space', userName: 'Manas', userContext: 'designer' })).toMatchObject({ userName: 'Manas', userContext: 'designer' });
  });
});

describe('the jobs Home shows', () => {
  const job = (id: number, status: AgentJob['status'], endedSecondsAgo = 0, now = 1_000_000): AgentJob =>
    ({ id, request: `job ${id}`, status, apps: [], steps: [], result: null, startedAt: now - endedSecondsAgo * 1000 - 2000, durationMs: status === 'running' ? null : 2000 }) as AgentJob;

  it('are every running job, and any that ended within the last minute, in the order asked', () => {
    const now = 1_000_000;
    const jobs = [job(1, 'done', 90), job(2, 'running'), job(3, 'failed', 20), job(4, 'done', 61), job(5, 'running')];
    expect(homeJobs(jobs, now).map((j) => j.id)).toEqual([2, 3, 5]);
    expect(homeJobs([], now)).toEqual([]);
  });

  it('make Home one row taller each, starting from the greeting alone', () => {
    expect(homeHeight(0)).toBe(HOME_HEIGHT.idle);
    expect(homeHeight(1)).toBeGreaterThan(HOME_HEIGHT.idle + 80);
    expect(homeHeight(3) - homeHeight(2)).toBe(homeHeight(2) - homeHeight(1));
    // The tallest Home still fits the stage the island is cut from.
    expect(homeHeight(HOME_ROWS_MAX)).toBeLessThanOrEqual(SHAPES.settings.h);
  });
});

describe("a job's drawing", () => {
  const step = (kind: AgentStep['kind'], status: AgentStep['status']): AgentStep => ({ id: 1, label: 'x', status, kind, detail: null, endedAtMs: null });
  const job = (status: AgentJob['status'], steps: AgentStep[]): AgentJob => ({ id: 1, request: 'r', status, apps: [], steps, result: null, startedAt: 0, durationMs: null });

  it('is the work of the step that is running', () => {
    expect(jobActivity(job('running', [step('search', 'done'), step('write', 'running')]))).toBe('write');
    expect(jobActivity(job('running', [step('music', 'running')]))).toBe('music');
  });

  it('is "working out the next step" before the first step and between steps', () => {
    expect(jobActivity(job('running', []))).toBe('think');
    expect(jobActivity(job('running', [step('search', 'done')]))).toBe('think');
    expect(jobActivity(job('running', [step('bin', 'failed')]))).toBe('think');
  });

  it('is how the job ended, once it has', () => {
    expect(jobActivity(job('done', [step('open', 'done')]))).toBe('done');
    expect(jobActivity(job('failed', [step('close', 'failed')]))).toBe('failed');
    expect(jobActivity(job('stopped', [step('move', 'failed')]))).toBe('stopped');
  });
});
