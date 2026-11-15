/**
 * Replies in short blocks (owner, 2026-11-16): ordinary conversation arrives the way a person texts, a few short
 * messages one after another, each with the typing dots before it; a real answer that belongs together (steps, a
 * list, code, a table, a report) stays one message.
 *
 * The model writes its short messages as paragraphs (laava-persona.ts says so); these functions decide whether a
 * reply is conversation, and so how many messages it is, and when each one is shown.
 */

/** A reply with structure in it is one message: lists, numbered steps, code, headings, tables. */
const STRUCTURED = /```|^\s*(?:[-*•]|\d+[.)])\s|^\s*#{1,6}\s|^\s*\|.*\|\s*$/m;
/** A paragraph longer than this is an explanation, not a text message. */
const MAX_BLOCK = 280;
const MAX_BLOCKS = 4;

/** The messages a reply is shown as: its paragraphs when it is conversation, otherwise the reply whole. */
export function textBlocks(reply: string): string[] {
  const text = reply.trim();
  if (!text || STRUCTURED.test(text)) return [text];
  const parts = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2 || parts.length > MAX_BLOCKS || parts.some((p) => p.length > MAX_BLOCK)) return [text];
  return parts;
}

/** While a reply is still arriving: what to show of it, its first message when it is turning out to be conversation. */
export function shownWhileArriving(partial: string): string {
  const cut = partial.search(/\n\s*\n/);
  if (cut < 0 || STRUCTURED.test(partial)) return partial;
  const first = partial.slice(0, cut).trim();
  return first.length > 0 && first.length <= MAX_BLOCK ? first : partial;
}

/** How long the typing dots show before a message: about as long as a quick typist would take, never long. */
export function typingMs(block: string): number {
  return Math.min(1600, 450 + block.length * 18);
}
