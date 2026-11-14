/**
 * Whether a picture is of what was asked (owner, 2026-11-14: "assume I asked it to draw brain and it drew heart ...
 * make sure it never happens"). The rulebooks tell the models to draw only the subject asked for; this is the check
 * that does not depend on a model obeying: the title a model gives its picture must share a word with what the user
 * asked (the latest message, the conversation before it, or what was on the screen). A title that shares none is
 * not shown; the model is asked again, told what to draw.
 *
 * Words are compared by their first five letters, so "circulatory" meets "circulation" and "lungs" meets "lung".
 * A message with no words of its own to compare (another script, or nothing but "draw it") is not checked.
 */

const STOP = new Set(
  (
    'about above after again also and another any are around asked because been before being below between both but can could did does doing done draw drawn drawing ' +
    'each explain explained from give have here how image into its just like look made make many model more most much must need next only other over part parts picture ' +
    'please same see shape shapes should show showing sketch some such than that the their them then there these they thing things this those through very want was ' +
    'what when where which while will with work works would your diagram labelled labeled label labels structure inside view simple basic full detailed real render ' +
    'three dimensional human build user explicitly answer none ' +
    // Short words that say nothing of a subject; any other word of three letters does (eye, ear, DNA, gut, rib).
    'the and for are was not how why its you can did has had but all any one two our out who may use get got let see now new way her his him she'
  ).split(' ')
);

/**
 * The words of a text that say what it is about: words of three letters or more, each cut to its first five, and codes
 * with a digit in them kept whole (F-16, V8, CO2, A380).
 */
export function subjectWords(text: string): Set<string> {
  const tokens = text.toLowerCase().normalize('NFKD').match(/[a-z0-9]+(?:-[a-z0-9]+)*/g) ?? [];
  const words = new Set<string>();
  for (const token of tokens) {
    if (/\d/.test(token) && /[a-z]/.test(token)) words.add(token);
    for (const w of token.split('-')) if (/^[a-z]{3,}$/.test(w) && !STOP.has(w)) words.add(w.slice(0, 5));
  }
  return words;
}

/** Two words are the same when one begins the other ("lung" and "lungs"). */
const same = (a: string, b: string) => a.startsWith(b) || b.startsWith(a);

/** True when `title` shares a word with `asked`, or when there is nothing to compare it with. */
export function onSubject(title: string, asked: string): boolean {
  // Mostly in another script (Hindi, Arabic...): there is no fair comparison with an English title.
  const letters = asked.match(/\p{L}/gu) ?? [];
  const latin = asked.match(/[a-z]/gi) ?? [];
  if (letters.length && latin.length / letters.length < 0.6) return true;
  const want = subjectWords(asked);
  if (!want.size) return true;
  const have = subjectWords(title);
  for (const w of have) for (const v of want) if (same(w, v)) return true;
  return false;
}

/** What a model is told when its picture was of something else. */
export const offSubjectNote = (latest: string) =>
  `\n\n(Your last answer drew something other than what was asked. The user asked: "${latest.slice(0, 300)}". Draw exactly that, and name it in your title.)`;
