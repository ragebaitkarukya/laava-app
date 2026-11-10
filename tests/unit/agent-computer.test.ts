import { describe, it, expect } from 'vitest';
import { appTools, matchApp } from '../../src/lib/agents/integrations/apps.ts';
import { fileTools, shortPath } from '../../src/lib/agents/integrations/files.ts';
import { mayBeTask } from '../../src/lib/agents/integrations/index.ts';
import type { AgentTool } from '../../src/lib/agents/tools.ts';
import { fakeComputer, START_MENU } from '../helpers/fake-computer.ts';

const signal = new AbortController().signal;
const use = (tools: AgentTool[], name: string, args: Record<string, unknown>) => tools.find((t) => t.name === name)!.run(args, { signal });

describe('which installed app a name means', () => {
  const pick = (said: string) => matchApp(said, START_MENU)?.name ?? null;

  it('finds the app by the name people use for it', () => {
    expect(pick('spotify')).toBe('Spotify');
    expect(pick('Calculator')).toBe('Calculator');
    expect(pick('the calculator app')).toBe('Calculator');
    expect(pick('chrome')).toBe('Google Chrome');
    expect(pick('vs code')).toBe('Visual Studio Code');
    expect(pick('visual studio')).toBe('Visual Studio Code');
    expect(pick('file explorer')).toBe('File Explorer');
    expect(pick('explorer')).toBe('File Explorer');
  });

  it('prefers the app itself to things named after it', () => {
    expect(pick('settings')).toBe('Settings'); // not "Media Splitter Settings"
    expect(pick('Spotify')).toBe('Spotify'); // not "Uninstall Spotify"
    expect(pick('uninstall spotify')).toBe('Uninstall Spotify'); // unless that is what was asked for
  });

  it('gives nothing rather than a wrong app', () => {
    expect(pick('photoshop')).toBeNull();
    expect(pick('')).toBeNull();
    expect(pick('a')).toBeNull();
  });
});

describe('open_app', () => {
  it('starts the matching app by its Start menu id', async () => {
    const pc = fakeComputer();
    const outcome = await use(appTools(pc.shell), 'open_app', { name: 'spotify' });
    expect(pc.launched).toEqual(['Spotify']);
    expect(outcome).toMatchObject({ summary: 'Opened Spotify', showsElsewhere: true });
  });

  it('says what is installed with a similar name when nothing matches', async () => {
    const pc = fakeComputer();
    await expect(use(appTools(pc.shell), 'open_app', { name: 'media player' })).rejects.toThrow('No installed app is called "media player". Installed apps with a similar name: Media Splitter Settings.');
    expect(pc.launched).toEqual([]);
  });
});

describe('file tools', () => {
  it('creates a folder and a file in it, and reports where in plain words', async () => {
    const pc = fakeComputer();
    const tools = fileTools(pc.shell);
    expect((await use(tools, 'create_folder', { path: 'Desktop/Trip Plan' })).summary).toBe('Created the folder Desktop\\Trip Plan');
    expect((await use(tools, 'create_folder', { path: 'desktop/trip plan' })).summary).toBe('Desktop\\Trip Plan was already there');
    const written = await use(tools, 'write_file', { path: 'Desktop/Trip Plan/notes.txt', content: 'Pack sunscreen.' });
    expect(written.summary).toBe('Created Desktop\\Trip Plan\\notes.txt');
    expect(pc.text('Desktop/Trip Plan/notes.txt')).toBe('Pack sunscreen.');
  });

  it('does not replace a file unless told to', async () => {
    const pc = fakeComputer({ 'Documents/cv.txt': 'old' });
    const tools = fileTools(pc.shell);
    await expect(use(tools, 'write_file', { path: 'Documents/cv.txt', content: 'new' })).rejects.toThrow('already exists');
    expect(pc.text('Documents/cv.txt')).toBe('old');
    expect((await use(tools, 'write_file', { path: 'Documents/cv.txt', content: 'new', overwrite: true })).summary).toBe('Replaced Documents\\cv.txt');
    expect(pc.text('Documents/cv.txt')).toBe('new');
  });

  it('lists a folder for the model compactly and counts what it leaves out', async () => {
    const many = Object.fromEntries(Array.from({ length: 70 }, (_, i) => [`Downloads/file-${i}.pdf`, 'x']));
    const pc = fakeComputer({ ...many, 'Downloads/Installers/setup.txt': 'x' });
    const outcome = await use(fileTools(pc.shell), 'list_folder', { path: 'Downloads' });
    expect(outcome.summary).toBe('Looked in Downloads: 71 items');
    const data = outcome.data as { items: object[]; not_shown: number };
    expect(data.items).toHaveLength(60);
    expect(data.not_shown).toBe(11);
    expect(data.items[0]).toEqual({ file: 'file-0.pdf', path: 'C:\\Users\\me\\Downloads\\file-0.pdf', bytes: 1 });
  });

  it('finds by part of a name, moves, copies, and deletes to the Recycle Bin', async () => {
    const pc = fakeComputer({ 'Documents/Career/Resume 2026.pdf': 'pdf', 'Desktop/old-notes.txt': 'x' });
    const tools = fileTools(pc.shell);
    const found = await use(tools, 'find_files', { name: 'resume' });
    expect(found.summary).toBe('Found 1 match for “resume”');
    expect((await use(tools, 'find_files', { name: 'passport' })).summary).toBe('Found nothing called “passport”');

    expect((await use(tools, 'move_item', { from: 'Documents/Career/Resume 2026.pdf', to: 'Desktop' })).summary).toBe('Moved Documents\\Career\\Resume 2026.pdf to Desktop\\Resume 2026.pdf');
    expect((await use(tools, 'copy_item', { from: 'Desktop/Resume 2026.pdf', to: 'Documents/Resume copy.pdf' })).summary).toBe('Copied Desktop\\Resume 2026.pdf to Documents\\Resume copy.pdf');
    expect((await use(tools, 'delete_item', { path: 'Desktop/old-notes.txt' })).summary).toBe('Moved Desktop\\old-notes.txt to the Recycle Bin');
    expect(pc.recycled).toEqual(['C:\\Users\\me\\Desktop\\old-notes.txt']);
    expect(pc.has('Desktop/Resume 2026.pdf') && pc.has('Documents/Resume copy.pdf') && !pc.has('Desktop/old-notes.txt')).toBe(true);
  });

  it("passes on the shell's refusals in its own words", async () => {
    const pc = fakeComputer({ 'Desktop/setup.bat': 'echo hi' });
    const tools = fileTools(pc.shell);
    await expect(use(tools, 'read_file', { path: 'C:\\Windows\\System32\\drivers\\etc\\hosts' })).rejects.toThrow('is outside your own folders');
    await expect(use(tools, 'list_folder', { path: 'Home/AppData/Local/Google/Chrome' })).rejects.toThrow('private settings folder');
    await expect(use(tools, 'open_path', { path: 'Desktop/setup.bat' })).rejects.toThrow('is a program or script');
    expect(pc.opened).toEqual([]);
  });

  it('opening a document or folder puts it in front of the user', async () => {
    const pc = fakeComputer({ 'Documents/plan.html': '<html></html>' });
    expect(await use(fileTools(pc.shell), 'open_path', { path: 'Documents/plan.html' })).toMatchObject({ summary: 'Opened Documents\\plan.html', showsElsewhere: true });
  });
});

describe('paths in plain words', () => {
  it('drops the drive and user folder', () => {
    expect(shortPath('C:\\Users\\GC\\Desktop\\Trip\\notes.txt')).toBe('Desktop\\Trip\\notes.txt');
    expect(shortPath('C:\\Users\\GC')).toBe('your user folder');
    expect(shortPath('D:\\Docs\\cv.docx')).toBe('D:\\Docs\\cv.docx');
  });
});

describe('which messages are put to the agent model, now that agents work on the computer', () => {
  it('passes anything that may be work on apps, files or folders', () => {
    for (const message of ['open spotify', 'launch calculator', 'create a folder called Trip on my desktop', 'make me a simple website', "what's in my downloads?", 'delete old-notes.txt', 'rename the report to final', 'find my resume']) {
      expect(mayBeTask(message), message).toBe(true);
    }
  });

  it('still sends plain questions straight to chat', () => {
    for (const message of ['hi', 'what is the capital of France?', 'explain how a transformer works', 'why is the sky blue?', 'thanks!']) {
      expect(mayBeTask(message), message).toBe(false);
    }
  });
});
