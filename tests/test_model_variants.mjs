const API_KEY = 'freellmapi-916bbb002996579858d36073864328aaeed3a9d1ed4dbbca';
const BASE_URL = 'http://127.0.0.1:31415/v1';

async function test(model) {
  const t0 = performance.now();
  try {
    const res = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Say hello in 3 words.' }], max_tokens: 20 }),
      signal: AbortSignal.timeout(6000)
    });
    console.log(model, res.status, (performance.now() - t0).toFixed(0) + 'ms');
  } catch(e) {
    console.log(model, 'FAILED:', e.message);
  }
}

async function run() {
  await test('gemini-3.8-flash');
  await test('gemini-2.5-flash');
  await test('gemini-flash-lite');
  await test('gpt-oss-120b');
  await test('qwen3.5-397b');
}
run();
