/**
 * Any app's own controls: an agent can read what is in a window (its buttons,
 * fields, lists and text, as Windows' accessibility interface describes them),
 * press one, type into one, and scroll one. This is how it does things inside
 * an app that has no integration of its own.
 *
 * The work is done by agent-desktop through the shell (src-tauri/src/ui.rs),
 * which allows only these four things. It acts through the accessibility
 * interface, so the user's pointer does not move; only when a control refuses
 * that (Notepad's text area does) is the one press or the one piece of typing
 * done again with a real click or real keystrokes aimed at that control.
 *
 * The model is shown a window as short lines, one per control:
 *   e12 button "Save"
 *   e13 edit "File name" = "notes.txt"
 * and names a control by its short id. Ids belong to the last look at that
 * window; after anything changes the window is looked at again.
 */

import { callShell, type CallShell } from '../../desktop-shell';
import { requireString, type AgentTool, type Integration } from '../tools';

const APP = 'Screen';

interface UiWindow {
  id: string;
  title: string;
  app_name: string;
  minimized: boolean;
  visible: boolean;
  is_focused: boolean;
}
interface UiNode {
  role?: string;
  name?: string;
  value?: string;
  ref_id?: string;
  children?: UiNode[];
}
interface Answer<T> {
  ok: boolean;
  data?: T;
  error?: { code?: string; message?: string; suggestion?: string };
}

/** How many controls one press_control call may press. */
const MAX_PRESSES = 24;
/** How much of a window the model is shown: enough for a dense app, short enough to leave room for its own work. */
export const MAX_CONTROLS = 220;
const MAX_NAME = 70;

/**
 * Actions others will see, or that cannot be taken back. Pressing a control named like this (or Enter in a chat
 * app) needs either the user's request to have asked for that kind of thing plainly, or the user's OK, asked for
 * with ask_user. Buying and paying always need the OK, whatever was asked.
 */
export type Outward = 'message' | 'delete' | 'buy' | 'account';
export function outwardKind(name: string): Outward | null {
  if (/\b(?:buy|purchase|pay|checkout|check out|place (?:your )?order|order now|subscribe|donate|transfer|confirm (?:purchase|payment))\b/i.test(name)) return 'buy';
  if (/\b(?:send|post|publish|tweet|reply|share|submit|comment)\b/i.test(name)) return 'message';
  if (/\b(?:delete|remove|discard|erase|uninstall|empty (?:recycle )?bin|clear (?:all|history|data))\b/i.test(name)) return 'delete';
  if (/\b(?:sign out|log out|logout|sign in|log in|block|unfollow|unfriend|leave (?:server|group|chat)|deactivate)\b/i.test(name)) return 'account';
  return null;
}
const ASKED: Record<Outward, RegExp | null> = {
  message: /\b(?:send|say|tell|message|msg|dm|text|reply|post|tweet|write (?:to|back)|ping|share|comment|wish)\b/i,
  delete: /\b(?:delete|remove|erase|clear|uninstall|get rid of|empty)\b/i,
  account: /\b(?:sign (?:in|out)|log (?:in|out)|logout|login|block|unfollow|unfriend|leave)\b/i,
  buy: null,
};
/** Whether this kind of action needs the user's OK first, given what they asked. */
export const needsOk = (kind: Outward, request: string | undefined): boolean => {
  const asked = ASKED[kind];
  return !asked || request === undefined || !asked.test(request);
};
const OK_FIRST: Record<Outward, string> = {
  message: 'send or post something',
  delete: 'delete something',
  buy: 'buy or pay for something',
  account: 'change an account',
};
export function checkOk(kind: Outward | null, ctx: { request?: string; approved?: () => boolean } | undefined): void {
  if (!kind || !needsOk(kind, ctx?.request)) return;
  if (ctx?.approved?.()) return;
  throw new Error(`This would ${OK_FIRST[kind]}, which the user did not plainly ask for. Ask them first with ask_user, saying exactly what will happen; go ahead only if they allow it.`);
}

/** Apps where Enter sends what was typed. */
const CHAT_APP = /discord|whatsapp|telegram|slack|teams|signal|messenger|skype|instagram|outlook|thunderbird|mail/i;

/** A key combo the keyboard tool sends: modifiers and one key. */
const COMBO = /^(?:(?:ctrl|alt|shift)\+)*(?:[a-z0-9]|f(?:[1-9]|1[0-2])|return|escape|tab|space|backspace|delete|up|down|left|right|home|end|pageup|pagedown|[/.,;'[\]=-])$/;
/** Combos that close or quit: pressed only when the user asked to close something. */
const CLOSES = /^(?:alt\+f4|ctrl\+w|ctrl\+q|ctrl\+shift\+w)$/;
export function normaliseCombo(raw: string): string | null {
  const combo = raw
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/control\+/g, 'ctrl+')
    .replace(/\benter\b/g, 'return')
    .replace(/\besc\b/g, 'escape')
    .replace(/\bdel\b/g, 'delete')
    .replace(/\bpgup\b/g, 'pageup')
    .replace(/\bpgdn\b/g, 'pagedown');
  return COMBO.test(combo) ? combo : null;
}

/** A field no agent types into, whatever it is asked: what is typed there is a secret. */
const SECRET_FIELD = /pass(?:word|code|phrase)|\bpin\b|\bcvv\b|\bcvc\b|card number|security code|secret|one[- ]time code|\botp\b/i;

/** The window an app name or a title most likely means: the app's own name first, then a title that contains it; never AskLaava itself. */
export function matchWindow(wanted: string, windows: readonly UiWindow[]): UiWindow | null {
  const said = wanted.toLowerCase().replace(/\.exe$/, '').trim();
  if (!said) return null;
  const open = windows.filter((w) => w.title && w.title !== 'AskLaava');
  const app = (w: UiWindow) => w.app_name.toLowerCase().replace(/\.exe$/, '').replace(/app$/, '');
  const rank = (w: UiWindow) => (app(w) === said || app(w) === said.replace(/\s+/g, '') ? 3 : w.title.toLowerCase().includes(said) ? 2 : app(w).includes(said.replace(/\s+/g, '')) ? 1 : 0);
  return [...open].sort((a, b) => rank(b) - rank(a) || Number(a.minimized) - Number(b.minimized) || Number(b.is_focused) - Number(a.is_focused)).find((w) => rank(w) > 0) ?? null;
}

const short = (text: string) => (text.length > MAX_NAME ? `${text.slice(0, MAX_NAME - 1)}…` : text).replace(/\s+/g, ' ');

/** A window's controls as the short lines the model reads, and each line's id with what it stands for. */
export function describeControls(tree: UiNode): { lines: string[]; controls: Map<string, { ref: string; role: string; name: string }>; more: number } {
  const lines: string[] = [];
  const controls = new Map<string, { ref: string; role: string; name: string }>();
  let more = 0;
  const walk = (node: UiNode) => {
    const name = (node.name ?? '').trim();
    const value = (node.value ?? '').trim();
    if (node.ref_id) {
      const id = node.ref_id.split(':').pop() ?? node.ref_id;
      if (lines.length < MAX_CONTROLS) {
        controls.set(id, { ref: node.ref_id, role: node.role ?? '', name });
        lines.push(`${id} ${node.role ?? 'control'}${name ? ` "${short(name)}"` : ''}${value && value !== name ? ` = "${short(value)}"` : ''}`);
      } else more++;
    } else if (name && (node.role === 'statictext' || node.role === 'text' || node.role === 'heading') && lines.length < MAX_CONTROLS) {
      lines.push(`  text "${short(name)}"`); // what the window says, for the model to read; it has no id because it cannot be pressed
    }
    for (const child of node.children ?? []) walk(child);
  };
  walk(tree);
  return { lines, controls, more };
}

export function screenTools(shell: CallShell = callShell): AgentTool[] {
  type Seen = { window: UiWindow; controls: Map<string, { ref: string; role: string; name: string }> };
  /** For each job (jobs run at the same time), the controls of the window it last looked at, by short id. */
  const seenBy = new Map<number, Seen>();
  let job = 0;
  const seenNow = () => seenBy.get(job) ?? null;

  async function ask<T>(...args: string[]): Promise<T> {
    let answer = JSON.parse(await shell<string>('desktop_ui', { args })) as Answer<T>;
    // The control takes no quiet press or typing: once more, with a real click or real keystrokes aimed at it.
    if (!answer.ok && (args[0] === 'click' || args[0] === 'type') && /fallback is denied/i.test(answer.error?.message ?? '')) {
      // Real keystrokes go one at a time with a short gap: sent all at once, Notepad dropped and repeated letters
      // ("AskLaava was here" arrived as "AskLaava eeeeeeee", 2026-11-13).
      const realInput = args[0] === 'type' ? ['--headed', '--interval-ms', '18'] : ['--headed'];
      // Real input goes to the window in front: bring this one forward first (Windows refused it otherwise).
      const target = seenNow()?.window;
      if (target) await shell<string>('desktop_ui', { args: ['focus-window', '--window-id', target.id] }).catch(() => '');
      answer = JSON.parse(await shell<string>('desktop_ui', { args: [...args, ...realInput] })) as Answer<T>;
    }
    if (!answer.ok) {
      const stale = answer.error?.code === 'STALE_REF' || answer.error?.code === 'AMBIGUOUS_TARGET';
      throw new Error(stale ? 'That control is no longer where it was: the window has changed. Look at the window again and use its new ids.' : `${answer.error?.message ?? 'The app did not do it.'}${answer.error?.suggestion ? ` (${answer.error.suggestion})` : ''}`);
    }
    return answer.data as T;
  }

  async function look(window: UiWindow): Promise<{ lines: string[]; more: number }> {
    const snapshot = await ask<{ tree: UiNode }>('snapshot', '--window-id', window.id, '--compact', '--timeout-ms', '6000');
    const described = describeControls(snapshot.tree);
    seenBy.set(job, { window, controls: described.controls });
    return described;
  }

  function control(id: string): { ref: string; role: string; name: string } {
    const found = seenNow()?.controls.get(id.replace(/^@?(?:.*:)?/, ''));
    if (!found) throw new Error(`There is no control "${id}" in the window last looked at. Use see_window first, and the ids it gives.`);
    return found;
  }

  /**
   * After acting: what the window shows now, so the model sees the result of what it did without asking.
   * When the controls are the ones it already knows (a calculator after a key, a form after a letter) only
   * what the window SAYS is sent again: the list of controls is long, and sending it after every press made
   * each step slower than the one before (measured 2026-11-13: 2 s a press growing to 9 s).
   */
  const after = async () => {
    const seen = seenNow();
    if (!seen) return {};
    const before = [...seen.controls.entries()].map(([id, c]) => `${id} ${c.role} ${c.name}`).join('|');
    await new Promise((settle) => setTimeout(settle, 350));
    const now = await look(seen.window).catch(() => null);
    const latest = seenNow();
    if (!now || !latest) return {};
    const same = [...latest.controls.entries()].map(([id, c]) => `${id} ${c.role} ${c.name}`).join('|') === before;
    if (same) return { window_says_now: now.lines.filter((line) => line.startsWith('  text')).map((line) => line.trim()).join('\n') || '(no text)', controls: 'the same as before, with the same ids' };
    return { window_now: now.lines.join('\n'), ...(now.more ? { not_shown: `${now.more} more controls` } : {}) };
  };

  const seeWindow: AgentTool<{ app?: unknown }> = {
    name: 'see_window',
    app: APP,
    kind: 'look',
    description:
      'Reads what is in an open window of any app: every button, field, list item and piece of text, each control with a short id (e12). Use it to find out what an app shows, and always before press_control, type_into or scroll_in. The app must be open (use open_app first). Give the app name ("Notepad", "Calculator", "Settings") or part of the window title.',
    parameters: { type: 'object', properties: { app: { type: 'string', description: 'The app name or part of its window title' } }, required: ['app'] },
    describe: (args) => `Looking at ${typeof args.app === 'string' ? args.app : 'the window'}`,
    async run(args, ctx) {
      job = ctx?.jobId ?? 0;
      const wanted = requireString(args, 'app');
      const windows = await ask<UiWindow[]>('list-windows');
      const window = matchWindow(wanted, windows);
      if (!window) {
        const open = [...new Set(windows.filter((w) => w.title && w.title !== 'AskLaava').map((w) => w.title))].slice(0, 8);
        throw new Error(`No open window matches "${wanted}".${open.length ? ` Open windows: ${open.join('; ')}.` : ''} Open the app first.`);
      }
      const { lines, more } = await look(window);
      if (lines.length === 0) throw new Error(`"${window.title}" does not describe its controls, so it cannot be read or worked this way.`);
      return { summary: `Read “${short(window.title)}”: ${lines.length} things`, data: { window: window.title, controls: lines.join('\n'), ...(more ? { not_shown: `${more} more controls` } : {}) } };
    },
  };

  /** The ids to press, in order: one ("e12") or several (["e3","e7","e3"]). */
  const idsOf = (args: { id?: unknown; ids?: unknown }): string[] => {
    const many = Array.isArray(args.ids) ? args.ids.filter((id): id is string => typeof id === 'string' && !!id.trim()) : [];
    if (many.length) return many.slice(0, MAX_PRESSES);
    return [requireString(args as Record<string, unknown>, 'id')];
  };

  const pressControl: AgentTool<{ id?: unknown; ids?: unknown }> = {
    name: 'press_control',
    app: APP,
    kind: 'app',
    description:
      'Presses (clicks) controls in the window last read with see_window: a button, a menu item, a tab, a link, a checkbox, a list item. Give one id ("id": "e12"), or several to press one after another in ONE call ("ids": ["e3","e7","e3","e9"]) when you already know every step, such as the keys of a calculation or the digits of a number. The answer shows what the window says afterwards.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', description: 'One control id from see_window, e.g. "e12"' }, ids: { type: 'array', items: { type: 'string' }, description: 'Several control ids, pressed in this order' } },
      required: [],
    },
    describe: (args) => {
      const ids = Array.isArray(args.ids) ? args.ids : [args.id];
      const name = typeof ids[0] === 'string' ? seenNow()?.controls.get(ids[0])?.name : '';
      return ids.length > 1 ? `Pressing ${ids.length} controls` : name ? `Pressing “${short(name)}”` : 'Pressing a control';
    },
    async run(args, ctx) {
      job = ctx?.jobId ?? 0;
      // Every id is checked before anything is pressed: a list with one wrong id presses nothing.
      const targets = idsOf(args).map(control);
      for (const target of targets) checkOk(outwardKind(target.name), ctx);
      const pressed: string[] = [];
      for (const target of targets) {
        await ask('click', target.ref);
        pressed.push(target.name || target.role || 'control');
        if (targets.length > 1) await new Promise((settle) => setTimeout(settle, 60));
      }
      const what = pressed.length === 1 ? `“${short(pressed[0])}”` : pressed.map((name) => short(name)).join(', ');
      return { summary: `Pressed ${what.length > 90 ? `${pressed.length} controls` : what}`, data: { pressed, ...(await after()) }, showsElsewhere: true };
    },
  };

  const typeInto: AgentTool<{ id?: unknown; text?: unknown }> = {
    name: 'type_into',
    app: APP,
    kind: 'write',
    description: 'Types text into one field of the window last read with see_window (a text box, a search box, a document). Give the field id (e13) and the text. Never for a password, PIN or card field: those are refused.',
    parameters: { type: 'object', properties: { id: { type: 'string', description: 'The field id from see_window' }, text: { type: 'string', description: 'What to type' } }, required: ['id', 'text'] },
    describe: (args) => {
      const name = typeof args.id === 'string' ? seenNow()?.controls.get(args.id)?.name : '';
      return name ? `Typing into “${short(name)}”` : 'Typing';
    },
    async run(args, ctx) {
      job = ctx?.jobId ?? 0;
      const target = control(requireString(args, 'id'));
      if (typeof args.text !== 'string' || !args.text) throw new Error('Missing "text".');
      if (SECRET_FIELD.test(`${target.name} ${target.role}`)) throw new Error('That is a password or payment field. AskLaava does not type into those; the user fills it in.');
      await ask('type', target.ref, args.text);
      return { summary: `Typed into ${target.name ? `“${short(target.name)}”` : 'the field'}`, data: { typed: args.text.length > 80 ? `${args.text.length} characters` : args.text, ...(await after()) }, showsElsewhere: true };
    },
  };

  const scrollIn: AgentTool<{ id?: unknown; direction?: unknown; amount?: unknown }> = {
    name: 'scroll_in',
    app: APP,
    kind: 'look',
    description: 'Scrolls a list, a page or a document in the window last read with see_window, to bring more of it into view. Give the id of the thing to scroll (or of something inside it), the direction, and how far (1 to 10).',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', description: 'The id of the list, page or document' }, direction: { type: 'string', enum: ['up', 'down', 'left', 'right'] }, amount: { type: 'number', description: 'How far, 1 to 10 (3 is about a third of a page)' } },
      required: ['id', 'direction'],
    },
    describe: (args) => `Scrolling ${typeof args.direction === 'string' ? args.direction : 'down'}`,
    async run(args, ctx) {
      job = ctx?.jobId ?? 0;
      const target = control(requireString(args, 'id'));
      const direction = ['up', 'down', 'left', 'right'].includes(String(args.direction)) ? String(args.direction) : 'down';
      const amount = Math.min(10, Math.max(1, Math.round(Number(args.amount) || 3)));
      await ask('scroll', target.ref, '--direction', direction, '--amount', String(amount));
      return { summary: `Scrolled ${direction}`, data: { scrolled: direction, ...(await after()) } };
    },
  };

  const pressKeys: AgentTool<{ app?: unknown; keys?: unknown }> = {
    name: 'press_keys',
    app: APP,
    kind: 'app',
    description:
      'Presses keys or shortcuts in one app\'s window, in order: "return" (Enter: in a chat app this sends the message), "escape", "tab", "ctrl+k" (Discord, Slack: jump to a person or channel), "ctrl+f", "ctrl+a", "ctrl+s", arrows, "pagedown". Give the app (as for see_window) unless it is the window last read. Use it for what an app does by keyboard; then read the window again.',
    parameters: {
      type: 'object',
      properties: {
        app: { type: 'string', description: 'The app name or part of its window title (default: the window last read)' },
        keys: { type: 'array', items: { type: 'string' }, description: 'Key combos in order, e.g. ["ctrl+k"] or ["return"]' },
      },
      required: ['keys'],
    },
    describe: (args) => `Pressing ${Array.isArray(args.keys) ? args.keys.join(', ') : 'keys'}`,
    async run(args, ctx) {
      job = ctx?.jobId ?? 0;
      const combos = (Array.isArray(args.keys) ? args.keys : typeof args.keys === 'string' ? [args.keys] : []).map((k) => String(k));
      if (!combos.length) throw new Error('Missing "keys".');
      const valid = combos.map((raw) => {
        const combo = normaliseCombo(raw);
        if (!combo) throw new Error(`"${raw}" is not a key this tool presses. Use names like return, escape, tab, ctrl+k.`);
        if (CLOSES.test(combo) && ctx?.request !== undefined && !/\b(?:close|quit|exit|shut)\b/i.test(ctx.request)) throw new Error('That shortcut closes something the user did not ask to close.');
        return combo;
      });
      let window = seenNow()?.window ?? null;
      if (typeof args.app === 'string' && args.app.trim()) {
        window = matchWindow(args.app, await ask<UiWindow[]>('list-windows'));
        if (!window) throw new Error(`No open window matches "${args.app}". Open the app first.`);
      }
      if (!window) throw new Error('Which window? Give "app", or read the window with see_window first.');
      const target = window;
      if (valid.includes('return') && CHAT_APP.test(`${target.app_name} ${target.title}`)) checkOk('message', ctx);
      if (seenNow()?.window.id !== target.id) seenBy.set(job, { window: target, controls: new Map() });
      for (const combo of valid) {
        let answer = JSON.parse(await shell<string>('desktop_ui', { args: ['press', combo, '--window-id', target.id] })) as Answer<unknown>;
        if (!answer.ok) {
          // Some apps take keys only as real keystrokes: bring the window forward and press them for real.
          await shell<string>('desktop_ui', { args: ['focus-window', '--window-id', target.id] }).catch(() => '');
          answer = JSON.parse(await shell<string>('desktop_ui', { args: ['press', combo, '--window-id', target.id, '--headed'] })) as Answer<unknown>;
        }
        if (!answer.ok) throw new Error(answer.error?.message ?? 'The keys were not taken.');
        await new Promise((settle) => setTimeout(settle, 120));
      }
      const now = await look(target).catch(() => null);
      return { summary: `Pressed ${valid.join(', ')}`, data: { pressed: valid, ...(now ? { window_now: now.lines.join('\n') } : {}) }, showsElsewhere: true };
    },
  };

  return [seeWindow, pressControl, typeInto, scrollIn, pressKeys];
}

export const screen: Integration = {
  id: 'screen',
  name: APP,
  summary: 'Read what is in any open window, and press buttons, type into fields and scroll in it. Your pointer is left alone unless a control accepts nothing but a real click; password and payment fields are never typed into.',
  cues: /\b(?:click|press|tap|type|enter|fill|scroll|select|choose|tick|check|untick|uncheck|toggle|switch (?:on|off)|turn (?:on|off)|go to|navigate|search for|look for|what(?:'s| is) (?:in|on)|read)\b/i,
  tools: screenTools(),
};
