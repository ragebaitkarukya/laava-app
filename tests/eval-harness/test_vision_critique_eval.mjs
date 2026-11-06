import fs from 'fs';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/GC/Desktop/idea building/node_modules/.pnpm/@playwright+test@1.64.1/node_modules/@playwright/test/index.js');

async function testVisionCritique() {
  console.log('[Layer B Vision Test] Testing local FreeLLMAPI vision critique route...');

  // 1. Create a 2x test SVG with deliberate visual flaws:
  // - Overlapping text labels ("Dendrite" overlapping "Soma", "Axon" overlapping "Myelin")
  // - Clipped text running off the right edge ("Action Potential Spike Curve...")
  // - Missing key components (missing voltage scale, missing nodes of Ranvier)
  const flawedSvg = `
<svg viewBox='0 0 640 400' xmlns='http://www.w3.org/2000/svg' font-family='Segoe Print, Comic Sans MS, cursive, sans-serif' width='1280' height='800' style='background: #FAF7F0;'>
  <!-- Soma and overlapping label -->
  <polygon points='140,160 200,120 220,180 160,210' fill='#FDE7DC' stroke='#1F2937' stroke-width='2.5'/>
  <text x='160' y='165' font-size='16' fill='#1F2937'>Soma</text>
  <text x='170' y='168' font-size='15' fill='#C45E3B'>Dendrite</text> <!-- DIRECT COLLISION WITH SOMA -->

  <!-- Axon rect with text collision -->
  <rect x='220' y='155' width='180' height='30' fill='#DBEAFE' stroke='#1E3A8A' stroke-width='2'/>
  <text x='250' y='175' font-size='15' fill='#1F2937'>Axon Core</text>
  <text x='260' y='176' font-size='14' fill='#059669'>Myelin Sheath</text> <!-- DIRECT COLLISION -->

  <!-- Clipped text going off right edge (viewBox ends at 640) -->
  <text x='580' y='120' font-size='16' fill='#1F2937'>Action Potential Spike Curve Depolarization</text>

  <!-- Crude wave with no voltage scale, no time axis, no units -->
  <polyline points='420,280 470,280 500,210 530,300 580,280' fill='none' stroke='#C45E3B' stroke-width='3'/>
  <text x='490' y='200' font-size='13' fill='#C45E3B'>Peak</text>
</svg>
`.trim();

  // 2. Render SVG to 2x raster PNG using Playwright
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.setContent(`<!DOCTYPE html><html><body style="margin:0;padding:0;background:#FAF7F0;">${flawedSvg}</body></html>`);
  const pngBuffer = await page.screenshot({ type: 'png' });
  await browser.close();

  const rasterPath = './tests/eval-harness/critique_test_canvas.png';
  fs.writeFileSync(rasterPath, pngBuffer);
  console.log(`Saved 2x raster canvas to ${rasterPath} (${pngBuffer.length} bytes)`);

  const base64Data = 'data:image/png;base64,' + pngBuffer.toString('base64');

  // 3. Prompt FreeLLMAPI vision model with Layer B critique contract
  const critiquePrompt = `
You are the Laava Visual Critique Engine (Layer B Validator).
Analyze this 2x notebook illustration raster for technical and layout defects.

Inspect carefully for:
1. "overlaps": Text labels colliding with each other or with dark lines.
2. "clippedText": Text that runs off the canvas borders or is truncated.
3. "missingComponents": Standard domain elements missing for a "Neuron Firing & Action Potential" illustration (e.g. voltage scale, resting potential, time axis, dendrite arbor, nodes of Ranvier).

Return ONLY raw JSON (no markdown fences, no explanation):
{
  "overlaps": [
    { "labelA": string, "labelB": string, "description": string }
  ],
  "clippedText": [
    { "text": string, "edge": "right" | "left" | "top" | "bottom" }
  ],
  "missingComponents": [
    string
  ],
  "overallQualityScore": number // 0 to 100
}
`.trim();

  const startTime = Date.now();
  const res = await fetch('http://127.0.0.1:31415/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer freellmapi-916bbb002996579858d36073864328aaeed3a9d1ed4dbbca',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'auto',
      messages: [
        { role: 'system', content: critiquePrompt },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Critique this rendered illustration raster for visual flaws and completeness:' },
            { type: 'image_url', image_url: { url: base64Data } }
          ]
        }
      ],
      response_format: { type: 'json_object' },
      max_tokens: 1500,
      temperature: 0.1
    })
  });

  const durationMs = Date.now() - startTime;
  console.log(`Vision critique response received in ${durationMs}ms`);

  if (!res.ok) {
    throw new Error(`Vision API error HTTP ${res.status}: ${await res.text()}`);
  }

  const json = await res.json();
  const rawContent = json.choices?.[0]?.message?.content?.trim() || '';
  const cleanJson = rawContent.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim();

  fs.writeFileSync('./tests/eval-harness/critique_test_output.json', cleanJson, 'utf8');

  console.log('--- Vision Critique Raw Output ---');
  console.log(cleanJson);

  let parsed;
  try {
    parsed = JSON.parse(cleanJson);
  } catch (e) {
    console.error('Failed to parse JSON critique:', e);
    return { success: false, reason: 'Invalid JSON output', rawContent };
  }

  const detectedOverlaps = Array.isArray(parsed.overlaps) ? parsed.overlaps.length : 0;
  const detectedClipped = Array.isArray(parsed.clippedText) ? parsed.clippedText.length : 0;
  const detectedMissing = Array.isArray(parsed.missingComponents) ? parsed.missingComponents.length : 0;

  console.log(`\nEvaluation Summary:`);
  console.log(`- Overlaps detected: ${detectedOverlaps} (Expected: 2)`);
  console.log(`- Clipped text detected: ${detectedClipped} (Expected: 1)`);
  console.log(`- Missing components detected: ${detectedMissing} (Expected >= 3)`);
  console.log(`- Overall Quality Score: ${parsed.overallQualityScore}/100`);

  return {
    success: true,
    durationMs,
    detectedOverlaps,
    detectedClipped,
    detectedMissing,
    parsed
  };
}

testVisionCritique().catch(console.error);
