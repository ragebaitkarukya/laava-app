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

export function decideSketch(message: string): SketchDecision {
  const text = message.trim();
  if (EXPLICIT_NO_DRAW.test(text)) return { intent: 'no-draw', reason: 'explicit-request' };
  if (EXPLICIT_DRAW.test(text)) return { intent: 'must-draw', reason: 'explicit-request' };
  if (SHORT_SOCIAL.test(text)) return { intent: 'no-draw', reason: 'short-answer' };
  return { intent: 'model-decides', reason: 'model-decides' };
}
