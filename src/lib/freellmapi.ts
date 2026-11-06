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

import { buildLaavaMessages } from './laava-persona';
import { quotaManager, modelRouter, estimateTokens } from './quota-gateway';

export const FREELLMAPI_CONFIG = {
  baseUrl:
    typeof window !== 'undefined' && window.location.port === '1420'
      ? '/api/freellm/v1'
      : 'http://127.0.0.1:31415/v1',
  apiKey: 'freellmapi-916bbb002996579858d36073864328aaeed3a9d1ed4dbbca',
  defaultModel: 'auto',
};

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
  private baseUrl: string;
  private apiKey: string;

  constructor(baseUrl = FREELLMAPI_CONFIG.baseUrl, apiKey = FREELLMAPI_CONFIG.apiKey) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.apiKey = apiKey;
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
   * Employs the Estimate-Admit-Reconcile pattern + Circuit Breaker failover.
   */
  async streamChat(
    history: { role: 'user' | 'assistant'; content: string; attachments?: { url: string; name?: string }[] }[],
    options: {
      model?: string;
      activeWindow?: string;
      screenContext?: string;
      screenSnapshot?: string;
      userProfile?: { name?: string; context?: string };
      callbacks: StreamCallbacks;
      signal?: AbortSignal;
    }
  ): Promise<void> {
    const {
      model: preferredModel = FREELLMAPI_CONFIG.defaultModel,
      activeWindow,
      screenContext,
      screenSnapshot,
      userProfile,
      callbacks,
      signal,
    } = options;

    const messages = buildLaavaMessages(history, {
      activeWindow,
      screenContext,
      screenSnapshot,
      userProfile,
    });

    // 1. ESTIMATE: Calculate prompt tokens using local tokenizer heuristic
    const promptText = JSON.stringify(messages);
    const inputTokens = estimateTokens(promptText);
    const reservationMaxTokens = 1000;
    const estimatedTotal = inputTokens + reservationMaxTokens;

    // 2. ADMIT: Atomic check across Concurrency, RPM, TPM, and Daily Cap
    const admitStatus = quotaManager.admit(inputTokens, reservationMaxTokens);
    if (!admitStatus.admitted) {
      const retrySec = Math.ceil((admitStatus.retryAfterMs || 1000) / 1000);
      const err = new Error(
        `Rate limit reached (${admitStatus.reason}). Laava will be ready in ${retrySec}s.`
      );
      callbacks.onError(err);
      return;
    }

    // 3. MODEL ROUTER & CIRCUIT BREAKER CASCADE
    const targetModel = modelRouter.resolveCandidateModel(preferredModel);
    const breaker = modelRouter.getBreaker(targetModel);

    let actualGeneratedTokens = 0;
    let fullText = '';

    try {
      const res = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: targetModel,
          messages,
          stream: true,
          temperature: 0.7,
        }),
        signal,
      });

      if (!res.ok) {
        breaker.recordFailure();
        const errorText = await res.text().catch(() => '');
        throw new Error(`AI Gateway HTTP ${res.status}: ${errorText}`);
      }

      if (!res.body) {
        breaker.recordFailure();
        throw new Error('Response stream unavailable');
      }

      breaker.recordSuccess();

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith(':')) continue;
          if (trimmed === 'data: [DONE]') {
            callbacks.onComplete(fullText);
            return;
          }

          if (trimmed.startsWith('data: ')) {
            const dataStr = trimmed.slice(6);
            try {
              const parsed = JSON.parse(dataStr);
              const delta = parsed.choices?.[0]?.delta?.content;
              if (delta) {
                fullText += delta;
                actualGeneratedTokens += estimateTokens(delta);
                callbacks.onToken(delta);
              }
            } catch {
              // Non-JSON SSE line
            }
          }
        }
      }

      callbacks.onComplete(fullText);
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        // Client aborted / closed window: silent exit
        return;
      }
      callbacks.onError(err as Error);
    } finally {
      // 4. RECONCILE: Calculate delta and refund unconsumed reserved tokens
      quotaManager.reconcile(estimatedTotal, actualGeneratedTokens, inputTokens);
    }
  }
}

export const brainService = new FreeLLMAPIService();
