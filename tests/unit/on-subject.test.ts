import { describe, expect, it } from 'vitest';
import { onSubject } from '../../src/lib/on-subject';
import { streamLesson } from '../../src/lib/lesson-stream';
import { streamScene } from '../../src/lib/scene3d/stream';
import type { SceneLine } from '../../src/lib/scene3d/protocol';

describe('a picture is of what was asked (owner, 2026-11-14: "I asked it to draw brain and it drew heart ... make sure it never happens")', () => {
  it.each([
    ['The human brain', 'draw the brain'],
    ['How blood circulates', 'explain the circulatory system'],
    ['Lungs and bronchi', 'show me the lung'],
    ['F-16 in flight', 'a fighter jet, the F-16'],
    ['Anything', 'draw it'], // nothing to compare with: not checked
    ['Human heart', 'दिल का चित्र बनाओ'], // another script: not checked
    ['Anatomy of the human eye', 'draw the human eye'], // three letters are a subject too
  ])('"%s" is a picture of "%s"', (title, asked) => {
    expect(onSubject(title, asked)).toBe(true);
  });

  it.each([
    ['The human heart', 'draw the brain'],
    ['Solar system', 'how does a car engine work?'],
  ])('"%s" is not a picture of "%s"', (title, asked) => {
    expect(onSubject(title, asked)).toBe(false);
  });
});

/** A model that writes `answers[n]` on its n-th request (the last one again after that), and the messages it got. */
function models(...answers: string[]) {
  const asked: string[] = [];
  const complete = (async (request: { messages: { content: string }[]; onDelta: (d: string) => void; signal?: AbortSignal }) => {
    asked.push(request.messages[request.messages.length - 1].content);
    const answer = answers[Math.min(asked.length - 1, answers.length - 1)];
    for (const line of answer.split(/(?<=\n)/)) {
      if (request.signal?.aborted) throw new Error('aborted');
      request.onDelta(line);
    }
    return answer;
  }) as never;
  return { asked, complete };
}

describe('the check in the engine', () => {
  const heart = '{"t":"title","text":"The human heart"}\n{"t":"card","kind":"steps","items":[{"id":"a","text":"Atria"}]}\n';
  const brain = '{"t":"title","text":"The human brain"}\n{"t":"card","kind":"steps","items":[{"id":"a","text":"Cerebrum"}]}\n';

  it('stops a drawing of the wrong subject before anything is shown, and asks again, told what was asked', async () => {
    const { asked, complete } = models(heart, brain);
    const titles: (string | null)[] = [];
    const events: string[] = [];
    const result = await streamLesson([{ role: 'user', content: 'draw the brain' }], {
      intent: 'must-draw',
      complete,
      onCommitted: (title) => titles.push(title),
      onEvent: (event) => event.t === 'scene.begin' && events.push(event.title),
    });
    expect(titles).toEqual(['The human brain']);
    expect(events).toEqual(['The human brain']);
    expect(result.attempts.map((a) => a.outcome)).toEqual(['off-subject', 'drew']);
    expect(asked[1]).toContain('The user asked: "draw the brain"');
  });

  // Live, 2026-11-16: "the human lungs" drawn under the title "The human respiratory system" was thrown away twice.
  it('lets the plan line decide when the title names the wider system', async () => {
    const lungs = '{"t":"title","text":"The human respiratory system"}\n{"t":"plan","text":"The lungs from the front, the trachea down the middle."}\n{"t":"card","kind":"steps","items":[{"id":"a","text":"Trachea"}]}\n';
    const { complete } = models(lungs, lungs);
    const titles: (string | null)[] = [];
    const result = await streamLesson([{ role: 'user', content: 'draw the human lungs' }], { intent: 'must-draw', complete, onCommitted: (title) => titles.push(title) });
    expect(result.attempts).toHaveLength(1);
    expect(result.attempts[0].outcome).not.toBe('off-subject');
    expect(titles).toEqual(['The human respiratory system']);
  });

  it('does the same for a 3D model', async () => {
    const jet = '{"t":"scene","title":"Fighter jet"}\n{"t":"part","id":"a","shape":"sphere","r":1}\n{"t":"done"}\n';
    const engine = '{"t":"scene","title":"Car engine"}\n{"t":"part","id":"a","shape":"sphere","r":1}\n{"t":"done"}\n';
    const { asked, complete } = models(jet, engine);
    const lines: SceneLine[] = [];
    const result = await streamScene([{ role: 'user', content: 'show a car engine in 3D' }], { complete, onLine: (l) => lines.push(l) });
    expect(lines.filter((l) => l.t === 'scene').map((l) => (l as { title: string }).title)).toEqual(['Car engine']);
    expect(result.attempts.map((a) => a.outcome)).toEqual(['off-subject', 'built']);
    expect(asked[1]).toContain('The user asked: "show a car engine in 3D"');
  });
});
