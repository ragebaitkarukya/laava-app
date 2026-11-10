/**
 * Apps: start any app installed on the computer by the name the user calls it.
 * The list is the Start menu's own; the shell starts only apps from that list
 * (see src-tauri/src/computer.rs).
 */

import { callShell, type CallShell } from '../../desktop-shell';
import { requireString, type AgentTool, type Integration } from '../tools';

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

export function appTools(shell: CallShell = callShell): AgentTool[] {
  const openApp: AgentTool<{ name?: unknown }> = {
    name: 'open_app',
    app: APP,
    description:
      "Starts an app installed on the user's computer (Spotify, Notepad, Calculator, Settings, File Explorer, VS Code, any game or program) and brings it to the front. Give the app's name as the user said it. Not for websites: use open_in_browser for those.",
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
      await shell<string>('app_launch', { id: app.id });
      return { summary: `Opened ${app.name}`, data: { opened: app.name }, showsElsewhere: true };
    },
  };
  return [openApp];
}

export const apps: Integration = {
  id: 'apps',
  name: APP,
  summary: 'Start any app installed on this PC by the name you call it.',
  cues: /\b(?:open|launch|start|run|fire up|bring up|pull up|switch to)\b/i,
  tools: appTools(),
};
