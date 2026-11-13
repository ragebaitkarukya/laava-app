import { describe, it, expect } from 'vitest';
import { normaliseCombo, needsOk, outwardKind, screenTools } from '../../src/lib/agents/integrations/screen.ts';
import { AgentHub } from '../../src/lib/agents/agent-hub.ts';
import type { CompleteTurn, ModelTurn } from '../../src/lib/agents/agent-model.ts';
import type { CallShell } from '../../src/lib/desktop-shell.ts';

const win = (id: string, title: string, app_name: string) => ({ id, title, app_name, minimized: false, visible: true, is_focused: false });
const WINDOWS = [win('w1', 'AskLaava', 'app.exe'), win('w2', 'Discord', 'Discord.exe'), win('w3', 'notes.txt - Notepad', 'Notepad.exe')];
const DISCORD = { role: 'window', name: 'Discord', children: [{ role: 'edit', name: 'Message @Riya', ref_id: '@s1:e5' }, { role: 'button', name: 'Send', ref_id: '@s1:e6' }, { role: 'button', name: 'Delete message', ref_id: '@s1:e7' }] };

function pretendShell(answers: Record<string, (args: string[]) => object> = {}) {
  const asked: string[][] = [];
  const shell = (async (_command: string, payload?: Record<string, unknown>) => {
    const args = payload!.args as string[];
    asked.push(args);
    const answer = answers[args[0]]?.(args) ?? (args[0] === 'list-windows' ? { ok: true, data: WINDOWS } : args[0] === 'snapshot' ? { ok: true, data: { tree: DISCORD } } : { ok: true, data: {} });
    return JSON.stringify(answer);
  }) as CallShell;
  return { shell, asked };
}

describe('what needs the user’s OK', () => {
  it('knows actions others see or that cannot be undone, by the control’s name', () => {
    expect(outwardKind('Send')).toBe('message');
    expect(outwardKind('Post to channel')).toBe('message');
    expect(outwardKind('Delete message')).toBe('delete');
    expect(outwardKind('Place your order')).toBe('buy');
    expect(outwardKind('Log out')).toBe('account');
    expect(outwardKind('Bold')).toBeNull();
    expect(outwardKind('Search')).toBeNull();
  });

  it('needs no OK when the request plainly asked for that kind of thing; buying always needs one', () => {
    expect(needsOk('message', 'open discord, go to Riya and say hi')).toBe(false);
    expect(needsOk('message', 'open discord and check my DMs')).toBe(true);
    expect(needsOk('delete', 'delete the draft in notepad')).toBe(false);
    expect(needsOk('buy', 'buy the cheapest one, I am sure')).toBe(true);
  });

  it('names keys the way the helper takes them, and refuses anything else', () => {
    expect(normaliseCombo('Ctrl+K')).toBe('ctrl+k');
    expect(normaliseCombo('Enter')).toBe('return');
    expect(normaliseCombo('esc')).toBe('escape');
    expect(normaliseCombo('ctrl + shift + tab')).toBe('ctrl+shift+tab');
    expect(normaliseCombo('win+r')).toBeNull();
    expect(normaliseCombo('rm -rf')).toBeNull();
  });
});

describe('keys and buttons in another app', () => {
  const ctx = (request: string, approved = () => false) => ({ signal: new AbortController().signal, jobId: 1, request, approved }) as never;

  it('presses a shortcut in the window named, never in whatever has the keyboard, and reads the window after', async () => {
    const { shell, asked } = pretendShell();
    const pressKeys = screenTools(shell).find((t) => t.name === 'press_keys')!;
    const out = await pressKeys.run({ app: 'discord', keys: ['Ctrl+K'] }, ctx('open discord and go to Riya'));
    expect(asked).toContainEqual(['press', 'ctrl+k', '--window-id', 'w2']);
    expect(asked.at(-1)?.[0]).toBe('snapshot');
    expect((out.data as { pressed: string[] }).pressed).toEqual(['ctrl+k']);
  });

  it('presses for real, aimed at that window, when the quiet way is refused', async () => {
    let first = true;
    const { shell, asked } = pretendShell({ press: () => (first ? ((first = false), { ok: false, error: { message: 'not delivered' } }) : { ok: true, data: {} }) });
    const pressKeys = screenTools(shell).find((t) => t.name === 'press_keys')!;
    await pressKeys.run({ app: 'notepad', keys: ['ctrl+a'] }, ctx('select everything in notepad'));
    expect(asked).toContainEqual(['focus-window', '--window-id', 'w3']);
    expect(asked).toContainEqual(['press', 'ctrl+a', '--window-id', 'w3', '--headed']);
  });

  it('Enter in a chat app sends: it goes ahead when the user asked to say something, and otherwise needs their OK', async () => {
    const { shell, asked } = pretendShell();
    const pressKeys = screenTools(shell).find((t) => t.name === 'press_keys')!;
    await pressKeys.run({ app: 'discord', keys: ['return'] }, ctx('go to Riya on discord and say hi'));
    expect(asked).toContainEqual(['press', 'return', '--window-id', 'w2']);
    const before = asked.length;
    await expect(pressKeys.run({ app: 'discord', keys: ['return'] }, ctx('open discord and read my DMs'))).rejects.toThrow(/ask_user/);
    expect(asked.slice(before).some((a) => a[0] === 'press')).toBe(false);
    await pressKeys.run({ app: 'discord', keys: ['return'] }, ctx('open discord and read my DMs', () => true));
    expect(asked.at(-2)).toEqual(['press', 'return', '--window-id', 'w2']);
  });

  it('a Delete button the user did not ask for is not pressed without their OK', async () => {
    const { shell, asked } = pretendShell();
    const tools = screenTools(shell);
    await tools.find((t) => t.name === 'see_window')!.run({ app: 'discord' }, ctx('tidy up my discord'));
    await expect(tools.find((t) => t.name === 'press_control')!.run({ id: 'e7' }, ctx('tidy up my discord'))).rejects.toThrow(/did not plainly ask/);
    expect(asked.some((a) => a[0] === 'click')).toBe(false);
  });

  it('never presses system-wide shortcuts, and closes nothing it was not asked to close', async () => {
    const { shell } = pretendShell();
    const pressKeys = screenTools(shell).find((t) => t.name === 'press_keys')!;
    await expect(pressKeys.run({ app: 'notepad', keys: ['win+r'] }, ctx('open run'))).rejects.toThrow(/not a key/);
    await expect(pressKeys.run({ app: 'notepad', keys: ['alt+f4'] }, ctx('type hello in notepad'))).rejects.toThrow(/did not ask to close/);
  });
});

describe('asking the user and waiting', () => {
  const calls = (name: string, args: Record<string, unknown>): ModelTurn => ({ message: { role: 'assistant', content: null, tool_calls: [{ id: `c-${name}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] } as never, text: '', calls: [{ id: `c-${name}`, name, args }], model: 'fake', ms: 1 });
  const says = (text: string): ModelTurn => ({ message: { role: 'assistant', content: text }, text, calls: [], model: 'fake', ms: 1 });
  const settle = async () => {
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  };

  /** A tool that needs an OK (like Send in Discord) and records whether it ran. */
  function guarded() {
    const ran: string[] = [];
    const tool = {
      name: 'send_it',
      app: 'Test',
      kind: 'app' as const,
      description: 'sends',
      parameters: { type: 'object' as const, properties: {}, required: [] },
      describe: () => 'Sending',
      run: async (_args: Record<string, unknown>, c: { approved?: () => boolean }) => {
        if (!c.approved?.()) throw new Error('needs OK');
        ran.push('sent');
        return { summary: 'Sent it', data: {} };
      },
    };
    return { tool, ran };
  }

  it('the job waits with its question on show; Allow lets the one action through and the job ends', async () => {
    const { tool, ran } = guarded();
    let round = 0;
    const complete: CompleteTurn = async () => [calls('ask_user', { question: "Send 'hi' to Riya on Discord?", allow: 'Send', refuse: "Don't" }), calls('send_it', {}), says('Sent hi to Riya.')][round++];
    const hub = new AgentHub(complete, [tool]);
    const asked: number[] = [];
    hub.on('asking', (job) => asked.push(job.id));
    const id = hub.start('message Riya');
    await settle();
    expect(asked).toEqual([id]);
    expect(hub.getJob(id)).toMatchObject({ status: 'running', asking: { question: "Send 'hi' to Riya on Discord?", options: ['Send', "Don't"] } });
    expect(hub.needsAnswer()).toBe(true);
    expect(ran).toEqual([]);
    hub.answer(id, true);
    await settle();
    expect(ran).toEqual(['sent']);
    expect(hub.getJob(id)).toMatchObject({ status: 'done', result: 'Sent hi to Riya.', asking: null });
    expect(hub.needsAnswer()).toBe(false);
  });

  it('"Don’t" tells the agent no, and grants nothing', async () => {
    const { tool, ran } = guarded();
    const seen: string[] = [];
    let round = 0;
    const complete: CompleteTurn = async (messages) => {
      seen.push(String(messages.at(-1)?.content ?? ''));
      return [calls('ask_user', { question: 'Delete the file?' }), calls('send_it', {}), says("I didn't delete it.")][round++];
    };
    const hub = new AgentHub(complete, [tool]);
    const id = hub.start('tidy up');
    await settle();
    hub.answer(id, false);
    await settle();
    expect(seen[1]).toContain('"allowed":false');
    expect(ran).toEqual([]);
    expect(hub.getJob(id)?.result).toContain("I didn't delete it.");
  });

  it('stopping a job that is waiting ends it at once', async () => {
    const complete: CompleteTurn = async () => calls('ask_user', { question: 'Go ahead?' });
    const hub = new AgentHub(complete, []);
    const id = hub.start('something');
    await settle();
    hub.stop(id);
    await settle();
    expect(hub.getJob(id)).toMatchObject({ status: 'stopped', asking: null });
  });
});
