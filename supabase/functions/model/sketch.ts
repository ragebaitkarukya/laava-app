/**
 * Whether a sketch request is drawing: a SlipPad sketch costs one agent task (owner, 2026-11-14), and only when
 * the sketch model really draws. It answers NONE when there is nothing to draw, and that costs no task. This reads
 * the start of the model's streamed answer (OpenAI-style server-sent events) until that is clear.
 *
 * No imports: the app's tests read this file too (tests/unit/router-sketch.test.ts).
 */

/** The text the model has written so far, from the complete `data:` lines of a server-sent-events stream. */
export function sseContent(events: string): string {
  let text = '';
  for (const line of events.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) continue;
    const data = trimmed.slice(5).trim();
    if (!data || data === '[DONE]') continue;
    try {
      const delta = JSON.parse(data)?.choices?.[0]?.delta?.content;
      if (typeof delta === 'string') text += delta;
    } catch {
      // a line cut in half: it is read again once the rest of it has come
    }
  }
  return text;
}

/**
 * 'draws' or 'none' once the answer's start makes it certain, else null (read on). Leading space, a code fence
 * and quotes are skipped; NONE is the whole of a "nothing to draw" answer, and any drawing starts with a line of
 * its own (`{"t":"title",...}`). An answer that ended before saying anything draws nothing.
 */
export function sketchDecision(content: string, ended: boolean): 'draws' | 'none' | null {
  const start = content.replace(/^[\s`'"]*(?:json\b)?[\s`'"]*/i, '');
  if (/^none\b/i.test(start) || (ended && /^n?o?n?e?$/i.test(start.trim()))) return 'none';
  if (start.length >= 4) return 'draws';
  return ended ? (start ? 'draws' : 'none') : null;
}

/**
 * Reads the start of a streamed answer until it is clear whether it draws, and gives back the whole stream to pass
 * on (what was read, then the rest as it comes).
 */
export async function peekSketch(stream: ReadableStream<Uint8Array>): Promise<{ draws: boolean; body: ReadableStream<Uint8Array> }> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const read: Uint8Array[] = [];
  let events = '';
  let ended = false;
  let decision: 'draws' | 'none' | null = null;
  while (decision === null) {
    const { value, done } = await reader.read();
    if (done) {
      ended = true;
      decision = sketchDecision(sseContent(events + decoder.decode()), true);
      break;
    }
    read.push(value);
    events += decoder.decode(value, { stream: true });
    decision = sketchDecision(sseContent(events), false);
  }
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of read) controller.enqueue(chunk);
      if (ended) controller.close();
    },
    async pull(controller) {
      const { value, done } = await reader.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  return { draws: decision === 'draws', body };
}
