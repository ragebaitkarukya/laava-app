/**
 * The conversation, kept on this computer: one chat for good (owner, 2026-11-14: no History, no New chat; quit
 * and start AskLaava again and it opens on the same chat with every message still there). Its messages and the
 * jobs started from it as they ended (what was asked, what came of it, the sites read) are saved as they change.
 * Nothing here leaves the PC (the privacy policy says conversations stay on it).
 *
 * Copies before 2026-11-14 kept separate chats under `laava.chats`; the first start after that merges them into
 * the one conversation, oldest first, so nothing anyone had is lost.
 */

import type { AgentJob } from './agents/agent-hub';

export interface SavedMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}
/** A job as it stood when the conversation was last saved. */
export interface SavedJob {
  id: string;
  job: AgentJob;
}
export type SavedEntry = SavedMessage | SavedJob;

const KEY = 'laava.conversation';
/** Where separate chats were kept before there was one conversation. */
const OLD_KEY = 'laava.chats';

export const isSavedJob = (entry: SavedEntry): entry is SavedJob => 'job' in entry;

/** When an entry happened, for putting old chats in order. */
const timeOf = (entry: SavedEntry) => (isSavedJob(entry) ? entry.job.startedAt : entry.timestamp) ?? 0;

const isEntry = (e: unknown): e is SavedEntry =>
  !!e && typeof e === 'object' && typeof (e as SavedEntry).id === 'string' && ('job' in (e as object) ? typeof (e as SavedJob).job === 'object' : typeof (e as SavedMessage).content === 'string');

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

/**
 * The conversation as saved, oldest first. On the first start after chats became one conversation, the old chats
 * are merged into it (and the old ones removed once the merged one is safely saved). Anything unreadable is left out.
 */
export function loadConversation(): SavedEntry[] {
  const saved = read(KEY);
  if (Array.isArray(saved)) return saved.filter(isEntry);
  const old = read(OLD_KEY);
  if (!Array.isArray(old)) return [];
  const merged = old
    .flatMap((chat) => (chat && typeof chat === 'object' && Array.isArray((chat as { entries?: unknown }).entries) ? (chat as { entries: unknown[] }).entries : []))
    .filter(isEntry)
    .sort((a, b) => timeOf(a) - timeOf(b));
  if (saveConversation(merged)) {
    try {
      localStorage.removeItem(OLD_KEY);
    } catch {
      /* left as it was: it is read only while there is no conversation */
    }
  }
  return merged;
}

/**
 * Saves the whole conversation; true when it was. Every message is kept; only if this computer's storage for
 * AskLaava is full are the oldest let go, as few as it takes, so the newest are always saved.
 */
export function saveConversation(entries: readonly SavedEntry[]): boolean {
  let kept = entries;
  for (;;) {
    try {
      localStorage.setItem(KEY, JSON.stringify(kept));
      return true;
    } catch {
      if (kept.length <= 1) return false;
      kept = kept.slice(Math.ceil(kept.length / 10));
    }
  }
}

/**
 * How much of the conversation the models are sent with each message: the latest entries, enough for any follow-up
 * ("what does the third one mean?"). The conversation itself is kept whole; only what is sent is cut, so a chat that
 * has gone on for months costs no more to answer than a new one.
 */
export const MODEL_CONTEXT_ENTRIES = 30;

/** The latest entries of the conversation, starting with something the user said. */
export function recentForModels<T extends object>(entries: readonly T[]): T[] {
  const recent = entries.slice(-MODEL_CONTEXT_ENTRIES);
  const firstAsked = recent.findIndex((e) => 'role' in e && e.role === 'user');
  return firstAsked > 0 ? recent.slice(firstAsked) : recent;
}
