/**
 * Decides whether a chat message gets a SlipPad sketch, using only what the
 * user explicitly said; everything else is left to the lesson model (which
 * may answer NONE). Rules, in priority order:
 *
 *   1. An explicit "don't draw / keep it in chat / text only" never sketches.
 *   2. An explicit "draw / sketch / diagram / plot / visualise / illustrate"
 *      always sketches (the model is told not to decline).
 *   3. A short greeting or acknowledgement never sketches (and costs no request).
 *   4. Anything else: the lesson model decides.
 */

export type SketchIntent = 'must-draw' | 'no-draw' | 'model-decides';
export type SketchReason = 'explicit-request' | 'short-answer' | 'model-decides';

export interface SketchDecision {
  intent: SketchIntent;
  reason: SketchReason;
}

const EXPLICIT_NO_DRAW =
  /\b(?:no|without (?:a|any)) (?:drawing|sketch|diagram|picture)s?\b|\bdon'?t (?:draw|sketch|diagram)\b|\bdo not (?:draw|sketch)\b|\bkeep it in (?:the )?chat\b|\btext only\b|\bjust (?:tell|answer|explain in words)\b/i;

const EXPLICIT_DRAW =
  /\b(?:draw|sketch|diagram|plot|graph it|visuali[sz]e|illustrate|map (?:it|this|that) out)\b|\bshow me (?:a |the )?(?:diagram|picture|drawing|sketch|graph)\b/i;

const SHORT_SOCIAL =
  /^(?:hi|hello|hey|yo|thanks|thank you|thx|ty|ok|okay|cool|nice|great|bye|good (?:morning|afternoon|evening|night)|yes|no|yep|nope|got it|sure)[\s!.,?]*(?:laava|asklaava)?[\s!.,?]*$/i;

/**
 * Conversation with or about the assistant itself: nothing to picture.
 * Matched on the whole message (after an optional greeting), so "how are
 * neurons connected?" or "who are you named after in physics?" still reach
 * the model.
 */
const SMALL_TALK = new RegExp(
  '^(?:(?:hi|hello|hey|yo|so|ok|okay|and)[\\s,!.]+)?(?:' +
    [
      "how(?:'s| is| are| r)? (?:you|u|it going|things|everything|your day|life)(?: doing| going| today| feeling)*",
      "how do you do|what'?s up|sup|wassup|how have you been",
      "who (?:are|r) (?:you|u)|what (?:are|r) (?:you|u)|who is (?:ask)?laava|what is (?:ask)?laava|what'?s (?:ask)?laava",
      "what(?:'s| is) your name|(?:do you have|got) a name|are you (?:an? )?(?:ai|bot|robot|human|real|there|ok|okay|alive)",
      'who (?:made|built|created|trained) (?:you|u)|which (?:model|ai|llm) are you|what model are you',
      'what can (?:you|u) do|what do you do|how can you help(?: me)?|what are you (?:able to do|good at|for)',
      "(?:i'?m|i am) (?:fine|good|great|ok|okay|tired|bored|back|happy|sad)|nice to meet you|good (?:job|work|bot)|well done",
      'tell me (?:a )?(?:joke|something funny)|lol|haha+|wow|see you|goodbye|good ?night|never ?mind|nvm',
    ].join('|') +
    ')[\\s!.,?]*(?:(?:ask)?laava)?(?: today| now)?[\\s!.,?]*$',
  'i'
);

export function decideSketch(message: string): SketchDecision {
  const text = message.trim();
  if (EXPLICIT_NO_DRAW.test(text)) return { intent: 'no-draw', reason: 'explicit-request' };
  if (EXPLICIT_DRAW.test(text)) return { intent: 'must-draw', reason: 'explicit-request' };
  if (SHORT_SOCIAL.test(text) || SMALL_TALK.test(text)) return { intent: 'no-draw', reason: 'short-answer' };
  return { intent: 'model-decides', reason: 'model-decides' };
}
