/**
 * Two reports from the owner's first day of real use:
 *   - "close spotify" got the reply that it was closed, while it was open:
 *     the chat model claimed an action it has no way to take.
 *   - AskLaava "could see YouTube playing but could not read the title": the
 *     model was never told which window was in front.
 */
import { describe, it, expect } from 'vitest';
import { asksForAction, claimsAction, NO_ACTION_NOTE, NOTHING_DONE } from '../../src/lib/agents/action-claims.ts';
import { buildLaavaMessages } from '../../src/lib/laava-persona.ts';
import { asksAboutScreen, describeScreen } from '../../src/lib/screen-facts.ts';

describe('a chat reply that claims something was done', () => {
  it('is caught, however it is worded', () => {
    for (const reply of [
      'Closed Spotify for you.',
      "I've closed Spotify.",
      'I closed it.',
      'I have just opened Calculator.',
      "I'm closing Spotify now.",
      'Done! Spotify is closed.',
      'All set.',
      'Spotify has been closed.',
      'Sure thing. Spotify is now closed.',
      'Opening Spotify and playing Apocalypse now.',
      'Playing Apocalypse by Cigarettes After Sex.',
      'Okay! I went ahead and deleted the old files.',
      "It's now playing on Spotify.",
      'The files have been moved to your Desktop.',
      'Paused.',
    ]) {
      expect(claimsAction(reply), reply).toBe(true);
    }
  });

  it('leaves honest replies and explanations alone', () => {
    for (const reply of [
      "I can't close apps yet.",
      "I can't do that one yet.",
      'To close Spotify, click the X at the top right, or press Alt+F4.',
      'You can open a stuck jar by running the lid under hot water.',
      'Twist the lid while holding the jar under hot water.',
      'A closed set contains all its limit points.',
      "That song is by Cigarettes After Sex; I can't play it from here yet.",
      'Spotify closes to the tray by default, so the music may keep going.',
      'Nothing was changed on your computer.',
    ]) {
      expect(claimsAction(reply), reply).toBe(false);
    }
  });

  it('is replaced by a plain statement that nothing was done', () => {
    expect(claimsAction(NOTHING_DONE.conversation)).toBe(false);
    expect(claimsAction(NOTHING_DONE.unavailable)).toBe(false);
    expect(NOTHING_DONE.conversation).toMatch(/nothing was changed/);
  });

  it('the model is told, for that turn, that nothing was done', () => {
    const [system] = buildLaavaMessages([{ role: 'user', content: 'close spotify' }], { turnNote: NO_ACTION_NOTE });
    expect(system.content).toContain('[This turn]');
    expect(system.content).toContain('nothing was done on the computer');
    const [plain] = buildLaavaMessages([{ role: 'user', content: 'hello' }]);
    expect(plain.content).not.toContain('[This turn]');
  });
});

describe('what the model is told is on the screen', () => {
  const youtube = {
    front: { title: "How I Saved the World's Largest Minecraft Server - YouTube - Google Chrome", app: 'chrome' },
    others: [
      { title: 'Calculator', app: 'applicationframehost' },
      { title: 'lib.rs - laava-app', app: 'code' },
    ],
    playing: [{ app: 'Chrome', status: 'playing', title: "How I Saved the World's Largest Minecraft Server", artist: 'Wemmbu' }],
  };

  it("carries the video's title exactly, from the window and from what is playing", () => {
    expect(describeScreen(youtube, true)).toBe(
      [
        "- Window in front: How I Saved the World's Largest Minecraft Server - YouTube - Google Chrome",
        '- Playing now in Chrome: "How I Saved the World\'s Largest Minecraft Server" by Wemmbu',
        '- Other open windows: Calculator; lib.rs - laava-app (Visual Studio Code)',
      ].join('\n')
    );
  });

  it('leaves the other windows out unless the question is about the screen', () => {
    expect(describeScreen(youtube)).not.toContain('Calculator');
    expect(describeScreen(youtube)).toContain("Window in front: How I Saved the World's Largest Minecraft Server");
    expect(describeScreen(youtube)).toContain('Playing now in Chrome');
  });

  it('reaches the model in the system prompt, marked as fact', () => {
    const [system] = buildLaavaMessages([{ role: 'user', content: 'what is the title of this video?' }], { screenFacts: describeScreen(youtube) });
    expect(system.content).toContain("[On the user's screen right now, read from Windows]");
    expect(system.content).toContain("How I Saved the World's Largest Minecraft Server - YouTube - Google Chrome");
    expect(system.content).toContain("a browser window's title is the title of the page or video");
  });

  it('says paused when it is, names Spotify, and skips sessions with no title', () => {
    const facts = { front: null, others: [], playing: [{ app: 'SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify', status: 'paused', title: 'Apocalypse', artist: 'Cigarettes After Sex' }, { app: 'Chrome', status: 'playing', title: ' ', artist: '' }] };
    expect(describeScreen(facts)).toBe('- Paused in Spotify: "Apocalypse" by Cigarettes After Sex');
  });

  it('is empty off the desktop or when nothing is open', () => {
    expect(describeScreen(null)).toBe('');
    expect(describeScreen({ front: null, others: [], playing: [] })).toBe('');
  });

  it('lists at most eight other windows', () => {
    const others = Array.from({ length: 12 }, (_, i) => ({ title: `Window ${i + 1}`, app: 'notepad' }));
    expect(describeScreen({ front: null, others, playing: [] }, true).split(';')).toHaveLength(8);
  });

  it('sends the picture too when the question is about what is on screen', () => {
    for (const question of ['what is the title of this video?', "what's playing?", 'can you see my screen?', 'what am I watching', 'what tab is open', 'look at this error']) expect(asksAboutScreen(question), question).toBe(true);
    for (const question of ['hello', 'tell me a joke', 'why is the sky blue?']) expect(asksAboutScreen(question), question).toBe(false);
  });
});

describe('which messages are held for a claim check', () => {
  it('holds requests to act, and lets answers through', () => {
    for (const m of ['close spotify', 'open Chrome', 'play apocalypse', 'delete old-notes.txt', 'send it to Riya']) expect(asksForAction(m), m).toBe(true);
    for (const m of ['Summarise this page for me', 'what does this error mean?', 'explain this graph', 'who sings apocalypse?']) expect(asksForAction(m), m).toBe(false);
  });
});
