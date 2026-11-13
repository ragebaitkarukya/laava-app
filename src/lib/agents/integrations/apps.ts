/**
 * Apps: start any app installed on the computer by the name the user calls it,
 * and close one that is open. The list is the Start menu's own; the shell
 * starts only apps from that list (src-tauri/src/computer.rs), closes a window
 * only by asking it to, and looks at the screen before either is called done
 * (src-tauri/src/desktop.rs).
 */

import { callShell, type CallShell } from '../../desktop-shell';
import { requireString, type AgentTool, type Integration } from '../tools';

/** Words with which a person asks for something to be closed. */
const ASKED_TO_CLOSE = /\b(?:close|quit|exit|shut|kill|end|stop)\b/i;

export interface InstalledApp {
  name: string;
  /** What Windows starts it by. */
  id: string;
}

const APP = 'Apps';

/** What people say, for what the Start menu calls it. */
const ALIASES: Record<string, string> = {
  vscode: 'visual studio code',
  'vs code': 'visual studio code',
  calc: 'calculator',
  explorer: 'file explorer',
  files: 'file explorer',
  'file manager': 'file explorer',
  cmd: 'command prompt',
};

/** Start menu entries that sit beside an app but are not the app. */
const NOT_THE_APP = /\b(?:uninstall|help|readme|documentation|website|release notes|license|manual)\b/i;

const simplify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * The installed app a spoken name most likely means, or null when nothing is
 * close. An exact name beats a name that starts with it, which beats one that
 * merely contains it; among equals the shorter name wins ("Settings" over
 * "Media Splitter Settings").
 */
export function matchApp(wanted: string, apps: readonly InstalledApp[]): InstalledApp | null {
  const said = simplify(wanted).replace(/^(?:the|my) /, '').replace(/ (?:app|application|program)$/, '');
  const name = ALIASES[said] ?? said;
  if (!name) return null;
  let best: { app: InstalledApp; score: number } | null = null;
  for (const app of apps) {
    const candidate = simplify(app.name);
    let score = 0;
    if (candidate === name) score = 100;
    else if (candidate.startsWith(`${name} `)) score = 80;
    else if (` ${candidate} `.includes(` ${name} `)) score = 60;
    else if (name.length >= 4 && candidate.includes(name)) score = 40;
    else if (candidate.length >= 4 && ` ${name} `.includes(` ${candidate} `)) score = 30;
    if (score === 0) continue;
    if (NOT_THE_APP.test(app.name) && !NOT_THE_APP.test(wanted)) score -= 50;
    score -= candidate.length / 1000; // among equals, the shorter name
    if (score > 0 && (!best || score > best.score)) best = { app, score };
  }
  return best?.app ?? null;
}

/** A few installed names that share a word with what was asked, to help the model (and the user) see what is there. */
function nearMisses(wanted: string, apps: readonly InstalledApp[]): string[] {
  const words = simplify(wanted).split(' ').filter((w) => w.length >= 3);
  return apps.filter((app) => words.some((w) => simplify(app.name).includes(w))).map((app) => app.name).slice(0, 5);
}

/** What the shell reports after a start: the window it then saw on screen. */
interface StartedApp {
  name: string;
  window: string;
  already_open: boolean;
}

/** What the shell reports after asking an app's windows to close. */
interface ClosedApp {
  closed: string[];
  still_open: string[];
}

/** The name as the user would say it back: "calc" is Calculator, "the spotify app" is Spotify. */
function spokenAppName(wanted: string): string {
  const said = simplify(wanted).replace(/^(?:the|my) /, '').replace(/ (?:app|application|program|window)$/, '');
  return ALIASES[said] ?? said;
}

const titled = (name: string) => name.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());

export function appTools(shell: CallShell = callShell): AgentTool[] {
  const openApp: AgentTool<{ name?: unknown }> = {
    name: 'open_app',
    app: APP,
    kind: 'app',
    description:
      "Starts an app installed on the user's computer (Spotify, Notepad, Calculator, Settings, File Explorer, VS Code, any game or program), and checks that its window really opened. Give the app's name as the user said it. Not for websites: use open_in_browser for those.",
    parameters: { type: 'object', properties: { name: { type: 'string', description: 'The app name, e.g. "Spotify" or "calculator"' } }, required: ['name'] },
    describe: (args) => `Opening ${typeof args.name === 'string' ? args.name : 'the app'}`,
    async run(args) {
      const wanted = requireString(args, 'name');
      let apps = await shell<InstalledApp[]>('apps_list', { refresh: false });
      let app = matchApp(wanted, apps);
      if (!app) {
        // It may have been installed since the list was read.
        apps = await shell<InstalledApp[]>('apps_list', { refresh: true });
        app = matchApp(wanted, apps);
      }
      if (!app) {
        const close = nearMisses(wanted, apps);
        throw new Error(`No installed app is called "${wanted}".${close.length ? ` Installed apps with a similar name: ${close.join(', ')}.` : ''}`);
      }
      // The shell waits until the window is on screen (and, for a new one, still there a moment later);
      // an app that never shows or closes again at once comes back as an error, not as "opened".
      const started = await shell<StartedApp>('app_launch', { id: app.id });
      return {
        summary: started.already_open ? `${app.name} was already open` : `Opened ${app.name}`,
        data: { open: app.name, window: started.window, was_already_open: started.already_open },
        showsElsewhere: true,
      };
    },
  };

  const closeApp: AgentTool<{ name?: unknown }> = {
    name: 'close_app',
    app: APP,
    kind: 'close',
    description:
      "Closes an app that is open (Spotify, Chrome, Notepad, any program): asks each of its windows to close, as its own X button does, and checks that they are gone. It never forces anything shut, so an app with unsaved work may stay open to ask the user. Give the app's name as the user said it.",
    parameters: { type: 'object', properties: { name: { type: 'string', description: 'The app name, e.g. "Spotify" or "chrome"' } }, required: ['name'] },
    describe: (args) => `Closing ${typeof args.name === 'string' ? args.name : 'the app'}`,
    async run(args, ctx) {
      // Closing loses what is open in the app: only when the user asked to close something (seen 2026-11-13: an
      // agent asked to type into Notepad closed it, and answered its "save?" question, by itself).
      if (ctx?.request !== undefined && !ASKED_TO_CLOSE.test(ctx.request)) throw new Error('The user did not ask to close anything, so nothing was closed. Report what was done, and what could not be done.');
      const name = spokenAppName(requireString(args, 'name'));
      const result = await shell<ClosedApp>('app_close', { name });
      if (result.still_open.length) {
        const left = result.still_open.length === 1 ? `its window “${result.still_open[0]}” is` : `${result.still_open.length} of its windows are`;
        throw new Error(`${titled(name)} was asked to close, but ${left} still open. It may be waiting for an answer about unsaved work.`);
      }
      return { summary: `Closed ${titled(name)}`, data: { closed_windows: result.closed } };
    },
  };
  return [openApp, closeApp];
}

export const apps: Integration = {
  id: 'apps',
  name: APP,
  summary: 'Start any app installed on this PC by the name you call it, and close one that is open.',
  cues: /\b(?:open|launch|start|run|fire up|bring up|pull up|switch to|close|quit|exit|shut)\b/i,
  tools: appTools(),
};
