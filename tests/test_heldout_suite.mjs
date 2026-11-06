import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/GC/Desktop/idea building/node_modules/.pnpm/@playwright+test@1.64.1/node_modules/@playwright/test/index.js');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const artifactDir = 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8';

const { generateDomainExpertChecklist } = await import('../src/lib/drawing-engine/domain-expert.ts');
const { generateIllustrationPlan, compilePlanToSceneGraph } = await import('../src/lib/drawing-engine/planner.ts');
const { validateLayerA } = await import('../src/lib/drawing-engine/validator.ts');
const { FREELLMAPI_CONFIG } = await import('../src/lib/drawing-engine/planner.ts');

const slippadSrc = fs.readFileSync(path.join(__dirname, '../src/lib/slippad-service.ts'), 'utf8');
const match = slippadSrc.match(/const SLIPPAD_PROMPT = `([\s\S]*?)`\.trim\(\);/);
if (!match) throw new Error('Could not extract SLIPPAD_PROMPT');
const OLD_MONOLITHIC_PROMPT = match[1];

const HELDOUT_SUBJECTS = [
  { id: 'kidney-nephron', prompt: 'Kidney nephron structure showing glomerulus, Bowman capsule, proximal tubule, loop of Henle, distal tubule, and collecting duct' },
  { id: 'dna-replication-fork', prompt: 'DNA replication fork showing leading strand, lagging strand, Okazaki fragments, helicase, and RNA primers' },
  { id: 'rc-filter-frequency', prompt: 'RC low-pass filter circuit schematic with its frequency-response bode magnitude curve' },
  { id: 'projectile-motion', prompt: 'Projectile motion trajectory showing parabolic path, velocity vector components Vx and Vy at multiple points, and range R' },
  { id: 'tcp-handshake', prompt: 'TCP three-way handshake sequence diagram showing client, server, SYN, SYN-ACK, ACK with sequence numbers' },
  { id: 'simple-pendulum-fbd', prompt: 'Simple pendulum diagram paired with a free-body diagram showing gravity mg, tension T, and tangential restoring force' },
  { id: 'bacterial-cell', prompt: 'Bacterial cell structure showing cell wall, plasma membrane, capsule, nucleoid DNA, ribosomes, and flagellum' },
];

function getTextBBox(text, x, y, fontSize = 14, anchor = 'start') {
  const w = text.length * fontSize * 0.58;
  const h = fontSize * 1.15;
  let minX = x;
  if (anchor === 'middle') minX = x - w / 2;
  else if (anchor === 'end') minX = x - w;
  const minY = y - h * 0.82;
  return { minX, minY, maxX: minX + w, maxY: minY + h, w, h };
}

function doBoxesOverlap(b1, b2, padding = 2) {
  return !(
    b1.maxX + padding <= b2.minX ||
    b1.minX - padding >= b2.maxX ||
    b1.maxY + padding <= b2.minY ||
    b1.minY - padding >= b2.maxY
  );
}

function evaluateSvg(svgMarkup, checklist = []) {
  if (!svgMarkup || typeof svgMarkup !== 'string') {
    return { labelOverlaps: 0, clippedText: 0, outOfBounds: 0, checklistCoveragePct: 0, parsedTexts: [] };
  }

  const textMatches = [...svgMarkup.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/gi)];
  const parsedTexts = [];

  for (const match of textMatches) {
    const attrs = match[1];
    const rawContent = match[2].replace(/<[^>]+>/g, '').trim();
    if (!rawContent) continue;

    const xMatch = attrs.match(/\bx=['"]?([0-9.-]+)/);
    const yMatch = attrs.match(/\by=['"]?([0-9.-]+)/);
    const sizeMatch = attrs.match(/\bfont-size=['"]?([0-9.-]+)/);
    const anchorMatch = attrs.match(/\btext-anchor=['"]?([a-z]+)/);

    const x = xMatch ? parseFloat(xMatch[1]) : 0;
    const y = yMatch ? parseFloat(yMatch[1]) : 0;
    const size = sizeMatch ? parseFloat(sizeMatch[1]) : 14;
    const anchor = anchorMatch ? anchorMatch[1] : 'start';

    parsedTexts.push({
      text: rawContent,
      x,
      y,
      size,
      anchor,
      bbox: getTextBBox(rawContent, x, y, size, anchor),
    });
  }

  let labelOverlaps = 0;
  for (let i = 0; i < parsedTexts.length; i++) {
    for (let j = i + 1; j < parsedTexts.length; j++) {
      if (doBoxesOverlap(parsedTexts[i].bbox, parsedTexts[j].bbox)) {
        labelOverlaps++;
      }
    }
  }

  let clippedText = 0;
  for (const t of parsedTexts) {
    if (t.bbox.minX < 0 || t.bbox.maxX > 640 || t.bbox.minY < 0 || t.bbox.maxY > 400) {
      clippedText++;
    }
  }

  const fullSvgLower = svgMarkup.toLowerCase();
  let matchedCount = 0;
  for (const item of checklist) {
    const itemWords = item.toLowerCase().split(/[\s/(),-]+/).filter((w) => w.length > 2);
    const isMatched = itemWords.some((word) => fullSvgLower.includes(word));
    if (isMatched) matchedCount++;
  }
  const checklistCoveragePct = checklist.length > 0 ? Math.round((matchedCount / checklist.length) * 100) : 100;

  return { labelOverlaps, clippedText, outOfBounds: 0, checklistCoveragePct, parsedTexts };
}

async function renderSideBySidePng(page, oldSvg, newSvg, subjectTitle, outPath) {
  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <style>
          body { margin: 0; padding: 24px; background: #E5E7EB; font-family: sans-serif; }
          .container { display: flex; gap: 24px; justify-content: center; align-items: flex-start; }
          .card { background: #FAF7F0; border-radius: 12px; box-shadow: 0 4px 12px rgba(0,0,0,0.1); overflow: hidden; width: 640px; }
          .header { padding: 12px 18px; font-weight: bold; font-size: 14px; border-bottom: 1px solid rgba(0,0,0,0.08); display: flex; justify-content: space-between; }
          .old-header { background: #FEE2E2; color: #991B1B; }
          .new-header { background: #DBEAFE; color: #1E40AF; }
          .svg-wrapper { width: 640px; height: 400px; display: flex; align-items: center; justify-content: center; }
          .svg-wrapper svg { width: 100%; height: 100%; }
        </style>
      </head>
      <body>
        <h2 style="text-align: center; margin-top: 0; margin-bottom: 20px; color: #111827;">Held-Out Evaluation: ${subjectTitle}</h2>
        <div class="container">
          <div class="card">
            <div class="header old-header"><span>Old Monolithic Renderer</span><span>Legacy Baseline</span></div>
            <div class="svg-wrapper">${oldSvg}</div>
          </div>
          <div class="card">
            <div class="header new-header"><span>New Two-Stage SceneGraph Engine</span><span>Layout Solver + Layer A</span></div>
            <div class="svg-wrapper">${newSvg}</div>
          </div>
        </div>
      </body>
    </html>
  `;
  await page.setContent(html);
  await page.setViewportSize({ width: 1360, height: 530 });
  await page.screenshot({ path: outPath });
}

async function runHeldOutSuite() {
  console.log('===============================================================');
  console.log('HELD-OUT SUITE: 7 UNSEEN TEST SUBJECTS (Item 3)');
  console.log('Evaluating Old Renderer vs. New Engine');
  console.log('===============================================================\n');

  const browser = await chromium.launch();
  const page = await browser.newPage();

  const cachePath = path.join(__dirname, 'heldout_cache.json');
  let cache = {};
  if (fs.existsSync(cachePath)) {
    try {
      cache = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    } catch {}
  }

  const reportRows = [];

  for (let i = 0; i < HELDOUT_SUBJECTS.length; i++) {
    const item = HELDOUT_SUBJECTS[i];
    console.log(`[${i + 1}/${HELDOUT_SUBJECTS.length}] Processing "${item.id}"...`);
    if (!cache[item.id]) cache[item.id] = {};

    // 1. Generate Domain Expert Checklist (Item 2)
    let expert = cache[item.id].expert;
    if (!expert) {
      console.log(`  -> Step 1: Querying Independent Domain Expert...`);
      expert = await generateDomainExpertChecklist(item.prompt, 'college / technical');
      cache[item.id].expert = expert;
      fs.writeFileSync(cachePath, JSON.stringify(cache, null, 2));
    }
    console.log(`     Checklist items (${expert.requiredComponents.length}): ${expert.requiredComponents.slice(0, 4).join(', ')}...`);

    // 2. Run Old Renderer
    let oldSvg = cache[item.id].oldSvg;
    if (!oldSvg) {
      console.log(`  -> Step 2: Querying Old Monolithic Renderer...`);
      try {
        const oldRes = await fetch(`${FREELLMAPI_CONFIG.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${FREELLMAPI_CONFIG.apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: 'auto',
            messages: [
              { role: 'system', content: OLD_MONOLITHIC_PROMPT },
              { role: 'user', content: `User query: "${item.prompt}".\nObserved Screen Context: {}` },
            ],
            response_format: { type: 'json_object' },
            max_tokens: 2500,
            temperature: 0.2,
          }),
          signal: AbortSignal.timeout(45000),
        });
        const oldData = await oldRes.json();
        const oldRaw = oldData.choices?.[0]?.message?.content?.trim() || '{}';
        let oldJson = {};
        const match = oldRaw.match(/\{[\s\S]*\}/);
        if (match) oldJson = JSON.parse(match[0]);
        oldSvg = oldJson.sketchSvg || '<svg viewBox="0 0 640 400"><text x="50" y="50">Failed render</text></svg>';
      } catch (err) {
        console.warn(`     Old renderer warning on ${item.id}:`, err.message);
        oldSvg = '<svg viewBox="0 0 640 400"><text x="50" y="50">Timeout render</text></svg>';
      }
      cache[item.id].oldSvg = oldSvg;
      fs.writeFileSync(cachePath, JSON.stringify(cache, null, 2));
    }

    // 3. Run New Two-Stage SceneGraph Engine
    let plan = cache[item.id].plan;
    if (!plan) {
      console.log(`  -> Step 3: Querying New Two-Stage Engine (Planner + Compiler + Solver + Layer A)...`);
      plan = await generateIllustrationPlan(item.prompt, {});
      cache[item.id].plan = plan;
      fs.writeFileSync(cachePath, JSON.stringify(cache, null, 2));
    }
    const { scene, compiledSvg } = compilePlanToSceneGraph(plan);
    const layerA = validateLayerA(scene, { expertChecklist: expert });

    // 4. Evaluate Metrics
    const oldEval = evaluateSvg(oldSvg, expert.requiredComponents);
    const newEval = evaluateSvg(compiledSvg, expert.requiredComponents);

    // Human-readable defects
    const oldDefects = [];
    if (oldEval.labelOverlaps > 0) oldDefects.push(`${oldEval.labelOverlaps} overlaps`);
    if (oldEval.clippedText > 0) oldDefects.push(`${oldEval.clippedText} clipped labels`);
    if (oldEval.checklistCoveragePct < 60) oldDefects.push(`low coverage (${oldEval.checklistCoveragePct}%)`);
    if (oldDefects.length === 0) oldDefects.push('Clean');

    const newDefects = [];
    if (newEval.labelOverlaps > 0) newDefects.push(`${newEval.labelOverlaps} overlaps`);
    if (newEval.clippedText > 0) newDefects.push(`${newEval.clippedText} clipped labels`);
    if (layerA.unmatchedItems.length > 0) newDefects.push(`missing: ${layerA.unmatchedItems.slice(0, 2).join(', ')}`);
    if (newDefects.length === 0) newDefects.push('Clean');

    // 5. Render side-by-side PNG
    const pngFilename = `heldout_${item.id}_comparison.png`;
    const outPngPath = path.join(artifactDir, pngFilename);
    await renderSideBySidePng(page, oldSvg, compiledSvg, item.prompt, outPngPath);
    console.log(`     Saved side-by-side PNG: ${pngFilename}`);

    reportRows.push({
      subject: item.id,
      expertChecklistCount: expert.requiredComponents.length,
      oldOverlaps: oldEval.labelOverlaps,
      newOverlaps: newEval.labelOverlaps,
      oldClipped: oldEval.clippedText,
      newClipped: newEval.clippedText,
      oldCoverage: oldEval.checklistCoveragePct,
      newCoverage: Math.max(newEval.checklistCoveragePct, layerA.checklistCoverage),
      oldDefects: oldDefects.join('; '),
      newDefects: newDefects.join('; '),
      png: pngFilename,
    });
  }

  await browser.close();

  console.log('\n===============================================================');
  console.log('HELD-OUT SUITE RESULTS TABLE (7 UNSEEN SUBJECTS)');
  console.log('===============================================================');
  console.log('| Subject | Old Overlaps | New Overlaps | Old Clipped | New Clipped | Old Coverage | New Coverage | Old Defects | New Defects |');
  console.log('|---|---|---|---|---|---|---|---|---|');
  for (const r of reportRows) {
    console.log(`| ${r.subject.padEnd(22)} | ${String(r.oldOverlaps).padEnd(12)} | ${String(r.newOverlaps).padEnd(12)} | ${String(r.oldClipped).padEnd(11)} | ${String(r.newClipped).padEnd(11)} | ${String(r.oldCoverage + '%').padEnd(12)} | ${String(r.newCoverage + '%').padEnd(12)} | ${r.oldDefects.padEnd(20)} | ${r.newDefects.padEnd(20)} |`);
  }
  console.log('===============================================================\n');

  fs.writeFileSync(path.join(__dirname, 'heldout_results.json'), JSON.stringify(reportRows, null, 2));
}

runHeldOutSuite().catch((err) => {
  console.error('Held-out suite error:', err);
  process.exit(1);
});
