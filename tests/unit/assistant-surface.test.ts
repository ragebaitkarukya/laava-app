import { describe, it, expect } from 'vitest';
import { surfaceReducer, type SurfaceMode, type SurfaceAction } from '../../src/lib/assistant-surface.ts';

const run = (start: SurfaceMode, ...actions: SurfaceAction['type'][]) =>
  actions.reduce<SurfaceMode>((m, type) => surfaceReducer(m, { type } as SurfaceAction), start);

describe('assistant surface reducer', () => {
  it('opens to the panel from anywhere', () => {
    expect(run('hidden', 'open')).toBe('expanded');
    expect(run('capsule', 'open')).toBe('expanded');
  });

  it('Escape steps down one level at a time: panel -> capsule -> hidden', () => {
    expect(run('expanded', 'escape')).toBe('capsule');
    expect(run('expanded', 'escape', 'escape')).toBe('hidden');
    expect(run('hidden', 'escape')).toBe('hidden');
  });

  it('collapse only affects the panel', () => {
    expect(run('expanded', 'collapse')).toBe('capsule');
    expect(run('hidden', 'collapse')).toBe('hidden');
  });

  it('close hides from any mode', () => {
    expect(run('expanded', 'close')).toBe('hidden');
    expect(run('capsule', 'close')).toBe('hidden');
  });

  it('the shortcut toggles between the panel and hidden', () => {
    expect(run('hidden', 'toggle')).toBe('expanded');
    expect(run('capsule', 'toggle')).toBe('expanded');
    expect(run('expanded', 'toggle')).toBe('hidden');
  });
});
