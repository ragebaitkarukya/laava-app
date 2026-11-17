/**
 * FreeLLMAPI Client & Brain Gateway with Production Quota Architecture
 *
 * Implements:
 * - Estimate-Admit-Reconcile Pattern (Tokens Per Minute)
 * - Multi-dimensional Rate Limiting (RPM, TPM, Daily Cap)
 * - Concurrency Semaphore (Prevents thundering herds from rapid keybinds)
 * - Circuit Breakers & Cascading Model Fallbacks (Auto-failover on 429/timeout)
 * - Token Abstraction for User Safety (Graceful error degradation)
 */

import { buildLaavaMessages, type ChatMessage } from './laava-persona';
import { quotaManager, modelRouter, estimateTokens } from './quota-gateway';
import { CHAT_FIRST_TOKEN_DEADLINE_MS, type ModelRoute } from './model-routes';
import { accessToken, SUPABASE_URL } from './supabase';

/**
 * Where models are asked: AskLaava's own route on Supabase (supabase/functions/model). It holds the
 * providers' keys, picks one for each request and counts the free plan; the app holds no key at all.
 * What a request is made with is the signed-in user's token, read each time it is needed.
 * (Until 2026-11-13 this was a proxy on the developer's own PC with a key written here.)
 */
export const FREELLMAPI_CONFIG = {
  baseUrl: `${SUPABASE_URL}/functions/v1/model`,
  get apiKey(): string {
    return accessToken();
  },
  defaultModel: 'auto',
};

/** Whether a model can read a picture: the Gemini family can; the others on the route (Qwen, gpt-oss, "auto") may not. */
export const sees = (model: string) => model.startsWith('gemini');

/** "in 3 days", "in 5 hours", "in a few minutes": when a used-up plan comes back (each person's month starts on the day their email first signed up). */
export function comesBack(resetsAt: string | null | undefined, now = Date.now()): string {
  const ms = resetsAt ? new Date(resetsAt).getTime() - now : NaN;
  if (!Number.isFinite(ms)) return 'when your month starts again';
  const [days, hours] = [Math.floor(ms / 86_400_000), Math.floor(ms / 3_600_000)];
  return days >= 1 ? `in ${days} day${days === 1 ? '' : 's'}` : hours >= 1 ? `in ${hours} hour${hours === 1 ? '' : 's'}` : 'in a few minutes';
}

/**
 * What the route says when it will not answer, in words for the person: signed out, or the free plan used up
 * (`resetsAt` from the answer's x-laava-resets-at). Null for any other failure.
 */
export function planTrouble(status: number, body: string, resetsAt?: string | null): string | null {
  if (status === 401) return 'Sign in again to keep using AskLaava.';
  if (status !== 402) return null;
  const back = comesBack(resetsAt);
  // The plan's names (owner, 2026-11-16): Asks are agent messages, Talk-backs are voice messages.
  if (body.includes('voice_used_up')) return `You've used all ${FREE_PLAN.voice} Talk-backs for this month, so I'll answer in writing. They come back ${back}.`;
  if (body.includes('research_used_up')) return `You've used this week's deep research. The next one is ready ${back}.`;
  if (body.includes('job_too_long')) return 'This job ran longer than one Ask covers, so I stopped here. Ask me to carry on and I will.';
  if (body.includes('sketches_used_up')) return `Drawings use Asks, and you've used all ${FREE_PLAN.tasks} for this month, so I can't draw this. They come back ${back}.`;
  return `You've used all ${FREE_PLAN.tasks} Asks for this month. They come back ${back}.`;
}

/**
 * The free plan, as the route counts it (supabase/functions/model FREE; owner, 2026-11-16): agent messages a month
 * (typed replies, sketches, 3D models, background jobs) and voice messages (replies said aloud, teach lessons).
 */
export const FREE_PLAN = { tasks: 14, voice: 7, research: 1 } as const;

/** A refusal because the month's voice messages are used: the reply is given in writing instead. */
export const isVoiceUsedUp = (err: unknown) => (err as { code?: string } | null)?.code === 'voice_used_up';

/**
 * Whether the route counts by turn (one id per thing the user said, sent with its reply and its sketch, so a
 * sketch is one agent task and its message is free: owner, 2026-11-14). The route says so on every answer
 * (x-laava-router: 2); until one has, nothing new is sent, since an older route refuses the extra header.
 */
let routerCountsTurns = false;
export const turnsCounted = () => routerCountsTurns;
export function learnRouter(res: Response) {
  if (Number(res.headers.get('x-laava-router') ?? 0) >= 2) routerCountsTurns = true;
}

/** A fresh id for one thing the user said (its reply and its sketch carry the same one). */
export function newTurn(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

export interface FreeLLMModel {
  id: string;
  object: string;
  created?: number;
  owned_by?: string;
}

export interface StreamCallbacks {
  onToken: (token: string) => void;
  onComplete: (fullText: string) => void;
  onError: (error: Error) => void;
}

export class FreeLLMAPIService {
  private get baseUrl(): string {
    return FREELLMAPI_CONFIG.baseUrl;
  }
  private get apiKey(): string {
    return FREELLMAPI_CONFIG.apiKey;
  }

  /**
   * Ping the brain gateway and measure network latency in milliseconds.
   */
  async ping(): Promise<{ ok: boolean; latencyMs: number; modelCount: number }> {
    const start = performance.now();
    try {
      const res = await fetch(`${this.baseUrl}/models`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
        },
      });

      const latencyMs = Math.round(performance.now() - start);

      if (!res.ok) {
        return { ok: false, latencyMs, modelCount: 0 };
      }

      const data = await res.json();
      const modelCount = Array.isArray(data.data) ? data.data.length : 0;
      return { ok: true, latencyMs, modelCount };
    } catch {
      return { ok: false, latencyMs: Math.round(performance.now() - start), modelCount: 0 };
    }
  }

  /**
   * Fetch list of available models.
   */
  async getModels(): Promise<FreeLLMModel[]> {
    const res = await fetch(`${this.baseUrl}/models`, {
      headers: { Authorization: `Bearer ${this.apiKey}` },
    });
    if (!res.ok) throw new Error(`Failed to load models: HTTP ${res.status}`);
    const json = await res.json();
    return json.data || [];
  }

  /**
   * Send a prompt to Laava's brain and stream the response token-by-token.
   */
  async streamChat(
    history: { role: 'user' | 'assistant'; content: string; attachments?: { url: string; name?: string }[] }[],
    options: {
      model?: string;
      /** Models to try in order; a model that fails or stays silent before its first token hands over to the next. */
      routes?: readonly ModelRoute[];
      activeWindow?: string;
      screenContext?: string;
      screenSnapshot?: string;
      /** What Windows says is on screen, as lines for the system prompt (see describeScreen). */
      screenFacts?: string;
      /** A fact about this one turn the model must respect. */
      turnNote?: string;
      /** The screen's text when the screen was looked at: the model may mark the screen (see buildLaavaMessages). */
      marksListing?: string;
      userProfile?: { name?: string; context?: string };
      /** Upper bound on the reply length (also keeps requests inside free-tier output limits). */
      maxTokens?: number;
      /** The id of what the user said (newTurn); its sketch carries the same one. */
      turn?: string;
      /** The reply will be said aloud: one voice message instead of an agent message. */
      voice?: boolean;
      callbacks: StreamCallbacks;
      signal?: AbortSignal;
    }
  ): Promise<void> {
    const { model, activeWindow, screenContext, screenSnapshot, screenFacts, turnNote, marksListing, userProfile, maxTokens, turn, voice, callbacks, signal } = options;
    const messages = buildLaavaMessages(history, { activeWindow, screenContext, screenSnapshot, screenFacts, turnNote, marksListing, userProfile });
    const asked: readonly ModelRoute[] = options.routes?.length ? options.routes : [{ model: model ?? FREELLMAPI_CONFIG.defaultModel, maxTokens: maxTokens ?? 1000 }];
    // A picture of the screen goes only to models that can see: the others refuse it, and "auto" may pick one of them.
    const pictured = messages.some((m) => Array.isArray(m.content));
    const seeing = asked.filter((route) => sees(route.model));
    const routes = pictured && seeing.length ? seeing : asked;

    for (const [i, route] of routes.entries()) {
      const last = i === routes.length - 1;
      const attempt = new AbortController();
      const abortOnOuter = () => attempt.abort();
      signal?.addEventListener('abort', abortOnOuter);
      let started = false;
      // The last model gets as long as it needs: there is nothing left to hand over to.
      const deadline = last ? null : setTimeout(() => !started && attempt.abort(), CHAT_FIRST_TOKEN_DEADLINE_MS);
      try {
        const fullText = await this.streamCompletion({
          model: route.model,
          messages,
          temperature: 0.7,
          maxTokens: Math.min(route.maxTokens, maxTokens ?? Infinity),
          reasoningEffort: route.reasoningEffort,
          // The reply to what the user said is the one request that counts as a message; a second model
          // tried because the first stayed silent is the same message.
          countsAsMessage: i === 0,
          voice,
          turn,
          signal: attempt.signal,
          onDelta: (delta) => {
            started = true;
            callbacks.onToken(delta);
          },
        });
        if (!fullText.trim() && !last) continue; // an empty completion is a failure, not an answer
        callbacks.onComplete(fullText);
        return;
      } catch (err) {
        if (signal?.aborted) return; // client closed: silent exit
        // Once text has reached the user the reply cannot be restarted on another model.
        // A refusal by the plan (used up, signed out) is the answer: another model would be a way round it.
        if (started || last || (err as { plan?: boolean }).plan) {
          callbacks.onError(err as Error);
          return;
        }
      } finally {
        if (deadline) clearTimeout(deadline);
        signal?.removeEventListener('abort', abortOnOuter);
      }
    }
  }

  /**
   * Stream one chat completion through the quota gateway (Estimate-Admit-Reconcile)
   * and the model circuit breaker. Resolves with the full text; rejects on quota
   * denial, HTTP failure, or abort.
   */
  async streamCompletion(request: {
    messages: ChatMessage[];
    model?: string;
    temperature?: number;
    maxTokens?: number;
    /** Sent as `reasoning_effort`; 'none' stops a reasoning model spending its budget on hidden thinking. */
    reasoningEffort?: 'none' | 'low';
    /** This request is the reply to a message of the user's: the route counts it against the free plan. */
    countsAsMessage?: boolean;
    /** The reply will be said aloud: counted as a voice message, not an agent message (with countsAsMessage). */
    voice?: boolean;
    /** This request is the SlipPad's sketch for what the user said: one agent task if it draws (the route decides). */
    sketch?: boolean;
    /** The id of what the user said (newTurn), which ties a reply and its sketch together. */
    turn?: string;
    /** The id of the deep research run this call is part of: the route counts the run once, as the week's research. */
    research?: string;
    signal?: AbortSignal;
    onDelta: (delta: string) => void;
  }): Promise<string> {
    const { messages, model = FREELLMAPI_CONFIG.defaultModel, temperature, maxTokens, reasoningEffort, countsAsMessage, voice, sketch, turn, research, signal, onDelta } = request;
    // Turns and sketches go only to a route that has said it counts them (see routerCountsTurns).
    const byTurn = routerCountsTurns && Boolean(turn);

    const inputTokens = estimateTokens(JSON.stringify(messages));
    const reservationMaxTokens = maxTokens ?? 1000;
    const admitStatus = quotaManager.admit(inputTokens, reservationMaxTokens);
    if (!admitStatus.admitted) {
      const retrySec = Math.ceil((admitStatus.retryAfterMs || 1000) / 1000);
      throw new Error(`Rate limit reached (${admitStatus.reason}). Laava will be ready in ${retrySec}s.`);
    }

    const targetModel = modelRouter.resolveCandidateModel(model);
    const breaker = modelRouter.getBreaker(targetModel);
    let fullText = '';
    let generatedTokens = 0;

    try {
      const res = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          // A reply said aloud always goes as a voice message with its turn (every live route counts turns since 0.3.0;
          // the voice route speaks only for a turn counted as one), even before this session has heard the route say so.
          'x-laava-kind': research ? 'research' : countsAsMessage ? (voice && turn ? 'voice' : 'message') : sketch && byTurn ? 'sketch' : 'follow',
          ...(research ? { 'x-laava-turn': research } : byTurn || (voice && turn) ? { 'x-laava-turn': turn! } : {}),
        },
        body: JSON.stringify({
          model: targetModel,
          messages,
          stream: true,
          temperature,
          ...(maxTokens ? { max_tokens: maxTokens } : {}),
          ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
        }),
        signal,
      });
      learnRouter(res);

      if (!res.ok || !res.body) {
        breaker.recordFailure();
        const errorText = res.ok ? 'Response stream unavailable' : await res.text().catch(() => '');
        const plan = planTrouble(res.status, errorText, res.headers.get('x-laava-resets-at'));
        if (plan) throw Object.assign(new Error(plan), { plan: true, code: errorText.match(/"code":"([a-z_]+)"/)?.[1] });
        throw new Error(`AI Gateway HTTP ${res.status}: ${errorText}`);
      }
      breaker.recordSuccess();

      for await (const delta of readSseDeltas(res.body)) {
        fullText += delta;
        generatedTokens += estimateTokens(delta);
        onDelta(delta);
      }
      return fullText;
    } finally {
      quotaManager.reconcile(inputTokens + reservationMaxTokens, generatedTokens, inputTokens);
    }
  }
}

/**
 * Yields `choices[0].delta.content` from an OpenAI-compatible SSE body until
 * `[DONE]` or end of stream. Comment and non-JSON lines are skipped.
 */
export async function* readSseDeltas(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = done ? '' : lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const data = trimmed.slice(5).trimStart();
        if (data === '[DONE]') return;
        try {
          const delta = JSON.parse(data).choices?.[0]?.delta?.content;
          if (delta) yield delta;
        } catch {
          // Non-JSON SSE payload
        }
      }
      if (done) return;
    }
  } finally {
    reader.releaseLock();
  }
}

export const brainService = new FreeLLMAPIService();
