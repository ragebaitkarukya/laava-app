/**
 * Conversations kept on this computer, so they are still there after the app
 * restarts: every chat, newest first, with its messages and the jobs started
 * from it as they ended (what was asked, what came of it, the sites read).
 * Nothing here leaves the PC (the privacy policy says conversations stay on
 * it). The oldest are dropped past a limit so storage cannot fill up.
 */

import type { AgentJob } from './agents/agent-hub';

export interface SavedMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}
/** A job as it stood when the chat was last saved. */
export interface SavedJob {
  id: string;
  job: AgentJob;
}
export type SavedEntry = SavedMessage | SavedJob;

export interface SavedChat {
  id: string;
  /** The first thing the user asked, cut short. */
  title: string;
  updatedAt: number;
  entries: SavedEntry[];
}

const KEY = 'laava.chats';
export const MAX_CHATS = 60;
export const MAX_ENTRIES = 300;

export const isSavedJob = (entry: SavedEntry): entry is SavedJob => 'job' in entry;

/** Every saved chat, newest first. Anything unreadable is left out rather than breaking the list. */
export function listChats(): SavedChat[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    if (!Array.isArray(saved)) return [];
    return saved.filter((c): c is SavedChat => !!c && typeof c === 'object' && typeof (c as SavedChat).id === 'string' && Array.isArray((c as SavedChat).entries)).sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

function write(chats: SavedChat[]): void {
  const kept = chats.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CHATS);
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // Storage full: keep the newest half and try once more; failing that, this session's chat is simply not saved.
    try {
      localStorage.setItem(KEY, JSON.stringify(kept.slice(0, Math.ceil(kept.length / 2))));
    } catch {
      /* not saved */
    }
  }
}

/** A short title from the chat's first question. */
export function titleOf(entries: readonly SavedEntry[]): string {
  const first = entries.find((e): e is SavedMessage => !isSavedJob(e) && e.role === 'user');
  const text = (first?.content ?? (entries.find(isSavedJob)?.job.request ?? 'New chat')).replace(/\s+/g, ' ').trim();
  return text.length > 48 ? `${text.slice(0, 47).trimEnd()}…` : text;
}

/** Saves a chat (replacing the one with the same id). An empty chat is not kept. */
export function saveChat(id: string, entries: readonly SavedEntry[]): void {
  const others = listChats().filter((c) => c.id !== id);
  if (!entries.length) return write(others);
  write([{ id, title: titleOf(entries), updatedAt: Date.now(), entries: entries.slice(-MAX_ENTRIES) }, ...others]);
}

export function deleteChat(id: string): void {
  write(listChats().filter((c) => c.id !== id));
}

export const newChatId = () => `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

/** "Today, 14:05", "Yesterday", "12 Nov": when a chat was last used. */
export function whenOf(time: number, now = Date.now()): string {
  const day = (t: number) => new Date(t).toDateString();
  if (day(time) === day(now)) return `Today, ${new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  if (day(time) === day(now - 86_400_000)) return 'Yesterday';
  return new Date(time).toLocaleDateString([], { day: 'numeric', month: 'short' });
}
