import { describe, expect, it } from 'vitest';
import { peekSketch, sketchDecision, sseContent } from '../../supabase/functions/model/sketch';

/** A streamed answer as a provider sends it, cut into the given pieces. */
function stream(pieces: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const piece of pieces) controller.enqueue(encoder.encode(piece));
      controller.close();
    },
  });
}
const event = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;

async function readAll(body: ReadableStream<Uint8Array>): Promise<string> {
  return new Response(body).text();
}

describe('whether a sketch is drawing (a SlipPad sketch costs one agent task)', () => {
  it('reads the written text from the events, skipping a line cut in half', () => {
    expect(sseContent(event('NO') + event('NE') + 'data: [DONE]\n\n')).toBe('NONE');
    expect(sseContent(event('{"t":') + 'data: {"choices":[{"delta":{"cont')).toBe('{"t":');
  });

  it('says NONE costs nothing and a drawing line draws, as soon as it can tell', () => {
    expect(sketchDecision('NO', false)).toBeNull();
    expect(sketchDecision('NONE', false)).toBe('none');
    expect(sketchDecision('  ```\nNONE', false)).toBe('none');
    expect(sketchDecision('{"t"', false)).toBe('draws');
    expect(sketchDecision('', true)).toBe('none');
    expect(sketchDecision('NON', true)).toBe('none');
  });

  it('passes the whole answer on unchanged after looking at its start', async () => {
    const pieces = [event('{"t":"ti'), event('tle","text":"The heart"}\n'), event('{"t":"card"}'), 'data: [DONE]\n\n'];
    const { draws, body } = await peekSketch(stream(pieces));
    expect(draws).toBe(true);
    expect(await readAll(body)).toBe(pieces.join(''));
  });

  it('finds NONE even when it arrives a letter at a time', async () => {
    const pieces = [event('N'), event('O'), event('N'), event('E'), 'data: [DONE]\n\n'];
    const { draws, body } = await peekSketch(stream(pieces));
    expect(draws).toBe(false);
    expect(await readAll(body)).toBe(pieces.join(''));
  });

  it('counts an empty answer as no drawing', async () => {
    const { draws } = await peekSketch(stream(['data: [DONE]\n\n']));
    expect(draws).toBe(false);
  });
});
