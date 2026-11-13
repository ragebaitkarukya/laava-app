import { describe, it, expect } from 'vitest';
import { describeControls, matchWindow, screenTools, MAX_CONTROLS } from '../../src/lib/agents/integrations/screen.ts';
import type { CallShell } from '../../src/lib/desktop-shell.ts';

const win = (id: string, title: string, app_name: string, extra: object = {}) => ({ id, title, app_name, minimized: false, visible: true, is_focused: false, ...extra });
const WINDOWS = [win('w1', 'AskLaava', 'app.exe'), win('w2', 'Calculator', 'CalculatorApp.exe'), win('w3', 'notes.txt - Notepad', 'Notepad.exe'), win('w4', 'Inbox - Google Chrome', 'chrome.exe', { minimized: true }), win('w5', 'YouTube - Google Chrome', 'chrome.exe')];

const CALCULATOR = {
  role: 'window',
  name: 'Calculator',
  children: [
    { role: 'statictext', name: 'Display is 0' },
    { role: 'group', children: [{ role: 'button', name: 'Two', ref_id: '@s9:e29' }, { role: 'button', name: 'Plus', ref_id: '@s9:e25' }, { role: 'button', name: 'Equals', ref_id: '@s9:e26' }] },
    { role: 'edit', name: 'Password', ref_id: '@s9:e40' },
    { role: 'edit', name: 'Search', value: 'cats', ref_id: '@s9:e41' },
  ],
};

/** A pretend shell: answers as agent-desktop does, and records what was asked of it. */
function pretendShell(overrides: Record<string, object> = {}) {
  const asked: string[][] = [];
  const shell = (async (_command: string, payload?: Record<string, unknown>) => {
    const args = payload!.args as string[];
    asked.push(args);
    const answer = overrides[args[0]] ?? (args[0] === 'list-windows' ? { ok: true, data: WINDOWS } : args[0] === 'snapshot' ? { ok: true, data: { tree: CALCULATOR } } : { ok: true, data: {} });
    return JSON.stringify(answer);
  }) as CallShell;
  return { shell, asked };
}
const tool = (tools: ReturnType<typeof screenTools>, name: string) => tools.find((t) => t.name === name)!;
const ctx = { signal: new AbortController().signal } as never;

describe("working another app's controls", () => {
  it('finds the window an app name or a title means, and never AskLaava itself', () => {
    expect(matchWindow('calculator', WINDOWS)?.id).toBe('w2');
    expect(matchWindow('Notepad', WINDOWS)?.id).toBe('w3');
    expect(matchWindow('notes.txt', WINDOWS)?.id).toBe('w3');
    expect(matchWindow('chrome', WINDOWS)?.id).toBe('w5'); // the one that is not minimised
    expect(matchWindow('asklaava', WINDOWS)).toBeNull();
    expect(matchWindow('photoshop', WINDOWS)).toBeNull();
  });

  it('shows the model a window as one short line per control, with what the window says, and no more than it can use', () => {
    const { lines, controls } = describeControls(CALCULATOR);
    expect(lines).toEqual(['  text "Display is 0"', 'e29 button "Two"', 'e25 button "Plus"', 'e26 button "Equals"', 'e40 edit "Password"', 'e41 edit "Search" = "cats"']);
    expect(controls.get('e29')).toEqual({ ref: '@s9:e29', role: 'button', name: 'Two' });
    const many = { role: 'window', children: Array.from({ length: MAX_CONTROLS + 30 }, (_, i) => ({ role: 'button', name: `b${i}`, ref_id: `@s1:e${i}` })) };
    const cut = describeControls(many);
    expect(cut.lines).toHaveLength(MAX_CONTROLS);
    expect(cut.more).toBe(30);
  });

  it('reads a window, presses a control by its short id, and comes back with the window as it is afterwards', async () => {
    const { shell, asked } = pretendShell();
    const tools = screenTools(shell);
    const seen = await tool(tools, 'see_window').run({ app: 'calculator' }, ctx);
    expect((seen.data as { controls: string }).controls).toContain('e29 button "Two"');
    const pressed = await tool(tools, 'press_control').run({ id: 'e29' }, ctx);
    expect(pressed.summary).toBe('Pressed “Two”');
    // The controls are the ones it knows already, so only what the window says is sent again.
    expect(pressed.data).toMatchObject({ window_says_now: 'text "Display is 0"', controls: 'the same as before, with the same ids' });
    expect(asked.map((a) => a[0])).toEqual(['list-windows', 'snapshot', 'click', 'snapshot']);
    expect(asked[2]).toEqual(['click', '@s9:e29']); // the full ref of that look, never the real mouse
    expect(asked.flat()).not.toContain('--headed');
  });

  it('presses several controls in one step, in order, and none of them if one id is wrong', async () => {
    const { shell, asked } = pretendShell();
    const tools = screenTools(shell);
    await tool(tools, 'see_window').run({ app: 'calculator' }, ctx);
    const pressed = await tool(tools, 'press_control').run({ ids: ['e29', 'e25', 'e29', 'e26'] }, ctx);
    expect(asked.filter((a) => a[0] === 'click').map((a) => a[1])).toEqual(['@s9:e29', '@s9:e25', '@s9:e29', '@s9:e26']);
    expect(pressed.summary).toBe('Pressed Two, Plus, Two, Equals');
    const clicksBefore = asked.filter((a) => a[0] === 'click').length;
    await expect(tool(tools, 'press_control').run({ ids: ['e29', 'e999'] }, ctx)).rejects.toThrow(/no control "e999"/);
    expect(asked.filter((a) => a[0] === 'click')).toHaveLength(clicksBefore);
  });

  it('uses a real click or real keystrokes only after the quiet way was refused, and only for that one control', async () => {
    const asked: string[][] = [];
    const shell = (async (_command: string, payload?: Record<string, unknown>) => {
      const args = payload!.args as string[];
      asked.push(args);
      if (args[0] === 'list-windows') return JSON.stringify({ ok: true, data: WINDOWS });
      if (args[0] === 'snapshot') return JSON.stringify({ ok: true, data: { tree: CALCULATOR } });
      // As Notepad's text area answers: nothing but real input will do.
      if (!args.includes('--headed')) return JSON.stringify({ ok: false, error: { message: 'Target is not actionable: supported_action (semantic action is unavailable and focus fallback is denied)' } });
      return JSON.stringify({ ok: true, data: {} });
    }) as CallShell;
    const tools = screenTools(shell);
    await tool(tools, 'see_window').run({ app: 'calculator' }, ctx);
    await tool(tools, 'type_into').run({ id: 'e41', text: 'dogs' }, ctx);
    expect(asked.filter((a) => a[0] === 'type')).toEqual([['type', '@s9:e41', 'dogs'], ['type', '@s9:e41', 'dogs', '--headed', '--interval-ms', '18']]);
    expect(asked.filter((a) => a[0] === 'snapshot' || a[0] === 'list-windows').flat()).not.toContain('--headed');
  });

  it('will not press or type before looking, and says what to do instead', async () => {
    const tools = screenTools(pretendShell().shell);
    await expect(tool(tools, 'press_control').run({ id: 'e29' }, ctx)).rejects.toThrow(/see_window first/);
    await expect(tool(tools, 'type_into').run({ id: 'e41', text: 'dogs' }, ctx)).rejects.toThrow(/see_window first/);
  });

  it('types into a field, but never into a password or payment field', async () => {
    const { shell, asked } = pretendShell();
    const tools = screenTools(shell);
    await tool(tools, 'see_window').run({ app: 'calculator' }, ctx);
    await tool(tools, 'type_into').run({ id: 'e41', text: 'dogs' }, ctx);
    expect(asked.find((a) => a[0] === 'type')).toEqual(['type', '@s9:e41', 'dogs']);
    await expect(tool(tools, 'type_into').run({ id: 'e40', text: 'hunter2' }, ctx)).rejects.toThrow(/password or payment field/);
    expect(asked.filter((a) => a[0] === 'type')).toHaveLength(1);
  });

  it('scrolls within sensible bounds, and tells the model plainly when a control has gone or no window matches', async () => {
    const { shell, asked } = pretendShell();
    const tools = screenTools(shell);
    await tool(tools, 'see_window').run({ app: 'calculator' }, ctx);
    await tool(tools, 'scroll_in').run({ id: 'e41', direction: 'sideways', amount: 99 }, ctx);
    expect(asked.find((a) => a[0] === 'scroll')).toEqual(['scroll', '@s9:e41', '--direction', 'down', '--amount', '10']);

    const gone = screenTools(pretendShell({ click: { ok: false, error: { code: 'STALE_REF', message: 'stale' } } }).shell);
    await tool(gone, 'see_window').run({ app: 'calculator' }, ctx);
    await expect(tool(gone, 'press_control').run({ id: 'e29' }, ctx)).rejects.toThrow(/window has changed/);
    await expect(tool(screenTools(pretendShell().shell), 'see_window').run({ app: 'photoshop' }, ctx)).rejects.toThrow(/No open window matches "photoshop".*Open windows: Calculator/);
  });
});
