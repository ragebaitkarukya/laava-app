/**
 * Finds a YouTube channel and its newest video without driving the site:
 * the channel comes from YouTube's channel search, the videos from the
 * channel's own published feed (the Atom feed YouTube serves for every
 * channel). No account and no API key are involved.
 *
 * Measured 2026-11-11 from this machine: search page 0.57 s, feed 0.18 s.
 */

export interface YouTubeChannel {
  id: string;
  title: string;
  /** "@handle" when the search result carries one. */
  handle: string | null;
}

export interface YouTubeVideo {
  id: string;
  title: string;
  url: string;
  /** ISO timestamp from the feed. */
  published: string;
  channel: string;
}

type FetchText = (url: string, signal?: AbortSignal) => Promise<string>;

/** `sp` is YouTube's own "channels only" search filter. */
const channelSearchUrl = (name: string) => `https://www.youtube.com/results?search_query=${encodeURIComponent(name)}&sp=EgIQAg%3D%3D`;
const feedUrl = (channelId: string) => `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;

/** Channels in a search results page, in YouTube's ranking order. */
export function parseChannelSearch(html: string): YouTubeChannel[] {
  const channels: YouTubeChannel[] = [];
  const re = /"channelRenderer":\{"channelId":"(UC[\w-]{22})","title":\{"simpleText":"((?:[^"\\]|\\.)*)"/g;
  for (const match of html.matchAll(re)) {
    // The handle sits a little further on in the same result.
    const handle = html.slice(match.index, match.index + 4000).match(/"canonicalBaseUrl":"\/(@[^"]+)"/)?.[1] ?? null;
    channels.push({ id: match[1], title: unescapeJson(match[2]), handle });
  }
  return channels;
}

/** Videos in a channel feed, newest first. Shorts are left out: "the latest video" means a real upload. */
export function parseChannelFeed(xml: string): YouTubeVideo[] {
  const channel = decodeXml(xml.match(/<author>\s*<name>([^<]*)<\/name>/)?.[1] ?? '');
  const videos: YouTubeVideo[] = [];
  for (const entry of xml.split('<entry>').slice(1)) {
    const id = entry.match(/<yt:videoId>([\w-]{6,})<\/yt:videoId>/)?.[1];
    const link = entry.match(/<link rel="alternate" href="([^"]+)"/)?.[1] ?? '';
    if (!id || link.includes('/shorts/')) continue;
    videos.push({
      id,
      title: decodeXml(entry.match(/<title>([^<]*)<\/title>/)?.[1] ?? ''),
      url: `https://www.youtube.com/watch?v=${id}`,
      published: entry.match(/<published>([^<]+)<\/published>/)?.[1] ?? '',
      channel,
    });
  }
  return videos.sort((a, b) => b.published.localeCompare(a.published));
}

/** The channel a name most likely means: an exact title or handle match, otherwise YouTube's top result. */
export function pickChannel(name: string, channels: readonly YouTubeChannel[]): YouTubeChannel | null {
  const wanted = normalise(name);
  return channels.find((c) => normalise(c.title) === wanted || normalise(c.handle ?? '') === wanted) ?? channels[0] ?? null;
}

export async function findLatestVideo(name: string, fetchText: FetchText, signal?: AbortSignal): Promise<{ channel: YouTubeChannel; video: YouTubeVideo }> {
  const page = await fetchText(channelSearchUrl(name), signal);
  const channel = pickChannel(name, parseChannelSearch(page));
  // A results page always carries its data blob; without one this is some other page (a consent or sign-in wall).
  if (!channel) throw new Error(page.includes('ytInitialData') ? `No YouTube channel found for "${name}".` : 'YouTube answered with a page AskLaava could not read.');
  const video = parseChannelFeed(await fetchText(feedUrl(channel.id), signal))[0];
  if (!video) throw new Error(`${channel.title} has no videos in its feed.`);
  return { channel, video };
}

const normalise = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

function unescapeJson(s: string): string {
  try {
    return JSON.parse(`"${s}"`);
  } catch {
    return s;
  }
}

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&');
}
