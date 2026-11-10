import crypto from 'crypto';

const API_KEY = 'freellmapi-916bbb002996579858d36073864328aaeed3a9d1ed4dbbca';
const BASE_URL = 'http://127.0.0.1:31415/v1';

async function testModel(model, stream = false) {
  const t0 = performance.now();
  try {
    const res = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Say hello in 3 words.' }],
        stream,
        max_tokens: 20
      }),
      signal: AbortSignal.timeout(10000)
    });
    const dur = Math.round(performance.now() - t0);
    if (!res.ok) {
      console.log(`[${model}] stream=${stream} FAIL status=${res.status} (${dur}ms)`);
      return;
    }
    if (stream) {
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let first = 0;
      let text = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!first) first = Math.round(performance.now() - t0);
        text += dec.decode(value);
      }
      console.log(`[${model}] stream=true OK TTFT=${first}ms Total=${Math.round(performance.now() - t0)}ms`);
    } else {
      const data = await res.json();
      console.log(`[${model}] stream=false OK Total=${dur}ms content="${data.choices?.[0]?.message?.content?.trim()}"`);
    }
  } catch (e) {
    console.log(`[${model}] stream=${stream} ERROR: ${e.message} (${Math.round(performance.now() - t0)}ms)`);
  }
}

async function main() {
  const models = ['auto', 'llama-3.3-70b', 'qwen3.8-27b', 'gemini-flash', 'claude-haiku-4-5'];
  for (const m of models) {
    await testModel(m, false);
    await testModel(m, true);
  }
}

main();
