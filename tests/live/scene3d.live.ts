/**
 * Real models, real 3D. Each subject goes through the real builder (the real instructions, SCENE3D_ROUTES through the
 * deployed route, signed in as in tests/live/route.ts) and the model's lines are saved as they came:
 * measurements/3d/<subject>.ndjson, with how long the first part took. Nothing is stored or scripted.
 *
 *   pnpm exec vitest run --config vitest.live.config.ts tests/live/scene3d.live.ts
 *   SCENE_SUBJECTS="a fighter jet|the human heart"  SCENE_MODEL=gemini-3.5-flash
 *
 * Then look at them: node tests/desktop/shoot_3d_preview.mjs measurements/3d/*.ndjson (dev server running).
 * It spends model quota (one request per subject), so it is not part of the unit run.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { streamScene } from '../../src/lib/scene3d/stream';
import { SceneBuilder } from '../../src/lib/scene3d/build';
import { signIn } from './route';

const SUBJECTS = (process.env.SCENE_SUBJECTS ?? 'a fighter jet and how it flies|the human heart|a car engine and its pistons|the solar system|a bicycle').split('|');
const report: string[] = [];
let route: Awaited<ReturnType<typeof signIn>>;

beforeAll(async () => {
  route = await signIn();
});
afterAll(async () => {
  await route?.restore();
  console.log(`\n${report.join('\n')}`);
});

describe('live 3D', () => {
  for (const subject of SUBJECTS) {
    it(`builds ${subject}`, async () => {
      const name = subject.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const lines: string[] = [];
      // Built here too (no picture needed), to count the parts that touch nothing: a frame that misses its wheel.
      const builder = new SceneBuilder();
      let written = '';
      const t0 = performance.now();
      let firstPart: number | null = null;
      const result = await streamScene([{ role: 'user', content: `Show me ${subject} in 3D` }], {
        onLine: (line) => {
          if (line.t === 'part') firstPart ??= Math.round(performance.now() - t0);
          lines.push(JSON.stringify(line));
          builder.add(line);
        },
        complete: (request) =>
          route.complete({
            ...request,
            ...(process.env.SCENE_MODEL ? { model: process.env.SCENE_MODEL } : {}),
            onDelta: (delta) => {
              written += delta;
              request.onDelta(delta);
            },
          }),
      });
      mkdirSync('measurements/3d', { recursive: true });
      writeFileSync(`measurements/3d/${name}.ndjson`, lines.join('\n'));
      writeFileSync(`measurements/3d/${name}.raw.txt`, written);
      const parts = lines.filter((l) => l.includes('"t":"part"')).length;
      const loose = builder.looseParts();
      report.push(
        `${subject.padEnd(36)} ${result.built ? 'built' : 'NOTHING'} with ${result.model}: first part ${firstPart} ms, done ${Math.round(performance.now() - t0)} ms; ${parts} parts, ${loose.length} loose${loose.length ? ` (${loose.join(', ')})` : ''}, ${builder.unknownPoints.length} unknown points, ${result.issues.length} lines skipped${result.issues.length ? ` (${result.issues.map((i) => i.why).join('; ')})` : ''}; ${result.attempts.map((a) => `${a.model}:${a.outcome}`).join(' -> ')}`
      );
      expect(result.built).toBe(true);
    }, 180_000);
  }
});
