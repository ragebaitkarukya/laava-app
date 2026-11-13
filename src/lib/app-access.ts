/**
 * What AskLaava may do in each connected app, as the user chose in Settings > Integrations: only read, read and
 * write (create and edit: drafts, events, pages, tasks), or everything (also send and delete). Every action an
 * agent takes in a connected app is sorted by its name into one of read, write, send or delete, and refused when
 * the app's level does not cover it. An action that cannot be sorted counts as write, never as read.
 */

export type Access = 'read' | 'write' | 'all';
export type ActionKind = 'read' | 'write' | 'send' | 'delete';

export const ACCESS_LABEL: Record<Access, string> = { read: 'Read only', write: 'Read & write', all: 'Everything' };
export const ACCESS_ABOUT: Record<Access, string> = {
  read: 'Looks and searches only. Nothing is created, changed, sent or deleted.',
  write: 'Also creates and edits (drafts, events, pages, tasks). Never sends or deletes.',
  all: 'Everything the app allows, sending and deleting too. Asks you first when you did not plainly ask for it.',
};

const DELETE = new Set(['DELETE', 'DELETES', 'REMOVE', 'REMOVES', 'TRASH', 'DESTROY', 'PURGE', 'ERASE', 'EMPTY', 'UNSUBSCRIBE', 'LEAVE']);
const SEND = new Set(['SEND', 'SENDS', 'REPLY', 'REPLIES', 'FORWARD', 'POST', 'POSTS', 'PUBLISH', 'SHARE', 'INVITE', 'COMMENT', 'TWEET', 'BROADCAST', 'NOTIFY']);
const WRITE = new Set(['CREATE', 'CREATES', 'UPDATE', 'UPDATES', 'ADD', 'ADDS', 'INSERT', 'MODIFY', 'EDIT', 'MOVE', 'PATCH', 'SET', 'UPLOAD', 'RENAME', 'COPY', 'DRAFT', 'MARK', 'STAR', 'COMPLETE', 'CLOSE', 'ASSIGN', 'SCHEDULE', 'REPLACE', 'APPEND', 'IMPORT', 'MERGE', 'TOGGLE', 'ENABLE', 'DISABLE', 'START', 'STOP', 'CANCEL', 'ACCEPT', 'DECLINE', 'APPROVE', 'RESOLVE', 'REOPEN', 'PIN', 'UNPIN', 'FOLLOW', 'UNFOLLOW', 'LIKE', 'SUBSCRIBE', 'BATCH']);
const READ = new Set(['GET', 'GETS', 'LIST', 'LISTS', 'FETCH', 'FETCHES', 'SEARCH', 'SEARCHES', 'FIND', 'FINDS', 'READ', 'RETRIEVE', 'QUERY', 'DOWNLOAD', 'EXPORT', 'CHECK', 'COUNT', 'DESCRIBE', 'LOOKUP', 'VIEW', 'WATCH', 'PREVIEW']);

/** The kind of an action, from its name ("GMAIL_SEND_EMAIL" → send). `app` is its app's slug, which starts the name. */
export function actionKind(action: string, app = ''): ActionKind {
  const words = action
    .toUpperCase()
    .replace(new RegExp(`^${app.toUpperCase()}_`), '')
    .split(/[^A-Z]+/)
    .filter(Boolean);
  if (words.some((w) => DELETE.has(w))) return 'delete';
  if (READ.has(words[0] ?? '')) return 'read'; // "LIST_SEND_AS" lists; it does not send
  if (words.some((w) => SEND.has(w))) return 'send';
  if (words.some((w) => WRITE.has(w))) return 'write';
  if (words.some((w) => READ.has(w))) return 'read';
  return 'write';
}

/** Whether an app's level covers an action of this kind. */
export const allows = (access: Access, kind: ActionKind): boolean => access === 'all' || (access === 'write' ? kind === 'read' || kind === 'write' : kind === 'read');

/** The app an action belongs to: the connected app whose slug starts its name (the longest that fits). */
export function appOfAction(action: string, slugs: readonly string[]): string | null {
  const upper = action.toUpperCase();
  return [...slugs].sort((a, b) => b.length - a.length).find((slug) => upper.startsWith(`${slug.toUpperCase()}_`)) ?? null;
}
