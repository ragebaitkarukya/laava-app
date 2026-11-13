/**
 * A look at the screen for a question about it: the picture the chat model sees, and every word on the screen
 * with its exact box (Windows' text reader, src-tauri/src/screen_text.rs), both from the same instant. The words
 * are listed to the model line by line, so it can quote what it wants marked; their boxes are where the marks go.
 */

import { invoke } from '@tauri-apps/api/core';
import { isDesktopShell } from '../desktop-shell';
import type { ScreenWord } from './locate';
import type { Box } from './place';

export interface Look {
  /** The picture, as a JPEG data URL. */
  image: string;
  /** Every word read on the screen, in page pixels, numbered by line as in `listing`. */
  words: ScreenWord[];
  /** The screen's text line by line ("12: The rain had not stopped ..."), for the model. */
  listing: string;
  /** Where the picture is on the page (a marked part of the screen, or all of it), in page pixels. */
  shown: Box;
  /** The page's size: marks stay inside it. */
  screen: { w: number; h: number };
}

/** What the shell returns: boxes in the picture's pixels; origin and size in the screen's. */
export interface RawLook {
  image: string;
  words: { text: string; x: number; y: number; w: number; h: number; line: number }[];
  origin: [number, number];
  size: [number, number];
}

/** More text than this is listed only in part: a long listing costs time and crowds the model's attention. */
const MAX_LINES = 220;
const MAX_CHARS = 9000;

/** The words in page pixels, numbered by line from 1, and the listing of those lines. */
export function fromRaw(raw: RawLook, scale: number, screen: { w: number; h: number }): Look {
  const numberOf = new Map<number, number>();
  for (const word of raw.words) if (!numberOf.has(word.line)) numberOf.set(word.line, numberOf.size + 1);
  const words: ScreenWord[] = raw.words.map((word) => ({
    text: word.text,
    x: (raw.origin[0] + word.x) / scale,
    y: (raw.origin[1] + word.y) / scale,
    w: word.w / scale,
    h: word.h / scale,
    line: numberOf.get(word.line)!,
  }));
  return {
    image: raw.image,
    words,
    listing: listScreenText(words),
    shown: { x: raw.origin[0] / scale, y: raw.origin[1] / scale, w: raw.size[0] / scale, h: raw.size[1] / scale },
    screen,
  };
}

/** The screen's text, one numbered line each, cut short (and said so) when there is a great deal of it. */
export function listScreenText(words: readonly ScreenWord[]): string {
  const lines = new Map<number, ScreenWord[]>();
  for (const word of words) {
    const line = lines.get(word.line);
    if (line) line.push(word);
    else lines.set(word.line, [word]);
  }
  const out: string[] = [];
  let chars = 0;
  for (const [n, line] of [...lines.entries()].sort((a, b) => a[0] - b[0])) {
    const text = `${n}: ${line.sort((a, b) => a.x - b.x).map((w) => w.text).join(' ')}`;
    if (out.length >= MAX_LINES || chars + text.length > MAX_CHARS) {
      out.push('(more text further on, not listed)');
      break;
    }
    out.push(text);
    chars += text.length + 1;
  }
  return out.join('\n');
}

/** Looks at the screen (or the part of it the user marked, in page pixels). Null when not on the desktop. */
export async function lookAtScreen(area: Box | null): Promise<Look | null> {
  if (!isDesktopShell) return null;
  const scale = window.devicePixelRatio;
  const raw = await invoke<RawLook>('look_at_screen', { region: area ? [area.x * scale, area.y * scale, area.w * scale, area.h * scale] : null });
  return fromRaw(raw, scale, { w: window.innerWidth, h: window.innerHeight });
}
