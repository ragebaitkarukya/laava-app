/**
 * Production AI Gateway & Quota Architecture for Laava
 *
 * Implements frontier startup best practices from 2026:
 * 1. Estimate-Admit-Reconcile Pattern (TPM Rate Limiting)
 * 2. Multi-Dimensional Sliding Window Quotas (RPM, TPM, Daily Budget Cap)
 * 3. Concurrency Semaphore (Prevents thundering-herd keybind spam)
 * 4. Circuit Breakers with Jittered Exponential Backoff
 * 5. Tiered Model Cascading Router (Automatic failover on 429/timeout)
 * 6. Prompt Caching Structure (Static system top, dynamic tail)
 * 7. Token Abstraction (Internal tracking, zero raw token friction in UI)
 */

export interface QuotaConfig {
  maxRpm: number; // Max Requests Per Minute (default: 30)
  maxTpm: number; // Max Tokens Per Minute (default: 60,000)
  maxDailyTokens: number; // Hard daily budget cutoff (default: 1,000,000)
  maxConcurrency: number; // Max simultaneous in-flight streams (default: 2)
  reservationMaxTokens: number; // Heuristic reservation for completion (default: 1000)
}

// Set when one free key served the app directly. Requests now go through AskLaava's own route, which spreads them
// over many keys and providers and keeps the monthly plan itself; these only stop a runaway loop on this PC.
// (Two at a time queued a research run's parallel steps behind a chat reply and a drawing, 2026-11-13.)
export const DEFAULT_QUOTA_CONFIG: QuotaConfig = {
  maxRpm: 120,
  maxTpm: 400000,
  maxDailyTokens: 4000000,
  maxConcurrency: 10,
  reservationMaxTokens: 1000,
};

export interface QuotaStatus {
  admitted: boolean;
  reason?: 'RPM_EXCEEDED' | 'TPM_EXCEEDED' | 'DAILY_CAP_EXCEEDED' | 'CONCURRENCY_LOCKED' | 'CIRCUIT_OPEN';
  retryAfterMs?: number;
  remainingRpm: number;
  remainingTpm: number;
  dailyUsage: number;
  activeRequests: number;
}

/**
 * Estimate token count using Byte-Pair Encoding heuristic (approx. 1 token = 3.6 chars).
 * Automatically handles base64 image URLs by counting them as standard vision tiles (~258 tokens)
 * instead of raw string characters.
 */
export function estimateTokens(input: string | any[]): number {
  if (!input) return 0;
  if (Array.isArray(input)) {
    let sum = 0;
    for (const item of input) {
      if (typeof item === 'string') {
        sum += estimateTokens(item);
      } else if (item && typeof item === 'object') {
        if (item.type === 'text' && typeof item.text === 'string') {
          sum += estimateTokens(item.text);
        } else if (item.type === 'image_url') {
          sum += 258; // Standard vision tile
        } else if (item.content) {
          sum += estimateTokens(item.content);
        }
      }
    }
    return Math.max(1, sum);
  }

  // Strip base64 image data URLs if stringified to avoid false TPM explosions
  const sanitized = input.replace(/data:image\/[a-zA-Z]+;base64,[A-Za-z0-9+/=]+/g, ' [IMAGE_TOKEN_258] ');

  // BPE heuristic for English + markdown: ~3.6 characters per token + word-boundary buffer
  const words = sanitized.trim().split(/\s+/).length;
  const chars = sanitized.length;
  return Math.max(1, Math.ceil((chars / 3.6 + words) / 2));
}

/**
 * Atomic In-Memory Sliding Window Rate Limiter with Local Persistence.
 */
export class QuotaManager {
  private config: QuotaConfig;
  private requestTimestamps: number[] = [];
  private tokenDeductions: { timestamp: number; tokens: number }[] = [];
  private activeConcurrency = 0;
  private dailyTokens = 0;
  private dailyResetDay: number;

  constructor(config: QuotaConfig = DEFAULT_QUOTA_CONFIG) {
    this.config = config;
    this.dailyResetDay = new Date().getUTCDate();
    this.loadState();
  }

  private loadState() {
    try {
      const stored = localStorage.getItem('laava_quota_state');
      if (stored) {
        const parsed = JSON.parse(stored);
        const today = new Date().getUTCDate();
        if (parsed.day === today) {
          this.dailyTokens = parsed.dailyTokens || 0;
        } else {
          this.dailyTokens = 0;
          this.dailyResetDay = today;
        }
      }
    } catch {
      // Fallback cleanly
    }
  }

  private saveState() {
    try {
      localStorage.setItem(
        'laava_quota_state',
        JSON.stringify({
          day: this.dailyResetDay,
          dailyTokens: this.dailyTokens,
        })
      );
    } catch {
      // Ignore
    }
  }

  private cleanOldWindows(now: number) {
    const oneMinuteAgo = now - 60000;
    this.requestTimestamps = this.requestTimestamps.filter((t) => t > oneMinuteAgo);
    this.tokenDeductions = this.tokenDeductions.filter((d) => d.timestamp > oneMinuteAgo);

    // Reset daily bucket if UTC day changed
    const currentDay = new Date().getUTCDate();
    if (currentDay !== this.dailyResetDay) {
      this.dailyTokens = 0;
      this.dailyResetDay = currentDay;
      this.saveState();
    }
  }

  /**
   * STEP 1: ESTIMATE & ADMIT
   * Checks multi-dimensional limits (Concurrency, Daily Cap, RPM, TPM).
   * Atomically reserves estimated tokens before dispatching to upstream LLM.
   */
  admit(inputTokens: number, maxOutputTokens = this.config.reservationMaxTokens): QuotaStatus {
    const now = Date.now();
    this.cleanOldWindows(now);

    const estimatedTotal = inputTokens + maxOutputTokens;

    // 1. Check Concurrency
    if (this.activeConcurrency >= this.config.maxConcurrency) {
      return {
        admitted: false,
        reason: 'CONCURRENCY_LOCKED',
        retryAfterMs: 1500,
        remainingRpm: Math.max(0, this.config.maxRpm - this.requestTimestamps.length),
        remainingTpm: Math.max(0, this.config.maxTpm - this.getCurrentTpm()),
        dailyUsage: this.dailyTokens,
        activeRequests: this.activeConcurrency,
      };
    }

    // 2. Check Daily Safety Cap
    if (this.dailyTokens + estimatedTotal > this.config.maxDailyTokens) {
      return {
        admitted: false,
        reason: 'DAILY_CAP_EXCEEDED',
        retryAfterMs: 3600000, // 1 hr backoff
        remainingRpm: 0,
        remainingTpm: 0,
        dailyUsage: this.dailyTokens,
        activeRequests: this.activeConcurrency,
      };
    }

    // 3. Check RPM
    if (this.requestTimestamps.length >= this.config.maxRpm) {
      const oldest = this.requestTimestamps[0];
      const retryAfterMs = Math.max(500, 60000 - (now - oldest));
      return {
        admitted: false,
        reason: 'RPM_EXCEEDED',
        retryAfterMs,
        remainingRpm: 0,
        remainingTpm: Math.max(0, this.config.maxTpm - this.getCurrentTpm()),
        dailyUsage: this.dailyTokens,
        activeRequests: this.activeConcurrency,
      };
    }

    // 4. Check TPM
    const currentTpm = this.getCurrentTpm();
    if (currentTpm + estimatedTotal > this.config.maxTpm) {
      const oldest = this.tokenDeductions[0]?.timestamp || now;
      const retryAfterMs = Math.max(1000, 60000 - (now - oldest));
      return {
        admitted: false,
        reason: 'TPM_EXCEEDED',
        retryAfterMs,
        remainingRpm: Math.max(0, this.config.maxRpm - this.requestTimestamps.length),
        remainingTpm: Math.max(0, this.config.maxTpm - currentTpm),
        dailyUsage: this.dailyTokens,
        activeRequests: this.activeConcurrency,
      };
    }

    // ATOMIC RESERVATION
    this.activeConcurrency++;
    this.requestTimestamps.push(now);
    this.tokenDeductions.push({ timestamp: now, tokens: estimatedTotal });
    this.dailyTokens += estimatedTotal;
    this.saveState();

    return {
      admitted: true,
      remainingRpm: Math.max(0, this.config.maxRpm - this.requestTimestamps.length),
      remainingTpm: Math.max(0, this.config.maxTpm - (currentTpm + estimatedTotal)),
      dailyUsage: this.dailyTokens,
      activeRequests: this.activeConcurrency,
    };
  }

  /**
   * STEP 2: RECONCILE
   * Called once stream completes or aborts. Refunds unconsumed tokens.
   */
  reconcile(estimatedTotal: number, actualGeneratedTokens: number, inputTokens: number) {
    this.activeConcurrency = Math.max(0, this.activeConcurrency - 1);

    const actualTotal = inputTokens + actualGeneratedTokens;
    const refund = Math.max(0, estimatedTotal - actualTotal);

    if (refund > 0) {
      // Find the deduction and reduce it
      if (this.tokenDeductions.length > 0) {
        const last = this.tokenDeductions[this.tokenDeductions.length - 1];
        last.tokens = Math.max(0, last.tokens - refund);
      }
      this.dailyTokens = Math.max(0, this.dailyTokens - refund);
      this.saveState();
    }
  }

  getCurrentTpm(): number {
    return this.tokenDeductions.reduce((acc, curr) => acc + curr.tokens, 0);
  }

  getStatus(): QuotaStatus {
    const now = Date.now();
    this.cleanOldWindows(now);
    return {
      admitted: true,
      remainingRpm: Math.max(0, this.config.maxRpm - this.requestTimestamps.length),
      remainingTpm: Math.max(0, this.config.maxTpm - this.getCurrentTpm()),
      dailyUsage: this.dailyTokens,
      activeRequests: this.activeConcurrency,
    };
  }
}

/**
 * Circuit Breaker with Jittered Exponential Backoff per Model.
 */
export class CircuitBreaker {
  private failures = 0;
  private state: 'CLOSED' | 'OPEN' | 'HALF_OPEN' = 'CLOSED';
  private nextAttemptTime = 0;
  private readonly threshold = 3;
  private readonly baseTimeoutMs = 5000;

  canExecute(): boolean {
    const now = Date.now();
    if (this.state === 'OPEN') {
      if (now > this.nextAttemptTime) {
        this.state = 'HALF_OPEN';
        return true;
      }
      return false;
    }
    return true;
  }

  recordSuccess() {
    this.failures = 0;
    this.state = 'CLOSED';
  }

  recordFailure() {
    this.failures++;
    if (this.failures >= this.threshold || this.state === 'HALF_OPEN') {
      this.state = 'OPEN';
      // Exponential backoff with jitter
      const jitter = Math.random() * 1000;
      const cooldown = Math.min(60000, this.baseTimeoutMs * Math.pow(2, this.failures - 1)) + jitter;
      this.nextAttemptTime = Date.now() + cooldown;
    }
  }

  isOpen(): boolean {
    return this.state === 'OPEN' && Date.now() < this.nextAttemptTime;
  }
}

/**
 * Model Cascade Router
 * Prioritizes blazing fast/low-cost free tier models, cascading to resilient backups on 429s.
 */
export class ModelCascadeRouter {
  private breakers = new Map<string, CircuitBreaker>();

  // Tiered fallback progression
  readonly cascadeTiers = [
    'auto',
    'llama-3.3-70b-versatile',
    'gemini-2.0-flash',
    'llama-3.1-8b-instant',
    'qwen/qwen-2.5-72b-instruct',
  ];

  getBreaker(model: string): CircuitBreaker {
    if (!this.breakers.has(model)) {
      this.breakers.set(model, new CircuitBreaker());
    }
    return this.breakers.get(model)!;
  }

  /**
   * Returns next available model that is not circuit-broken.
   */
  resolveCandidateModel(preferred = 'auto'): string {
    const breaker = this.getBreaker(preferred);
    if (breaker.canExecute()) {
      return preferred;
    }

    for (const fallback of this.cascadeTiers) {
      if (this.getBreaker(fallback).canExecute()) {
        return fallback;
      }
    }

    // Fail-open: return default
    return preferred;
  }
}

// Global Singleton instances
export const quotaManager = new QuotaManager();
export const modelRouter = new ModelCascadeRouter();
