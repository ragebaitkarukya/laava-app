import { describe, it, expect, afterEach } from 'vitest';
import { areaOf, focusArea, FOCUS_NOTE, MIN_BRUSH } from '../../src/lib/focus-area.ts';
import { buildLaavaMessages } from '../../src/lib/laava-persona.ts';

const SCREEN = { w: 1920, h: 1080 };

describe('the part of the screen a brush marks', () => {
  it('is the box around everything the brush passed, a little enlarged', () => {
    const area = areaOf([[400, 300], [520, 310], [600, 420], [450, 380]], SCREEN)!;
    expect(area).toEqual({ x: 386, y: 286, w: 228, h: 148 });
  });

  it('stays on the screen', () => {
    expect(areaOf([[2, 3], [300, 200]], SCREEN)).toMatchObject({ x: 0, y: 0 });
    const corner = areaOf([[1800, 900], [1919, 1079]], SCREEN)!;
    expect(corner.x + corner.w).toBeLessThanOrEqual(SCREEN.w);
    expect(corner.y + corner.h).toBeLessThanOrEqual(SCREEN.h);
  });

  it('is nothing for a click or a twitch: that clears the mark instead', () => {
    expect(areaOf([[500, 500]], SCREEN)).toBeNull();
    expect(areaOf([[500, 500], [500 + MIN_BRUSH - 1, 500 + MIN_BRUSH - 1]], SCREEN)).toBeNull();
    expect(areaOf([], SCREEN)).toBeNull();
    // Long in one direction is a brush (underlining a line of text).
    expect(areaOf([[500, 500], [900, 504]], SCREEN)).not.toBeNull();
  });
});

describe('the marked area', () => {
  afterEach(() => focusArea.set(null));

  it('stays until it is cleared, and tells whoever listens', () => {
    let told = 0;
    const stop = focusArea.subscribe(() => told++);
    focusArea.set({ x: 1, y: 2, w: 300, h: 200 });
    expect(focusArea.get()).toEqual({ x: 1, y: 2, w: 300, h: 200 });
    focusArea.set(null);
    expect(focusArea.get()).toBeNull();
    expect(told).toBe(2);
    stop();
  });

  it('the model is told its picture is only the marked part', () => {
    const [system] = buildLaavaMessages([{ role: 'user', content: 'what does this say?' }], { turnNote: FOCUS_NOTE, screenSnapshot: 'data:image/jpeg;base64,AAAA' });
    expect(system.content).toContain('only the part of the screen the user marked');
  });
});
