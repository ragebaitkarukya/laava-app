import { describe, expect, it } from 'vitest';
import { parseLenient } from '../../src/lib/diagram/stream';
import { withPoints } from '../../src/lib/diagram/layouts/drawing';

// Slips the free models made on 2026-11-16 (gemini-3-flash-preview), each of which lost whole parts of a drawing.
describe('drawing lines the models get slightly wrong', () => {
  it('puts a named centre and its numbers back inside their brackets', () => {
    const line = '{"t":"part","id":"vacuole","shapes":[{"ellipse":"vac_c",110,85,10,"fill":true},{"circle":"nuc_c",28}]}';
    expect(parseLenient(line)).toEqual({ t: 'part', id: 'vacuole', shapes: [{ ellipse: ['vac_c', 110, 85, 10], fill: true }, { circle: ['nuc_c', 28] }] });
  });

  it('reads a squircle, star or superformula with its numbers packed into one list', () => {
    const points = new Map([['center', [300, 190] as [number, number]]]);
    const part = withPoints({ id: 'wall', shapes: [{ squircle: ['center', [380, 260], 6] }, { star: [100, 100, 12, 60, 48] }, { superformula: [50, 50, 70] }] }, points, new Set()) as { shapes: Record<string, unknown>[] };
    expect(part.shapes[0]).toMatchObject({ squircle: [300, 190], size: [380, 260], k: 6 });
    expect(part.shapes[1]).toMatchObject({ star: [100, 100], n: 12, radii: [60, 48] });
    expect(part.shapes[2]).toMatchObject({ superformula: [50, 50], size: 70 });
  });

  it('takes a colour by name as its tone, and keeps no label for a part whose every shape was lost', () => {
    const points = new Map<string, [number, number]>();
    expect(withPoints({ id: 'a', tone: 'ink', shapes: [] }, points, new Set())).toMatchObject({ tone: 'muted' });
    expect(withPoints({ id: 'b', tone: 'sparkly', shapes: [] }, points, new Set())).not.toHaveProperty('tone');
    const lost = withPoints({ id: 'c', text: 'Cell wall', shapes: [{ circle: ['nowhere', 20] }] }, points, new Set()) as Record<string, unknown>;
    expect(lost).not.toHaveProperty('text');
    // A region is drawn with no shapes on purpose, and keeps its label.
    expect(withPoints({ id: 'd', text: 'Cytoplasm', shapes: [] }, points, new Set())).toMatchObject({ text: 'Cytoplasm' });
  });
});
