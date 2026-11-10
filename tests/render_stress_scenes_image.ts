/**
 * Render Dense 20 & 30 Label Stress Scenes into 2x PNG (Item 3)
 */

import fs from 'fs';
import path from 'path';
import { chromium } from '@playwright/test';
import { solveLabelPlacementsWithResult, type ObstacleBox } from '../src/lib/drawing-engine/layout-solver.ts';
import type { SceneLabel, SceneAnchor } from '../src/lib/drawing-engine/types.ts';

const ARTIFACTS_DIR = 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8';

async function main() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1320, height: 860 }, deviceScaleFactor: 2 });

  // 1. Solve 20 labels
  const anchors20 = new Map<string, SceneAnchor>();
  const labels20: SceneLabel[] = [];
  const obstacles20: ObstacleBox[] = [
    { id: 'heading', type: 'heading', bbox: { minX: 0, minY: 0, maxX: 640, maxY: 44, w: 640, h: 44 } },
    { id: 'hub', type: 'shape', bbox: { minX: 295, minY: 175, maxX: 345, maxY: 225, w: 50, h: 50 } },
  ];
  for (let i = 0; i < 20; i++) {
    const angle = (i * 2 * Math.PI) / 20;
    const ax = 320 + 25 * Math.cos(angle);
    const ay = 200 + 25 * Math.sin(angle);
    anchors20.set(`hub-${i}`, { x: ax, y: ay, normal: { dx: Math.cos(angle), dy: Math.sin(angle) } });
    labels20.push({ id: `p20-${i}`, targetAnchorId: `hub-${i}`, text: `Point #${i + 1}`, preferredSide: 'auto', fontSize: 11 });
  }
  const res20 = solveLabelPlacementsWithResult(labels20, anchors20, { w: 640, h: 400 }, obstacles20);

  // 2. Solve 30 labels
  const anchors30 = new Map<string, SceneAnchor>();
  const labels30: SceneLabel[] = [];
  const obstacles30: ObstacleBox[] = [
    { id: 'heading', type: 'heading', bbox: { minX: 0, minY: 0, maxX: 640, maxY: 44, w: 640, h: 44 } },
    { id: 'hub', type: 'shape', bbox: { minX: 290, minY: 170, maxX: 350, maxY: 230, w: 60, h: 60 } },
  ];
  for (let i = 0; i < 30; i++) {
    const angle = (i * 2 * Math.PI) / 30;
    const ax = 320 + 30 * Math.cos(angle);
    const ay = 200 + 30 * Math.sin(angle);
    anchors30.set(`hub30-${i}`, { x: ax, y: ay, normal: { dx: Math.cos(angle), dy: Math.sin(angle) } });
    labels30.push({ id: `p30-${i}`, targetAnchorId: `hub30-${i}`, text: `N${i + 1}`, preferredSide: 'auto', fontSize: 11 });
  }
  const res30 = solveLabelPlacementsWithResult(labels30, anchors30, { w: 640, h: 400 }, obstacles30);

  function renderSvg(title: string, res: typeof res20, anchors: typeof anchors20) {
    const leaderLines = res.placements.map(pl => {
      if (!pl.leaderPath) return '';
      return `<path d="${pl.leaderPath}" stroke="#94A3B8" stroke-width="1.2" fill="none" />` +
             (pl.anchorDot ? `<circle cx="${pl.anchorDot.x}" cy="${pl.anchorDot.y}" r="2" fill="#2563EB" />` : '');
    }).join('\n');

    const textNodes = res.placements.map(pl => {
      const halo = pl.halo ? `<rect x="${pl.halo.x}" y="${pl.halo.y}" width="${pl.halo.w}" height="${pl.halo.h}" fill="#FDFBF7" rx="3" />` : '';
      return `${halo}<text x="${pl.x}" y="${pl.y}" font-size="${pl.fontSize}" font-weight="600" fill="#0F172A" text-anchor="${pl.textAnchor}">${pl.text}</text>`;
    }).join('\n');

    const anchorDots = Array.from(anchors.values()).map(a => `<circle cx="${a.x}" cy="${a.y}" r="2.5" fill="#2563EB" />`).join('\n');

    const badges = res.placements.map(pl => {
      if (!pl.keyBadge) return '';
      const b = pl.keyBadge;
      return `
        <circle cx="${b.x}" cy="${b.y}" r="8" fill="#EFF6FF" stroke="#2563EB" stroke-width="1.5" />
        <text x="${b.x}" y="${b.y + 3.5}" font-size="10" font-weight="700" fill="#1D4ED8" text-anchor="middle">${b.number}</text>
      `;
    }).join('\n');

    return `
      <div style="width: 640px; height: 400px; background: #FDFBF7; border-radius: 12px; border: 1px solid #E2DEC9; position: relative; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0,0,0,0.1);">
        <svg viewBox="0 0 640 400" width="640" height="400">
          <rect x="0" y="0" width="640" height="40" fill="#F8FAFC" border-bottom="1px solid #E2E8F0" />
          <text x="16" y="26" font-size="14" font-weight="700" fill="#0F172A">${title}</text>
          <circle cx="320" cy="200" r="30" fill="#EEF2FF" stroke="#4F46E5" stroke-width="2" />
          ${anchorDots}
          ${leaderLines}
          ${badges}
          ${textNodes}
        </svg>
      </div>
    `;
  }

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { margin: 0; padding: 24px; background: #0F172A; display: flex; gap: 24px; justify-content: center; align-items: center; font-family: system-ui, sans-serif; }
  </style>
</head>
<body>
  ${renderSvg('Stress Scene 1: 20 Clustered Labels (Reordered Margins)', res20, anchors20)}
  ${renderSvg('Stress Scene 2: 30 Clustered Labels (Reordered Margins)', res30, anchors30)}
</body>
</html>
  `;

  await page.setContent(html);
  const outPath = path.join(ARTIFACTS_DIR, 'phase1_dense_stress_labels_rendered_2x.png');
  await page.screenshot({ path: outPath });
  console.log('Saved dense stress rendered image to:', outPath);

  await browser.close();
}

main().catch(err => {
  console.error('Error rendering stress image:', err);
  process.exit(1);
});
