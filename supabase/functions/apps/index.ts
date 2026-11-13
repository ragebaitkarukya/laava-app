/**
 * Connected apps (Gmail, Slack, Notion …) through Composio. The app never holds
 * Composio's key: it asks here with the signed-in user's token, and every
 * request is for that user only (Composio's user id is the Supabase user id).
 *
 *   GET  /apps                 the apps offered, and the user's connected accounts
 *   POST /apps/connect         { app }            → { url } the user opens to sign in to that app
 *   POST /apps/disconnect      { id }             one of the user's own connections
 *   POST /apps/actions         { app, query }     what can be done in a connected app (for an agent)
 *   POST /apps/run             { action, args }   do it, in a connected app of the user's
 *   DELETE /apps/everything    every connection of the user's (account deletion)
 *
 * The offered apps are a fixed list of popular ones that Composio can sign
 * users into with its own OAuth apps. Nothing a user does in an app is stored
 * here; Composio keeps the connection (the app's token) so actions can run.
 */

import { createClient } from 'jsr:@supabase/supabase-js@2';

const COMPOSIO = 'https://backend.composio.dev/api/v3.1';
const KEY = Deno.env.get('COMPOSIO_API_KEY') ?? '';

/** The apps offered: [Composio's slug, name, what an agent can do there]. */
export const CATALOG: [string, string, string][] = [
  ['gmail', 'Gmail', 'Read, search and send email, manage labels and drafts, reply and forward.'],
  ['googlecalendar', 'Google Calendar', 'See your schedule, find free time, create, move or cancel events.'],
  ['googledrive', 'Google Drive', 'Find, upload, share and organise files and folders.'],
  ['googledocs', 'Google Docs', 'Create documents, read them, and edit their text.'],
  ['googlesheets', 'Google Sheets', 'Read and write spreadsheets: rows, cells, new sheets.'],
  ['outlook', 'Outlook', 'Email and calendar in Microsoft 365: read, send, schedule.'],
  ['slack', 'Slack', 'Read channels and DMs, send messages, search, set your status.'],
  ['microsoft_teams', 'Microsoft Teams', 'Send chat and channel messages, schedule meetings.'],
  ['zoom', 'Zoom', 'Create and list meetings, get recordings.'],
  ['notion', 'Notion', 'Search pages and databases, read them, create and update pages.'],
  ['todoist', 'Todoist', 'Add, complete and organise tasks and projects.'],
  ['trello', 'Trello', 'Boards, lists and cards: create, move and comment.'],
  ['asana', 'Asana', 'Tasks and projects: create, assign, update and complete.'],
  ['clickup', 'ClickUp', 'Tasks, lists and docs: create, update and track.'],
  ['linear', 'Linear', 'Issues and projects: create, update and search.'],
  ['github', 'GitHub', 'Repositories, issues and pull requests: read, open, comment.'],
  ['jira', 'Jira', 'Issues and boards: create, update, transition and search.'],
  ['dropbox', 'Dropbox', 'Files and folders: find, upload, share.'],
  ['one_drive', 'OneDrive', 'Files and folders in Microsoft 365: find, upload, share.'],
  ['youtube', 'YouTube', 'Search videos, manage playlists and subscriptions.'],
  ['linkedin', 'LinkedIn', 'Post updates and read your profile.'],
  ['reddit', 'Reddit', 'Read subreddits, post and comment.'],
  ['figma', 'Figma', 'Read files, frames and comments.'],
  ['canva', 'Canva', 'Find and create designs, export them.'],
  ['calendly', 'Calendly', 'See event types and bookings, make scheduling links.'],
];
const OFFERED = new Set(CATALOG.map(([slug]) => slug));

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const refuse = (status: number, message: string) => json(status, { error: { message } });

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

async function composio(path: string, init: RequestInit = {}): Promise<{ status: number; body: any }> {
  const res = await fetch(`${COMPOSIO}${path}`, { ...init, headers: { 'x-api-key': KEY, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text.slice(0, 300) };
  }
  return { status: res.status, body };
}

interface Account {
  id: string;
  app: string;
  /** Who the account is, when the app says (an email address, a username). */
  label: string;
  /** The account's picture, when the app gives one. */
  picture: string;
  since: string;
}

/** Gmail does not say whose account it is in the connection itself: its profile is asked once, and remembered. */
const gmailAddress = new Map<string, string>();
async function gmailProfile(user: string, account: string): Promise<string> {
  if (gmailAddress.has(account)) return gmailAddress.get(account)!;
  const ran = await composio('/tools/execute/GMAIL_GET_PROFILE', { method: 'POST', body: JSON.stringify({ user_id: user, connected_account_id: account, arguments: { user_id: 'me' } }) });
  const data = ran.body?.data ?? {};
  const email = String(data.emailAddress ?? data.response_data?.emailAddress ?? '');
  if (email) gmailAddress.set(account, email);
  return email;
}

/** The user's live connections. */
async function accountsOf(user: string): Promise<Account[]> {
  const { body } = await composio(`/connected_accounts?user_ids=${encodeURIComponent(user)}&statuses=ACTIVE&limit=100`);
  const items: any[] = body?.items ?? [];
  const accounts = items
    .filter((a) => OFFERED.has(a?.toolkit?.slug))
    .map((a) => {
      const val = a?.state?.val ?? a?.data ?? {};
      const label = [val.email, val.user_email, val.displayName, val.display_name, val.username, val.account_id].find((v) => typeof v === 'string' && v.trim()) ?? '';
      const picture = [val.picture, val.avatar_url, val.avatar, val.profile_image_url, val.image].find((v) => typeof v === 'string' && /^https:\/\//.test(v)) ?? '';
      return { id: String(a.id), app: String(a.toolkit.slug), label: String(label), picture: String(picture), since: String(a.created_at ?? '') };
    });
  for (const account of accounts) if (!account.label && account.app === 'gmail') account.label = await gmailProfile(user, account.id).catch(() => '');
  return accounts;
}

/** The auth config to connect an app with: the project's Composio-managed one, made the first time it is needed. */
async function authConfigFor(app: string): Promise<string> {
  const found = await composio(`/auth_configs?toolkit_slug=${encodeURIComponent(app)}&is_composio_managed=true&limit=5`);
  const existing = (found.body?.items ?? []).find((c: any) => c?.toolkit?.slug === app && c?.status !== 'DISABLED');
  if (existing?.id) return existing.id;
  const made = await composio('/auth_configs', { method: 'POST', body: JSON.stringify({ toolkit: { slug: app }, auth_config: { type: 'use_composio_managed_auth' } }) });
  const id = made.body?.auth_config?.id;
  if (!id) throw new Error(`Could not set up ${app}: ${made.body?.error?.message ?? made.status}`);
  return id;
}

/** Big tool results are cut, so an agent's next step stays a reasonable size. */
const MAX_RESULT = 12_000;
const trimmed = (data: unknown) => {
  const text = JSON.stringify(data ?? null);
  return text.length <= MAX_RESULT ? data : { truncated: true, first_part: text.slice(0, MAX_RESULT) };
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (!KEY) return refuse(503, 'Connected apps are not set up on the server yet.');
  const path = new URL(req.url).pathname.replace(/^.*\/apps/, '') || '/';

  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: who } = await admin.auth.getUser(token);
  const user = who?.user?.id;
  if (!user) return refuse(401, 'Sign in to use connected apps.');

  try {
    if (req.method === 'GET' && path === '/') {
      const accounts = await accountsOf(user);
      return json(200, { apps: CATALOG.map(([slug, name, about]) => ({ slug, name, about, logo: `/integrations/${slug}.svg` })), accounts });
    }

    const body = req.method === 'POST' ? ((await req.json().catch(() => ({}))) as Record<string, unknown>) : {};

    if (req.method === 'POST' && path === '/connect') {
      const app = String(body.app ?? '');
      if (!OFFERED.has(app)) return refuse(400, 'That app is not offered.');
      const link = await composio('/connected_accounts/link', { method: 'POST', body: JSON.stringify({ auth_config_id: await authConfigFor(app), user_id: user }) });
      if (!link.body?.redirect_url) return refuse(502, link.body?.error?.message ?? 'Could not start connecting that app.');
      return json(200, { url: link.body.redirect_url, id: link.body.connected_account_id });
    }

    if (req.method === 'POST' && path === '/disconnect') {
      const id = String(body.id ?? '');
      // Only one of the user's own connections can be removed.
      if (!(await accountsOf(user)).some((a) => a.id === id)) return refuse(404, 'No such connection.');
      await composio(`/connected_accounts/${encodeURIComponent(id)}`, { method: 'DELETE' });
      return json(200, { ok: true });
    }

    if (req.method === 'POST' && path === '/actions') {
      const app = String(body.app ?? '');
      if (!(await accountsOf(user)).some((a) => a.app === app)) return refuse(400, `${app} is not connected. The user connects it in Settings > Integrations.`);
      const query = String(body.query ?? '').slice(0, 200);
      // Composio's search alone ranked "send email" without Gmail's send action in its first few: the app's featured
      // actions are fetched too, and everything is ranked by how many of the words asked for each one has.
      const [searched, featured] = await Promise.all([
        composio(`/tools?toolkit_slug=${encodeURIComponent(app)}&query=${encodeURIComponent(query)}&limit=15`),
        composio(`/tools?toolkit_slug=${encodeURIComponent(app)}&important=true&limit=40`),
      ]);
      const words = query.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
      const score = (t: any) => {
        const text = `${t.slug} ${t.name} ${t.description}`.toLowerCase();
        return words.reduce((n, w) => n + (text.includes(w) ? 1 : 0), 0) + (String(t.slug).toLowerCase().includes(words.join('_')) ? 2 : 0);
      };
      const seen = new Set<string>();
      const actions = [...(searched.body?.items ?? []), ...(featured.body?.items ?? [])]
        .filter((t: any) => t?.slug && !seen.has(t.slug) && seen.add(t.slug))
        .sort((a: any, b: any) => score(b) - score(a))
        .slice(0, 8)
        .map((t: any) => ({ action: t.slug, name: t.name, about: String(t.description ?? '').slice(0, 300), inputs: t.input_parameters }));
      return json(200, { actions });
    }

    if (req.method === 'POST' && path === '/run') {
      const action = String(body.action ?? '');
      const tool = await composio(`/tools/${encodeURIComponent(action)}`);
      const app = tool.body?.toolkit?.slug;
      const account = (await accountsOf(user)).find((a) => a.app === app);
      if (!app || !account) return refuse(400, 'That action is not in an app the user has connected.');
      const ran = await composio(`/tools/execute/${encodeURIComponent(action)}`, {
        method: 'POST',
        body: JSON.stringify({ user_id: user, connected_account_id: account.id, arguments: body.args ?? {} }),
      });
      if (ran.status >= 400) return json(200, { successful: false, error: ran.body?.error?.message ?? `HTTP ${ran.status}` });
      return json(200, { successful: !!ran.body?.successful, error: ran.body?.error ?? null, data: trimmed(ran.body?.data) });
    }

    if (req.method === 'DELETE' && path === '/everything') {
      const accounts = await accountsOf(user);
      for (const account of accounts) await composio(`/connected_accounts/${encodeURIComponent(account.id)}`, { method: 'DELETE' });
      return json(200, { removed: accounts.length });
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : 'failed'); // never the request itself
    return refuse(500, 'Connected apps could not answer just now.');
  }
  return refuse(404, 'No such route.');
});
