/**
 * The deployed model route for live tests: signed in as the project's first user (a one-time link made with the
 * service-role key in .env.server.local), with that user's usage written back as it was when the test is over, so
 * trials never spend the owner's month.
 */

import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { readSseDeltas } from '../../src/lib/freellmapi';

const env = Object.fromEntries(
  // LAAVA_ENV_FILE: where the file is when running from a git worktree, which has no copy of it.
  readFileSync(process.env.LAAVA_ENV_FILE ?? new URL('../../.env.server.local', import.meta.url), 'utf8')
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()])
);
export const ROUTE = `${env.SUPABASE_URL}/functions/v1/model`;

export interface RouteRequest {
  model?: string;
  messages: { role: string; content: unknown }[];
  temperature?: number;
  maxTokens?: number;
  reasoningEffort?: 'none' | 'low';
  signal?: AbortSignal;
  onDelta: (delta: string) => void;
}

/** Signs in; `complete` streams one request through the route; `restore` puts the user's usage back. */
export async function signIn() {
  const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const anon = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1 });
  const user = list?.users?.[0];
  if (!user?.email) throw new Error('nobody has signed in to this project yet');
  const { data: link } = await admin.auth.admin.generateLink({ type: 'magiclink', email: user.email });
  const { data: session } = await anon.auth.verifyOtp({ type: 'magiclink', token_hash: link.properties!.hashed_token });
  const token = session.session!.access_token;
  const { data: before } = await admin.from('usage').select('messages, tasks, voice, follow_left, counted_turn, voice_turn').eq('user_id', user.id).maybeSingle();
  // Trials are follow-up requests: give them room, and give back whatever they used.
  await admin.from('usage').update({ follow_left: 999 }).eq('user_id', user.id);

  const complete = async (request: RouteRequest): Promise<string> => {
    const res = await fetch(`${ROUTE}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'x-laava-kind': 'follow' },
      body: JSON.stringify({
        model: request.model ?? 'auto',
        messages: request.messages,
        stream: true,
        temperature: request.temperature,
        ...(request.maxTokens ? { max_tokens: request.maxTokens } : {}),
        ...(request.reasoningEffort ? { reasoning_effort: request.reasoningEffort } : {}),
      }),
      signal: request.signal,
    });
    if (!res.ok || !res.body) throw new Error(`route ${res.status}: ${await res.text().catch(() => '')}`);
    let text = '';
    for await (const delta of readSseDeltas(res.body)) {
      text += delta;
      request.onDelta(delta);
    }
    return text;
  };
  const restore = async () => {
    if (before) await admin.from('usage').update(before).eq('user_id', user.id);
  };
  /** The user's count right now (Asks are `tasks`, Talk-backs `voice`), to see what a trial spent. */
  const usage = async () => (await admin.from('usage').select('tasks, voice, follow_left').eq('user_id', user.id).maybeSingle()).data as { tasks: number; voice: number; follow_left: number } | null;
  return { complete, restore, token, usage };
}
