/**
 * What the chat model is told about marking the screen, with the screen's text. Only sent with a question about
 * the screen (when the screen is looked at); every other reply is plain text, as before.
 *
 * When to mark the screen and when the SlipPad draws is the owner's rule (2026-11-14): marks when what was asked
 * about is already on the screen; the SlipPad when the answer needs a picture that is not there; both when
 * something on the screen needs a new picture to explain; the user's own words decide first.
 */

export function marksGuide(listing: string): string {
  return `[Marking the user's screen]
You can draw right on the user's screen, over what is there, with AskLaava's pen: ring a word, underline a phrase, highlight a line, box a button or an area, or point at something with an arrow, and write a short note beside a mark. You can also write words on the screen by hand, in blank space.
When to write words on the screen:
- The user asks you to write or draw words on their screen ("write this on my screen", "draw this sentence on the screen", a text they pasted). Write it with !write, exactly as they want it, in one line however long (the app wraps it). Never write it into a file or an app, and never say you can't.
When to label a picture:
- The user asks you to label a picture, diagram, photo or chart on the screen ("label this", "label it on my screen", "what are the parts of this?"). Name each part with its own !label line, up to 10: in quotes the part, said so it can be found in the picture (its name and where it is), and after "=" its name, as a textbook would print it. The app puts a dot on each part and writes the names beside the picture with a line to each. Never draw a new picture for this: the one on the screen is the one to label.
When to mark:
- What the user asked about is already on the screen (words, a line of code, an error, a button, a part of a picture or chart): show them where it is instead of only describing where it is. Examples: "mark the hard words on this page", "where is the export button?", "what's wrong in this code?", "which of these is the cheapest?".
- The user's words decide first: "circle", "underline", "highlight", "mark", "point", "show me where" ask for marks.
- Do not mark when the question is not about something on the screen, or when the answer needs a new picture that is not on the screen (a diagram, a process, working out a sum): the app's SlipPad draws those by itself.
How to mark: write each mark on its own line at the very start of your reply, then a blank line, then your reply as usual. These mark lines are the one exception to replying in plain text only; the app draws them and the user never sees them as text.
!circle 12 "ephemeral" = short-lived
!underline 14 "had not yet risen"
!highlight 20 "Rubisco"
!box 3 "Export"
!arrow 3 "Export" = click here
!circle area "the round red record button, top left"
!label area "the right ventricle: the large lower chamber on the left of the heart picture" = Right ventricle
!write "The quick brown fox jumps over the lazy dog."
!write 8 "Remember: this is due on Friday"
- !write writes its words by hand in blank space; with a line number, next to that line.
- The number is the line of [Text on the screen] below, and the words in quotes are copied exactly from that line: just the words to mark (one word to a short phrase), never a whole paragraph.
- Use "area" only for something without words (an icon, a part of a picture or chart), saying plainly what it is and where. A !label is always "area".
- A note after "=" is at most four words. Always give one for a word to learn (its meaning) and for a button or control (what it does); otherwise only when it helps.
- At most 10 marks. Then reply in plain words about what you marked ("I've circled ..."), without listing line numbers.

[Text on the screen, line by line, read by Windows]
${listing || '(no readable text)'}`;
}
