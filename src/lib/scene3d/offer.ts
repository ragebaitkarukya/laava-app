/**
 * When AskLaava builds in 3D (owner, 2026-11-14): only when the user asks for 3D in so many words. Otherwise it answers
 * as usual, and when the answer is about a real thing worth turning round (a machine, an organ, a planet) the chat
 * model ends its reply with OFFER_MARK; the app takes the mark out and asks under the reply "Make it in 3D?". Yes
 * builds it; no leaves it.
 */

/** What the chat model writes, alone on its reply's last line, to have the app offer 3D. */
export const OFFER_MARK = '[3D?]';
const MARKS = /\s*\[3D\?\]\s*/gi;

/** The user asked for 3D: "in 3D", "a 3-D model", "three-dimensional". */
export const asksFor3D = (message: string): boolean => /\b3\s?-?d\b|\bthree[- ]?d(?:imensional)?\b/i.test(message);

/** A short yes or no to the offer, typed or said. */
export const YES_TO_OFFER = /^\s*(?:yes|yeah|yep|yup|sure|ok(?:ay)?|please|do it|go ahead|make it|build it|show me)\b/i;
export const NO_TO_OFFER = /^\s*(?:no|nope|nah|not now|no thanks|skip)\b/i;

/** The finished reply without the mark, and whether it had one. */
export function takeOffer(reply: string): { text: string; offer: boolean } {
  const offer = /\[3D\?\]/i.test(reply);
  return { text: offer ? reply.replace(MARKS, '\n').trim() : reply, offer };
}

/** A reply still arriving, as it is shown: without the mark, or the start of one at its very end. */
export function hideOffer(partial: string): string {
  const text = partial.replace(MARKS, '\n');
  const cut = /\[(?:3(?:D(?:\?)?)?)?$/i.exec(text);
  return (cut ? text.slice(0, cut.index) : text).trimEnd();
}
