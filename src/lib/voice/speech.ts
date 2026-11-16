/**
 * AskLaava speaking: a reply said aloud, phrase by phrase, while it is still being written, with the words lit up
 * as they are said (owner, 2026-11-16: a spoken question gets a spoken answer, written in the chat too, with
 * subtitles like the introduction's).
 *
 * The voice's own playback is the clock (as HeyClicky explains its own: "audio playback as your master clock"): a
 * reply is cut into short phrases as it streams in; each phrase's voice is fetched a little ahead and played the
 * moment the one before ends, so there is no gap; whatever goes with a phrase (a mark on the screen, a line on the
 * SlipPad, in teach mode) starts when that phrase starts being heard.
 *
 * The outside (the voice service, the speakers) comes in as functions, so all of this is tested without sound.
 */

/** A piece of a phrase's voice as it arrives: 16-bit samples, and when each of some characters of the phrase is said. */
export interface VoiceChunk {
  pcm: Int16Array;
  chars?: string[];
  /** Seconds from the start of the phrase, one per character in `chars`. */
  starts?: number[];
}
/** `turn`: the reply it belongs to (what the user said), which the voice route counts as one voice message. */
export type FetchVoice = (text: string, signal: AbortSignal, turn?: string) => AsyncIterable<VoiceChunk>;

/** The speakers: a clock, and samples played at a time on it. */
export interface AudioOut {
  now(): number;
  play(samples: Float32Array, rate: number, at: number): void;
  stop(): void;
}

export interface SpokenLine {
  words: string[];
  /** How many of the words have been said (the rest are still to come). */
  said: number;
}
export interface SpeechSnapshot {
  speaking: boolean;
  line: SpokenLine | null;
}

export const VOICE_RATE = 22_050;
/** Phrases fetched ahead of the one being heard. */
const AHEAD = 2;
/** Sound queued on the speakers ahead of what is being heard, at most, in seconds. */
const QUEUED_AHEAD_S = 1.5;
/** The longest phrase sent at once (the voice route takes 400 characters). */
const MAX_PHRASE = 380;

// ---------------------------------------------------------------------------
// Text to phrases
// ---------------------------------------------------------------------------

/** What is said of a written line: no Markdown marks, links read by their words, addresses not read out. */
export function speakable(text: string): string {
  return text
    .replace(/```[^]*?(```|$)/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/^\s{0,3}(?:#{1,6}\s+|[-*•]\s+|\d+[.)]\s+|>\s?)/gm, '')
    .replace(/\*\*|__|~~|(?<!\w)[*_](?!\s)|(?<!\s)[*_](?!\w)/g, '')
    .replace(/\|/g, ', ')
    .replace(/\[\d+\]|\[3D\?\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Cuts a reply that arrives in pieces into phrases to say: at the end of each sentence or line. The first phrase may
 * end at a comma once it is long enough, so the voice starts sooner; a sentence too long for one phrase is cut at a
 * comma or a space.
 */
export class PhraseCutter {
  private text = '';
  private cut = 0;
  private first = true;
  private inCode = false;

  push(piece: string): string[] {
    this.text += piece;
    const out: string[] = [];
    for (;;) {
      const rest = this.text.slice(this.cut);
      const end = this.nextEnd(rest);
      if (end < 0) break;
      this.cut += end;
      this.add(rest.slice(0, end), out);
    }
    return out;
  }

  /** What is left when the reply is complete. */
  flush(): string[] {
    const out: string[] = [];
    this.add(this.text.slice(this.cut), out);
    this.cut = this.text.length;
    return out;
  }

  private nextEnd(rest: string): number {
    const sentence = rest.match(/[.!?…](?=["')\]]*\s)|\n/);
    const end = sentence?.index !== undefined && sentence.index + sentence[0].length <= MAX_PHRASE ? sentence.index + sentence[0].length : -1;
    // The first phrase may end at a comma, whichever comes first, so the voice starts sooner.
    if (this.first) {
      const comma = rest.slice(40).search(/[,;:]\s/);
      if (comma >= 0 && (end < 0 || 40 + comma + 1 < end)) return 40 + comma + 1;
    }
    if (end >= 0) return end;
    if (rest.length > MAX_PHRASE) {
      const head = rest.slice(0, MAX_PHRASE);
      const at = Math.max(head.lastIndexOf(', '), head.lastIndexOf(' '));
      return at > 60 ? at + 1 : MAX_PHRASE;
    }
    return -1;
  }

  private add(raw: string, out: string[]) {
    // Code is shown, not read out: a line that opens or closes a code block, and every line inside one, is skipped.
    const fences = (raw.match(/```/g) ?? []).length;
    const wasInCode = this.inCode;
    if (fences % 2) this.inCode = !this.inCode;
    if (wasInCode || fences) return;
    const said = speakable(raw);
    if (!/[\p{L}\p{N}]/u.test(said)) return;
    this.first = false;
    out.push(said);
  }
}

/** When each word of a phrase starts, from when its characters start (the voice's own timings), in seconds. */
export function wordStarts(text: string, chars: readonly string[], starts: readonly number[]): number[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: number[] = [];
  let w = 0;
  let inWord = false;
  for (let i = 0; i < chars.length && w < words.length; i++) {
    const space = /\s/.test(chars[i]);
    if (!space && !inWord) out[w++] = starts[i];
    inWord = !space;
  }
  return out;
}

// ---------------------------------------------------------------------------
// The speaker
// ---------------------------------------------------------------------------

/** Something to do the moment a word of a phrase is said (a mark made on the very word being spoken). */
export interface Cue {
  word: string;
  run: () => void;
}

/** Which word of a phrase a cue's words begin at (-1 when the phrase does not say them). */
export function cueIndex(words: readonly string[], cue: string): number {
  const flat = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const first = flat(cue.split(/\s+/)[0] ?? '');
  if (!first) return -1;
  return words.findIndex((w) => flat(w) === first || (first.length > 4 && flat(w).startsWith(first.slice(0, -1))));
}

/** How much before its word a cue runs: the pen reaches the word as it is said. */
const CUE_LEAD_S = 0.15;

interface Phrase {
  text: string;
  /** When the phrase starts being heard, with how long it lasts (seconds). */
  onStart?: (seconds: number) => void;
  cue?: Cue;
  chunks: VoiceChunk[];
  /** Resolves when another chunk arrives or the voice ends. */
  wake: () => void;
  waiting: Promise<void> | null;
  ended: boolean;
  failed: boolean;
  /** The voice route refused: this month's voice messages are used, so nothing more is said (not even by Windows). */
  usedUp?: boolean;
  fetching: boolean;
}

export interface SpeakerDeps {
  fetchVoice: FetchVoice;
  /** Made when the first phrase is said (a page may only start sound after the user did something). */
  audio: () => AudioOut;
  /** Said by the computer's own voice when the voice service cannot say a phrase (never silent). */
  fallback?: (text: string, signal: AbortSignal) => Promise<void>;
  /** Called again and again while speaking, to move the subtitles on (requestAnimationFrame in the app). */
  frame?: (tick: () => void) => () => void;
}

export class Speaker {
  private listeners = new Set<() => void>();
  private snapshot: SpeechSnapshot = { speaking: false, line: null };
  private queue: Phrase[] = [];
  private playing = 0;
  private running = false;
  private finished = false;
  private cutter = new PhraseCutter();
  private abort = new AbortController();
  private out: AudioOut | null = null;
  private doneWaiters: (() => void)[] = [];
  /** The phrases being heard, in order: each resolves once its phrase has been heard. */
  private heard: Promise<void> = Promise.resolve();
  /** The phrase being heard now. */
  private hearing = 0;

  constructor(private readonly deps: SpeakerDeps) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getSnapshot = (): SpeechSnapshot => this.snapshot;

  /** The reply being said: sent with each phrase so the voice route counts it as one voice message. */
  private turn: string | undefined;

  /** A reply starts (`turn`: what the user said, counted as one voice message): whatever was being said stops. */
  begin(turn?: string): void {
    this.stop();
    this.turn = turn;
    this.finished = false;
  }

  /** More of the reply arrived: every finished phrase in it is queued to be said. */
  push(piece: string): void {
    for (const text of this.cutter.push(piece)) this.say(text);
  }

  /** The reply is complete: the rest is said, and nothing more will come. */
  end(): void {
    for (const text of this.cutter.flush()) this.say(text);
    this.finished = true;
    if (!this.running) {
      if (this.queue.length > this.playing) this.kick();
      else this.settle();
    }
  }

  /**
   * One phrase to say; `onStart` runs the moment it starts being heard, with how long it lasts, so what goes with it
   * (teach mode's note) can take that long; `cue` runs when a given word of it is said.
   */
  say(text: string, onStart?: (seconds: number) => void, cue?: Cue): void {
    const said = speakable(text);
    if (!said) {
      onStart?.(0);
      cue?.run();
      return;
    }
    this.queue.push({ text: said, onStart, cue, chunks: [], wake: () => {}, waiting: null, ended: false, failed: false, fetching: false });
    this.kick();
  }

  /** Resolves when everything queued has been said (or speaking was stopped). */
  done(): Promise<void> {
    if (!this.running && (this.finished || !this.queue.length)) return Promise.resolve();
    return new Promise((resolve) => this.doneWaiters.push(resolve));
  }

  /** Quiet at once: the voice stops, nothing more is said. */
  stop(): void {
    this.abort.abort();
    this.abort = new AbortController();
    this.out?.stop();
    for (const p of this.queue) p.wake();
    this.queue = [];
    this.playing = 0;
    this.hearing = 0;
    this.heard = Promise.resolve();
    this.cutter = new PhraseCutter();
    this.finished = true;
    this.set({ speaking: false, line: null });
    this.settle();
  }

  private set(next: SpeechSnapshot) {
    this.snapshot = next;
    for (const l of this.listeners) l();
  }

  private settle() {
    const waiters = this.doneWaiters.splice(0);
    for (const w of waiters) w();
  }

  private fetchAhead(signal: AbortSignal) {
    // The one being heard, the one being queued, and a couple after: no more, so a stop wastes little.
    for (let i = this.hearing; i < Math.min(this.queue.length, Math.max(this.hearing + 1 + AHEAD, this.playing + 1)); i++) {
      const p = this.queue[i];
      if (p.fetching) continue;
      p.fetching = true;
      void (async () => {
        try {
          for await (const chunk of this.deps.fetchVoice(p.text, signal, this.turn)) {
            if (signal.aborted) return;
            p.chunks.push(chunk);
            p.wake();
          }
        } catch (err) {
          if (!signal.aborted) {
            p.failed = true;
            p.usedUp = (err as { usedUp?: boolean } | null)?.usedUp === true;
          }
        } finally {
          p.ended = true;
          p.wake();
        }
      })();
    }
  }

  private next(p: Phrase): Promise<void> {
    p.waiting ??= new Promise<void>((resolve) => {
      p.wake = () => {
        p.waiting = null;
        resolve();
      };
    });
    return p.waiting;
  }

  private kick() {
    if (this.running) return;
    this.running = true;
    void this.run(this.abort.signal).finally(() => {
      this.running = false;
      if (this.queue.length > this.playing && !this.abort.signal.aborted) this.kick();
      // Everything said, and nothing more coming: whoever waits for the end hears of it.
      else if (this.finished) this.settle();
    });
  }

  /**
   * Two clocks run here. Sound is queued ahead on the speakers' clock, each phrase exactly where the last one ends,
   * so there is never a gap; what goes with a phrase (its subtitles, its marks) waits for the moment it is heard,
   * in order, on `heard`.
   */
  private async run(signal: AbortSignal) {
    let at = 0;
    while (!signal.aborted && this.playing < this.queue.length) {
      this.fetchAhead(signal);
      const index = this.playing;
      const p = this.queue[index];
      // Wait for the phrase's first sound (or its failure).
      while (!p.chunks.length && !p.ended && !signal.aborted) await this.next(p);
      if (signal.aborted) return;
      const words = p.text.split(/\s+/).filter(Boolean);
      if (!p.chunks.length && p.usedUp) {
        // No voice messages left this month: the reply stays written, and nothing is said.
        this.stop();
        return;
      }
      if (!p.chunks.length) {
        // The voice service could not say it: the computer's own voice does, after what is queued, so the reply is never silent.
        await this.heard;
        if (signal.aborted) return;
        this.hearing = index;
        this.fetchAhead(signal);
        p.onStart?.(p.text.length / 14);
        p.cue?.run();
        this.set({ speaking: true, line: { words, said: words.length } });
        await this.deps.fallback?.(p.text, signal).catch(() => {});
        this.playing++;
        at = this.out?.now() ?? 0;
        continue;
      }
      this.out ??= this.deps.audio();
      const out = this.out;
      // Never more than a little queued ahead of what is being heard, so a stop wastes little.
      await this.until(at - QUEUED_AHEAD_S, signal);
      if (signal.aborted) return;
      const start = Math.max(out.now() + 0.05, at);
      let offset = 0;
      let used = 0;
      const chars: string[] = [];
      const starts: number[] = [];
      // Every piece as it comes, each right after the last.
      while (!signal.aborted) {
        while (used < p.chunks.length) {
          const chunk = p.chunks[used++];
          const samples = new Float32Array(chunk.pcm.length);
          for (let i = 0; i < samples.length; i++) samples[i] = chunk.pcm[i] / 32768;
          out.play(samples, VOICE_RATE, start + offset);
          offset += samples.length / VOICE_RATE;
          if (chunk.chars && chunk.starts) {
            chars.push(...chunk.chars);
            starts.push(...chunk.starts);
          }
        }
        if (p.ended) break;
        await this.next(p);
      }
      if (signal.aborted) return;
      at = start + offset;
      this.playing++;
      const end = at;
      this.heard = this.heard.then(async () => {
        await this.until(start, signal);
        if (signal.aborted) return;
        this.hearing = index;
        this.fetchAhead(signal);
        p.onStart?.(end - start);
        this.set({ speaking: true, line: { words, said: 0 } });
        const stopTicking = this.tick(start, () => wordStarts(p.text, chars, starts), words);
        if (p.cue) void this.atWord(p.cue, words, start, end, () => wordStarts(p.text, chars, starts), signal);
        await this.until(end - 0.02, signal);
        stopTicking();
        if (!signal.aborted) this.set({ speaking: true, line: { words, said: words.length } });
      });
    }
    await this.heard;
    if (!signal.aborted && this.finished && this.playing >= this.queue.length) this.set({ speaking: false, line: null });
  }

  /**
   * Runs a cue when its word is said, by the voice's own timing of that word (known once its piece of voice has
   * arrived, which is before it is heard); a word the phrase does not say runs it at once.
   */
  private async atWord(cue: Cue, words: readonly string[], start: number, end: number, times: () => number[], signal: AbortSignal) {
    const i = cueIndex(words, cue.word);
    if (i < 0) return cue.run();
    const at = times()[i] ?? (i / Math.max(1, words.length)) * (end - start);
    await this.until(start + Math.max(0, at - CUE_LEAD_S), signal);
    if (!signal.aborted) cue.run();
  }

  /** Lights the words up as they are said, by the voice's clock. */
  private tick(start: number, times: () => number[], words: string[]): () => void {
    const frame = this.deps.frame;
    if (!frame || !this.out) return () => {};
    const out = this.out;
    return frame(() => {
      const t = out.now() - start;
      const known = times();
      const said = known.filter((s) => s <= t).length;
      const line = this.snapshot.line;
      if (line && line.words === words && said !== line.said) this.set({ speaking: true, line: { words, said: Math.min(said, words.length) } });
    });
  }

  /** Waits until the voice's clock reaches `time` (or speaking is stopped). */
  private async until(time: number, signal: AbortSignal) {
    const out = this.out;
    if (!out) return;
    while (!signal.aborted && out.now() < time) await new Promise((r) => setTimeout(r, Math.min(100, Math.max(5, (time - out.now()) * 1000))));
  }
}
