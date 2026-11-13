import { beforeEach, describe, expect, it } from 'vitest';
import { loadConversation, MODEL_CONTEXT_ENTRIES, recentForModels, saveConversation, type SavedEntry } from '../../src/lib/chat-history';

/** localStorage as a browser has it, with an optional size limit. */
function storage(limit = Infinity) {
  const items = new Map<string, string>();
  const size = () => [...items.values()].reduce((n, v) => n + v.length, 0);
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => {
      const before = items.get(k);
      items.set(k, v);
      if (size() > limit) {
        if (before === undefined) items.delete(k);
        else items.set(k, before);
        throw new Error('QuotaExceededError');
      }
    },
    removeItem: (k: string) => void items.delete(k),
    clear: () => items.clear(),
    key: () => null,
    length: 0,
  } as Storage;
  return items;
}

const message = (n: number, role: 'user' | 'assistant' = n % 2 ? 'assistant' : 'user'): SavedEntry => ({ id: `m${n}`, role, content: `message ${n}`, timestamp: n });

describe('one conversation, kept on this computer', () => {
  beforeEach(() => storage());

  it('starts empty, and gives back exactly what was saved', () => {
    expect(loadConversation()).toEqual([]);
    const entries = Array.from({ length: 5 }, (_, i) => message(i));
    expect(saveConversation(entries)).toBe(true);
    expect(loadConversation()).toEqual(entries);
  });

  it('keeps every message, however long the conversation', () => {
    const entries = Array.from({ length: 2000 }, (_, i) => message(i));
    saveConversation(entries);
    expect(loadConversation()).toHaveLength(2000);
  });

  it('merges the separate chats of an older copy into one, oldest first, and removes them once saved', () => {
    const items = storage();
    items.set(
      'laava.chats',
      JSON.stringify([
        { id: 'b', title: 'b', updatedAt: 9, entries: [message(5), message(6), { id: 'j', job: { id: 1, request: 'open notepad', status: 'done', startedAt: 7, steps: [], sources: [], apps: [], result: 'Opened Notepad', durationMs: 900 } }] },
        { id: 'a', title: 'a', updatedAt: 4, entries: [message(1), message(2), 'not an entry'] },
      ])
    );
    const merged = loadConversation();
    expect(merged.map((e) => e.id)).toEqual(['m1', 'm2', 'm5', 'm6', 'j']);
    expect(items.has('laava.chats')).toBe(false);
    expect(loadConversation()).toEqual(merged);
  });

  it('lets go of only the oldest, and only when the storage is full', () => {
    storage(2500);
    const entries = Array.from({ length: 60 }, (_, i) => message(i));
    expect(saveConversation(entries)).toBe(true);
    const kept = loadConversation();
    expect(kept.length).toBeLessThan(60);
    expect(kept[kept.length - 1]).toEqual(entries[59]);
  });
});

describe('what the models hear', () => {
  it('the latest part of the conversation, starting with something the user said', () => {
    const entries = Array.from({ length: 100 }, (_, i) => message(i)) as { role: string }[];
    const recent = recentForModels(entries);
    expect(recent.length).toBeLessThanOrEqual(MODEL_CONTEXT_ENTRIES);
    expect(recent[0].role).toBe('user');
    expect(recent[recent.length - 1]).toBe(entries[99]);
    expect(recentForModels(entries.slice(0, 4))).toEqual(entries.slice(0, 4));
  });
});
