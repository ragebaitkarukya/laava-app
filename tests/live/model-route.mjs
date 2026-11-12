/**
 * The deployed model route, for real: who may use it, that it answers through each provider, and that
 * it counts. It signs in as the project's first user without a password (a one-time link made with the
 * service-role key in .env.server.local), and puts that user's usage back as it found it afterwards.
 * Spends a little model quota. Prints no key and no token.
 *
 *   node tests/live/model-route.mjs
 */
import { readFileSync } from 'node:fs';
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
const user = list?.users?.[0];
if (!user) throw new Error('nobody has signed in to this project yet');
const { data: link } = await admin.auth.admin.generateLink({ type: 'magiclink', email: user.email });
const { data: session } = await anon.auth.verifyOtp({ type: 'magiclink', token_hash: link.properties.hashed_token });
const token = session.session.access_token;
const { data: before } = await admin.from('usage').select('*').eq('user_id', user.id).maybeSingle();

const ask = (model, kind, extra = {}) =>
  fetch(`${ROUTE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'x-laava-kind': kind },
    body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Reply with the single word: ready' }], max_tokens: 400, ...extra }),
  });
const left = (res) => `${res.headers.get('x-laava-messages-left')} messages, ${res.headers.get('x-laava-tasks-left')} tasks left`;

try {
  const stranger = await fetch(`${ROUTE}/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  check('a request with no sign-in is refused', stranger.status === 401, String(stranger.status));

  const usage = await fetch(`${ROUTE}/usage`, { headers: { Authorization: `Bearer ${token}` } });
  check('the signed-in user can read what is left', usage.ok && usage.headers.get('x-laava-messages-left') !== null, left(usage));
  const messagesLeft = Number(usage.headers.get('x-laava-messages-left'));

  // One model per provider must answer. Google's two newest flash models are reported but not required: on the free
  // tier they sometimes hang for tens of seconds (measured directly, 2026-11-13), which the route answers by giving
  // up on the key after 9 s, and the app by going to its next model.
  for (const [model, required] of [['qwen3.8-27b', true], ['gpt-oss-120b', true], ['gemini-3-flash-preview', true], ['gemini-3.1-flash-lite', true], ['auto', true], ['gemini-3.5-flash', false], ['gemini-3.6-flash', false]]) {
    const t0 = performance.now();
    const res = await ask(model, 'follow', model.startsWith('gemini') ? { reasoning_effort: 'none' } : {});
    const text = res.ok ? (await res.json()).choices?.[0]?.message?.content ?? '' : (await res.text()).slice(0, 120);
    const answered = res.ok && /ready/i.test(text);
    const detail = `${res.status}, ${Math.round(performance.now() - t0)} ms, "${String(text).trim().slice(0, 30)}"`;
    if (required) check(`${model} answers`, answered, detail);
    else console.log(`${answered ? 'ok  ' : 'slow'} ${model} (not required)  (${detail})`);
  }

  const streamed = await ask('qwen3.8-27b', 'message', { stream: true });
  const body = await streamed.text();
  check('a chat message streams', streamed.ok && body.includes('data:') && body.includes('[DONE]'), streamed.headers.get('content-type') ?? '');
  check('and it is counted as one message', Number(streamed.headers.get('x-laava-messages-left')) === messagesLeft - 1, left(streamed));

  const tools = [{ type: 'function', function: { name: 'open_app', description: 'Open an app by name', parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } } }];
  const step = await fetch(`${ROUTE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gpt-oss-120b', tools, messages: [{ role: 'system', content: 'Use the tool to do what is asked.' }, { role: 'user', content: 'open the calculator' }], max_tokens: 400 }),
  });
  const stepJson = await step.json();
  check('an agent that starts acting is counted as one task', step.ok && stepJson.choices?.[0]?.message?.tool_calls?.length > 0 && Number(step.headers.get('x-laava-tasks-left')) === Number(usage.headers.get('x-laava-tasks-left')) - 1, left(step));

  // The limit itself: with the count at 17, the next message is refused and nothing is sent to a model.
  await admin.from('usage').update({ messages: 17 }).eq('user_id', user.id);
  const over = await ask('qwen3.8-27b', 'message');
  check('the 18th message is refused', over.status === 402 && (await over.json()).error?.code === 'messages_used_up', String(over.status));
} finally {
  if (before) await admin.from('usage').update({ messages: before.messages, tasks: before.tasks, follow_left: before.follow_left }).eq('user_id', user.id);
  else await admin.from('usage').delete().eq('user_id', user.id);
}
console.log(failed ? `\n${failed} FAILED` : '\nAll good.');
process.exit(failed ? 1 : 0);
