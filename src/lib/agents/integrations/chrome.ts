/**
 * Chrome: the user sees the result (the page open, the video playing), not
 * the steps. Everything here goes to an exact address; nothing types into or
 * clicks on a page.
 */

import { fetchText, openInBrowser } from '../../desktop-shell';
import { requireString, type AgentTool, type Integration } from '../tools';
import { findLatestVideo } from './youtube';

/** An http(s) address from what the model wrote ("youtube.com" is accepted); throws on anything else. */
export function toWebUrl(raw: string): string {
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new Error(`"${raw}" is not a web address.`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Only web addresses (http or https) can be opened.');
  return url.href;
}

const APP = 'Chrome';

const prettyUrl = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

const openInBrowserTool: AgentTool<{ url?: unknown }> = {
  name: 'open_in_browser',
  app: APP,
  // A watch address is a video about to play; anything else is a page.
  kind: (args) => (typeof args.url === 'string' && /youtube\.com\/(?:watch|shorts)|youtu\.be\//i.test(args.url) ? 'video' : 'web'),
  description:
    "Opens a web address in the user's Chrome, in a new tab. Use it for 'open <site>', for a page you were asked to show, and to play a video (open its watch URL; it starts playing by itself).",
  parameters: { type: 'object', properties: { url: { type: 'string', description: 'Full address, e.g. https://www.youtube.com/watch?v=...' } }, required: ['url'] },
  describe: (args) => `Opening ${typeof args.url === 'string' ? prettyUrl(args.url) : 'the page'} in Chrome`,
  async run(args) {
    const url = toWebUrl(requireString(args, 'url'));
    const where = await openInBrowser(url);
    return { summary: `Opened ${prettyUrl(url)} in ${where === 'chrome' ? 'Chrome' : 'your browser'}`, data: { opened: url }, showsElsewhere: true };
  },
};

const youtubeLatestVideoTool: AgentTool<{ channel?: unknown }> = {
  name: 'youtube_latest_video',
  app: APP,
  kind: 'search',
  description: "Finds a YouTube channel by name and returns its newest video (title, watch URL, publish date). It does not open anything; open the URL with open_in_browser to play it.",
  parameters: { type: 'object', properties: { channel: { type: 'string', description: 'Channel name or @handle, as the user said it' } }, required: ['channel'] },
  describe: (args) => `Finding ${typeof args.channel === 'string' ? `${args.channel}'s` : 'the'} newest video on YouTube`,
  async run(args, { signal }) {
    const { channel, video } = await findLatestVideo(requireString(args, 'channel'), fetchText, signal);
    return {
      summary: `Found “${video.title}” by ${channel.title}`,
      data: { channel: channel.title, handle: channel.handle, title: video.title, url: video.url, published: video.published },
    };
  },
};

export const chrome: Integration = {
  id: 'chrome',
  name: APP,
  summary: "Open any website at its exact address, and find and play a YouTube channel's newest video.",
  cues: /\b(?:open|launch|play|put on|watch|pull up|bring up|go to|visit|browse to|chrome|youtube|browser|video)\b/i,
  tools: [youtubeLatestVideoTool, openInBrowserTool],
};
