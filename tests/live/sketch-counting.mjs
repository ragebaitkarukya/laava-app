/**
 * The deployed route counts a SlipPad sketch as one agent task and gives its message back (owner, 2026-11-14), and
 * a sketch model that answers NONE costs nothing. Real requests, signed in as the project's first user (a one-time
 * link made with the service-role key in .env.server.local); that user's usage is put back as it was afterwards.
 * Prints no key and no token.
 *
 *   node tests/live/sketch-counting.mjs
 */
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const env = Object.fromEntries(readFileSync(new URL('../../.env.server.local', import.meta.url), 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
const ROUTE = `${env.SUPABASE_URL}/functions/v1/model`;
const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const anon = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, { auth: { persistSession: false } });

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  (${detail})` : ''}`);
};

const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1 });
const user = list.users[0];
const { data: link } = await admin.auth.admin.generateLink({ type: 'magiclink', email: user.email });
const { data: session } = await anon.auth.verifyOtp({ type: 'magiclink', token_hash: link.properties.hashed_token });
const token = session.session.access_token;
const { data: before } = await admin.from('usage').select('*').eq('user_id', user.id).maybeSingle();
const usage = async () => (await admin.from('usage').select('messages, tasks').eq('user_id', user.id).single()).data;

/** A streamed request of the given kind for the given turn, the model told to answer exactly `answer`. */
async function ask(kind, turn, answer) {
  const res = await fetch(`${ROUTE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'x-laava-kind': kind, 'x-laava-turn': turn },
    body: JSON.stringify({ model: 'gemini-3.1-flash-lite', stream: true, max_tokens: 60, temperature: 0, messages: [{ role: 'system', content: `Reply with exactly this and nothing else: ${answer}` }, { role: 'user', content: 'Go.' }] }),
  });
  const body = await res.text();
  const text = body.split('\n').filter((l) => l.startsWith('data:') && !l.includes('[DONE]')).map((l) => { try { return JSON.parse(l.slice(5)).choices?.[0]?.delta?.content ?? ''; } catch { return ''; } }).join('');
  return { status: res.status, text, router: res.headers.get('x-laava-router') };
}

try {
  const start = await usage();
  const t1 = randomUUID();
  const m1 = await ask('message', t1, 'Here is a heart.');
  check('a chat reply is one message', m1.status === 200 && (await usage()).messages === start.messages + 1, `${m1.status}, router ${m1.router}`);

  const s1 = await ask('sketch', t1, '{"t":"title","text":"The heart"}');
  const afterSketch = await usage();
  check('its sketch that draws is one task, and the message is given back', s1.status === 200 && afterSketch.tasks === start.tasks + 1 && afterSketch.messages === start.messages, `messages ${start.messages}->${afterSketch.messages}, tasks ${start.tasks}->${afterSketch.tasks}`);
  check('the sketch reaches the app whole', s1.text.includes('"title"'), s1.text.slice(0, 60));

  const again = await ask('sketch', t1, '{"t":"title","text":"The heart"}');
  check('the same sketch tried again is not counted twice', again.status === 200 && (await usage()).tasks === start.tasks + 1);

  const t2 = randomUUID();
  await ask('message', t2, 'Hello there.');
  const none = await ask('sketch', t2, 'NONE');
  const afterNone = await usage();
  check('a sketch model that answers NONE costs nothing; its message stays a message', none.status === 200 && none.text.trim().startsWith('NONE') && afterNone.tasks === start.tasks + 1 && afterNone.messages === start.messages + 1, `"${none.text.trim()}", messages ${afterNone.messages}, tasks ${afterNone.tasks}`);

  // With every task used, a sketch that would draw is refused, and says why.
  await admin.from('usage').update({ tasks: 17 }).eq('user_id', user.id);
  const over = await fetch(`${ROUTE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'x-laava-kind': 'sketch', 'x-laava-turn': randomUUID() },
    body: JSON.stringify({ model: 'gemini-3.1-flash-lite', stream: true, max_tokens: 60, temperature: 0, messages: [{ role: 'system', content: 'Reply with exactly this and nothing else: {"t":"title","text":"x"}' }, { role: 'user', content: 'Go.' }] }),
  });
  check('with all 17 tasks used, a sketch is refused as "sketches used up"', over.status === 402 && (await over.json()).error?.code === 'sketches_used_up', String(over.status));
} finally {
  if (before) await admin.from('usage').update({ messages: before.messages, tasks: before.tasks, follow_left: before.follow_left, message_turn: before.message_turn ?? null, sketch_turn: before.sketch_turn ?? null }).eq('user_id', user.id);
  else await admin.from('usage').delete().eq('user_id', user.id);
}
console.log(failed ? `\n${failed} FAILED` : '\nAll good.');
process.exit(failed ? 1 : 0);
