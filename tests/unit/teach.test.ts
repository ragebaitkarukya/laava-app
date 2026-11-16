// @vitest-environment jsdom
/**
 * Teach mode (owner, 2026-11-16): the lesson's lines are said aloud, each line's mark or note happens while it is
 * heard, one pen at a time (screen, then SlipPad, then screen...), notes written about as long as their line takes
 * to say, a full SlipPad followed by a new one.
 */
import { describe, expect, it } from 'vitest';
import { asksToTeach, BeatReader, teach, writingMs, type Beat } from '../../src/lib/teach/teach.ts';
import { LessonController, NOTES_PER_PAGE, wrapNote } from '../../src/lib/lesson-controller.ts';

const LESSON = `TITLE: Why leaves are green
SAY: Look at this heading here, chlorophyll.
MARK: !underline 4 "Chlorophyll"
SAY: It catches sunlight, but only red and blue light.
WRITE: Chlorophyll: absorbs red + blue
SAY: Green bounces back, and that's the green you see.
MARK: !circle 9 "reflected"
WRITE: Green = reflected
SAY: To sum up: chlorophyll traps light.
`;

describe('reading a lesson', () => {
  it('gives out beats of one line and at most one action, a second action as a beat of its own', () => {
    const beats: Beat[] = [];
    const reader = new BeatReader((b) => beats.push(b));
    for (const piece of LESSON.match(/.{1,9}/gs)!) reader.push(piece);
    reader.end();
    expect(reader.title).toBe('Why leaves are green');
    expect(beats.map((b) => [b.say.slice(0, 12), b.action?.kind ?? null])).toEqual([
      ['Look at this', 'mark'],
      ['It catches s', 'write'],
      ['Green bounce', 'mark'],
      ['', 'write'],
      ['To sum up: c', null],
    ]);
  });

  it('knows when it is asked to teach', () => {
    for (const yes of ['teach me this', 'Can you teach me photosynthesis?', 'explain this step by step', 'mujhe ye samjhao']) expect(asksToTeach(yes)).toBe(true);
    for (const no of ['what is this?', 'my teacher said', 'explain this']) expect(asksToTeach(no)).toBe(false);
  });
});

it('plays a lesson: each action when its line is heard, one pen at a time, everything said written for the chat', async () => {
  const log: string[] = [];
  const queue: { text: string; onStart?: (seconds: number) => void; cue?: { word: string; run: () => void } }[] = [];
  const speaker = {
    begin: () => log.push('begin'),
    say: (text: string, onStart?: (seconds: number) => void, cue?: { word: string; run: () => void }) => queue.push({ text, onStart, cue }),
    end: () => log.push('end'),
    // Lines are "heard" in order once the lesson is in.
    done: async () => {
      for (const line of queue) {
        log.push(`heard: ${line.text.slice(0, 10)}`);
        line.onStart?.(3);
        if (line.cue) log.push(`cue on ${line.cue.word}`);
        line.cue?.run();
        await new Promise((r) => setTimeout(r, 1));
      }
    },
    stop: () => {},
  };
  const said: string[] = [];
  const result = await teach(
    {
      ask: async (onDelta) => {
        onDelta(LESSON);
        return LESSON;
      },
      speaker,
      marks: { push: (t) => (log.push(`mark ${t.trim()}`), ''), flush: () => void log.push('drawn now'), end: () => (log.push('marks over'), '') },
      notes: (title) => {
        log.push(`notes "${title}"`);
        return { write: (text, ms) => log.push(`write ${text} (${ms} ms)`), end: () => log.push('notes over') };
      },
      onSaid: (t) => said.push(t),
      signal: new AbortController().signal,
      wait: async () => {},
    },
    'teach me'
  );
  expect(result.beats).toBe(5);
  expect(said).toHaveLength(4);
  const actions = log.filter((l) => /^(mark !|write |notes ")/.test(l));
  expect(actions).toEqual(['mark !underline 4 "Chlorophyll"', 'notes "Why leaves are green"', 'write Chlorophyll: absorbs red + blue (992 ms)', 'mark !circle 9 "reflected"', 'write Green = reflected (650 ms)']);
  // A mark on words waits for those words to be said.
  expect(log).toContain('cue on Chlorophyll');
  // The first mark is made only once its line is heard.
  expect(log.indexOf('mark !underline 4 "Chlorophyll"')).toBeGreaterThan(log.indexOf('heard: Look at th'));
  // Each mark is drawn the moment it is made, not when the lesson ends.
  expect(log[log.indexOf('mark !underline 4 "Chlorophyll"') + 1]).toBe('drawn now');
  expect(log.slice(-2)).toEqual(['marks over', 'notes over']);
});

describe("the lesson's SlipPad", () => {
  it('writes notes a line at a time at the pace given, and starts a new SlipPad when a page is full', () => {
    const lesson = new LessonController();
    const pad = lesson.notes('Osmosis', 'teach me');
    for (let i = 0; i < NOTES_PER_PAGE + 2; i++) pad.write(`Note ${i + 1}`, 2000);
    pad.end();
    const { cards, status, title } = lesson.getSnapshot();
    expect(status).toBe('done');
    expect(title).toBe('Osmosis');
    expect(cards.map((c) => c.title)).toEqual(['Osmosis', 'Osmosis (2)']);
    const texts = cards[1].events.flatMap((e) => (e.t === 'object.add' && e.obj.type === 'text' ? [[e.obj.text, e.obj.ms]] : []));
    expect(texts).toEqual([
      ['Note 8', 2000],
      ['Note 9', 2000],
    ]);
  });

  it('breaks a long note between words', () => {
    expect(wrapNote('The light-dependent reactions happen in the thylakoid membranes of the chloroplast')).toEqual(['The light-dependent reactions happen in the thylakoid', 'membranes of the chloroplast']);
  });
});

it('removes the SlipPads for good when they are closed from the chat', () => {
  const lesson = new LessonController();
  const pad = lesson.notes('Osmosis', 'teach me');
  pad.write('Water moves to higher solute', 2000);
  pad.end();
  lesson.clear();
  expect(lesson.getSnapshot()).toMatchObject({ status: 'idle', cards: [], title: null });
});

it('writes a note about three times faster than before, and never longer than two thirds of its line', () => {
  expect(writingMs('Chlorophyll: absorbs red + blue', 4)).toBe(992);
  expect(writingMs('A very long note that goes on and on about the topic', 1.5)).toBe(990);
  expect(writingMs('Hi', 3)).toBe(650);
});
