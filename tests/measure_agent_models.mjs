/**
 * Measures what the proxy's models can do for agent work: native tool calling
 * (does a `tools` request come back as `tool_calls` with valid JSON arguments,
 * and does the model chain a second call from a tool result), restraint (no
 * tool call for a plain question), and a JSON-only plan without `tools`.
 *
 * One request at a time, on purpose: parallel bursts trip the free-tier limits.
 *
 *   node tests/measure_agent_models.mjs [model ...]
 */

const API_KEY = 'freellmapi-916bbb002996579858d36073864328aaeed3a9d1ed4dbbca';
const BASE_URL = 'http://127.0.0.1:31415/v1';
const TIMEOUT_MS = 30000;

const DEFAULT_MODELS = [
  'qwen3.8-27b',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3-flash-preview',
  'gpt-oss-120b',
  'llama-3.3-70b',
  'glm-5.3-flash',
  'deepseek-v4-flash',
  'mistral-small-4',
  'auto',
];

/** Models that spend the output budget on hidden reasoning unless told not to (see model-routes.ts). */
const REASONING_OFF = /^gemini-3(\.[56])?-flash|^gemini-3-flash-preview/;

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'youtube_latest_video',
      description: "Finds a YouTube channel by name and returns its newest video's title and watch URL.",
      parameters: { type: 'object', properties: { channel: { type: 'string', description: 'Channel name or handle' } }, required: ['channel'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'open_in_browser',
      description: "Opens a URL in the user's Chrome browser.",
      parameters: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'gmail_send',
      description: "Sends an email from the user's Gmail account.",
      parameters: {
        type: 'object',
        properties: { to: { type: 'string' }, subject: { type: 'string' }, body: { type: 'string' } },
        required: ['to', 'subject', 'body'],
      },
    },
  },
];

const SYSTEM = 'You are an agent that acts for the user by calling tools. Call a tool when the task needs one; answer in plain text only when no tool is needed or the task is finished.';

const JSON_SYSTEM = `You plan one step at a time for an agent. Tools:
- youtube_latest_video {"channel": string}: newest video of a YouTube channel (title and watch URL).
- open_in_browser {"url": string}: opens a URL in Chrome.
- gmail_send {"to": string, "subject": string, "body": string}: sends an email.
Reply with ONE JSON object and nothing else: {"tool": "<name>", "args": {...}} to act, or {"final": "<short message>"} when no tool is needed.`;

async function complete(model, body) {
  const t0 = performance.now();
  try {
    const res = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 600,
        stream: false,
        ...(REASONING_OFF.test(model) ? { reasoning_effort: 'none' } : {}),
        ...body,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const ms = Math.round(performance.now() - t0);
    const text = await res.text();
    if (!res.ok) return { ok: false, ms, error: `HTTP ${res.status}: ${text.slice(0, 160)}` };
    const json = JSON.parse(text);
    const choice = json.choices?.[0];
    return { ok: true, ms, message: choice?.message ?? {}, finish: choice?.finish_reason, served: json.model };
  } catch (err) {
    return { ok: false, ms: Math.round(performance.now() - t0), error: String(err.message ?? err).slice(0, 160) };
  }
}

function parseArgs(call) {
  try {
    return JSON.parse(call.function.arguments);
  } catch {
    return null;
  }
}

function describeCall(message) {
  const call = message.tool_calls?.[0];
  if (!call) return { name: null, args: null };
  return { name: call.function?.name ?? null, args: parseArgs(call), id: call.id };
}

async function measure(model) {
  const row = { model };

  // A1: the YouTube errand must start with youtube_latest_video(channel ~ wemmbu).
  const userA = { role: 'user', content: 'open chrome, open youtube and play the latest video by wemmbu' };
  const a1 = await complete(model, { messages: [{ role: 'system', content: SYSTEM }, userA], tools: TOOLS, tool_choice: 'auto' });
  if (!a1.ok) {
    row.a1 = `FAIL ${a1.error}`;
  } else {
    const c = describeCall(a1.message);
    const right = c.name === 'youtube_latest_video' && typeof c.args?.channel === 'string' && /wemmbu/i.test(c.args.channel);
    row.a1 = `${right ? 'ok' : 'WRONG'} ${a1.ms}ms ${c.name ?? `text:${JSON.stringify((a1.message.content ?? '').slice(0, 70))}`} ${JSON.stringify(c.args)}`;
    row.served = a1.served;

    // A2: given the tool result, the next call must open that exact URL.
    if (right) {
      const url = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
      const a2 = await complete(model, {
        messages: [
          { role: 'system', content: SYSTEM },
          userA,
          { role: 'assistant', content: a1.message.content ?? null, tool_calls: a1.message.tool_calls },
          { role: 'tool', tool_call_id: c.id, content: JSON.stringify({ title: 'I Survived 100 Days', url }) },
        ],
        tools: TOOLS,
        tool_choice: 'auto',
      });
      if (!a2.ok) row.a2 = `FAIL ${a2.error}`;
      else {
        const c2 = describeCall(a2.message);
        row.a2 = `${c2.name === 'open_in_browser' && c2.args?.url === url ? 'ok' : 'WRONG'} ${a2.ms}ms ${c2.name ?? `text:${JSON.stringify((a2.message.content ?? '').slice(0, 70))}`} ${JSON.stringify(c2.args)}`;
      }
    }
  }

  // B: an email errand must fill all three fields.
  const b = await complete(model, {
    messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: "write an email to priya@example.com about moving Friday's meeting to 3pm, in the background and tell me when it's done" }],
    tools: TOOLS,
    tool_choice: 'auto',
  });
  if (!b.ok) row.b = `FAIL ${b.error}`;
  else {
    const c = describeCall(b.message);
    const right = c.name === 'gmail_send' && c.args?.to === 'priya@example.com' && !!c.args?.subject && !!c.args?.body;
    row.b = `${right ? 'ok' : 'WRONG'} ${b.ms}ms ${c.name ?? `text:${JSON.stringify((b.message.content ?? '').slice(0, 70))}`} subject=${JSON.stringify(c.args?.subject)} body=${(c.args?.body ?? '').length}ch`;
  }

  // C: a plain question must not call a tool.
  const cRes = await complete(model, {
    messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: 'what is the capital of France?' }],
    tools: TOOLS,
    tool_choice: 'auto',
  });
  if (!cRes.ok) row.c = `FAIL ${cRes.error}`;
  else row.c = `${cRes.message.tool_calls?.length ? 'WRONG called ' + cRes.message.tool_calls[0].function?.name : 'ok'} ${cRes.ms}ms`;

  // D: the same errand as a JSON-only plan, without the tools parameter.
  const d = await complete(model, { messages: [{ role: 'system', content: JSON_SYSTEM }, userA] });
  if (!d.ok) row.d = `FAIL ${d.error}`;
  else {
    const raw = (d.message.content ?? '').trim();
    let parsed = null;
    try {
      parsed = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, ''));
    } catch {
      /* not JSON */
    }
    const right = parsed?.tool === 'youtube_latest_video' && /wemmbu/i.test(parsed?.args?.channel ?? '');
    row.d = `${right ? 'ok' : 'WRONG'} ${d.ms}ms ${raw.startsWith('{') ? 'bare' : 'wrapped'} ${raw.slice(0, 90).replace(/\s+/g, ' ')}`;
  }
  return row;
}

const models = process.argv.slice(2).length ? process.argv.slice(2) : DEFAULT_MODELS;
for (const model of models) {
  const row = await measure(model);
  console.log(`\n== ${model}${row.served && row.served !== model ? ` (served by ${row.served})` : ''}`);
  for (const key of ['a1', 'a2', 'b', 'c', 'd']) if (row[key]) console.log(`  ${key}: ${row[key]}`);
}
