/**
 * Music and whatever else is playing: start a song in Spotify by name, pause,
 * resume and skip, and say what is playing. The shell does the work
 * (src-tauri/src/media.rs) and reports what Windows then shows as playing, so
 * a tool here says "playing" only when it is.
 *
 * Spotify needs nothing from AskLaava: it plays as whoever is signed in to the
 * Spotify app on this computer.
 */

import { callShell, type CallShell } from '../../desktop-shell';
import { requireString, type AgentTool, type Integration } from '../tools';

/** One thing that is playing or paused, as Windows reports it. */
export interface MediaSession {
  app: string;
  status: 'playing' | 'paused' | 'stopped' | 'other';
  title: string;
  artist: string;
}

/** Windows names apps by their install id ("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"); this is the name a person uses. */
export function playerName(appId: string): string {
  const id = appId.toLowerCase();
  if (id.includes('spotify')) return 'Spotify';
  if (id.includes('chrome')) return 'Chrome';
  if (id.includes('msedge')) return 'Edge';
  if (id.includes('firefox')) return 'Firefox';
  if (id.includes('vlc')) return 'VLC';
  if (id.includes('zunemusic') || id.includes('mediaplayer')) return 'Media Player';
  // "Vendor.App_hash!App" or "app.exe": the last readable word.
  return appId.replace(/\.exe$/i, '').split(/[.!_]/).filter(Boolean).pop() ?? appId;
}

/** “Apocalypse” by Cigarettes After Sex */
export function songLine(session: Pick<MediaSession, 'title' | 'artist'>): string {
  const title = session.title.trim() ? `“${session.title.trim()}”` : 'something without a title';
  return session.artist.trim() ? `${title} by ${session.artist.trim()}` : title;
}

const APP = 'Music';
const ACTIONS = ['play', 'pause', 'next', 'previous'] as const;
type Action = (typeof ACTIONS)[number];
const DOING: Record<Action, string> = { play: 'Resuming what was playing', pause: 'Pausing what is playing', next: 'Skipping to the next one', previous: 'Going back to the previous one' };

export function mediaTools(shell: CallShell = callShell): AgentTool[] {
  const playOnSpotify: AgentTool<{ query?: unknown }> = {
    name: 'play_on_spotify',
    app: 'Spotify',
    kind: 'music',
    description:
      'Plays a song, artist, album or playlist in the Spotify app by name: it opens Spotify if needed, searches, starts the best match and checks that it is really playing. Use it only when the user asks to play, hear or put something on. It starts music out loud, so never use it to answer a question about a song or an artist ("who sings X?"): that is conversation. Give the name as the user said it, adding the artist if they named one.',
    parameters: { type: 'object', properties: { query: { type: 'string', description: 'What to play, e.g. "apocalypse cigarettes after sex" or "lofi beats"' } }, required: ['query'] },
    describe: (args) => `Finding “${typeof args.query === 'string' ? args.query : '…'}” on Spotify`,
    async run(args) {
      const playing = await shell<MediaSession>('spotify_play', { query: requireString(args, 'query') });
      return { summary: `Playing ${songLine(playing)} on Spotify`, data: { now_playing: playing.title, artist: playing.artist, app: 'Spotify' }, showsElsewhere: true };
    },
  };

  const mediaControl: AgentTool<{ action?: unknown }> = {
    name: 'media_control',
    app: APP,
    kind: 'music',
    description: 'Pauses, resumes or skips whatever is playing on the computer (Spotify, a video in the browser, any player), like the media keys: "pause the music", "resume", "next song", "go back a track". It reports what the player shows afterwards.',
    parameters: { type: 'object', properties: { action: { type: 'string', enum: [...ACTIONS], description: 'play (resume), pause, next or previous' } }, required: ['action'] },
    describe: (args) => DOING[args.action as Action] ?? 'Using the media controls',
    async run(args) {
      const action = requireString(args, 'action').toLowerCase() as Action;
      if (!ACTIONS.includes(action)) throw new Error(`"${action}" is not something the media controls do. Use play, pause, next or previous.`);
      const after = await shell<MediaSession>('media_control', { action, app: null });
      const where = playerName(after.app);
      const summary = action === 'pause' ? `Paused ${songLine(after)} in ${where}` : action === 'play' ? `Playing ${songLine(after)} in ${where}` : `Now on ${songLine(after)} in ${where}`;
      return { summary, data: { app: where, status: after.status, title: after.title, artist: after.artist } };
    },
  };

  const nowPlaying: AgentTool = {
    name: 'now_playing',
    app: APP,
    kind: 'music',
    description: 'Says what is playing or paused on the computer right now, per app: the song and artist in Spotify, the title of a video playing in the browser.',
    parameters: { type: 'object', properties: {}, required: [] },
    describe: () => 'Checking what is playing',
    async run() {
      const sessions = await shell<MediaSession[]>('media_now');
      const active = sessions.find((s) => s.status === 'playing') ?? sessions[0];
      return {
        summary: active ? `${songLine(active)} is ${active.status === 'playing' ? 'playing' : 'paused'} in ${playerName(active.app)}` : 'Nothing is playing',
        data: { sessions: sessions.map((s) => ({ app: playerName(s.app), status: s.status, title: s.title, artist: s.artist })) },
      };
    },
  };

  return [playOnSpotify, mediaControl, nowPlaying];
}

export const media: Integration = {
  id: 'media',
  name: APP,
  summary: 'Play a song in Spotify by name, pause, resume and skip whatever is playing, and say what is playing.',
  cues: /\b(?:play|pause|resume|unpause|skip|next (?:song|track|one)|previous (?:song|track|one)|songs?|music|tracks?|spotify|playlist|album|playing)\b/i,
  tools: mediaTools(),
};
