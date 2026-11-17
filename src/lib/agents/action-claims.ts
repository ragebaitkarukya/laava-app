/**
 * The chat model cannot do anything on the computer: only agents can, and
 * what they did is on their own card. So a chat reply that says something was
 * opened, closed, played or changed is false by construction. (The owner
 * asked to "close spotify", was told it was closed, and it was still open.)
 *
 * When a message that looked like a request for an action ends up answered by
 * chat, the reply is held back until it is complete, checked here, and
 * replaced with a plain statement that nothing was done if it claims
 * otherwise.
 */

/** Things AskLaava's agents do on a computer, as a past or present participle. */
const DID = 'closed|opened|launched|played|paused|resumed|skipped|deleted|removed|moved|renamed|copied|created|saved|sent|muted|quit|shut(?: down)?';
const DOING = 'closing|opening|launching|playing|pausing|resuming|skipping|deleting|removing|moving|renaming|copying|creating|saving|sending|muting|quitting|shutting(?: down)?';

const CLAIMS: readonly RegExp[] = [
  // "I closed Spotify", "I've just opened it", "I'm closing it now", "I went ahead and deleted them"
  new RegExp(`\\b(?:i|we)(?:'ve|'m| have| am)?(?:\\s+(?:have|just|now|already|successfully|went ahead and|gone ahead and))*\\s+(?:${DID}|${DOING})\\b`, 'i'),
  // "Spotify has been closed", "the files have been moved"
  new RegExp(`\\b(?:has|have|had) (?:now |just |already )?been (?:${DID})\\b`, 'i'),
  // "Spotify is now closed", "it's now playing"
  /\b(?:is|are|it's|that's|they're) now (?:closed|open|playing|paused|gone|running|shut|deleted|saved|sent)\b/i,
  // A reply that opens with the deed: "Done.", "Closed Spotify.", "Opening Spotify now", "All set"
  new RegExp(`^\\W*(?:done|all done|all set|there you go|${DID}|${DOING})\\b`, 'i'),
];

/**
 * Whether a message asks for something to be done on the computer (open, close, play, delete...), as opposed to an
 * answer (summarise, explain, what is this). Only a reply to such a message is checked for claims: a summary of a page
 * naturally says things like "it was launched in 2021" (owner, 2026-11-17: "summarise this page" was refused).
 */
export function asksForAction(message: string): boolean {
  return /\b(?:open|close|quit|exit|launch|start|run|play|pause|resume|skip|stop|mute|unmute|delete|remove|trash|move|copy|rename|send|email|create|make|save|install|uninstall|download|turn (?:on|off)|switch (?:on|off)|set)\b/i.test(message);
}

/** Whether a reply says, in so many words, that AskLaava did or is doing something on the computer. */
export function claimsAction(reply: string): boolean {
  // Sentence by sentence, so "^" also catches a deed that opens a later sentence.
  return reply
    .split(/(?<=[.!?\n])\s+/)
    .map((sentence) => sentence.trim())
    .some((sentence) => sentence !== '' && CLAIMS.some((claim) => claim.test(sentence)));
}

/** What the user reads instead of a claim, by why no agent took the message. */
export const NOTHING_DONE = {
  conversation: "I can't do that one yet, so nothing was changed on your computer.",
  unavailable: "I couldn't get to that just now, so nothing was done. Ask me again in a minute.",
} as const;

/** The note the chat model gets for such a turn, so it rarely needs correcting. */
export const NO_ACTION_NOTE =
  "No agent ran for the user's last message, so nothing was done on the computer: nothing was opened, closed, played, moved or changed. Answering is still yours to do: summarising, explaining or reading what is on their screen, answering a question, writing text for them to read. Do that fully. Only if they asked you to DO something on the computer (open, close, play, move, delete, send or change something), say in one plain sentence that you can't do that one yet. Never say or imply that something was done or is being done on the computer.";
