import { describe, it, expect } from 'vitest';
import { writtenAddresses } from '../../src/lib/dictation.ts';

describe('addresses said aloud are written as addresses', () => {
  it.each([
    // The owner's own dictation (2026-11-13), as the transcription gave it and as it was meant.
    ['Mail this drive to manav dhanawat 987 at the rate gmail dot com', 'Mail this drive to manavdhanawat987@gmail.com'],
    ['Mail this drive to Manav Danawat987 ATTHE gmail.com', 'Mail this drive to manavdanawat987@gmail.com'],
    ['send it to riya at gmail dot com please', 'send it to riya@gmail.com please'],
    ['email john dot doe at the rate outlook dot com', 'email john.doe@outlook.com'],
    ['my address is priya underscore k at the rate yahoo dot co dot in', 'my address is priya_k@yahoo.co.in'],
    ['write to sam@gmail.com', 'write to sam@gmail.com'],
    ['open gmail dot com', 'open gmail.com'],
    ['the name is D H A N A W A T', 'the name is DHANAWAT'],
  ])('%s', (said, written) => {
    expect(writtenAddresses(said)).toBe(written);
  });

  it('leaves ordinary sentences alone', () => {
    for (const plain of ['Meet me at the station at five.', 'I am at home.', 'Look at the rate of growth.', 'Open YouTube and play the latest video.', 'A B testing is fun.']) {
      expect(writtenAddresses(plain)).toBe(plain);
    }
  });
});
