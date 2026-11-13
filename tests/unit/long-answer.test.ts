import { describe, it, expect } from 'vitest';
import { isLongAnswer, titleOf } from '../../src/components/chat/LongAnswer.tsx';

describe('long answers become a card to copy', () => {
  it('a short reply stays a message; a long one, or one built like a document, is a card', () => {
    expect(isLongAnswer('Paris is the capital of France.')).toBe(false);
    expect(isLongAnswer('Sure! Here are three ideas:\n- one\n- two\n- three')).toBe(false);
    expect(isLongAnswer('word '.repeat(200))).toBe(true);
    expect(isLongAnswer('Seas are rising.\n\n## What the sources say\n- 10 cm [1]')).toBe(true);
    expect(isLongAnswer('| a | b |\n| --- | --- |\n| 1 | 2 |')).toBe(true);
  });

  it("titles the card with the answer's heading, else its first sentence", () => {
    expect(titleOf('## Hubble vs Webb\nWebb is bigger.', 'x')).toBe('Hubble vs Webb');
    // A report starts with its answer, then headings: the answer is the title, not the first heading after it.
    expect(titleOf('Webb is larger and sees in infrared [1]. More follows.\n\n## What the sources say', 'x')).toBe('Webb is larger and sees in infrared.');
    expect(titleOf('Webb is larger and sees in infrared [1]. More follows.', 'x')).toBe('Webb is larger and sees in infrared.');
  });
});
