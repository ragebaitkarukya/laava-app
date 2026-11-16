/**
 * Teach mode: the tutor's lesson, as it streams in, turned into beats and played. Each beat's line is said aloud;
 * its action (a mark on the screen, or a note on the SlipPad) happens while that line is heard. There is one pen:
 * actions run one after another, never two at once, and a note takes about as long to write as its line takes to
 * say, so the lesson moves at the pace of speech (owner, 2026-11-16: "it should not be fast ... it should mark,
 * like step by step").
 */

export type Action = { kind: 'mark'; line: string } | { kind: 'write'; text: string };
export interface Beat {
  say: string;
  action: Action | null;
}

/**
 * Reads the lesson's lines as they arrive: TITLE, then SAY lines each followed by at most one MARK or WRITE. A beat
 * is given out once the line after it shows it is complete (its action came, or the next SAY did), or at the end.
 */
export class BeatReader {
  private text = '';
  private beat: Beat | null = null;
  title: string | null = null;

  constructor(private readonly onBeat: (beat: Beat) => void) {}

  push(piece: string): void {
    this.text += piece;
    let nl: number;
    while ((nl = this.text.indexOf('\n')) >= 0) {
      const line = this.text.slice(0, nl).trim();
      this.text = this.text.slice(nl + 1);
      if (line) this.line(line);
    }
  }

  end(): void {
    if (this.text.trim()) this.line(this.text.trim());
    this.text = '';
    this.give();
  }

  private give() {
    if (this.beat && (this.beat.say || this.beat.action)) this.onBeat(this.beat);
    this.beat = null;
  }

  private line(raw: string) {
    const line = raw.replace(/^[-*>\s]+/, '').replace(/\*\*/g, '');
    const m = line.match(/^(TITLE|SAY|MARK|WRITE)\s*:\s*(.*)$/i);
    const kind = m ? m[1].toUpperCase() : line.startsWith('!') ? 'MARK' : /^END\b/i.test(line) ? 'END' : 'TEXT';
    const body = (m ? m[2] : line).trim();
    if (kind === 'TITLE') this.title ??= body.slice(0, 60);
    else if (kind === 'SAY') {
      this.give();
      this.beat = { say: body, action: null };
    } else if (kind === 'MARK' || kind === 'WRITE') {
      if (!body) return;
      const action: Action = kind === 'MARK' ? { kind: 'mark', line: body } : { kind: 'write', text: body.slice(0, 120) };
      // One action to a beat: a second one becomes a beat of its own (said nothing, done right after).
      if (!this.beat || this.beat.action) {
        this.give();
        this.beat = { say: '', action };
      } else this.beat.action = action;
      this.give();
    } else if (kind === 'TEXT' && this.beat && !this.beat.action) this.beat.say = `${this.beat.say} ${body}`.trim();
    else if (kind === 'END') this.give();
  }
}

export interface TeachDeps {
  /** The tutor model's lesson, streamed. */
  ask: (onDelta: (piece: string) => void, signal: AbortSignal) => Promise<string>;
  /** The voice: each line said in turn; `onStart` when it starts being heard. */
  speaker: { begin(turn?: string): void; say(text: string, onStart?: (seconds: number) => void, cue?: { word: string; run: () => void }): void; end(): void; done(): Promise<void>; stop(): void };
  /** Marks on the screen (null when the screen could not be read: then marks are skipped). */
  marks: { push(text: string): string; flush(): void; end(): string } | null;
  /** The SlipPad's notes, opened at the first note. */
  notes: (title: string) => { write(text: string, ms: number): void; end(): void };
  /** Each line as it is given out, for the chat (everything said is written there too). */
  onSaid: (text: string) => void;
  signal: AbortSignal;
  /** What the user said: the lesson's voice is counted as this turn's one voice message. */
  turn?: string;
  /** Waits (tests make it instant). */
  wait?: (ms: number) => Promise<void>;
}

/** About how long a line takes to say: 14 characters a second, as measured on the voice. */
export const sayingMs = (text: string) => Math.round((text.length / 14) * 1000);
/** How long a mark on the screen takes the pen. */
const MARK_MS = 1100;
/**
 * How long a note takes to write: about 32 ms a letter (owner, 2026-11-16: the first lessons wrote at the pace of
 * the whole spoken line, 'very, very slow'), and never longer than two thirds of the line it goes with, so the
 * writing ends while that line is still being said.
 */
export const writingMs = (note: string, lineSeconds: number) => Math.round(Math.min(Math.max(note.length * 32, 650), Math.max(900, lineSeconds * 1000 * 0.66)));

/** Plays a lesson; resolves when it has all been said, marked and written. Returns the lesson's spoken words. */
export async function teach(deps: TeachDeps, fallbackTitle: string): Promise<{ said: string; beats: number }> {
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let pen: Promise<void> = Promise.resolve();
  /** When the latest line was heard, with how long it lasts (seconds). */
  let lastHeard: Promise<number> = Promise.resolve(2);
  let pad: ReturnType<TeachDeps['notes']> | null = null;
  const said: string[] = [];
  let beats = 0;
  const reader = new BeatReader((beat) => {
    beats++;
    if (beat.say) {
      said.push(beat.say);
      deps.onSaid(beat.say);
    }
    const act = beat.action;
    // The pen is one: this beat's action waits for the last one to finish, and starts when its line is heard.
    const run = (lineSeconds = 2) => {
      if (!act || deps.signal.aborted) return;
      pen = pen.then(async () => {
        if (deps.signal.aborted) return;
        if (act.kind === 'mark') {
          if (!deps.marks) return;
          deps.marks.push(`${act.line}\n`);
          deps.marks.flush(); // drawn now, while its words are said, even when it has to be pointed at
          await wait(MARK_MS);
        } else {
          pad ??= deps.notes(reader.title ?? fallbackTitle);
          const ms = writingMs(act.text, lineSeconds);
          pad.write(act.text, ms);
          await wait(ms);
        }
      });
    };
    if (beat.say) {
      let heard: (seconds: number) => void = () => {};
      lastHeard = new Promise<number>((resolve) => (heard = resolve));
      // A mark on words is made the moment those words are said (the voice's own timing), so the pen and the voice
      // meet on the word; anything else starts with its line.
      const words = act?.kind === 'mark' ? act.line.match(/^!\w+\s+\d+\s+"([^"]+)"/)?.[1] : undefined;
      deps.speaker.say(
        beat.say,
        (seconds) => {
          heard(seconds);
          if (!words) run(seconds);
        },
        words ? { word: words, run: () => run() } : undefined
      );
    }
    // An action with no line of its own goes with the line before it: after that line's own action, once it is heard.
    else void lastHeard.then((seconds) => run(seconds));
  });
  deps.speaker.begin(deps.turn);
  try {
    await deps.ask((piece) => reader.push(piece), deps.signal);
  } finally {
    reader.end();
    deps.speaker.end();
  }
  await deps.speaker.done();
  await pen;
  deps.marks?.end();
  (pad as ReturnType<TeachDeps['notes']> | null)?.end();
  return { said: said.join(' '), beats };
}

/** Whether a message asks to be taught (in so many words). */
export function asksToTeach(text: string): boolean {
  return /\bteach\s+(?:me|us)\b|\bteach\s+(?:this|it)\b|\b(?:explain|walk me through)\s+(?:this|it|that)\s+(?:to me\s+)?(?:step by step|slowly|in detail|like a teacher)\b|\b(?:samjhao|samjha do|sikhao|padhao)\b/i.test(text);
}
