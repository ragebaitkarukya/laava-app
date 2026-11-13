/**
 * How big is a question about the screen now that it carries the screen's text, and does the fast chat model
 * (qwen3.8-27b on Groq, whose free tier allows only so many tokens a minute) still take it? Sends the request with
 * and without the screen's text, one each, and prints the sizes, the answer's status and the time to the first word.
 *
 *   pnpm exec vitest run --config vitest.live.config.ts tests/live/marks-request-size.live.ts
 */
import { describe, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { buildLaavaMessages } from '../../src/lib/laava-persona';
import { fromRaw } from '../../src/lib/screen-marks/look';

const env = Object.fromEntries(readFileSync(new URL('../../.env.server.local', import.meta.url), 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
const ROUTE = `${env.SUPABASE_URL}/functions/v1/model`;

describe('request size', () => {
  it('with and without the screen text', async () => {
    const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const anon = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1 });
    const { data: link } = await admin.auth.admin.generateLink({ type: 'magiclink', email: list!.users[0].email! });
    const { data: session } = await anon.auth.verifyOtp({ type: 'magiclink', token_hash: link.properties!.hashed_token });
    const token = session.session!.access_token;
    const words = JSON.parse(readFileSync('measurements/ocr/novel@2.json', 'utf8')).read;
    const image = `data:image/png;base64,${readFileSync('measurements/ocr/novel.png').toString('base64')}`;
    const look = fromRaw({ image, words, origin: [0, 0], size: [1920, 1080] }, 1, { w: 1920, h: 1080 });
    for (const withText of [true, false]) {
      const messages = buildLaavaMessages([{ role: 'user', content: 'Mark the hard words on this page' }], { screenSnapshot: image, marksListing: withText ? look.listing : undefined });
      const system = String(messages[0].content);
      const t0 = performance.now();
      const res = await fetch(`${ROUTE}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'x-laava-kind': 'follow' },
        body: JSON.stringify({ model: 'qwen3.8-27b', messages, stream: true, max_tokens: 1000 }),
      });
      const first = Math.round(performance.now() - t0);
      const body = await res.text();
      console.log(`${withText ? 'with' : 'without'} the screen's text: system prompt ${system.length} chars (~${Math.round(system.length / 4)} tokens); status ${res.status} after ${first} ms${res.ok ? '' : `: ${body.slice(0, 200)}`}`);
    }
  });
});
