import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { arc, asLayer, band, fitStroke, layerOf, nearEllipse, param, polar, spiral, squircle, star, wave, wavy } from '../../src/lib/diagram/curves';
import { flatten, through, withPoints } from '../../src/lib/diagram/layouts/drawing';
import { DiagramStream } from '../../src/lib/diagram/stream';
import { LESSON_SYSTEM_PROMPT } from '../../src/lib/lesson-stream';
import type { Pt } from '../../src/lib/diagram/sketch';

const near = (a: Pt, b: Pt, d = 0.5) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= d;
const bounds = (pts: Pt[]) => ({ x0: Math.min(...pts.map((p) => p[0])), x1: Math.max(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), y1: Math.max(...pts.map((p) => p[1])) });

describe('curves the engine works out (owner, 2026-11-14: "introduce complex geometrical ideas")', () => {
  it('runs a wave along a line, as high and as many times as asked', () => {
    const pts = wave([[0, 100], [200, 100]], 10, 4);
    const b = bounds(pts);
    expect(b.y0).toBeCloseTo(90, 0);
    expect(b.y1).toBeCloseTo(110, 0);
    const crossings = pts.slice(1).filter((p, i) => Math.sign(p[1] - 100) !== Math.sign(pts[i][1] - 100) && Math.abs(p[1] - 100) > 1e-6).length;
    expect(crossings).toBeGreaterThanOrEqual(7);
  });

  it('makes a band as wide as asked along its centre line, closed round it', () => {
    const pts = band([[0, 0], [100, 0]], [0, 40, 0]);
    const b = bounds(pts);
    expect(b.y1 - b.y0).toBeCloseTo(40, 0);
    expect(b.x0).toBeGreaterThan(-1);
    expect(b.x1).toBeLessThan(101);
    const capped = band([[0, 0], [100, 0]], [20, 20]);
    expect(bounds(capped).x0).toBeCloseTo(-10, 0); // a round end where it is still wide
  });

  it('winds a spiral out from r0 to r1, and bends an arc between two angles', () => {
    const s = spiral([100, 100], 5, 50, 3, 0);
    expect(near(s[0], [105, 100])).toBe(true);
    expect(near(s[s.length - 1], [150, 100])).toBe(true);
    const a = arc([0, 0], 10, 0, 90);
    expect(near(a[0], [10, 0])).toBe(true);
    expect(near(a[a.length - 1], [0, -10])).toBe(true); // 90 degrees is up the page
  });

  it('sets points round a star, a squircle between an oval and a box', () => {
    const s = star([0, 0], 6, 30, 20);
    expect(s).toHaveLength(12);
    expect(near(s[0], [0, -30])).toBe(true);
    const box = bounds(squircle([0, 0], 100, 60, 10));
    expect(box.x1 - box.x0).toBeCloseTo(100, 0);
    expect(box.y1 - box.y0).toBeCloseTo(60, 0);
  });

  it('draws a curve from a formula, and refuses anything that is not maths', () => {
    const cardioid = polar([0, 0], '40*(1-cos(t))')!;
    expect(bounds(cardioid).x0).toBeCloseTo(-80, 0);
    const spring = param([0, 0], '6*t+10*cos(t)', '10*sin(t)', 0, 37.7)!;
    expect(bounds(spring).x1).toBeGreaterThan(200);
    expect(polar([0, 0], 'process.exit()')).toBeNull();
    expect(polar([0, 0], 'x*2')).toBeNull();
    expect(param([0, 0], 'import("fs")', 't')).toBeNull();
  });

  it('puts a wave on the edge of a closed shape and closes it again', () => {
    const ring = Array.from({ length: 40 }, (_, i): Pt => [50 * Math.cos((i / 40) * Math.PI * 2), 50 * Math.sin((i / 40) * Math.PI * 2)]);
    const edge = wavy(ring, 5, 12, true);
    const radii = edge.map((p) => Math.hypot(p[0], p[1]));
    expect(Math.max(...radii)).toBeGreaterThan(53);
    expect(Math.min(...radii)).toBeLessThan(47);
  });
});

describe('outlines through points, and named points', () => {
  it('passes through every point it was given, and keeps a corner sharp', () => {
    const given: number[][] = [[0, 0], [50, -30], [100, 0, 0], [50, 40]];
    const line = flatten(through(given, true, false), 30);
    for (const p of given) expect(line.some((q) => near(q, [p[0], p[1]]))).toBe(true);
  });

  it('puts named points in, and leaves out a shape whose point was never named', () => {
    const unknown = new Set<string>();
    const points = new Map<string, Pt>([['apex', [312, 314]], ['ra', [248, 162]]]);
    const part = withPoints({ id: 'p', at: 'apex', shapes: [{ ellipse: ['ra', 36, 26, 0] }, { tube: ['ra', 'nowhere'] }, { line: ['ra', 'apex'] }] }, points, unknown) as { at: Pt; shapes: unknown[] };
    expect(part.at).toEqual([312, 314]);
    expect(part.shapes).toEqual([{ ellipse: [248, 162, 36, 26, 0] }, { line: [248, 162, 312, 314] }]);
    expect([...unknown]).toEqual(['nowhere']);
  });
});

/** Draws a drawing's lines through the real compiler; what was drawn, and every complaint. */
function compile(text: string) {
  const issues: string[] = [];
  const objects: { type: string; d?: string }[] = [];
  const stream = new DiagramStream(
    (line) => {
      const event = JSON.parse(line) as { t: string; obj?: { type: string } };
      if (event.t === 'object.add' && event.obj) objects.push(event.obj);
    },
    (issue) => issues.push(`${issue.error}: ${issue.line.slice(0, 60)}`)
  );
  stream.push(text + '\n');
  stream.end();
  return { issues, objects };
}

describe('drawings in the new language', () => {
  it('draws every curve of the test sheet without a complaint', () => {
    const { issues, objects } = compile(readFileSync('tests/fixtures/drawings/curves-sheet.ndjson', 'utf8'));
    expect(issues).toEqual([]);
    expect(objects.filter((o) => o.type === 'text').length).toBeGreaterThanOrEqual(12);
  });

  it('draws both worked examples of the instructions without a complaint', () => {
    const lines = LESSON_SYSTEM_PROMPT.split('\n');
    for (const title of ['Four chambers of the heart', 'Structure of a neuron']) {
      const from = lines.findIndex((l) => l.includes(`"text":"${title}"`));
      const to = lines.findIndex((l, i) => i > from && l.startsWith('{"t":"chips"'));
      const { issues, objects } = compile(lines.slice(from, to + 1).join('\n'));
      expect(issues, title).toEqual([]);
      expect(objects.length, title).toBeGreaterThan(10);
    }
  });
});

describe('the new curves (owner, 2026-11-14: the intestine "is just a wave", the stomach\'s lining "kind of off")', () => {
  it('packs a meander inside its box, and a band round it stays a single closed outline', async () => {
    const { meander, band } = await import('../../src/lib/diagram/curves');
    const path = meander([100, 100, 120, 90], 6);
    const b = bounds(path);
    expect(b.x0).toBeGreaterThanOrEqual(99);
    expect(b.x1).toBeLessThanOrEqual(221);
    expect(b.y1).toBeLessThanOrEqual(191);
    expect(band(path, [10]).length).toBeGreaterThan(100);
  });

  it('keeps a stomach-like band free of folds: its edge never crosses itself', async () => {
    const { band } = await import('../../src/lib/diagram/curves');
    const centre = flatten(through([[146, 62], [140, 76], [112, 80], [96, 112], [104, 146], [132, 170], [160, 170], [178, 160]], false, false), 20);
    const edge = band(centre, [10, 26, 52, 64, 62, 50, 32, 14]);
    const cross = (a: Pt, b: Pt, c: Pt, d: Pt) => {
      const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
      if (Math.abs(den) < 1e-9) return false;
      const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
      const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
      return t > 0.001 && t < 0.999 && u > 0.001 && u < 0.999;
    };
    let crossings = 0;
    for (let i = 0; i < edge.length - 1; i++) for (let j = i + 2; j < edge.length - 1; j++) if (cross(edge[i], edge[i + 1], edge[j], edge[j + 1])) crossings++;
    expect(crossings).toBe(0);
  });

  it('draws every part of the second sheet, each line within the protocol\'s 8 KB', () => {
    const issues: string[] = [];
    const sizes: number[] = [];
    const stream = new DiagramStream((line) => sizes.push(line.length), (issue) => issues.push(issue.error));
    stream.push(readFileSync('tests/fixtures/drawings/curves-sheet-2.ndjson', 'utf8') + '\n');
    stream.end();
    expect(issues).toEqual([]);
    expect(Math.max(...sizes)).toBeLessThan(8192);
  });
});

describe('what the AI wrote that the engine refused, 2026-11-14 (live trials)', () => {
  it('takes an arc written like a circle: a point\'s name and its radius', () => {
    const { issues, objects } = compile('{"t":"title","text":"Eye"}\n{"t":"card","kind":"drawing","box":[180,60,420,320]}\n{"t":"points","p":{"center":[300,190]}}\n{"t":"part","id":"retina","text":"Retina","shapes":[{"arc":["center",112],"from":-20,"to":200,"thick":true}]}');
    expect(issues).toEqual([]);
    expect(objects.some((o) => o.type === 'path')).toBe(true);
  });

  it('keeps a meander\'s tube narrower than its rows, so no run is cut away', async () => {
    const { issues, objects } = compile('{"t":"title","text":"Gut"}\n{"t":"card","kind":"drawing","box":[200,180,400,320]}\n{"t":"part","id":"si","text":"Small intestine","shapes":[{"meander":[245,210,110,80],"rows":8,"w":10}]}');
    expect(issues).toEqual([]);
    const path = objects.find((o) => o.type === 'path') as { d: string };
    const ys = (path.d.match(/-?\d+\.?\d*/g) ?? []).map(Number).filter((_, i) => i % 2 === 1);
    // All eight runs are there: the tube reaches from the top row to the bottom one.
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(60);
  });
});

describe('what gemini-3.6-flash wrote that the engine dropped, 2026-11-14', () => {
  const card = '{"t":"title","text":"Stomach"}\n{"t":"card","kind":"drawing","box":[180,60,420,320]}\n{"t":"points","p":{"a":[250,100],"b":[330,200],"c":[260,280],"fundus_top":[300,90]}}\n';

  it('reads a point name left unquoted in a list', () => {
    const { issues, objects } = compile(card + '{"t":"part","id":"wall","text":"Wall","shapes":[{"band":[a,[310,65],b,c],"widths":[16,60,30]}]}');
    expect(issues).toEqual([]);
    expect(objects.some((o) => o.type === 'path')).toBe(true);
  });

  it('reads a named point written with numbers after it', () => {
    const { issues } = compile(card + '{"t":"part","id":"pancreas","text":"Pancreas","shapes":[{"band":[[275,180],["b",185],[335,185]],"widths":[4,16,6],"fill":true}]}');
    expect(issues).toEqual([]);
  });

  it('labels a region with no shapes of its own, pointing at its spot', () => {
    const { issues, objects } = compile(card + '{"t":"part","id":"wall","text":"Wall","shapes":[{"outline":[a,b,c]}]}\n{"t":"part","id":"fundus","text":"Fundus","at":"fundus_top","shapes":[]}');
    expect(issues).toEqual([]);
    expect(objects.filter((o) => o.type === 'text').map((o) => (o as unknown as { text: string }).text)).toContain('Fundus');
  });
});

describe('lines drawn exactly, and parts that meet (owner, 2026-11-14: "geometrically perfect")', () => {
  const circle = (r: number, n = 96, c: Pt = [0, 0]): Pt[] => Array.from({ length: n }, (_, i): Pt => [c[0] + r * Math.cos((i / n) * Math.PI * 2), c[1] + r * Math.sin((i / n) * Math.PI * 2)]);
  const radius = (p: Pt) => Math.hypot(p[0], p[1]);
  const eye = circle(100);

  it('makes an almost-oval the exact oval, and leaves a box a box', () => {
    const turned = (x: number, y: number): Pt => [x * Math.cos(0.35) - y * Math.sin(0.35), x * Math.sin(0.35) + y * Math.cos(0.35)];
    const rough = Array.from({ length: 40 }, (_, i): Pt => {
      const t = (i / 40) * Math.PI * 2;
      return turned(60 * Math.cos(t) + (i % 2 ? 1.5 : -1.5), 30 * Math.sin(t));
    });
    const oval = nearEllipse(rough);
    expect(oval).not.toBeNull();
    for (const p of oval!) {
      const [x, y] = [p[0] * Math.cos(0.35) + p[1] * Math.sin(0.35), -p[0] * Math.sin(0.35) + p[1] * Math.cos(0.35)];
      expect(Math.abs(Math.hypot(x / 60, y / 30) - 1)).toBeLessThan(0.06);
    }
    expect(nearEllipse([[0, 0], [100, 0], [100, 100], [0, 100]])).toBeNull();
  });

  it('lines a part exactly parallel to its outline, over the angles asked', () => {
    const retina = layerOf(eye, 8, 90, 270);
    expect(retina.length).toBeGreaterThan(20);
    for (const p of retina) {
      expect(Math.abs(radius(p) - 92)).toBeLessThan(1);
      expect(p[0]).toBeLessThan(1);
    }
  });

  it('makes a freehand line alongside an outline its exact layer', () => {
    const freehand = Array.from({ length: 12 }, (_, i): Pt => {
      const t = Math.PI * 0.6 + (i / 11) * Math.PI * 0.8;
      const r = 91 + (i % 2 ? 1.5 : -1.5);
      return [r * Math.cos(t), r * Math.sin(t)];
    });
    const layer = asLayer(freehand, [eye]);
    expect(layer).not.toBeNull();
    const depths = layer!.map((p) => 100 - radius(p));
    expect(Math.max(...depths) - Math.min(...depths)).toBeLessThan(1);
  });

  it('keeps detail drawn mostly inside a part inside it, cut at its edge', () => {
    const pieces = fitStroke([[0, 0], [130, 0]], [eye], 'detail');
    expect(pieces).toHaveLength(1);
    const end = pieces![0][pieces![0].length - 1];
    expect(Math.abs(radius(end) - 100)).toBeLessThan(1);
    expect(fitStroke([[0, 0], [60, 0]], [eye], 'detail')).toBeNull();
  });

  it('starts a nerve that leaves a part at its edge, not inside it', () => {
    const [nerve] = fitStroke([[80, 0], [200, 0]], [eye], 'tube')!;
    expect(Math.abs(radius(nerve[0]) - 100)).toBeLessThan(1);
    expect(near(nerve[nerve.length - 1], [200, 0])).toBe(true);
  });

  it('moves a cap drawn just off a part onto it, and leaves one bulging towards it', () => {
    const cornea = arc([-125, 0], 44, 115, 245);
    const [moved] = fitStroke(cornea, [eye], 'cap')!;
    for (const end of [moved[0], moved[moved.length - 1]]) expect(Math.abs(radius(end) - 100)).toBeLessThan(1.5);
    expect(Math.min(...moved.map((p) => p[0]))).toBeLessThan(-100);
    expect(fitStroke(arc([-170, 0], 44, -65, 65), [eye], 'cap')).toBeNull();
  });

  it('never cuts a stroke down to less than 40% of it', () => {
    expect(fitStroke([[60, 0], [400, 0]], [eye], 'detail')).toBeNull();
    expect(fitStroke([[-50, 0], [50, 0]], [eye], 'tube')).toBeNull();
  });

  it('draws a layer named by its part, and nothing for a part never drawn', () => {
    const card = [
      '{"t":"title","text":"Eye"}',
      '{"t":"card","kind":"drawing","box":[180,60,420,320]}',
      '{"t":"part","id":"sclera","text":"Sclera","shapes":[{"circle":[300,190,110]}]}',
      '{"t":"part","id":"retina","text":"Retina","shapes":[{"layer":"sclera","depth":8,"from":40,"to":320}]}',
      '{"t":"part","id":"x","text":"Ghost","shapes":[{"layer":"nothing","depth":8}]}',
    ];
    const { issues, objects } = compile(card.join('\n'));
    expect(issues).toEqual([expect.stringContaining('part x: none of its shapes could be drawn')]);
    expect(objects.filter((o) => o.type === 'path').length).toBeGreaterThanOrEqual(2);
  });
});

describe('irregular outlines (owner, 2026-11-14: "best in drawing irregular surfaces and curved things")', () => {
  it('never loops between unevenly spaced points (a long base beside a short side)', () => {
    const pts: Pt[] = [[0, 100], [200, 100], [203, 96], [205, 90], [100, 0]];
    const line = flatten(through(pts, true, false), 30);
    const cross = (a: Pt, b: Pt, c: Pt, d: Pt) => {
      const side = (p: Pt, q: Pt, r: Pt) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
      return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
    };
    for (let i = 0; i < line.length - 1; i++)
      for (let j = i + 2; j < line.length - 1; j++) expect(cross(line[i], line[i + 1], line[j], line[j + 1]), `segments ${i} and ${j}`).toBe(false);
  });

  it('keeps a range of peaks with its valleys sharp, never an oval', () => {
    const text = [
      '{"t":"title","text":"Mountains"}',
      '{"t":"card","kind":"drawing","box":[50,60,550,340]}',
      '{"t":"part","id":"peaks","text":"Mountains","shapes":[{"outline":[[100,200,0],[180,120],[230,200,0],[300,90],[370,210,0],[420,130],[500,210,0],[480,240],[120,240]],"fill":"light"}]}',
    ].join('\n');
    const { issues, objects } = compile(text);
    expect(issues).toEqual([]);
    expect(objects.some((o) => o.type === 'ellipse')).toBe(false);
    expect(objects.filter((o) => o.type === 'path').length).toBeGreaterThan(0);
  });
});
