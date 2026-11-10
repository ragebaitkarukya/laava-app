/**
 * Which models answer in chat and which draw, tried in order (the next one
 * takes over when a model fails, returns nothing, or is too slow to start).
 * The local FreeLLMAPI proxy rotates its own API keys per provider; spreading
 * the two jobs over different models keeps them out of each other's quota.
 *
 * Measured 2026-11-10 through the proxy, one request at a time:
 *
 * Drawing (the lesson prompt; four questions: a ray diagram, a cell, supply
 * and demand, and one that should be declined):
 *   gemini-3.6-flash  reasoning off: 4 of 4 right (kind chosen, NONE given),
 *                     first token 1.05-1.89 s, done in 1.06-3.79 s.
 *   gemini-3.5-flash  reasoning off: 3 of 4 (one stream cut by the provider),
 *                     first token 1.29-2.10 s, done in 1.30-4.42 s.
 *   With reasoning left on, both spent a 900-token budget thinking and were
 *   cut off after ~100 characters, 5-7 s in.
 *   qwen3.8-27b       first token 0.36-0.39 s, good on easy cards, but on the
 *                     ray diagram it wrote its reasoning as the answer.
 *   gemini-3.7/3.8-flash: rate-limited (HTTP 429, one route) on every request.
 *
 * Daily limits (2026-11-11): after a few dozen drawing requests in a day
 * (not counted exactly) the one Gemini key was refused for gemini-3.6-flash and gemini-3.5-flash until
 * the next day ("Soonest reset ~13h"), while other models on the same key kept
 * working, so the limit is per model. Measured then, three questions (a mirror
 * ray diagram, a carbon atom, a parallel circuit), reasoning off:
 *   gemini-3-flash-preview        3 of 3, first token 1.36-1.79 s.
 *   gemini-robotics-er-2-preview  3 of 3, first token 1.39-2.00 s.
 *   gpt-oss-120b                  3 of 3, first token 1.28-4.17 s.
 *   gemini-3.1-flash-lite         3 of 3, but first token 1.07-23.5 s.
 *   qwen3.5-397b                  1 of 3 (two timed out at 40 s).
 * These follow the first two, so drawing quality holds when a model's day runs out.
 *
 * Chat (a short persona prompt, three questions):
 *   qwen3.8-27b            first token 0.15-0.17 s, whole reply 0.24-0.33 s.
 *   gemini-3.6-flash       first token 1.35 s and 6.65 s (two samples).
 *   gemini-3.1-flash-lite  first token 1.84-8.20 s.
 *   gemini-3.5-flash-lite, gemini-flash-lite: HTTP 429; gpt-oss-20b: no reply in 45 s.
 */

export interface ModelRoute {
  model: string;
  /** Output budget. Groq's free tier rejects requests asking for more than ~1,000. */
  maxTokens: number;
  /** 'none' turns hidden reasoning off for models that would otherwise spend the budget on it. */
  reasoningEffort?: 'none' | 'low';
}

export const DRAWING_ROUTES: readonly ModelRoute[] = [
  { model: 'gemini-3.6-flash', maxTokens: 2500, reasoningEffort: 'none' },
  { model: 'gemini-3.5-flash', maxTokens: 2500, reasoningEffort: 'none' },
  { model: 'gemini-3-flash-preview', maxTokens: 2500, reasoningEffort: 'none' },
  { model: 'gemini-robotics-er-2-preview', maxTokens: 2500, reasoningEffort: 'none' },
  { model: 'gpt-oss-120b', maxTokens: 2500 },
  { model: 'qwen3.8-27b', maxTokens: 900 },
  { model: 'auto', maxTokens: 900 },
];

export const CHAT_ROUTES: readonly ModelRoute[] = [
  { model: 'qwen3.8-27b', maxTokens: 500 },
  { model: 'gemini-3.5-flash', maxTokens: 800, reasoningEffort: 'none' },
  { model: 'gemini-3.1-flash-lite', maxTokens: 800 },
  { model: 'auto', maxTokens: 500 },
];

/** A chat model that has sent nothing by this point is dropped for the next one. */
export const CHAT_FIRST_TOKEN_DEADLINE_MS = 3500;
