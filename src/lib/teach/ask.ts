/**
 * Asks the tutor for a lesson about what is on the screen: its picture and its words go with the question. Models are
 * tried in turn (TEACH_ROUTES); one that has said nothing after a while gives way to the next. The lesson is one
 * message of the user's on the plan (a doubt asked during it is another).
 */

import { brainService } from '../freellmapi';
import type { ChatMessage, MessageContentPart } from '../laava-persona';
import { TEACH_ROUTES } from '../model-routes';
import { TEACH_PROMPT } from './prompt';

/** A model that has written nothing by now is passed over for the next. */
const FIRST_WORD_MS = 10_000;

export async function askTutor(
  request: { question: string; listing: string; image: string | null; screenFacts?: string; turn: string; aloud?: boolean },
  onDelta: (piece: string) => void,
  signal: AbortSignal
): Promise<string> {
  const today = new Date().toISOString().slice(0, 10);
  const asked: MessageContentPart[] = [{ type: 'text', text: `${request.question}${request.screenFacts ? `\n\n[On the screen]\n${request.screenFacts}` : ''}` }];
  if (request.image) asked.push({ type: 'image_url', image_url: { url: request.image } });
  const messages: ChatMessage[] = [
    { role: 'system', content: TEACH_PROMPT(request.listing, today) },
    { role: 'user', content: asked },
  ];
  let last: unknown = null;
  for (const route of TEACH_ROUTES) {
    const attempt = new AbortController();
    const stopAttempt = () => attempt.abort();
    signal.addEventListener('abort', stopAttempt);
    let wrote = false;
    const quiet = setTimeout(() => !wrote && attempt.abort(), FIRST_WORD_MS);
    try {
      const text = await brainService.streamCompletion({
        messages,
        model: route.model,
        temperature: 0.4,
        maxTokens: route.maxTokens,
        reasoningEffort: route.reasoningEffort,
        countsAsMessage: true,
        // Said aloud, a lesson is one voice message; once those are used it is written only, one agent message.
        voice: request.aloud !== false,
        turn: request.turn,
        signal: attempt.signal,
        onDelta: (piece) => {
          wrote = true;
          onDelta(piece);
        },
      });
      if (text.trim()) return text;
    } catch (err) {
      // The plan's answer (used up, signed out) is the answer: another model would be a way round it.
      if (signal.aborted || (err as { plan?: boolean }).plan) throw err;
      // A model that already began the lesson is not swapped mid-way: what it said stands.
      if (wrote) return '';
      last = err;
    } finally {
      clearTimeout(quiet);
      signal.removeEventListener('abort', stopAttempt);
    }
  }
  throw last instanceof Error ? last : new Error("Couldn't start the lesson just now.");
}
