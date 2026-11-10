import crypto from 'crypto';

const API_KEY = 'freellmapi-916bbb002996579858d36073864328aaeed3a9d1ed4dbbca';
const BASE_URL = 'http://127.0.0.1:31415/v1';

async function test(model) {
  console.log(`\nTesting model: ${model}`);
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
        messages: [
          {
            role: 'system',
            content: `You are Laava SlipPad's streaming lesson drawer. Output ONLY newline-delimited JSON events conforming to protocol v1.
Every line MUST be a valid JSON object starting with {"v":1,"scene":"s1","seq":<int>,"t":"<type>", ...}.
NO markdown fences (no \`\`\`json). NO conversational prose.
Protocol events:
- scene.begin: {"v":1,"scene":"s1","seq":0,"t":"scene.begin","title":"...","canvas":{"w":640,"h":400},"mode":"card"}
- group.begin: {"v":1,"scene":"s1","seq":1,"t":"group.begin","group":"g1","beat":1}
- object.add: {"v":1,"scene":"s1","seq":2,"t":"object.add","group":"g1","obj":{...}}
  Allowed obj types: "polygon", "rect", "line", "ellipse", "text", "badge", "check", "rightAngle"
  Roles: "primary" | "secondary" | "accent" | "muted" | "emphasis" | "context" | "ghost" | "output"
- narration.add: {"v":1,"scene":"s1","seq":3,"t":"narration.add","beat":1,"text":"..."}
- group.commit: {"v":1,"scene":"s1","seq":4,"t":"group.commit","group":"g1","ids":[...]}
- scene.end: {"v":1,"scene":"s1","seq":5,"t":"scene.end"}
Follow strictly.`
          },
          {
            role: 'user',
            content: 'Generate a 6-beat lesson explaining the Pythagorean theorem: a right triangle with legs a=3, b=4, hypotenuse c=5, and squares on each side.'
          }
        ],
        stream: true,
        temperature: 0.1,
        max_tokens: 2000
      }),
      signal: AbortSignal.timeout(20000)
    });

    console.log(`Status: ${res.status}`);
    if (!res.ok) {
      console.log(`Error body: ${await res.text()}`);
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let firstTokenTime = 0;
    let rawChunks = [];

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!firstTokenTime) firstTokenTime = performance.now() - t0;
      rawChunks.push(decoder.decode(value, { stream: true }));
    }

    const totalTime = performance.now() - t0;
    console.log(`TTFT: ${firstTokenTime.toFixed(1)}ms | Total: ${totalTime.toFixed(1)}ms`);
    
    // Parse SSE stream
    const fullText = rawChunks.join('');
    const lines = fullText.split('\n');
    let emittedContent = '';
    for (const line of lines) {
      if (line.startsWith('data: ')) {
        const dataStr = line.slice(6).trim();
        if (dataStr === '[DONE]') continue;
        try {
          const parsed = JSON.parse(dataStr);
          const delta = parsed.choices?.[0]?.delta?.content || '';
          emittedContent += delta;
        } catch {}
      }
    }

    const eventLines = emittedContent.trim().split('\n').map(l => l.trim()).filter(Boolean);
    console.log(`Emitted lines count: ${eventLines.length}`);
    console.log('First 5 lines:');
    for (let i = 0; i < Math.min(5, eventLines.length); i++) {
      console.log(`[${i}] ${eventLines[i]}`);
    }
  } catch (err) {
    console.error(`Fetch error: ${err.message}`);
  }
}

async function main() {
  await test('gemini-flash');
}
main();
