const API_KEY = 'freellmapi-916bbb002996579858d36073864328aaeed3a9d1ed4dbbca';
const BASE_URL = 'http://127.0.0.1:31415/v1';

async function test(model) {
  const t0 = performance.now();
  try {
    const res = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Say hello.' }],
        stream: false,
        max_tokens: 50
      }),
      signal: AbortSignal.timeout(5000)
    });
    console.log(model, res.status, (performance.now() - t0).toFixed(0) + 'ms');
  } catch(e) {
    console.log(model, 'FAILED:', e.message);
  }
}

async function run() {
  await test('llama-3.3-70b');
  await test('claude-haiku-4-5');
  await test('claude-sonnet-4-5');
  await test('auto');
}
run();
