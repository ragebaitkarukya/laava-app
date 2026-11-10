import { describe, it, expect } from 'vitest';
import { clampPosition } from '../../src/components/ui/useDraggable.ts';

describe('clampPosition', () => {
  const size = { w: 680, h: 520 };
  const viewport = { w: 1920, h: 1080 };

  it('leaves an in-bounds position alone', () => {
    expect(clampPosition({ x: 400, y: 200 }, size, viewport)).toEqual({ x: 400, y: 200 });
  });

  it('keeps the whole card inside the window with an 8 px margin', () => {
    expect(clampPosition({ x: -300, y: -50 }, size, viewport)).toEqual({ x: 8, y: 8 });
    expect(clampPosition({ x: 5000, y: 5000 }, size, viewport)).toEqual({ x: 1920 - 680 - 8, y: 1080 - 520 - 8 });
  });

  it('pins a card larger than the window to the top-left margin so its title bar stays reachable', () => {
    expect(clampPosition({ x: 300, y: 300 }, size, { w: 600, h: 400 })).toEqual({ x: 8, y: 8 });
  });
});
