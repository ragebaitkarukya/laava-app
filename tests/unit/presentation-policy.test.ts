import { describe, it, expect } from 'vitest';
import { asksForScreenInk, decideSketch } from '../../src/lib/presentation-policy.ts';

describe('decideSketch', () => {
  it.each([
    'Draw the structure of benzene',
    'can you sketch how TCP handshakes work?',
    'Plot y = x^2 from -3 to 3',
    'show me a diagram of the krebs cycle',
    'Visualise a binary search',
    'map this out for me',
  ])('explicit drawing request sketches: %s', (msg) => {
    expect(decideSketch(msg)).toEqual({ intent: 'must-draw', reason: 'explicit-request' });
  });

  it.each([
    "Explain recursion, but don't draw anything",
    'no diagram please, just explain closures',
    'keep it in chat: what is a monad?',
    'text only - how does DNS work?',
    'Do not sketch, explain entropy',
  ])('explicit no-drawing request wins even when it mentions drawing: %s', (msg) => {
    expect(decideSketch(msg)).toEqual({ intent: 'no-draw', reason: 'explicit-request' });
  });

  it.each(['hi', 'Hello Laava!', 'thanks', 'thank you!', 'ok', 'good morning', 'got it.'])(
    'greetings and acknowledgements never sketch: %s',
    (msg) => {
      expect(decideSketch(msg)).toEqual({ intent: 'no-draw', reason: 'short-answer' });
    }
  );

  it.each([
    'who are you',
    'Who are you?',
    'how are you',
    'hey, how are you doing today?',
    "what's up",
    'what can you do?',
    'who made you',
    'what is AskLaava?',
    'are you an AI?',
    "what's your name",
    "I'm fine",
    'tell me a joke',
    'lol',
  ])('small talk and questions about the assistant never sketch: %s', (msg) => {
    expect(decideSketch(msg)).toEqual({ intent: 'no-draw', reason: 'short-answer' });
  });

  it.each([
    'How does a neural network classify an input?',
    'What is the capital of France?',
    'thanks, now how do transformers work?',
    'Explain the Pythagorean theorem',
    'how are neurons connected?',
    'who are you named after in physics, Newton or Einstein?',
    'what are you made of if you are a star?',
    'how is it going from DNA to protein?',
  ])('everything else is left to the lesson model: %s', (msg) => {
    expect(decideSketch(msg)).toEqual({ intent: 'model-decides', reason: 'model-decides' });
  });

  it.each([
    'Mark the vocabulary and interesting words on this page',
    'circle the hard words',
    'underline the error',
    'highlight the key dates in this paragraph',
    'can you point out the typos?',
    'show me where the export button is',
    'draw a circle around the save button',
    'draw an arrow to the settings',
  ])('marks asked for on the screen are the screen\'s job, not the SlipPad\'s: %s', (msg) => {
    expect(decideSketch(msg)).toEqual({ intent: 'no-draw', reason: 'screen-marks' });
  });

  it.each(['underline the given values and draw the free-body diagram', 'circle the forces on my screen and sketch the motion'])(
    'marks and a sketch asked for together get both: %s',
    (msg) => {
      expect(decideSketch(msg)).toEqual({ intent: 'must-draw', reason: 'explicit-request' });
    }
  );

  it.each(['what is the area of a circle?', 'draw a circle and its tangent', 'draw the unit circle'])('"circle" as a thing to draw is still a sketch: %s', (msg) => {
    expect(decideSketch(msg).reason).not.toBe('screen-marks');
  });

  it.each(['write this sentence on my screen: The quick brown fox. It jumps.', 'draw this sentence on the screen', 'Draw "hello world" on my screen', 'jot my name on the screen'])(
    "words to write on the screen are the screen pen's, not the SlipPad's: %s",
    (msg) => {
      expect(decideSketch(msg)).toEqual({ intent: 'no-draw', reason: 'screen-marks' });
    }
  );
});

describe('labelling what is on the screen (owner, 2026-11-14: a heart picture, "label it", and the SlipPad drew another heart)', () => {
  it.each(['label it', 'label this', 'Label this on my screen', 'label it, I should see it on my screen', 'draw it on my screen', 'draw the labels on my screen', 'annotate these'])(
    "is the screen pen's, never a SlipPad sketch: %s",
    (msg) => {
      expect(decideSketch(msg)).toEqual({ intent: 'no-draw', reason: 'screen-marks' });
      expect(asksForScreenInk(msg)).toBe(true);
    }
  );
});

describe('asksForScreenInk', () => {
  it.each([
    'write this on my screen',
    'Write the following on the screen. Life is short. Make it count.',
    'draw a heart on my screen',
    'circle the hard words',
    'show me where the save button is',
  ])("drawing or writing on the screen is never an agent's job: %s", (msg) => {
    expect(asksForScreenInk(msg)).toBe(true);
  });

  it.each(['write a file called notes.txt on my desktop', 'type hello in notepad', 'open spotify', 'write an email to Riya'])('everything else can still go to an agent: %s', (msg) => {
    expect(asksForScreenInk(msg)).toBe(false);
  });
});

