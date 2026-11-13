/**
 * Where things without words are on the screen (an icon, a part of a picture or chart), for marks the model
 * asked for by description ("area"). A model that is trained to point answers with a box for each.
 *
 * Measured for this (tests/measure_pointing.mjs, docs/plan-teach-guide-do-and-launch.md): on a screen like an
 * app's, gemini-robotics-er-2-preview found 14 of 14 controls, 2 px from their centre at the median; on the real
 * Blender 7 of 8 (it missed one small icon by one icon). Words are never found this way: they come from Windows'
 * text reader, exactly.
 */

import { brainService } from '../freellmapi';
import type { ModelRoute } from '../model-routes';
import type { Box } from './place';

export const POINTING_ROUTES: readonly ModelRoute[] = [
  { model: 'gemini-robotics-er-2-preview', maxTokens: 600, reasoningEffort: 'none' },
  { model: 'gemini-3.5-flash', maxTokens: 600, reasoningEffort: 'none' },
  { model: 'gemini-3-flash-preview', maxTokens: 600, reasoningEffort: 'none' },
  { model: 'gemini-3.1-flash-lite', maxTokens: 600 },
];

/** A pointing model that has not answered by then hands over to the next. */
const DEADLINE_MS = 9000;

const PROMPT = (things: readonly string[]) =>
  `Find each of these in the screenshot and give its bounding box.
${things.map((t, i) => `${i + 1}. ${t}`).join('\n')}
Answer with JSON only, no other text: [{"i": 1, "box_2d": [ymin, xmin, ymax, xmax]}, ...], coordinates normalised to 0-1000 of the image's height and width. A box fits the thing tightly. If one is not on the screen, give "box_2d": null.`;

/** The boxes in an answer, by number (1-based), normalised 0-1000; null where none was given. */
export function parseBoxes(answer: string, count: number): ([number, number, number, number] | null)[] {
  const out: ([number, number, number, number] | null)[] = Array.from({ length: count }, () => null);
  const json = answer.slice(answer.indexOf('['), answer.lastIndexOf(']') + 1);
  let items: unknown;
  try {
    items = JSON.parse(json);
  } catch {
    return out;
  }
  if (!Array.isArray(items)) return out;
  items.forEach((item, k) => {
    if (!item || typeof item !== 'object') return;
    const { i, box_2d: box } = item as { i?: unknown; box_2d?: unknown };
    const index = typeof i === 'number' ? i - 1 : k;
    if (index < 0 || index >= count || !Array.isArray(box) || box.length !== 4 || !box.every((v) => typeof v === 'number' && Number.isFinite(v))) return;
    const [ymin, xmin, ymax, xmax] = box.map((v: number) => Math.max(0, Math.min(1000, v)));
    if (ymax - ymin < 1 || xmax - xmin < 1) return;
    out[index] = [ymin, xmin, ymax, xmax];
  });
  return out;
}

/**
 * Boxes (page pixels) of each described thing in the picture, which shows `shown` of the page; null for one
 * that was not found. Each request is follow-up work of the answer that asked for the marks, not a message.
 */
export async function pointAt(image: string, things: readonly string[], shown: Box, signal?: AbortSignal): Promise<(Box | null)[]> {
  if (!things.length) return [];
  const messages = [
    { role: 'user' as const, content: [{ type: 'text' as const, text: PROMPT(things) }, { type: 'image_url' as const, image_url: { url: image } }] },
  ];
  for (const route of POINTING_ROUTES) {
    if (signal?.aborted) break;
    const deadline = AbortSignal.timeout(DEADLINE_MS);
    try {
      const answer = await brainService.streamCompletion({
        model: route.model,
        messages,
        temperature: 0,
        maxTokens: route.maxTokens,
        reasoningEffort: route.reasoningEffort,
        signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
        onDelta: () => {},
      });
      const boxes = parseBoxes(answer, things.length);
      if (boxes.some(Boolean)) {
        return boxes.map((b) => b && { x: shown.x + (b[1] / 1000) * shown.w, y: shown.y + (b[0] / 1000) * shown.h, w: ((b[3] - b[1]) / 1000) * shown.w, h: ((b[2] - b[0]) / 1000) * shown.h });
      }
    } catch (err) {
      if (signal?.aborted) break;
      console.warn(`Pointing with ${route.model} failed:`, err);
    }
  }
  return things.map(() => null);
}
