/**
 * The tools added after the owner's first day of real use, each against the
 * bug that prompted it:
 *   - "open spotify and play apocalypse" opened Spotify and played nothing,
 *   - "close spotify" was answered "closed" while Spotify stayed open,
 *   - "Opened Calculator" was reported for a window that had closed again.
 */
import { describe, it, expect } from 'vitest';
import { AgentHub, plainResult, type AgentJob } from '../../src/lib/agents/agent-hub.ts';
import type { CompleteTurn, ModelTurn } from '../../src/lib/agents/agent-model.ts';
import { appTools } from '../../src/lib/agents/integrations/apps.ts';
import { ALL_TOOLS, INTEGRATIONS, mayBeTask } from '../../src/lib/agents/integrations/index.ts';
import { mediaTools, playerName, songLine } from '../../src/lib/agents/integrations/media.ts';
import type { ActivityKind, AgentTool } from '../../src/lib/agents/tools.ts';
import { fakeComputer } from '../helpers/fake-computer.ts';

const signal = new AbortController().signal;
const use = (tools: AgentTool[], name: string, args: Record<string, unknown>) => tools.find((t) => t.name === name)!.run(args, { signal });

describe('open_app says "opened" only when the window is there', () => {
  it('reports the window it saw', async () => {
    const pc = fakeComputer();
    const outcome = await use(appTools(pc.shell), 'open_app', { name: 'calculator' });
    expect(outcome.summary).toBe('Opened Calculator');
    expect(outcome.data).toEqual({ open: 'Calculator', window: 'Calculator', was_already_open: false });
  });

  it('fails, in plain words, when the app closes itself right after starting', async () => {
    const pc = fakeComputer({}, { vanishes: ['Calculator'] });
    await expect(use(appTools(pc.shell), 'open_app', { name: 'calculator' })).rejects.toThrow('Calculator started and then closed itself after 2.1 seconds, so it is not open.');
    expect(pc.running.has('Calculator')).toBe(false);
  });

  it('does not claim to have opened what was already open', async () => {
    const pc = fakeComputer({}, { running: ['Spotify'] });
    expect((await use(appTools(pc.shell), 'open_app', { name: 'spotify' })).summary).toBe('Spotify was already open');
  });
});

describe('close_app', () => {
  it('closes the app and says so once its windows are gone', async () => {
    const pc = fakeComputer({}, { running: ['Spotify', 'Notepad'] });
    const outcome = await use(appTools(pc.shell), 'close_app', { name: 'spotify' });
    expect(outcome.summary).toBe('Closed Spotify');
    expect(pc.closed).toEqual(['Spotify']);
    expect([...pc.running]).toEqual(['Notepad']);
  });

  it('understands the names people use', async () => {
    const pc = fakeComputer({}, { running: ['Calculator', 'Google Chrome'] });
    expect((await use(appTools(pc.shell), 'close_app', { name: 'calc' })).summary).toBe('Closed Calculator');
    expect((await use(appTools(pc.shell), 'close_app', { name: 'the chrome app' })).summary).toBe('Closed Chrome');
    expect(pc.closed).toEqual(['Calculator', 'Google Chrome']);
  });

  it('fails when the app is not open, naming what is', async () => {
    const pc = fakeComputer({}, { running: ['Notepad'] });
    await expect(use(appTools(pc.shell), 'close_app', { name: 'spotify' })).rejects.toThrow('spotify is not open, so there was nothing to close. Open windows: Notepad.');
  });

  it('fails when a window stays open, and says why that may be', async () => {
    const pc = fakeComputer({}, { running: ['Notepad'], unsaved: ['Notepad'] });
    await expect(use(appTools(pc.shell), 'close_app', { name: 'notepad' })).rejects.toThrow('Notepad was asked to close, but its window “Untitled - Notepad” is still open. It may be waiting for an answer about unsaved work.');
    expect(pc.closed).toEqual([]);
  });
});

describe('music', () => {
  it('plays a song by name and reports what is really playing', async () => {
    const pc = fakeComputer();
    const outcome = await use(mediaTools(pc.shell), 'play_on_spotify', { query: 'apocalypse' });
    expect(outcome).toMatchObject({ summary: 'Playing “Apocalypse” by Cigarettes After Sex on Spotify', showsElsewhere: true });
    expect(pc.played).toEqual(['apocalypse']);
    expect(pc.media?.status).toBe('playing');
  });

  it('fails when Spotify shows nothing to play (and says what to do if it wants a sign-in)', async () => {
    const pc = fakeComputer();
    await expect(use(mediaTools(pc.shell), 'play_on_spotify', { query: 'zzqx no such song' })).rejects.toThrow(/showed nothing called "zzqx no such song" to play.*sign in once/);
    await expect(use(mediaTools(pc.shell), 'play_on_spotify', { query: '  ' })).rejects.toThrow('Missing "query".');
  });

  it('pauses, resumes and skips, each time saying what the player then shows', async () => {
    const pc = fakeComputer();
    const tools = mediaTools(pc.shell);
    await use(tools, 'play_on_spotify', { query: 'apocalypse' });
    expect((await use(tools, 'media_control', { action: 'pause' })).summary).toBe('Paused “Apocalypse” by Cigarettes After Sex in Spotify');
    expect((await use(tools, 'media_control', { action: 'play' })).summary).toBe('Playing “Apocalypse” by Cigarettes After Sex in Spotify');
    expect((await use(tools, 'media_control', { action: 'next' })).summary).toBe('Now on “K.” by Cigarettes After Sex in Spotify');
    expect(pc.mediaActions).toEqual(['pause', 'play', 'next']);
  });

  it('refuses a command the media controls do not have, and says so when nothing is playing', async () => {
    const pc = fakeComputer();
    const tools = mediaTools(pc.shell);
    await expect(use(tools, 'media_control', { action: 'louder' })).rejects.toThrow('"louder" is not something the media controls do.');
    await expect(use(tools, 'media_control', { action: 'pause' })).rejects.toThrow('Nothing is playing or paused on this computer right now.');
    expect((await use(tools, 'now_playing', {})).summary).toBe('Nothing is playing');
  });

  it('says what is playing, and where', async () => {
    const pc = fakeComputer();
    pc.media = { app: 'Chrome', status: 'playing', title: 'Big Buck Bunny 60fps 4K', artist: 'Blender' };
    expect((await use(mediaTools(pc.shell), 'now_playing', {})).summary).toBe('“Big Buck Bunny 60fps 4K” by Blender is playing in Chrome');
  });

  it("names players the way a person does, whatever Windows' id for them", () => {
    expect(playerName('SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify')).toBe('Spotify');
    expect(playerName('Chrome')).toBe('Chrome');
    expect(playerName('MSEdge')).toBe('Edge');
    expect(playerName('vlc.exe')).toBe('VLC');
    expect(songLine({ title: 'Apocalypse', artist: '' })).toBe('“Apocalypse”');
    expect(songLine({ title: ' ', artist: '' })).toBe('something without a title');
  });
});

describe('which messages are put to an agent', () => {
  it('includes closing an app and anything about music (the requests that used to fall to chat)', () => {
    for (const message of ['close spotify', 'quit chrome', 'shut notepad please', 'play apocalypse', 'pause the music', 'next song', 'skip this track', "what's playing?", 'open spotify and play apocalypse']) {
      expect(mayBeTask(message), message).toBe(true);
    }
  });

  it('still leaves plain conversation alone', () => {
    for (const message of ['hello', 'thanks, that helped', 'why is the sky blue?', 'what is 2 + 2']) {
      expect(mayBeTask(message), message).toBe(false);
    }
  });
});

describe('the kind of work each tool declares', () => {
  const kindOf = (name: string, args: Record<string, unknown> = {}): ActivityKind => {
    const tool = ALL_TOOLS.find((t) => t.name === name)!;
    return typeof tool.kind === 'function' ? tool.kind(args) : tool.kind;
  };

  it('is set for every tool of every integration', () => {
    const known: ActivityKind[] = ['app', 'close', 'search', 'look', 'read', 'write', 'folder', 'move', 'copy', 'bin', 'open', 'web', 'video', 'music', 'mail'];
    for (const integration of INTEGRATIONS) for (const tool of integration.tools) expect(known, `${integration.id}/${tool.name}`).toContain(kindOf(tool.name));
  });

  it('matches what the tool does', () => {
    expect(kindOf('open_app')).toBe('app');
    expect(kindOf('close_app')).toBe('close');
    expect(kindOf('play_on_spotify')).toBe('music');
    expect(kindOf('find_files')).toBe('search');
    expect(kindOf('list_folder')).toBe('look');
    expect(kindOf('read_file')).toBe('read');
    expect(kindOf('write_file')).toBe('write');
    expect(kindOf('create_folder')).toBe('folder');
    expect(kindOf('move_item')).toBe('move');
    expect(kindOf('copy_item')).toBe('copy');
    expect(kindOf('delete_item')).toBe('bin');
    expect(kindOf('open_path')).toBe('open');
    expect(kindOf('youtube_latest_video')).toBe('search');
  });

  it('tells a video from a page by the address', () => {
    expect(kindOf('open_in_browser', { url: 'https://www.youtube.com/watch?v=5hG_nAYEC2g' })).toBe('video');
    expect(kindOf('open_in_browser', { url: 'https://youtu.be/5hG_nAYEC2g' })).toBe('video');
    expect(kindOf('open_in_browser', { url: 'https://www.youtube.com' })).toBe('web');
    expect(kindOf('open_in_browser', { url: 'https://en.wikipedia.org' })).toBe('web');
    expect(kindOf('open_in_browser', {})).toBe('web');
  });
});

describe('a whole job, start to finish', () => {
  const calls = (name: string, args: Record<string, unknown>): ModelTurn => {
    const call = { id: 'c0', type: 'function' as const, function: { name, arguments: JSON.stringify(args) } };
    return { message: { role: 'assistant', content: null, tool_calls: [call] }, text: '', calls: [{ id: 'c0', name, args }], model: 'fake', ms: 1 };
  };
  const says = (text: string): ModelTurn => ({ message: { role: 'assistant', content: text }, text, calls: [], model: 'fake', ms: 1 });
  const run = async (tools: AgentTool[], ...turns: ModelTurn[]): Promise<AgentJob> => runAsked('do it and close it when done', tools, ...turns);
  const runAsked = async (request: string, tools: AgentTool[], ...turns: ModelTurn[]): Promise<AgentJob> => {
    const complete: CompleteTurn = async () => turns.shift()!;
    const hub = new AgentHub(complete, tools);
    const finished = new Promise<AgentJob>((resolve) => hub.on('finished', resolve));
    hub.start(request);
    return finished;
  };

  it('records the kind of each step, for its drawing', async () => {
    const pc = fakeComputer();
    const job = await run([...appTools(pc.shell), ...mediaTools(pc.shell)], calls('play_on_spotify', { query: 'apocalypse' }), calls('close_app', { name: 'spotify' }), says('Played it, then closed Spotify.'));
    expect(job.steps.map((s) => [s.kind, s.status, s.label])).toEqual([
      ['music', 'done', 'Playing “Apocalypse” by Cigarettes After Sex on Spotify'],
      ['close', 'done', 'Closed Spotify'],
    ]);
  });

  it('ends as failed when the app it opened did not stay open, whatever the model then says', async () => {
    const pc = fakeComputer({}, { vanishes: ['Calculator'] });
    const job = await run(appTools(pc.shell), calls('open_app', { name: 'calculator' }), says('Opened Calculator.'));
    expect(job.status).toBe('failed');
    expect(job.steps[0]).toMatchObject({ kind: 'app', status: 'failed', detail: 'Calculator started and then closed itself after 2.1 seconds, so it is not open.' });
  });

  it('ends as failed when the app it was to close is still open', async () => {
    const pc = fakeComputer({}, { running: ['Notepad'], unsaved: ['Notepad'] });
    const job = await run(appTools(pc.shell), calls('close_app', { name: 'notepad' }), says('Closed Notepad.'));
    expect(job.status).toBe('failed');
    expect([...pc.running]).toEqual(['Notepad']);
  });

  it("gives the user the agent's sentence, not an imitation of the app's own notes", async () => {
    // Seen on the real desktop on 2026-11-11: the model answered in the form of the notes it had read.
    expect(plainResult('(Background agent, finished. Task: "pause the music". Outcome: Spotify paused, now showing "Save Your Tears".)')).toBe('Spotify paused, now showing "Save Your Tears".');
    expect(plainResult('  Paused the music in Spotify. ')).toBe('Paused the music in Spotify.');
    expect(plainResult('Moved the files (three of them) to Desktop.')).toBe('Moved the files (three of them) to Desktop.');
    const pc = fakeComputer({}, { running: ['Spotify'] });
    const job = await run(appTools(pc.shell), calls('close_app', { name: 'spotify' }), says('(Background agent, finished. Task: "close spotify". Outcome: Closed Spotify.)'));
    expect(job.result).toBe('Closed Spotify.');
  });

  it('keeps what a look found when the model then calls the request "not a task"', async () => {
    // Seen with real models on 2026-11-11: "what's playing right now?" was looked up correctly, then declined.
    const pc = fakeComputer();
    pc.media = { app: 'Chrome', status: 'playing', title: 'Big Buck Bunny', artist: 'Blender' };
    const job = await run(mediaTools(pc.shell), calls('now_playing', {}), says('NOT_A_TASK'));
    expect(job.status).toBe('done');
    expect(job.result).toBe('“Big Buck Bunny” by Blender is playing in Chrome.');
    // Declining before anything was done is still a plain "can't do that".
    const none = await run(mediaTools(pc.shell), says('NOT_A_TASK'));
    expect(none).toMatchObject({ status: 'failed', result: "That isn't something an agent can do yet." });
    // And a failed step followed by "not a task" is a failure, not a success.
    const failed = await run(appTools(pc.shell), calls('close_app', { name: 'spotify' }), says('NOT_A_TASK'));
    expect(failed.status).toBe('failed');
  });

  it('a step for a tool that does not exist has no kind', async () => {
    const job = await run([], calls('launch_rocket', {}), says('I cannot do that.'));
    expect(job.steps[0]).toMatchObject({ kind: null, status: 'failed' });
  });
});

describe('an agent does only what was asked', () => {
  it('never closes an app the user did not ask to close, and does not report the job as done', async () => {
    const pc = fakeComputer({}, { running: ['Notepad'] });
    const turns: ModelTurn[] = [
      { message: { role: 'assistant', content: null, tool_calls: [{ id: 'c0', type: 'function', function: { name: 'close_app', arguments: '{"name":"notepad"}' } }] }, text: '', calls: [{ id: 'c0', name: 'close_app', args: { name: 'notepad' } }], model: 'fake', ms: 1 },
      { message: { role: 'assistant', content: 'Typed it, then closed Notepad.' }, text: 'Typed it, then closed Notepad.', calls: [], model: 'fake', ms: 1 },
    ];
    const hub = new AgentHub(async () => turns.shift()!, appTools(pc.shell));
    hub.start('in notepad type: hello');
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
    const job = hub.getSnapshot()[0];
    expect(job.steps[0]).toMatchObject({ status: 'failed', detail: expect.stringMatching(/did not ask to close/) });
    expect(job.status).toBe('failed');
    expect(job.result).toMatch(/one step did not work/);
  });
});
