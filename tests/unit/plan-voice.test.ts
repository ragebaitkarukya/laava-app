/**
 * The free plan (owner, 2026-11-16): 14 agent messages and 7 voice messages a month. A reply said aloud is asked for as
 * a voice message; with none left, the app says so and answers in writing.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { brainService, FREE_PLAN, isVoiceUsedUp, planTrouble } from '../../src/lib/freellmapi.ts';

describe('the free plan', () => {
  it('is 14 agent messages and 7 voice messages a month', () => {
    expect(FREE_PLAN).toEqual({ tasks: 14, voice: 7, research: 1 });
  });

  it("says what really stopped a job: a long job or the week's research, not used-up Asks", () => {
    const long = planTrouble(402, '{"error":{"code":"job_too_long"}}');
    expect(long).toContain('carry on');
    expect(long).not.toContain('Asks for this month');
    expect(planTrouble(402, '{"error":{"code":"research_used_up"}}', new Date(Date.now() + 3 * 86_400_000 + 60_000).toISOString())).toBe("You've used this week's deep research. The next one is ready in 3 days.");
  });

  it('says plainly what is used up, and when it comes back', () => {
    const soon = new Date(Date.now() + 3 * 86_400_000 + 60_000).toISOString();
    expect(planTrouble(402, '{"error":{"code":"voice_used_up"}}', soon)).toBe("You've used all 7 Talk-backs for this month, so I'll answer in writing. They come back in 3 days.");
    expect(planTrouble(402, '{"error":{"code":"tasks_used_up"}}', soon)).toBe("You've used all 14 Asks for this month. They come back in 3 days.");
    expect(planTrouble(402, '{"error":{"code":"sketches_used_up"}}', soon)).toMatch(/^Drawings use Asks, and you've used all 14/);
  });
});

describe('a reply said aloud', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is asked for as a voice message, and a refusal says the voice messages are used up', async () => {
    const kinds: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      kinds.push(String((init?.headers as Record<string, string>)['x-laava-kind']));
      return new Response('{"error":{"code":"voice_used_up","message":"All 7 voice messages of this month are used."}}', { status: 402, headers: { 'x-laava-router': '2' } });
    });
    let refused: unknown = null;
    await brainService.streamChat([{ role: 'user', content: 'hi' }], { routes: [{ model: 'qwen3.8-27b', maxTokens: 50 }], voice: true, turn: 'turn-voice-1', callbacks: { onToken: () => {}, onComplete: () => {}, onError: (err) => (refused = err) } });
    expect(kinds[0]).toBe('voice');
    expect(isVoiceUsedUp(refused)).toBe(true);
  });
});
