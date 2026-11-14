/**
 * What is on the user's screen, written out for the chat model: the window in
 * front, what is playing, and the other open windows. These come from Windows
 * (see readScreenFacts in desktop-shell.ts), not from a picture, so a video's
 * title reaches the model exactly as the browser shows it in its tab.
 */

import type { OpenWindow, ScreenFacts } from './desktop-shell';

/** Programs by the name a person uses. Anything else keeps its own name. */
const APP_NAMES: Record<string, string> = {
  chrome: 'Google Chrome',
  msedge: 'Microsoft Edge',
  firefox: 'Firefox',
  code: 'Visual Studio Code',
  explorer: 'File Explorer',
  winword: 'Word',
  powerpnt: 'PowerPoint',
  applicationframehost: '',
};

function windowLine(window: OpenWindow): string {
  const app = window.app in APP_NAMES ? APP_NAMES[window.app] : window.app;
  // "Calculator" in the frame every Store app shares, or a title that already ends with the app's name.
  return !app || window.title.toLowerCase().includes(app.toLowerCase()) ? window.title : `${window.title} (${app})`;
}

/** How many other windows are listed; more than this is noise to a model. */
const OTHERS_SHOWN = 8;

/**
 * The facts as lines for the system prompt, or '' when there is nothing to say.
 * The window in front and what is playing go with every message (that is what
 * "what's this video called?" needs). The list of everything else that is
 * open is added only with `everything`, for a question about the screen: a
 * greeting has no business carrying the names of all the user's windows.
 */
export function describeScreen(facts: ScreenFacts | null, everything = false): string {
  if (!facts) return '';
  const lines: string[] = [];
  if (facts.front) lines.push(`- Window in front: ${windowLine(facts.front)}`);
  for (const session of facts.playing.filter((s) => s.title.trim())) {
    const where = /spotify/i.test(session.app) ? 'Spotify' : /chrome/i.test(session.app) ? 'Chrome' : /msedge/i.test(session.app) ? 'Edge' : session.app;
    lines.push(`- ${session.status === 'playing' ? 'Playing now' : 'Paused'} in ${where}: "${session.title.trim()}"${session.artist.trim() ? ` by ${session.artist.trim()}` : ''}`);
  }
  const others = everything ? facts.others.slice(0, OTHERS_SHOWN).map(windowLine) : [];
  if (others.length) lines.push(`- Other open windows: ${others.join('; ')}`);
  return lines.join('\n');
}

/**
 * Whether a message is about what is on the screen, so the screenshot is
 * worth sending with it, along with the list of every open window. The
 * picture is larger and slower, so it goes only when it may be needed.
 */
export function asksAboutScreen(message: string): boolean {
  return (
    /\b(?:look|screen|wallpaper|code|design|ui|error|bug|wrong|see|review|critique|check|help|inspect|diagram|fix|page|this|these|here|window|tab|title|video|watching|playing|reading|showing|open)\b/i.test(message) ||
    // Asking for something on the screen to be marked or found: the answer is drawn on it (screen-marks/).
    /\b(?:circle|underline|highlight|mark|label|annotate|point (?:at|to|out)|show me where|where(?:'s| is| are| do| can| should)|which (?:button|one|word|line|icon|option|setting)|button|menu|icon|vocabulary|paragraph|sentence)\b/i.test(message)
  );
}
