/**
 * FreeLLMAPI Client & Brain Gateway
 *
 * Connects directly to the high-throughput FreeLLMAPI router (141M tokens/mo across 286 models).
 * Handles streaming completions, connection health checks, latency tracking, and automatic failovers.
 */

import { buildLaavaMessages } from './laava-persona';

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
   * Automatically pre-injects Laava's Master System Prompt and behavioral DNA.
   */
  async streamChat(
    history: { role: 'user' | 'assistant'; content: string }[],
    options: {
      model?: string;
      activeWindow?: string;
      screenContext?: string;
      callbacks: StreamCallbacks;
      signal?: AbortSignal;
    }
  ): Promise<void> {
    const { model = FREELLMAPI_CONFIG.defaultModel, activeWindow, screenContext, callbacks, signal } = options;
    const messages = buildLaavaMessages(history, { activeWindow, screenContext });

    try {
      const res = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages,
          stream: true,
          temperature: 0.7,
        }),
        signal,
      });

      if (!res.ok) {
        const errorText = await res.text().catch(() => '');
        throw new Error(`FreeLLMAPI returned HTTP ${res.status}: ${errorText}`);
      }

      if (!res.body) {
        throw new Error('Response body is null (streaming not supported by gateway)');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let fullText = '';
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
                callbacks.onToken(delta);
              }
            } catch {
              // Non-JSON SSE line, continue
            }
          }
        }
      }

      callbacks.onComplete(fullText);
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      callbacks.onError(err as Error);
    }
  }
}

export const brainService = new FreeLLMAPIService();
