import { describe, it, expect, vi, beforeEach } from 'vitest';

const runAction = vi.fn();
const findActions = vi.fn();
let state = { apps: [] as { slug: string; name: string }[], accounts: [] as { app: string }[], loaded: true };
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
});
