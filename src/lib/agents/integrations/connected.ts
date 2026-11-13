/**
 * Apps the user has connected in Settings > Integrations (Gmail, Calendar, Slack, Notion … through Composio):
 * an agent works in them directly, with the app's own actions, not through a window. It finds the action that
 * fits (app_actions), then does it (app_run). What sends, posts or deletes needs the user's request to have asked
 * for it plainly, or their OK, exactly as pressing such a button in a window does.
 */

import { connectedApps, findActions, refreshApps, runAction } from '../../connected-apps';
import { checkOk, outwardKind } from './screen';
import { ACCESS_LABEL, actionKind, allows, appOfAction } from '../../app-access';
import { settingsStore } from '../../settings';
import { requireString, type AgentTool, type Integration } from '../tools';

const APP = 'Connected apps';

/** The connected app a name means ("google calendar", "Gmail", "gcal"), or null. */
export function appFor(name: string, apps: readonly { slug: string; name: string }[]): { slug: string; name: string } | null {
  const said = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const aliases: Record<string, string> = { gcal: 'googlecalendar', calendar: 'googlecalendar', mail: 'gmail', email: 'gmail', drive: 'googledrive', docs: 'googledocs', sheets: 'googlesheets', teams: 'microsoft_teams', onedrive: 'one_drive' };
  const slug = aliases[said] ?? said;
  return apps.find((a) => a.slug.replace(/_/g, '') === slug.replace(/_/g, '') || a.name.toLowerCase().replace(/[^a-z0-9]/g, '') === said) ?? null;
}

/** An action's inputs, in brief: each input's name, kind, whether it is needed, and a short line on it. */
export function briefInputs(inputs: unknown): Record<string, string> {
  const schema = (inputs ?? {}) as { properties?: Record<string, { type?: unknown; description?: unknown }>; required?: unknown };
  const required = new Set(Array.isArray(schema.required) ? schema.required.map(String) : []);
  const out: Record<string, string> = {};
  for (const [name, spec] of Object.entries(schema.properties ?? {}).slice(0, 14)) {
    const kind = Array.isArray(spec?.type) ? spec.type.join('|') : String(spec?.type ?? 'any');
    const about = String(spec?.description ?? '').replace(/\s+/g, ' ').trim();
    out[name] = `${kind}${required.has(name) ? ', required' : ''}${about ? `: ${about.length > 110 ? `${about.slice(0, 109)}…` : about}` : ''}`;
  }
  return out;
}

async function catalog() {
  if (!connectedApps.get().loaded) await refreshApps();
  return connectedApps.get();
}

export function connectedTools(): AgentTool[] {
  const appActions: AgentTool<{ app?: unknown; what?: unknown }> = {
    name: 'app_actions',
    app: APP,
    kind: 'search',
    description:
      'Finds what can be done in an app the user has connected in AskLaava (Gmail, Google Calendar, Drive, Docs, Sheets, Outlook, Slack, Teams, Zoom, Notion, Todoist, Trello, Asana, ClickUp, Linear, GitHub, Jira, Dropbox, OneDrive, YouTube, LinkedIn, Reddit, Figma, Canva, Calendly): give the app and what you want to do; it answers with the matching actions and the inputs each takes. Then do one with app_run. Prefer this over the app\'s window whenever the app is connected.',
    parameters: {
      type: 'object',
      properties: { app: { type: 'string', description: 'The app, e.g. "Gmail"' }, what: { type: 'string', description: 'What to do, in a few words, e.g. "send an email"' } },
      required: ['app', 'what'],
    },
    describe: (args) => `Looking in ${typeof args.app === 'string' ? args.app : 'a connected app'}`,
    async run(args) {
      const wanted = requireString(args, 'app');
      const { apps, accounts } = await catalog();
      const app = appFor(wanted, apps);
      const connected = [...new Set(accounts.map((a) => apps.find((x) => x.slug === a.app)?.name ?? a.app))];
      if (!app || !accounts.some((a) => a.app === app.slug)) {
        throw new Error(`${app?.name ?? wanted} is not connected to AskLaava.${connected.length ? ` Connected: ${connected.join(', ')}.` : ' No apps are connected yet.'} The user connects apps in Settings > Integrations; if the app is open on the PC, its window can be used instead.`);
      }
      // Only what the user lets AskLaava do in this app is offered.
      const access = settingsStore.get().appAccess[app.slug] ?? 'all';
      const all = await findActions(app.slug, requireString(args, 'what'));
      const actions = all.filter((a) => allows(access, actionKind(a.action, app.slug)));
      if (!actions.length)
        throw new Error(
          all.length
            ? `The user lets AskLaava only ${access === 'read' ? 'read' : 'read and write (no sending or deleting)'} in ${app.name}, and that needs more. They can change it in Settings > Integrations.`
            : `Nothing in ${app.name} matches that. Try other words.`
        );
      const brief = actions.slice(0, 6).map((a) => ({ action: a.action, about: a.about.length > 220 ? `${a.about.slice(0, 219)}…` : a.about, inputs: briefInputs(a.inputs) }));
      return { summary: `Found ${brief.length} actions in ${app.name}`, data: { app: app.name, allowed: ACCESS_LABEL[access], actions: brief } };
    },
  };

  const appRun: AgentTool<{ action?: unknown; args?: unknown }> = {
    name: 'app_run',
    app: APP,
    kind: (args) => (/SEND|REPLY|POST|CREATE_MESSAGE/.test(String(args.action)) ? 'mail' : 'app'),
    description: 'Does one action in a connected app, found with app_actions: give its exact action name (e.g. "GMAIL_SEND_EMAIL") and its inputs. Answers with what the app gave back.',
    parameters: {
      type: 'object',
      properties: { action: { type: 'string', description: 'The action name from app_actions' }, args: { type: 'object', description: 'The inputs, as app_actions described them' } },
      required: ['action'],
    },
    describe: (args) => {
      const action = typeof args.action === 'string' ? args.action : '';
      return action ? `Doing ${action.toLowerCase().replace(/_/g, ' ')}` : 'Working in a connected app';
    },
    async run(args, ctx) {
      const action = requireString(args, 'action');
      // What the user lets AskLaava do in this app comes first: an action it does not cover is refused outright.
      const { apps } = connectedApps.get();
      const slug = appOfAction(action, apps.map((a) => a.slug));
      const access = (slug && settingsStore.get().appAccess[slug]) || 'all';
      const kind = actionKind(action, slug ?? '');
      if (!allows(access, kind)) {
        const name = apps.find((a) => a.slug === slug)?.name ?? 'that app';
        throw new Error(`The user lets AskLaava only ${access === 'read' ? 'read' : 'read and write (no sending or deleting)'} in ${name}, so it did not ${kind} anything. They can change that in Settings > Integrations.`);
      }
      // Sending, posting, deleting: the user asked for it plainly, or gave their OK.
      checkOk(kind === 'send' ? 'message' : kind === 'delete' ? 'delete' : outwardKind(action.toLowerCase().replace(/_/g, ' ')), ctx);
      const inputs = args.args && typeof args.args === 'object' ? (args.args as Record<string, unknown>) : {};
      const result = await runAction(action, inputs);
      if (!result.successful) throw new Error(result.error ?? 'The app did not do it.');
      const words = action.toLowerCase().replace(/_/g, ' ');
      return { summary: `Done: ${words}`, data: result.data ?? {} };
    },
  };

  return [appActions, appRun];
}

export const connected: Integration = {
  id: 'connected',
  name: APP,
  summary: 'Works directly in the apps you connect in Integrations: email, calendar, documents, chat, tasks, code and files.',
  cues: /\b(?:gmail|e-?mails?|inbox|calendar|meeting|schedule|drive|google docs?|sheets?|spreadsheet|outlook|slack|teams|zoom|notion|todoist|trello|asana|clickup|linear|github|jira|dropbox|onedrive|youtube|linkedin|reddit|figma|canva|calendly)\b/i,
  tools: connectedTools(),
};
