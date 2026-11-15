/** Replies in short blocks (owner, 2026-11-16): conversation as a few texts, a real answer as one message. */
import { describe, expect, it } from 'vitest';
import { shownWhileArriving, textBlocks, typingMs } from '../../src/lib/chat-blocks.ts';

describe('replies in short blocks', () => {
  it('sends conversation as its short paragraphs, one message each', () => {
    expect(textBlocks("Ha, nice. That's the fix.\n\nIt was the missing await.\n\nRun it again?")).toEqual(["Ha, nice. That's the fix.", 'It was the missing await.', 'Run it again?']);
  });

  it('keeps a real answer together: steps, lists, code, tables, or one paragraph', () => {
    const steps = 'Do this:\n\n1. Open settings\n2. Turn it off';
    const list = 'Three causes:\n\n- heat\n- light';
    const code = 'Try this:\n\n```js\nawait load();\n```';
    const table = 'Here:\n\n| a | b |\n| --- | --- |';
    for (const reply of [steps, list, code, table, 'Just one line.']) expect(textBlocks(reply)).toEqual([reply]);
  });

  it('keeps long paragraphs together, and more than four of them', () => {
    expect(textBlocks(`${'word '.repeat(70)}\n\nshort`)).toHaveLength(1);
    expect(textBlocks('a\n\nb\n\nc\n\nd\n\ne')).toHaveLength(1);
  });

  it('shows only the first message while a conversational reply is arriving', () => {
    expect(shownWhileArriving('Nice catch.\n\nThe second th')).toBe('Nice catch.');
    expect(shownWhileArriving('Steps:\n\n1. Op')).toBe('Steps:\n\n1. Op');
    expect(shownWhileArriving('Still on the first')).toBe('Still on the first');
  });

  it('types for about as long as a quick typist, never long', () => {
    expect(typingMs('ok')).toBeLessThan(600);
    expect(typingMs('x'.repeat(500))).toBe(1600);
  });
});
