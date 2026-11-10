const API_KEY = 'freellmapi-916bbb002996579858d36073864328aaeed3a9d1ed4dbbca';
const BASE_URL = 'http://127.0.0.1:31415/v1';

const SYSTEM_PROMPT = `You are Laava SlipPad's lesson drawer. Output ONLY newline-delimited JSON events conforming to protocol v1.
Every line MUST be a single valid JSON object starting with {"v":1,"scene":"s1","seq":<int>,"t":"<type>", ...}.
NO markdown fences (no \`\`\`json). NO conversational prose.
Protocol events across 6 beats:
- {"v":1,"scene":"s1","seq":0,"t":"scene.begin","title":"...","canvas":{"w":640,"h":400},"mode":"card"}
- {"v":1,"scene":"s1","seq":1,"t":"group.begin","group":"g1","beat":1}
- {"v":1,"scene":"s1","seq":2,"t":"object.add","group":"g1","obj":{"type":"polygon"|"rect"|"line"|"ellipse"|"text"|"badge","id":"...","role":"primary"|"emphasis"|"context"|"output",...}}
- {"v":1,"scene":"s1","seq":3,"t":"narration.add","beat":1,"text":"..."}
- {"v":1,"scene":"s1","seq":4,"t":"group.commit","group":"g1","ids":[...]}
- ... beats 2 to 6 ...
- {"v":1,"scene":"s1","seq":N,"t":"scene.end"}
Keep coordinates strictly inside canvas bounds: x in [20, 620], y in [20, 380].`;

async function test(model) {
  const t0 = performance.now();
  console.log(`Testing ${model} (stream: false)...`);
  try {
    const res = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: 'Generate a 6-beat lesson explaining the Pythagorean theorem: a right triangle with legs a=3, b=4, hypotenuse c=5, and squares on each side.' }
        ],
        stream: false,
        temperature: 0.1,
        max_tokens: 1500
      }),
      signal: AbortSignal.timeout(10000)
    });
    const elapsed = Math.round(performance.now() - t0);
    console.log(`Status: ${res.status} (${elapsed}ms)`);
    if (!res.ok) {
      console.log('Error:', await res.text());
      return;
    }
    const data = await res.json();
    const content = data.choices?.[0]?.message?.content || '';
    const lines = content.trim().split('\n').map(l => l.trim()).filter(Boolean);
    console.log(`Received ${lines.length} lines in ${elapsed}ms! First 3 lines:`);
    for (let i = 0; i < Math.min(3, lines.length); i++) console.log(lines[i]);
  } catch(e) {
    console.log('Error:', e.message);
  }
}

async function run() {
  await test('claude-haiku-4-5');
  await test('claude-sonnet-4-5');
  await test('auto');
}
run();
