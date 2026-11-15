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
 *
 * Agents (tools sent as the OpenAI `tools` parameter, not streamed; measured
 * 2026-11-11 with tests/measure_agent_models.mjs, three runs of five requests
 * per model: start a two-step errand, chain the second step from the first
 * one's result, fill a three-field email, leave a plain question alone, and
 * the same errand as a JSON-only plan without `tools`):
 *   gpt-oss-120b            15 of 15 right, 0.32-0.75 s per request.
 *   gemini-3-flash-preview  15 of 15 right, reasoning off, 0.81-1.37 s (one 4.77 s).
 *   qwen3.8-27b             13 of 13 right, 0.16-1.60 s, then one 12.7 s and
 *                           HTTP 429 on the next two: its per-minute limit, which
 *                           chat also draws on, so agents use it last.
 *   gemini-3.6-flash, gemini-3.5-flash: HTTP 429, daily quota used up that day.
 *   llama-3.3-70b: 2 right (1.4 s and 13.8 s), then HTTP 429.
 *   glm-5.3-flash, deepseek-v4-flash, mistral-small-4: HTTP 503, no provider key.
 *   Every model that answered returned real `tool_calls` with valid JSON arguments.
 *
 * Agents on the computer (12 tools: apps, files and folders, Chrome; the real agent
 * loop against a pretend computer, tests/live/agent-computer.live.ts, 2026-11-11):
 * 14 tasks (open apps, create, find, rename, move, delete, write a web page and open
 * it), 2 requests the shell must refuse, 7 chat messages that must start no agent.
 *   Run 1: 23 of 23 right.
 *   Run 2: the first 12 tasks right, 0.90-4.50 s each for the whole job (one to four
 *          steps); then every route failed for about a minute. The run had sent about
 *          40 requests in 25 s: the free tiers limit tokens per minute, and each agent
 *          request carries the tool list. Agents now wait and retry when all are busy.
 *   Run 3: the other 11 right. Jobs 0.66-1.85 s; deciding that a message is chat, not
 *          a task, took 0.24-1.86 s (that is how long such a chat reply is held back).
 *
 * With 16 tools (closing apps, Spotify and the media controls added), the same test grown
 * to 40 scenarios (23 tasks, 4 that must end as failed because the window did not open or
 * close, 2 the shell refuses, 11 that are conversation), same day, 5 s between scenarios:
 *   38 of 40 right in one run. One found every model busy within the 5 s it is given.
 *   One ("make a list of five healthy snacks") wrote a file instead of answering; the
 *   instructions now say when a file is wanted, and it and seven neighbours were right
 *   on the rerun. Earlier the same evening "who sings apocalypse?" had started the song
 *   and "what's playing?" was looked up and then declined; both are fixed in the
 *   instructions and the hub and covered by scenarios. Jobs took 0.8-4.8 s.
 *   Without the pause, 8 of the 40 found every model busy (run earlier the same evening).
 *
 * Reading the screen (tests/measure_screen_reading.mjs, 2026-11-11): a made-up 20 px video
 * title in a 1920 x 1080 page, sent as a JPEG. At 1600 px wide, quality 75 (what the app
 * sends): qwen3.8-27b 3 of 3 in 0.3-0.7 s, gemini-3.5-flash 3 of 3 in 4.8-10.4 s,
 * gemini-3.1-flash-lite 2 of 3 (one timed out). 1920 px or quality 90 changed nothing.
 *
 * Pointing at a control (tests/measure_pointing.mjs, 2026-11-11): 14 named controls on a page
 * laid out like Blender with a menu open, same JPEG. gemini-robotics-er-2-preview 14 of 14,
 * median 2 px from the centre, about 2.6 s; gemini-3.5-flash 14 of 14, median 4 px, about
 * 1.9 s. On a screenshot of the real Blender the first found 7 of 8 (all the text menus; it
 * missed an icon-only button by one icon).
 *
 * Drawings made by the model itself (kind "drawing", tests/live/drawing.live.ts, 2026-11-12):
 * a nephron, guard cells, chlorophyll, a neuron, the heart and a plant cell, one request each,
 * reasoning off. gemini-3.5-flash drew all six: first word 1.4-2.6 s, first stroke 2.5-4.9 s
 * (parts are drawn as their lines arrive), finished 4.1-8.4 s, 4 to 11 labelled parts each.
 * gemini-3.6-flash was as fast when it answered but was rate-limited on five of six that run,
 * and its stream was cut mid-line on two of three earlier (the lesson now asks for the rest).
 * With reasoning "low", gemini-3.5-flash took 2.1-11 s to its first word for drawings that
 * looked no better, so reasoning stays off. gpt-oss-120b is quick but draws tubes as straight
 * sticks; gemini-3-flash-preview drew guard cells small and muddled: both stay as fallbacks.
 * Only these and qwen3.8-27b answer on the proxy; the "claude-*" names there are aliases of
 * a small model (all three returned the same text in about 0.2 s).
 */

export interface ModelRoute {
  model: string;
  /** Output budget. Groq's free tier rejects requests asking for more than ~1,000. */
  maxTokens: number;
  /** 'none' turns hidden reasoning off for models that would otherwise spend the budget on it. */
  reasoningEffort?: 'none' | 'low';
}

export const DRAWING_ROUTES: readonly ModelRoute[] = [
  // 2026-11-14: 3.6 and 3.5 took 12.7 s to write their first word even with reasoning off, past the 6 s a drawing
  // waits (lesson-stream.ts FIRST_EVENT_DEADLINE_MS), so every drawing first lost 12 s to them; 3 Flash starts in 1.6 s.
  { model: 'gemini-3-flash-preview', maxTokens: 5000, reasoningEffort: 'none' },
  { model: 'gemini-3.6-flash', maxTokens: 5000, reasoningEffort: 'none' },
  { model: 'gemini-3.5-flash', maxTokens: 5000, reasoningEffort: 'none' },
  { model: 'gemini-robotics-er-2-preview', maxTokens: 2500, reasoningEffort: 'none' },
  { model: 'gpt-oss-120b', maxTokens: 2500 },
  { model: 'qwen3.8-27b', maxTokens: 900 },
  { model: 'auto', maxTokens: 900 },
];

/**
 * Teach mode's tutor: sees the screen (picture and words) and writes a short lesson of spoken lines, marks and notes
 * (about 400 tokens). The chat's fast model first; Flash-Lite (its own daily allowance, not drawing's) next.
 */
export const TEACH_ROUTES: readonly ModelRoute[] = [
  { model: 'qwen3.8-27b', maxTokens: 900 },
  { model: 'gemini-3.1-flash-lite', maxTokens: 900 },
  { model: 'gemini-3.5-flash', maxTokens: 900, reasoningEffort: 'none' },
];

export const CHAT_ROUTES: readonly ModelRoute[] = [
  { model: 'qwen3.8-27b', maxTokens: 500 },
  { model: 'gemini-3.5-flash', maxTokens: 800, reasoningEffort: 'none' },
  { model: 'gemini-3.1-flash-lite', maxTokens: 800 },
  { model: 'auto', maxTokens: 500 },
];

/**
 * Chat about the screen, when the reply may mark it: the same models, with room for the mark lines before the
 * reply (ten marks are about 150 tokens). 1,000 is as much as Groq's free tier takes in one request.
 */
export const MARKING_CHAT_ROUTES: readonly ModelRoute[] = CHAT_ROUTES.map((route) => ({ ...route, maxTokens: 1000 }));

/**
 * Agents plan with tool calls. Most steps are a few dozen tokens; the budget is for the step
 * that writes a whole file (a note, a web page) as a tool argument.
 */
// Gemini's free tier is counted per model, per project, per day: on 2026-11-13 gemini-3-flash-preview was used up
// on every key while gemini-3.1-flash-lite had plenty left, and an email job failed for want of a model. Each
// list therefore has more than one Gemini model, so running out of one is not running out.
export const AGENT_ROUTES: readonly ModelRoute[] = [
  { model: 'gpt-oss-120b', maxTokens: 4000 },
  { model: 'gemini-3-flash-preview', maxTokens: 4000, reasoningEffort: 'none' },
  { model: 'gemini-3.1-flash-lite', maxTokens: 4000 },
  { model: 'qwen3.8-27b', maxTokens: 900 },
];

/**
 * Research (lib/research): planning, notes from each page and the written answer. Only models that drawing and
 * 3D do not lean on (owner, 2026-11-16: the Gemini keys are scarce, and drawing and 3D come first). Gemini's free
 * allowance is counted per model, so Flash-Lite's is its own; gpt-oss runs on Groq (9 keys since 2026-11-16, so it
 * goes first); robotics-er is a Gemini model drawing reaches only after three others.
 */
export const RESEARCH_ROUTES: readonly ModelRoute[] = [
  { model: 'gpt-oss-120b', maxTokens: 1600 },
  { model: 'gemini-3.1-flash-lite', maxTokens: 1600 },
  { model: 'gemini-robotics-er-2-preview', maxTokens: 1600, reasoningEffort: 'none' },
];

/** An agent model that has not answered by this point is dropped for the next one (the last one gets three times as long). */
export const AGENT_STEP_DEADLINE_MS = 8000;

/** A chat model that has sent nothing by this point is dropped for the next one. */
export const CHAT_FIRST_TOKEN_DEADLINE_MS = 3500;
