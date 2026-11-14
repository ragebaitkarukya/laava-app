/**
 * Decides whether a chat message gets a SlipPad sketch, using only what the
 * user explicitly said; everything else is left to the lesson model (which
 * may answer NONE). Rules, in priority order:
 *
 *   1. An explicit "don't draw / keep it in chat / text only" never sketches.
 *   2. Asking for marks on the screen itself ("circle the hard words", "underline the
 *      error", "show me where", "draw a ring round the button") is the screen's job,
 *      not the SlipPad's (owner, 2026-11-14): no sketch, unless a sketch is asked for
 *      as well ("underline the givens and draw the free-body diagram").
 *   3. An explicit "draw / sketch / diagram / plot / visualise / illustrate"
 *      always sketches (the model is told not to decline).
 *   4. A short greeting or acknowledgement never sketches (and costs no request).
 *   5. Anything else: the lesson model decides.
 */

export type SketchIntent = 'must-draw' | 'no-draw' | 'model-decides';
export type SketchReason = 'explicit-request' | 'screen-marks' | 'short-answer' | 'model-decides';

export interface SketchDecision {
  intent: SketchIntent;
  reason: SketchReason;
}

const EXPLICIT_NO_DRAW =
  /\b(?:no|without (?:a|any)) (?:drawing|sketch|diagram|picture)s?\b|\bdon'?t (?:draw|sketch|diagram)\b|\bdo not (?:draw|sketch)\b|\bkeep it in (?:the )?chat\b|\btext only\b|\bjust (?:tell|answer|explain in words)\b/i;

const EXPLICIT_DRAW =
  /\b(?:draw|sketch|diagram|plot|graph it|visuali[sz]e|illustrate|map (?:it|this|that) out)\b|\bshow me (?:a |the )?(?:diagram|picture|drawing|sketch|graph)\b/i;

/**
 * Marks asked for on the screen: marking verbs aimed at something there ("circle the hard words", "highlight
 * line 3", "mark the errors"), "point at / out", "show me where", "on my screen", or drawing a ring, line, box
 * or arrow round, under or at something. "Circle" as a noun ("the area of a circle") is not one.
 */
const SCREEN_MARKS = new RegExp(
  [
    String.raw`\b(?:circle|underline|highlight|mark|ring)\s+(?:the|all|every|each|any|those|these|this|that|it|them|my|which|where|important|key|main|hard|difficult|new|unknown|interesting|tricky|vocabulary|words?|lines?|phrases?|names?|dates?|numbers?|errors?|mistakes?|bugs?|typos?|parts?|givens?|values?)\b`,
    // Labelling what is already there (a picture with no labels): "label this", "label it", "annotate these".
    String.raw`\b(?:label|annotate)\s+(?:it|this|that|these|those|them|its|each|every|all|my)\b`,
    String.raw`\bpoint (?:at|to|out)\b`,
    String.raw`\bshow me where\b`,
    String.raw`\bon (?:my|the|this) (?:screen|page)\b`,
    String.raw`\bdraw (?:a |an )?(?:circle|ring|line|box|arrow)s? (?:around|round|under|on|over|at|to)\b`,
  ].join('|'),
  'i'
);

/** A picture asked for in the same breath as marks on the screen ("... and draw a diagram of it"). */
const SKETCH_TOO = /\b(?:sketch|diagram|plot|graph it|visuali[sz]e|illustrate)\b|\bdraw (?:me )?(?!(?:(?:a|an|the) )?(?:circle|ring|line|box|arrows?|on|around|round|under|over)\b)[a-z]/i;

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

/** "On my screen" (or "on the screen", "on this screen"). */
const ON_SCREEN = /\bon (?:my|the|this) (?:screen|display|monitor)\b/i;
/** Putting something on the screen with a pen: the verb may sit anywhere in the message (a pasted text can come between). */
const INK_VERB = /\b(?:write|scribble|jot|print|draw|sketch|mark|annotate|label|circle|underline|highlight)\b/i;
/**
 * A new picture asked for in so many words ("sketch the motion", "draw the free-body diagram"): one the screen pen
 * cannot draw, so the SlipPad does. Drawing "it", "this", labels, words or a ring on the screen is not one.
 */
const NEW_DIAGRAM =
  /\b(?:draw|sketch)\s+(?:me\s+)?(?:(?:a|an|the)\s+)?(?!(?:a|an|the|it|this|that|them|these|those|labels?|names?|words?|text|sentences?|circles?|rings?|lines?|box(?:es)?|arrows?|on|around|round|under|over)\b)[a-z]|\bmake\s+(?:me\s+)?(?:a|an)\s+(?:diagram|graph|chart|flowchart|sketch)\b|\b(?:plot|graph it|visuali[sz]e|illustrate)\b|\bslip ?pad\b/i;

/**
 * The user wants something drawn or written right on the screen: marks on what is there ("circle the hard words")
 * or words of their own ("write this sentence on my screen"). That is the screen pen's work (screen-marks/), never an
 * agent's: an agent once took "write" for a job and wrote an .html file and typed into Notepad instead (owner,
 * 2026-11-14).
 */
export function asksForScreenInk(message: string): boolean {
  return SCREEN_MARKS.test(message) || (INK_VERB.test(message) && ON_SCREEN.test(message));
}

export function decideSketch(message: string): SketchDecision {
  const text = message.trim();
  if (EXPLICIT_NO_DRAW.test(text)) return { intent: 'no-draw', reason: 'explicit-request' };
  // Whatever is to be drawn, written or labelled "on my screen" is the screen pen's ("label it, I should see it on my
  // screen": owner, 2026-11-14, when the SlipPad drew a second heart). A card only for a new diagram asked for in so
  // many words, which the screen pen cannot draw.
  if (ON_SCREEN.test(text)) return NEW_DIAGRAM.test(text) ? { intent: 'must-draw', reason: 'explicit-request' } : { intent: 'no-draw', reason: 'screen-marks' };
  if (SCREEN_MARKS.test(text)) return SKETCH_TOO.test(text) ? { intent: 'must-draw', reason: 'explicit-request' } : { intent: 'no-draw', reason: 'screen-marks' };
  if (EXPLICIT_DRAW.test(text)) return { intent: 'must-draw', reason: 'explicit-request' };
  if (SHORT_SOCIAL.test(text) || SMALL_TALK.test(text)) return { intent: 'no-draw', reason: 'short-answer' };
  return { intent: 'model-decides', reason: 'model-decides' };
}
