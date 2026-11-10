import fs from 'fs';
import path from 'path';

const API_KEY = 'freellmapi-916bbb002996579858d36073864328aaeed3a9d1ed4dbbca';
const BASE_URL = 'http://127.0.0.1:31415/v1';

async function testVision(model, imagePath) {
  const t0 = performance.now();
  console.log(`\nTesting ${model} on ${path.basename(imagePath)}...`);
  try {
    const imgBuf = fs.readFileSync(imagePath);
    const b64 = imgBuf.toString('base64');
    const dataUri = `data:image/jpeg;base64,${b64}`;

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
            role: 'user',
            content: [
              {
                type: 'text',
                text: 'Extract screen context: What application is shown, what is the main window title, what is the user working on, and what teaching note format would explain it? Respond in JSON: {"activeApp": string, "windowTitle": string, "primaryConcept": string, "suggestedNoteFormat": string}'
              },
              {
                type: 'image_url',
                image_url: { url: dataUri }
              }
            ]
          }
        ],
        response_format: { type: 'json_object' },
        max_tokens: 300,
        temperature: 0.1
      }),
      signal: AbortSignal.timeout(20000)
    });

    const elapsed = Math.round(performance.now() - t0);
    console.log(`Status: ${res.status} (${elapsed}ms)`);
    if (!res.ok) {
      console.log(`Error: ${await res.text()}`);
      return { ok: false, status: res.status, elapsed };
    }
    const data = await res.json();
    const content = data.choices?.[0]?.message?.content || '';
    console.log(`Result: ${content}`);
    return { ok: true, elapsed, content };
  } catch (e) {
    const elapsed = Math.round(performance.now() - t0);
    console.log(`Exception: ${e.message} (${elapsed}ms)`);
    return { ok: false, error: e.message, elapsed };
  }
}

async function run() {
  const testImg = 'C:/Users/GC/Desktop/11.jpeg';
  await testVision('qwen2.5-vl-72b', testImg);
  await testVision('llama-3.2-90b-vision', testImg);
  await testVision('auto', testImg);
}

run();
