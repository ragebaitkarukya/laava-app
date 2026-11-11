/**
 * Files and folders on the user's computer: look, find, read, write, create,
 * move, copy, delete (to the Recycle Bin) and open. Where an agent may go and
 * what it may open is enforced by the shell, not here (see
 * src-tauri/src/computer.rs): inside the user's own folders only, never app
 * data or key stores, and never by running a program found in a folder.
 */

import { callShell, type CallShell } from '../../desktop-shell';
import { requireString, type AgentTool, type Integration } from '../tools';

const APP = 'Files';

interface Entry {
  name: string;
  path: string;
  kind: 'folder' | 'file';
  size: number;
}

/** A path as the user would say it: "Desktop\\Trip\\notes.txt", not the full drive path. */
export const shortPath = (path: string) => path.replace(/^[A-Za-z]:\\Users\\[^\\]+\\?/, '') || 'your user folder';

/** Entries as the model reads them: one compact object each, sizes only where they mean something. */
const forModel = (entries: readonly Entry[]) => entries.map((e) => (e.kind === 'folder' ? { folder: e.name, path: e.path } : { file: e.name, path: e.path, bytes: e.size }));

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** A path parameter. How paths are written is said once, in the agent's instructions, not in every tool. */
const path = (description: string) => ({ type: 'string', description });

/** How many entries of a listing go to the model; the rest are counted, not sent. */
const LISTING_FOR_MODEL = 60;

export function fileTools(shell: CallShell = callShell): AgentTool[] {
  const listFolder: AgentTool<{ path?: unknown }> = {
    name: 'list_folder',
    app: APP,
    kind: 'look',
    description: 'Lists what is in a folder: its files and subfolders.',
    parameters: { type: 'object', properties: { path: path('The folder.') }, required: ['path'] },
    describe: (args) => `Looking in ${typeof args.path === 'string' ? args.path : 'the folder'}`,
    async run(args) {
      const listing = await shell<{ path: string; entries: Entry[]; total: number }>('fs_list', { path: requireString(args, 'path') });
      const shown = listing.entries.slice(0, LISTING_FOR_MODEL);
      return {
        summary: `Looked in ${shortPath(listing.path)}: ${count(listing.total, 'item')}`,
        data: { folder: listing.path, items: forModel(shown), ...(listing.total > shown.length ? { not_shown: listing.total - shown.length } : {}) },
      };
    },
  };

  const findFiles: AgentTool<{ name?: unknown; within?: unknown }> = {
    name: 'find_files',
    app: APP,
    kind: 'search',
    description: "Finds files and folders by name (part of the name is enough), anywhere in the user's folders or inside one folder. Use it when the user names something loosely (\"my resume\", \"the budget sheet\") instead of guessing a path.",
    parameters: {
      type: 'object',
      properties: { name: { type: 'string', description: 'Part of the file or folder name, e.g. "resume" or ".pdf"' }, within: path('Optional folder to search in (default: everywhere).') },
      required: ['name'],
    },
    describe: (args) => `Searching for “${typeof args.name === 'string' ? args.name : '…'}”`,
    async run(args) {
      const name = requireString(args, 'name');
      const within = typeof args.within === 'string' && args.within.trim() ? args.within.trim() : null;
      const found = await shell<{ matches: Entry[]; complete: boolean }>('fs_find', { name, within });
      return {
        summary: found.matches.length ? `Found ${count(found.matches.length, 'match')}${found.complete ? '' : ' (stopped early)'} for “${name}”` : `Found nothing called “${name}”`,
        data: { matches: forModel(found.matches), searched_everything: found.complete },
      };
    },
  };

  const readFile: AgentTool<{ path?: unknown }> = {
    name: 'read_file',
    app: APP,
    kind: 'read',
    description: 'Reads a text file (notes, code, CSV, HTML...) and returns its text. Not for images, PDFs or Office documents.',
    parameters: { type: 'object', properties: { path: path('The file.') }, required: ['path'] },
    describe: (args) => `Reading ${typeof args.path === 'string' ? args.path : 'the file'}`,
    async run(args) {
      const file = await shell<{ path: string; text: string; truncated: boolean }>('fs_read_text', { path: requireString(args, 'path') });
      return { summary: `Read ${shortPath(file.path)}${file.truncated ? ' (the first part; it is long)' : ''}`, data: { path: file.path, text: file.text, cut_short: file.truncated } };
    },
  };

  const writeFile: AgentTool<{ path?: unknown; content?: unknown; overwrite?: unknown }> = {
    name: 'write_file',
    app: APP,
    kind: 'write',
    description:
      'Creates a text file with the content you give (a note, a web page, a script, a list, CSV...), creating its folder if needed. Write the complete content yourself. It refuses to replace an existing file unless overwrite is true; set that only when the user asked to change or replace that file.',
    parameters: {
      type: 'object',
      properties: { path: path('Where to save it, with the file extension.'), content: { type: 'string', description: 'The whole text of the file.' }, overwrite: { type: 'boolean', description: 'Replace the file if it exists (default false).' } },
      required: ['path', 'content'],
    },
    describe: (args) => `Writing ${typeof args.path === 'string' ? args.path : 'the file'}`,
    async run(args) {
      if (typeof args.content !== 'string') throw new Error('Missing "content".');
      const written = await shell<{ path: string; bytes: number; replaced: boolean }>('fs_write_text', { path: requireString(args, 'path'), content: args.content, overwrite: args.overwrite === true });
      return { summary: `${written.replaced ? 'Replaced' : 'Created'} ${shortPath(written.path)}`, data: { path: written.path, bytes: written.bytes } };
    },
  };

  const createFolder: AgentTool<{ path?: unknown }> = {
    name: 'create_folder',
    app: APP,
    kind: 'folder',
    description: 'Creates a folder (and any folders above it that are missing).',
    parameters: { type: 'object', properties: { path: path('The new folder.') }, required: ['path'] },
    describe: (args) => `Creating the folder ${typeof args.path === 'string' ? args.path : ''}`.trim(),
    async run(args) {
      const made = await shell<{ path: string; existed: boolean }>('fs_make_dir', { path: requireString(args, 'path') });
      return { summary: made.existed ? `${shortPath(made.path)} was already there` : `Created the folder ${shortPath(made.path)}`, data: { path: made.path, already_existed: made.existed } };
    },
  };

  const moveItem: AgentTool<{ from?: unknown; to?: unknown }> = {
    name: 'move_item',
    app: APP,
    kind: 'move',
    description: 'Moves or renames a file or folder. If "to" is an existing folder the item goes inside it; otherwise "to" is its new path and name. Nothing is ever replaced.',
    parameters: { type: 'object', properties: { from: path('What to move.'), to: path('The folder to move it into, or its new path and name.') }, required: ['from', 'to'] },
    describe: (args) => `Moving ${typeof args.from === 'string' ? args.from : 'it'}`,
    async run(args) {
      const moved = await shell<{ from: string; to: string }>('fs_move', { from: requireString(args, 'from'), to: requireString(args, 'to') });
      return { summary: `Moved ${shortPath(moved.from)} to ${shortPath(moved.to)}`, data: moved };
    },
  };

  const copyItem: AgentTool<{ from?: unknown; to?: unknown }> = {
    name: 'copy_item',
    app: APP,
    kind: 'copy',
    description: 'Copies a file, or a folder with everything in it. If "to" is an existing folder the copy goes inside it; otherwise "to" is the copy\'s path and name. Nothing is ever replaced.',
    parameters: { type: 'object', properties: { from: path('What to copy.'), to: path('The folder to copy it into, or the copy\'s path and name.') }, required: ['from', 'to'] },
    describe: (args) => `Copying ${typeof args.from === 'string' ? args.from : 'it'}`,
    async run(args) {
      const copied = await shell<{ from: string; to: string }>('fs_copy', { from: requireString(args, 'from'), to: requireString(args, 'to') });
      return { summary: `Copied ${shortPath(copied.from)} to ${shortPath(copied.to)}`, data: copied };
    },
  };

  const deleteItem: AgentTool<{ path?: unknown }> = {
    name: 'delete_item',
    app: APP,
    kind: 'bin',
    description: 'Moves a file or folder to the Recycle Bin (the user can restore it from there). Only for something the user asked to delete.',
    parameters: { type: 'object', properties: { path: path('What to delete.') }, required: ['path'] },
    describe: (args) => `Moving ${typeof args.path === 'string' ? args.path : 'it'} to the Recycle Bin`,
    async run(args) {
      const gone = await shell<string>('fs_trash', { path: requireString(args, 'path') });
      return { summary: `Moved ${shortPath(gone)} to the Recycle Bin`, data: { in_recycle_bin: gone } };
    },
  };

  const openPath: AgentTool<{ path?: unknown }> = {
    name: 'open_path',
    app: APP,
    kind: 'open',
    description: 'Shows a folder in File Explorer, or opens a file in the app Windows uses for it (a document, a picture, a video, a web page you wrote). It will not run programs or scripts.',
    parameters: { type: 'object', properties: { path: path('The folder or file to open.') }, required: ['path'] },
    describe: (args) => `Opening ${typeof args.path === 'string' ? args.path : 'it'}`,
    async run(args) {
      const opened = await shell<string>('path_open', { path: requireString(args, 'path') });
      return { summary: `Opened ${shortPath(opened)}`, data: { opened }, showsElsewhere: true };
    },
  };

  return [listFolder, findFiles, readFile, writeFile, createFolder, moveItem, copyItem, deleteItem, openPath];
}

export const files: Integration = {
  id: 'files',
  name: APP,
  summary: 'Look through, find, read, write, create, move, copy, delete (to the Recycle Bin) and open files and folders in your own folders.',
  cues: /\b(?:folders?|files?|desktop|downloads?|documents?|pictures?|photos?|recycle bin|create|make|build|write|save|put|move|copy|rename|delete|remove|trash|organi[sz]e|tidy|clean up|find|look for|search for|show me|website|web ?page|notes?)\b/i,
  tools: fileTools(),
};
