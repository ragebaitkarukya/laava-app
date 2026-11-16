import { describe, it, expect, afterEach, vi } from 'vitest';
import { playSound, SOUNDS, type Sound } from '../../src/lib/sounds.ts';
import { settingsStore } from '../../src/lib/settings.ts';
import { AgentHub } from '../../src/lib/agents/agent-hub.ts';

describe("AskLaava's sounds", () => {
  it('are short and quiet, and say what happened by their shape', () => {
    for (const [name, tones] of Object.entries(SOUNDS)) {
      const length = Math.max(...tones.map((t) => t.at + t.ms));
      expect(length, `${name} length`).toBeLessThanOrEqual(360);
      // Low tones (onboarding's thumps) are felt more than heard: the ear is far less sensitive down there, so they are given more.
      for (const tone of tones) expect(tone.gain, `${name} loudness`).toBeLessThanOrEqual(tone.hz < 200 ? 0.35 : 0.06);
    }
    expect(SOUNDS.tap).toHaveLength(1);
    expect(SOUNDS.start[1].hz).toBeGreaterThan(SOUNDS.start[0].hz); // starting: up
    expect(SOUNDS.done[1].hz).toBeGreaterThan(SOUNDS.done[0].hz); // done: up, and brighter than the start
    expect(SOUNDS.done[1].hz).toBeGreaterThan(SOUNDS.start[1].hz);
    expect(SOUNDS.fail[1].hz).toBeLessThan(SOUNDS.fail[0].hz); // could not: down
  });

  describe('playing', () => {
    let started = 0;
    class FakeContext {
      state = 'running';
      currentTime = 0;
      destination = {};
      createOscillator() {
        return { type: '', frequency: { value: 0, setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} }, connect: (node: unknown) => node, start: () => void started++, stop: () => {} };
      }
      createGain() {
        return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setValueCurveAtTime() {} }, connect: (node: unknown) => node };
      }
      sampleRate = 8000;
      createBuffer(_channels: number, length: number) {
        const data = new Float32Array(length);
        return { getChannelData: () => data };
      }
      createBufferSource() {
        return { buffer: null, connect: (node: unknown) => node, start: () => void started++, stop: () => {} };
      }
      createBiquadFilter() {
        return { type: '', Q: { value: 0 }, frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (node: unknown) => node };
      }
    }

    // Owner, 2026-11-16: an eraser rubbing a sketch away, then a whoosh, on Vanish and on closing a SlipPad or a 3D card.
    // Then: "very harsh, distorted", and of the next, "two parts ... one continuous smooth shot ... more soft".
    it('erases in one soft, continuous stroke, nothing bright', async () => {
      const { ERASE } = await import('../../src/lib/sounds.ts');
      vi.stubGlobal('AudioContext', FakeContext);
      started = 0;
      playSound('erase');
      expect(started).toBe(1); // one stroke, one sound
      expect(ERASE.from).toBeLessThanOrEqual(1100);
      expect(ERASE.to).toBeLessThan(ERASE.from);
      expect(ERASE.gain).toBeLessThanOrEqual(0.04);
      expect(ERASE.ms).toBeLessThanOrEqual(700);
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      settingsStore.set({ sounds: true });
      started = 0;
    });

    it('plays every tone of the sound', () => {
      vi.stubGlobal('AudioContext', FakeContext);
      for (const sound of Object.keys(SOUNDS) as Sound[]) {
        started = 0;
        playSound(sound);
        expect(started, sound).toBe(SOUNDS[sound].length);
      }
    });

    it('plays nothing when sounds are turned off in Settings', () => {
      vi.stubGlobal('AudioContext', FakeContext);
      settingsStore.set({ sounds: false });
      playSound('done');
      expect(started).toBe(0);
    });

    it('never throws where there is no sound to be had', () => {
      vi.stubGlobal('AudioContext', undefined);
      expect(() => playSound('tap')).not.toThrow();
      vi.stubGlobal('AudioContext', class { constructor() { throw new Error('no audio device'); } });
      expect(() => playSound('tap')).not.toThrow();
    });
  });

  it('a job says when it starts and when it ends, which is what the notes follow', async () => {
    const hub = new AgentHub(async () => ({ message: { role: 'assistant', content: 'Done.' }, text: 'Done.', calls: [], model: 'fake', ms: 1 }), []);
    const heard: string[] = [];
    hub.on('started', (job) => heard.push(`started ${job.id}`));
    const finished = new Promise<void>((resolve) => hub.on('finished', (job) => (heard.push(`finished ${job.status}`), resolve())));
    hub.start('do it');
    await finished;
    expect(heard).toEqual(['started 1', 'finished done']);
  });
});
