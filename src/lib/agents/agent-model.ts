/**
 * One planning step of an agent: the conversation so far plus the tools go to
 * a model, and its answer comes back as tool calls to run or as final text.
 * Models are tried in order (see AGENT_ROUTES); one that fails or is too slow
 * hands over to the next.
 *
 * These requests do not go through the chat's quota gateway: its limit of two
 * requests in flight would make a few agents block the chat.
 */

import { FREELLMAPI_CONFIG, planTrouble } from '../freellmapi';
import { AGENT_ROUTES, AGENT_STEP_DEADLINE_MS, type ModelRoute } from '../model-routes';
import type { AgentTool } from './tools';

interface RawToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
  /** Gemini's thought signature for this call, kept as it came back (see signedForGemini). */
  extra_content?: { google?: { thought_signature?: string } };
}

/**
 * Gemini 3 refuses a conversation in which an earlier tool call has no thought signature (400: "Function call is
 * missing a thought_signature"): calls another model made, and the ones AskLaava writes itself (a member's first
 * look at the team board, a skill loaded for the job). Google's placeholder for calls it did not make lets them
 * through (ai.google.dev, thought signatures). Measured 2026-11-16: 19 of a team job's 32 requests were refused
 * this way, each one spending a step of the user's task, until the job ran out before its lead could merge.
 */
export function signedForGemini(messages: readonly AgentMessage[]): AgentMessage[] {
  return messages.map((m) =>
    m.role === 'assistant' && m.tool_calls?.length
      ? { ...m, tool_calls: m.tool_calls.map((call) => (call.extra_content?.google?.thought_signature ? call : { ...call, extra_content: { ...call.extra_content, google: { ...call.extra_content?.google, thought_signature: 'skip_thought_signature_validator' } } })) }
      : m
  );
}

export type AgentMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: RawToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

export interface ToolCall {
  id: string;
  name: string;
  /** Empty when the model's arguments were not valid JSON; the tool then reports what is missing. */
  args: Record<string, unknown>;
}

export interface ModelTurn {
  /** The assistant message to append to the conversation before the tool results. */
  message: Extract<AgentMessage, { role: 'assistant' }>;
  text: string;
  calls: ToolCall[];
  model: string;
  ms: number;
}

export type CompleteTurn = (messages: readonly AgentMessage[], tools: readonly AgentTool[], signal: AbortSignal) => Promise<ModelTurn>;

/**
 * When every model is busy the whole list is tried again after these pauses.
 * The free tiers limit tokens per minute, and a job with many steps can run
 * into that; it works in the background, so waiting half a minute beats failing.
 */
const BUSY_RETRY_PAUSES_MS = [4000, 10000, 20000];

/**
 * A conversation this long (a research job with pages in it) goes to Gemini first: Groq's free tier refuses
 * requests past about 8,000 tokens a minute, and two pages and the tools are already more than that
 * (measured 2026-11-13: every route failed for a minute on a report about global warming).
 */
const LONG_CONVERSATION_CHARS = 14_000;

/** The routes for this conversation, longest-context first when it is long; a long one also gets more time to answer. */
export function routesFor(messages: readonly AgentMessage[]): { routes: readonly ModelRoute[]; deadlineMs: number } {
  const long = JSON.stringify(messages).length > LONG_CONVERSATION_CHARS;
  if (!long) return { routes: AGENT_ROUTES, deadlineMs: AGENT_STEP_DEADLINE_MS };
  // Flash-Lite first: its daily allowance is its own, while the other Gemini models are the ones drawing and 3D need
  // (owner, 2026-11-16: the Gemini keys are scarce, drawing and 3D come first; a team's long conversations land here).
  const gemini = AGENT_ROUTES.filter((r) => r.model.startsWith('gemini')).sort((a, b) => Number(b.model.includes('flash-lite')) - Number(a.model.includes('flash-lite')));
  return { routes: [...gemini, ...AGENT_ROUTES.filter((r) => !gemini.includes(r))], deadlineMs: AGENT_STEP_DEADLINE_MS * 3 };
}

export const completeTurn: CompleteTurn = async (messages, tools, signal) => {
  const { routes, deadlineMs } = routesFor(messages);
  for (let round = 0; ; round++) {
    const failures: string[] = [];
    for (const [i, route] of routes.entries()) {
      const last = i === routes.length - 1;
      const attempt = AbortSignal.any([signal, AbortSignal.timeout(deadlineMs * (last ? 3 : 1))]);
      const started = performance.now();
      try {
        const message = await request(route, messages, tools, attempt);
        const calls = (message.tool_calls ?? []).map(toToolCall);
        const text = (message.content ?? '').trim();
        if (!calls.length && !text) throw new Error('empty answer');
        return { message: { role: 'assistant', content: message.content ?? null, ...(calls.length ? { tool_calls: message.tool_calls } : {}) }, text, calls, model: route.model, ms: performance.now() - started };
      } catch (err) {
        if (signal.aborted || (err as { plan?: boolean }).plan) throw err;
        failures.push(`${route.model}: ${(err as Error).message}`);
      }
    }
    console.warn('[Agent] no model answered:', failures);
    if (round >= BUSY_RETRY_PAUSES_MS.length) throw new Error("The model service didn't answer. Try again in a minute.");
    await pause(BUSY_RETRY_PAUSES_MS[round], signal);
  }
};

/** Waits, unless the signal aborts first (then it rejects, as a request would). */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new Error('aborted'));
      },
      { once: true }
    );
  });
}

async function request(route: ModelRoute, messages: readonly AgentMessage[], tools: readonly AgentTool[], signal: AbortSignal): Promise<{ content?: string | null; tool_calls?: RawToolCall[] }> {
  const res = await fetch(`${FREELLMAPI_CONFIG.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${FREELLMAPI_CONFIG.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: route.model,
      messages: route.model.startsWith('gemini') ? signedForGemini(messages) : messages,
      tools: tools.map((tool) => ({ type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.parameters } })),
      tool_choice: 'auto',
      temperature: 0,
      max_tokens: route.maxTokens,
      stream: false,
      ...(route.reasoningEffort ? { reasoning_effort: route.reasoningEffort } : {}),
    }),
    signal,
  });
  if (!res.ok) {
    // The plan used up (or signed out) is the answer, said as it is: no other model is tried as a way round it.
    const plan = planTrouble(res.status, await res.text().catch(() => ''), res.headers.get('x-laava-resets-at'));
    if (plan) throw Object.assign(new Error(plan), { plan: true });
    throw new Error(`HTTP ${res.status}`);
  }
  const message = (await res.json()).choices?.[0]?.message;
  if (!message) throw new Error('no message in the answer');
  return message;
}

function toToolCall(raw: RawToolCall): ToolCall {
  let args: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(raw.function.arguments || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) args = parsed as Record<string, unknown>;
  } catch {
    // Left empty: the tool's own check tells the model which argument is missing.
  }
  return { id: raw.id, name: raw.function.name, args };
}
