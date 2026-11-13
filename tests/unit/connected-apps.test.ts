import { describe, it, expect, vi, beforeEach } from 'vitest';

const runAction = vi.fn();
const findActions = vi.fn();
let state = { apps: [] as { slug: string; name: string }[], accounts: [] as { app: string }[], loaded: true };
let access: Record<string, 'read' | 'write' | 'all'> = {};
vi.mock('../../src/lib/settings.ts', () => ({ settingsStore: { get: () => ({ appAccess: access }) } }));
vi.mock('../../src/lib/connected-apps.ts', () => ({
  connectedApps: { get: () => state },
  refreshApps: async () => {},
  findActions: (...a: unknown[]) => findActions(...a),
  runAction: (...a: unknown[]) => runAction(...a),
}));

const { appFor, connectedTools } = await import('../../src/lib/agents/integrations/connected.ts');
const tool = (name: string) => connectedTools().find((t) => t.name === name)!;
const ctx = (request: string, approved = () => false) => ({ signal: new AbortController().signal, jobId: 1, request, approved }) as never;
const APPS = [
  { slug: 'gmail', name: 'Gmail' },
  { slug: 'googlecalendar', name: 'Google Calendar' },
  { slug: 'microsoft_teams', name: 'Microsoft Teams' },
];

beforeEach(() => {
  runAction.mockReset();
  findActions.mockReset();
  state = { apps: APPS, accounts: [{ app: 'gmail' }], loaded: true };
  access = {};
});

describe('connected apps for agents', () => {
  it('knows the app a name means', () => {
    expect(appFor('Gmail', APPS)?.slug).toBe('gmail');
    expect(appFor('google calendar', APPS)?.slug).toBe('googlecalendar');
    expect(appFor('gcal', APPS)?.slug).toBe('googlecalendar');
    expect(appFor('teams', APPS)?.slug).toBe('microsoft_teams');
    expect(appFor('photoshop', APPS)).toBeNull();
  });

  it('finds actions only in an app that is connected, and says where to connect one that is not', async () => {
    findActions.mockResolvedValue([{ action: 'GMAIL_SEND_EMAIL', name: 'Send email', about: 'Sends', inputs: {} }]);
    const found = await tool('app_actions').run({ app: 'gmail', what: 'send an email' }, ctx('email Sam'));
    expect(findActions).toHaveBeenCalledWith('gmail', 'send an email');
    expect((found.data as { actions: unknown[] }).actions).toHaveLength(1);
    await expect(tool('app_actions').run({ app: 'google calendar', what: 'list events' }, ctx('what is on today'))).rejects.toThrow(/not connected.*Connected: Gmail.*Settings > Integrations/);
  });

  it('sends only when the user asked to send, or gave their OK', async () => {
    runAction.mockResolvedValue({ successful: true, error: null, data: { id: 'm1' } });
    await tool('app_run').run({ action: 'GMAIL_SEND_EMAIL', args: { to: 'sam@example.com' } }, ctx('send Sam an email saying I am late'));
    expect(runAction).toHaveBeenCalledWith('GMAIL_SEND_EMAIL', { to: 'sam@example.com' });
    runAction.mockClear();
    await expect(tool('app_run').run({ action: 'GMAIL_SEND_EMAIL', args: {} }, ctx('check my inbox'))).rejects.toThrow(/ask_user/);
    expect(runAction).not.toHaveBeenCalled();
    await tool('app_run').run({ action: 'GMAIL_SEND_EMAIL', args: {} }, ctx('check my inbox', () => true));
    expect(runAction).toHaveBeenCalledTimes(1);
  });

  it('reading needs no OK, and a failure the app reports is the step’s failure', async () => {
    runAction.mockResolvedValue({ successful: false, error: 'Rate limited by Gmail', data: null });
    await expect(tool('app_run').run({ action: 'GMAIL_FETCH_EMAILS', args: {} }, ctx('check my inbox'))).rejects.toThrow('Rate limited by Gmail');
  });

  it('does only what the user lets it do in that app: Read only offers and runs no sending, writing or deleting', async () => {
    access = { gmail: 'read' };
    findActions.mockResolvedValue([
      { action: 'GMAIL_FETCH_EMAILS', name: 'Fetch', about: '', inputs: {} },
      { action: 'GMAIL_SEND_EMAIL', name: 'Send', about: '', inputs: {} },
      { action: 'GMAIL_CREATE_EMAIL_DRAFT', name: 'Draft', about: '', inputs: {} },
    ]);
    const found = await tool('app_actions').run({ app: 'gmail', what: 'email' }, ctx('send Sam an email'));
    expect((found.data as { actions: { action: string }[] }).actions.map((a) => a.action)).toEqual(['GMAIL_FETCH_EMAILS']);
    await expect(tool('app_run').run({ action: 'GMAIL_SEND_EMAIL', args: {} }, ctx('send Sam an email', () => true))).rejects.toThrow(/only read in Gmail/);
    access = { gmail: 'write' };
    runAction.mockResolvedValue({ successful: true, error: null, data: {} });
    await tool('app_run').run({ action: 'GMAIL_CREATE_EMAIL_DRAFT', args: {} }, ctx('draft an email to Sam'));
    await expect(tool('app_run').run({ action: 'GMAIL_DELETE_MESSAGE', args: {} }, ctx('delete that email', () => true))).rejects.toThrow(/no sending or deleting/);
    expect(runAction).toHaveBeenCalledTimes(1);
  });
});
