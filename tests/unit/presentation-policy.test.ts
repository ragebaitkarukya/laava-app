import { describe, it, expect } from 'vitest';
import { decideSketch } from '../../src/lib/presentation-policy.ts';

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
});
