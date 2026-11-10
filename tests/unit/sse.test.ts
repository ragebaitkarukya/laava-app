import { describe, it, expect } from 'vitest';
import { readSseDeltas } from '../../src/lib/freellmapi.ts';

function bodyOf(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(encoder.encode(c));
      controller.close();
    },
  });
}

async function drain(chunks: string[]): Promise<string[]> {
  const out: string[] = [];
  for await (const d of readSseDeltas(bodyOf(chunks))) out.push(d);
  return out;
}

const frame = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;

describe('readSseDeltas', () => {
  it('yields deltas in order across chunk boundaries that split a frame', async () => {
    const text = frame('{"v":1,') + frame('"seq":0}\n') + 'data: [DONE]\n\n';
    const chunks = [text.slice(0, 17), text.slice(17, 40), text.slice(40)];
    expect(await drain(chunks)).toEqual(['{"v":1,', '"seq":0}\n']);
  });

  it('stops at [DONE] and ignores anything after it', async () => {
    expect(await drain([frame('a') + 'data: [DONE]\n\n' + frame('b')])).toEqual(['a']);
  });

  it('accepts "data:" without a space and skips comments and empty deltas', async () => {
    const noSpace = `data:${JSON.stringify({ choices: [{ delta: { content: 'x' } }] })}\n`;
    const empty = `data: ${JSON.stringify({ choices: [{ delta: {} }] })}\n`;
    expect(await drain([': keep-alive\n', empty, noSpace, 'data: not json\n'])).toEqual(['x']);
  });

  it('yields a final frame that arrives without a trailing newline', async () => {
    expect(await drain([frame('a').trimEnd()])).toEqual(['a']);
  });

  it('decodes a multi-byte character split across chunks', async () => {
    const bytes = new TextEncoder().encode(frame('a² + b² = c²'));
    const cut = bytes.indexOf(0xc2) + 1; // split inside the UTF-8 sequence for ²
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, cut));
        controller.enqueue(bytes.slice(cut));
        controller.close();
      },
    });
    const out: string[] = [];
    for await (const d of readSseDeltas(body)) out.push(d);
    expect(out).toEqual(['a² + b² = c²']);
  });
});
