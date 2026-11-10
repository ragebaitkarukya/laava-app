import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const API_KEY = 'freellmapi-916bbb002996579858d36073864328aaeed3a9d1ed4dbbca';
const BASE_URL = 'http://127.0.0.1:31415/v1';
const ARTIFACTS_DIR = 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8';

function sha256(str) {
  return crypto.createHash('sha256').update(str).digest('hex').slice(0, 12);
}

const TEST_IMAGES = [
  { name: '11.jpeg', label: 'Architecture & Chat Stream', path: 'C:/Users/GC/Desktop/11.jpeg' },
  { name: '22.jpeg', label: 'Code & Diff Context', path: 'C:/Users/GC/Desktop/22.jpeg' },
  { name: 'current_website_hero.png', label: 'Web Browser / Hero Page', path: 'C:/Users/GC/Desktop/current_website_hero.png' }
];

const VISION_MODELS = [
  'qwen2.5-vl-72b',
  'llama-3.2-90b-vision',
  'auto'
];

async function evaluateVisionOnImage(model, imgObj) {
  const t0 = performance.now();
  const imgBuf = fs.readFileSync(imgObj.path);
  const ext = path.extname(imgObj.path).toLowerCase() === '.png' ? 'png' : 'jpeg';
  const dataUri = `data:image/${ext};base64,${imgBuf.toString('base64')}`;

  const systemPrompt = `You are a screen context extractor for an educational overlay companion. Return JSON ONLY with schema:
{"activeApp": string, "windowTitle": string, "primaryConcept": string, "audienceLevel": string, "suggestedNoteFormat": string, "keyVisibleTerms": string[]}`;
  const userPrompt = `Analyze the attached screenshot and extract context for a teaching canvas overlay.`;
  const promptHash = sha256(systemPrompt + userPrompt + imgObj.name);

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
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: [
              { type: 'text', text: userPrompt },
              { type: 'image_url', image_url: { url: dataUri } }
            ]
          }
        ],
        response_format: { type: 'json_object' },
        max_tokens: 400,
        temperature: 0.1
      }),
      signal: AbortSignal.timeout(18000)
    });

    const elapsedMs = Math.round(performance.now() - t0);
    if (!res.ok) {
      return {
        model,
        image: imgObj.name,
        ok: false,
        status: res.status,
        error: `HTTP ${res.status}: ${await res.text()}`,
        elapsedMs,
        promptHash
      };
    }

    const data = await res.json();
    const content = data.choices?.[0]?.message?.content || '';
    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      parsed = JSON.parse(content.replace(/```json\n?|\n?```/g, '').trim());
    }

    return {
      model,
      image: imgObj.name,
      label: imgObj.label,
      ok: true,
      elapsedMs,
      parsed,
      promptHash
    };
  } catch (err) {
    const elapsedMs = Math.round(performance.now() - t0);
    return {
      model,
      image: imgObj.name,
      label: imgObj.label,
      ok: false,
      error: err.name === 'TimeoutError' ? 'TIMEOUT (>18000ms)' : err.message,
      elapsedMs,
      promptHash
    };
  }
}

async function main() {
  console.log('=== PHASE 2 PRE-STEP B: CONTEXTBRIEF VISION BENCHMARK ===\n');
  const results = [];

  for (const img of TEST_IMAGES) {
    console.log(`\n--- Testing Image: ${img.name} (${img.label}) ---`);
    for (const m of VISION_MODELS) {
      process.stdout.write(`  Model [${m}]... `);
      const res = await evaluateVisionOnImage(m, img);
      results.push(res);
      if (res.ok) {
        console.log(`OK (${res.elapsedMs}ms) | App: "${res.parsed.activeApp}" | Concept: "${res.parsed.primaryConcept?.slice(0, 45)}..."`);
      } else {
        console.log(`FAIL (${res.elapsedMs}ms) | ${res.error}`);
      }
    }
  }

  const outPath = path.join(ARTIFACTS_DIR, 'phase2_prestep_b_vision_results.json');
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2));
  console.log(`\nWrote complete results to: ${outPath}`);
}

main();
