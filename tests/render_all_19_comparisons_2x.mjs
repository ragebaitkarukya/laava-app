import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/GC/Desktop/idea building/node_modules/.pnpm/@playwright+test@1.64.1/node_modules/@playwright/test/index.js');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const artifactDir = 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8';

const { compilePlanToSceneGraph } = await import('../src/lib/drawing-engine/planner.ts');

const fixtures = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'eval-harness', 'fixtures.json'), 'utf8')
);
const heldoutCache = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'heldout_cache.json'), 'utf8')
);

function getOldSvgForFixture(fixtureId) {
  const p = path.join(__dirname, 'eval-harness', `baseline_${fixtureId}.json`);
  if (!fs.existsSync(p)) return null;
  const data = JSON.parse(fs.readFileSync(p, 'utf8'));
  return data.output?.sketchSvg || data.sketchSvg || null;
}

function getNewSvgForFixture(fixtureId) {
  const p = path.join(__dirname, `${fixtureId}_plan_cached.json`);
  if (!fs.existsSync(p)) return null;
  const plan = JSON.parse(fs.readFileSync(p, 'utf8'));
  const { compiledSvg } = compilePlanToSceneGraph(plan);
  return compiledSvg;
}

async function main() {
  console.log('===============================================================');
  console.log('RENDERING ALL 19 SIDE-BY-SIDE COMPARISONS AT 2x (Item 4)');
  console.log('12 Benchmark Fixtures + 7 Held-Out Unseen Subjects');
  console.log('Using Playwright Chromium at deviceScaleFactor: 2');
  console.log('===============================================================\n');

  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 1360, height: 530 },
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();

  const renderedFiles = [];

  // 1. Render 12 Fixtures
  console.log('--- Rendering 12 Benchmark Fixtures ---');
  for (let i = 0; i < fixtures.length; i++) {
    const f = fixtures[i];
    const oldSvg = getOldSvgForFixture(f.id);
    const newSvg = getNewSvgForFixture(f.id);

    if (!oldSvg || !newSvg) {
      console.log(`[${i + 1}/12] SKIP ${f.id} (oldSvg: ${!!oldSvg}, newSvg: ${!!newSvg})`);
      continue;
    }

    const outPath = path.join(artifactDir, `fixture_${f.id}_comparison_2x.png`);
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <style>
            body { margin: 0; padding: 24px; background: #E5E7EB; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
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
          <h2 style="text-align: center; margin-top: 0; margin-bottom: 20px; color: #111827;">Benchmark Fixture: ${f.id} (2x Render)</h2>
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
    await page.screenshot({ path: outPath });
    console.log(`[${i + 1}/12] Rendered: fixture_${f.id}_comparison_2x.png`);
    renderedFiles.push({ id: f.id, type: 'Fixture', path: outPath, name: `fixture_${f.id}_comparison_2x.png` });
  }

  // 2. Render 7 Held-Out Subjects
  console.log('\n--- Rendering 7 Held-Out Subjects ---');
  const heldoutKeys = Object.keys(heldoutCache);
  for (let i = 0; i < heldoutKeys.length; i++) {
    const id = heldoutKeys[i];
    const data = heldoutCache[id];
    const oldSvg = data.oldSvg;
    const { compiledSvg: newSvg } = compilePlanToSceneGraph(data.plan);

    if (!oldSvg || !newSvg) {
      console.log(`[${i + 1}/7] SKIP held-out ${id}`);
      continue;
    }

    const outPath = path.join(artifactDir, `heldout_${id}_comparison_2x.png`);
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <style>
            body { margin: 0; padding: 24px; background: #E5E7EB; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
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
          <h2 style="text-align: center; margin-top: 0; margin-bottom: 20px; color: #111827;">Held-Out Subject: ${id} (2x Render)</h2>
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
    await page.screenshot({ path: outPath });
    console.log(`[${i + 1}/7] Rendered: heldout_${id}_comparison_2x.png`);
    renderedFiles.push({ id, type: 'Held-Out', path: outPath, name: `heldout_${id}_comparison_2x.png` });
  }

  await browser.close();
  console.log(`\nSuccessfully rendered ${renderedFiles.length} side-by-side comparison images at 2x!`);
}

main().catch(console.error);
