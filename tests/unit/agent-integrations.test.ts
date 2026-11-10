import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { findLatestVideo, parseChannelFeed, parseChannelSearch, pickChannel } from '../../src/lib/agents/integrations/youtube.ts';
import { toWebUrl } from '../../src/lib/agents/integrations/chrome.ts';
import { mayBeTask } from '../../src/lib/agents/integrations/index.ts';

// Real responses saved on 2026-11-11 (the search page cut down to its results, the feed to its first five entries).
const fixture = (name: string) => readFileSync(path.resolve(__dirname, '../fixtures/youtube', name), 'utf8');
const SEARCH = fixture('channel-search-wemmbu.html.txt');
const FEED = fixture('channel-feed-wemmbu.xml');

describe('YouTube lookup', () => {
  it('reads the channels from a search page in ranking order', () => {
    const channels = parseChannelSearch(SEARCH);
    expect(channels[0]).toEqual({ id: 'UCkzzNLnuM-VsATWC53ehwOQ', title: 'Wemmbu', handle: '@wemmbumc' });
    expect(channels.map((c) => c.title)).toContain('Wemmbu: The Sequel');
  });

  it('prefers the channel whose name or handle is exactly what was asked for', () => {
    const channels = parseChannelSearch(SEARCH);
    expect(pickChannel('wemmbu', channels)?.id).toBe('UCkzzNLnuM-VsATWC53ehwOQ');
    expect(pickChannel('Wemmbu The Sequel', channels)?.title).toBe('Wemmbu: The Sequel');
    expect(pickChannel('@WemmbuTheSequel', channels)?.title).toBe('Wemmbu: The Sequel');
    expect(pickChannel('wembu', channels)?.title).toBe('Wemmbu'); // a misspelling falls back to YouTube's top result
    expect(pickChannel('anything', [])).toBeNull();
  });

  it('reads the feed newest first and leaves Shorts out', () => {
    const videos = parseChannelFeed(FEED);
    expect(videos[0]).toEqual({
      id: '5hG_nAYEC2g',
      title: "How I Saved the World's Largest Minecraft Server",
      url: 'https://www.youtube.com/watch?v=5hG_nAYEC2g',
      published: '2026-09-20T00:00:06+00:00',
      channel: 'Wemmbu',
    });
    expect(videos.map((v) => v.id)).not.toContain('OmFo1yZyBhc'); // "The Cave Kingdom" is a Short
    expect(videos).toHaveLength(4);
  });

  it('goes from a name to the newest video with two requests', async () => {
    const asked: string[] = [];
    const fetchText = async (url: string) => {
      asked.push(url);
      return url.includes('/results?') ? SEARCH : FEED;
    };
    const { channel, video } = await findLatestVideo('wemmbu', fetchText);
    expect(channel.title).toBe('Wemmbu');
    expect(video.url).toBe('https://www.youtube.com/watch?v=5hG_nAYEC2g');
    expect(asked).toEqual([
      'https://www.youtube.com/results?search_query=wemmbu&sp=EgIQAg%3D%3D',
      'https://www.youtube.com/feeds/videos.xml?channel_id=UCkzzNLnuM-VsATWC53ehwOQ',
    ]);
  });

  it('tells a channel that does not exist apart from a page it could not read', async () => {
    await expect(findLatestVideo('zzzz', async () => '<html><script>var ytInitialData = {"contents":{}};</script></html>')).rejects.toThrow('No YouTube channel found for "zzzz".');
    await expect(findLatestVideo('wemmbu', async () => '<html>Before you continue to YouTube</html>')).rejects.toThrow('YouTube answered with a page AskLaava could not read.');
  });
});

describe('addresses an agent may open', () => {
  it('accepts web addresses, with or without the scheme', () => {
    expect(toWebUrl('https://www.youtube.com/watch?v=abc')).toBe('https://www.youtube.com/watch?v=abc');
    expect(toWebUrl('youtube.com')).toBe('https://youtube.com/');
  });

  it('never lets a quote or a space through to the command that starts the browser', () => {
    const url = toWebUrl('https://example.com/" & calc.exe "');
    expect(url).not.toMatch(/["\s]/);
    expect(url).toBe('https://example.com/%22%20&%20calc.exe%20%22');
  });

  it('refuses anything that is not a web page', () => {
    for (const url of ['file:///C:/Windows/system32/cmd.exe', 'javascript:alert(1)', 'ms-settings:privacy', 'C:\\Windows\\notepad.exe']) {
      expect(() => toWebUrl(url), url).toThrow();
    }
  });
});

describe('which messages are put to the agent model', () => {
  it('passes messages that may be a job for an integration', () => {
    for (const message of [
      'hey laava, open chrome, open youtube and play the latest video by wemmbu',
      'put on some lofi',
      'pull up my github',
      'summarise this page in the background and notify me when you are done',
    ]) {
      expect(mayBeTask(message), message).toBe(true);
    }
  });

  it('sends ordinary conversation straight to chat', () => {
    for (const message of ['hi', 'what is the capital of France?', 'explain how a transformer works', 'why is my CSS grid not centring?']) {
      expect(mayBeTask(message), message).toBe(false);
    }
  });
});
