/**
 * Live 3D: the model being built, as a store the card and the island's status read. Starting another build stops
 * the one before and clears what it built: the card never shows the last model under "Building…" (owner, 2026-11-15:
 * a fighter jet stood on the card while a p-n junction was being built).
 */

import type { SceneLine } from './protocol';
import { streamScene, type SceneResult, type SceneTurn } from './stream';

export type Scene3DStatus = 'idle' | 'building' | 'done' | 'failed' | 'cancelled';

export interface Scene3DSnapshot {
  /** One more for every build. */
  id: number;
  status: Scene3DStatus;
  lines: readonly SceneLine[];
  title: string | null;
  error: string | null;
}

const INITIAL: Scene3DSnapshot = { id: 0, status: 'idle', lines: [], title: null, error: null };

export class Scene3DController {
  private snapshot: Scene3DSnapshot = INITIAL;
  private readonly listeners = new Set<() => void>();
  private abort: AbortController | null = null;

  constructor(private readonly stream: typeof streamScene = streamScene) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): Scene3DSnapshot => this.snapshot;

  /** Builds what the latest message asks about. `seen`: what AskLaava saw on the screen; `turn`: what it is counted with. */
  start(history: readonly SceneTurn[], seen?: string, turn?: string): void {
    this.cancel();
    const controller = new AbortController();
    this.abort = controller;
    const id = this.snapshot.id + 1;
    this.update({ id, status: 'building', lines: [], title: null, error: null });
    const lines: SceneLine[] = [];
    const current = () => this.snapshot.id === id && !controller.signal.aborted;
    this.stream(history, {
      signal: controller.signal,
      seen,
      turn,
      onLine: (line) => {
        if (!current()) return;
        lines.push(line);
        this.update({ lines: [...lines], ...(line.t === 'scene' ? { title: line.title } : {}) });
      },
    })
      .then((result: SceneResult) => {
        if (!current()) return;
        (globalThis as { __lastScene3D?: SceneResult }).__lastScene3D = result;
        if (result.issues.length) console.warn('[3D] lines skipped', result.issues);
        this.abort = null;
        this.update(result.built ? { status: 'done' } : { status: 'failed', error: "Couldn't build this one in 3D. The model service didn't return a usable model." });
      })
      .catch((err: Error) => {
        if (!current()) return;
        console.warn('[3D] build failed:', err.message);
        this.abort = null;
        this.update({ status: 'failed', error: "Couldn't build this one in 3D. The model service didn't respond." });
      });
  }

  /** Stops a build; what is built stays. */
  cancel(): void {
    if (!this.abort) return;
    this.abort.abort();
    this.abort = null;
    if (this.snapshot.status === 'building') this.update({ status: 'cancelled' });
  }

  private update(patch: Partial<Scene3DSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }
}
