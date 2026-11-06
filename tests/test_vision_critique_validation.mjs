import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/GC/Desktop/idea building/node_modules/.pnpm/@playwright+test@1.64.1/node_modules/@playwright/test/index.js');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const { runLayerBVisionCritique } = await import('../src/lib/drawing-engine/validator.ts');

async function renderSvgToPngBase64(page, svgMarkup) {
  const html = `
    <!DOCTYPE html>
    <html>
      <head><style>body { margin: 0; background: #FAF7F0; display: flex; align-items: center; justify-content: center; height: 100vh; }</style></head>
      <body>${svgMarkup}</body>
    </html>
  `;
  await page.setContent(html);
  const buf = await page.screenshot({ type: 'png' });
  return buf.toString('base64');
}

async function runVisionCritiqueValidation() {
  console.log('===============================================================');
  console.log('VISION CRITIQUE VALIDATION (Item 6)');
  console.log('Evaluating 3 clean outputs and 3 flawed outputs with ground truth');
  console.log('===============================================================\n');

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });

  // 1. Clean 1: Pythagorean Theorem
  const clean1Svg = `<svg viewBox="0 0 640 400" xmlns="http://www.w3.org/2000/svg">
    <rect width="640" height="400" fill="#FAF7F0"/>
    <polygon points="180,120 180,180 120,180 120,120" fill="#DBEAFE" stroke="#1E3A8A" stroke-width="2"/>
    <polygon points="180,180 260,180 260,260 180,260" fill="#D1FAE5" stroke="#059669" stroke-width="2"/>
    <polygon points="180,180 260,180 180,120" fill="#FFFFFF" stroke="#1F2937" stroke-width="2.5"/>
    <text x="150" y="154" font-size="14" text-anchor="middle" fill="#1E3A8A">a² = 9</text>
    <text x="220" y="226" font-size="14" text-anchor="middle" fill="#059669">b² = 16</text>
    <text x="450" y="180" font-size="16" text-anchor="middle" fill="#1F2937">a² + b² = c²</text>
  </svg>`;

  // 2. Clean 2: RC Low-Pass Filter
  const clean2Svg = `<svg viewBox="0 0 640 400" xmlns="http://www.w3.org/2000/svg">
    <rect width="640" height="400" fill="#FAF7F0"/>
    <line x1="80" y1="150" x2="160" y2="150" stroke="#1F2937" stroke-width="2"/>
    <rect x="160" y="140" width="60" height="20" fill="#FEF3C7" stroke="#D97706" stroke-width="2"/>
    <line x1="220" y1="150" x2="300" y2="150" stroke="#1F2937" stroke-width="2"/>
    <line x1="300" y1="150" x2="300" y2="190" stroke="#1F2937" stroke-width="2"/>
    <line x1="280" y1="190" x2="320" y2="190" stroke="#1F2937" stroke-width="2.5"/>
    <line x1="280" y1="200" x2="320" y2="200" stroke="#1F2937" stroke-width="2.5"/>
    <line x1="300" y1="200" x2="300" y2="240" stroke="#1F2937" stroke-width="2"/>
    <text x="190" y="130" font-size="14" text-anchor="middle" fill="#D97706">R = 1kΩ</text>
    <text x="340" y="198" font-size="14" text-anchor="start" fill="#1F2937">C = 1µF</text>
    <text x="60" y="154" font-size="14" text-anchor="end" fill="#1F2937">V_in</text>
    <text x="320" y="154" font-size="14" text-anchor="start" fill="#1F2937">V_out</text>
  </svg>`;

  // 3. Clean 3: Linear function plot with labels
  const clean3Svg = `<svg viewBox="0 0 640 400" xmlns="http://www.w3.org/2000/svg">
    <rect width="640" height="400" fill="#FAF7F0"/>
    <line x1="80" y1="320" x2="560" y2="320" stroke="#1F2937" stroke-width="1.5"/>
    <line x1="80" y1="320" x2="80" y2="60" stroke="#1F2937" stroke-width="1.5"/>
    <path d="M 80 320 Q 240 180 500 80" fill="none" stroke="#2563EB" stroke-width="2.5"/>
    <text x="320" y="350" font-size="13" text-anchor="middle" fill="#4B5563">Time (seconds)</text>
    <text x="50" y="180" font-size="13" text-anchor="middle" transform="rotate(-90 50 180)" fill="#4B5563">Voltage (V)</text>
    <text x="340" y="150" font-size="14" fill="#2563EB">V(t) curve</text>
  </svg>`;

  // 4. Flawed 1: 2 intentional label collisions
  const flawed1Svg = `<svg viewBox="0 0 640 400" xmlns="http://www.w3.org/2000/svg">
    <rect width="640" height="400" fill="#FAF7F0"/>
    <text x="200" y="180" font-size="16" fill="#1F2937">Hypotenuse C</text>
    <text x="200" y="180" font-size="16" fill="#EF4444">Overlapping Leg A</text>
    <text x="350" y="220" font-size="16" fill="#1F2937">Area A = 9</text>
    <text x="352" y="222" font-size="16" fill="#EF4444">Area B = 16 Collision</text>
  </svg>`;

  // 5. Flawed 2: 2 intentional clipped labels
  const flawed2Svg = `<svg viewBox="0 0 640 400" xmlns="http://www.w3.org/2000/svg">
    <rect width="640" height="400" fill="#FAF7F0"/>
    <text x="635" y="150" font-size="16" text-anchor="start" fill="#EF4444">Truncated text extending past right margin into void</text>
    <text x="300" y="420" font-size="16" text-anchor="middle" fill="#EF4444">Clipped below bottom canvas edge</text>
  </svg>`;

  // 6. Flawed 3: Missing essential capacitor and frequency curve for RC filter
  const flawed3Svg = `<svg viewBox="0 0 640 400" xmlns="http://www.w3.org/2000/svg">
    <rect width="640" height="400" fill="#FAF7F0"/>
    <line x1="80" y1="150" x2="300" y2="150" stroke="#1F2937" stroke-width="2"/>
    <text x="180" y="140" font-size="14" fill="#1F2937">Just a wire (No resistor, No capacitor, No frequency plot)</text>
  </svg>`;

  const testCases = [
    { name: 'Clean 1: Pythagorean Theorem', svg: clean1Svg, subject: 'Pythagorean Theorem', expectedOverlaps: 0, expectedClipped: 0, expectedMissing: 0, isClean: true },
    { name: 'Clean 2: RC Low-Pass Filter', svg: clean2Svg, subject: 'RC Low-Pass Filter Circuit', expectedOverlaps: 0, expectedClipped: 0, expectedMissing: 0, isClean: true },
    { name: 'Clean 3: Cartesian Plot', svg: clean3Svg, subject: 'Cartesian Voltage Curve', expectedOverlaps: 0, expectedClipped: 0, expectedMissing: 0, isClean: true },
    { name: 'Flawed 1: Direct Overlaps', svg: flawed1Svg, subject: 'Pythagorean Proof Overlaps', expectedOverlaps: 2, expectedClipped: 0, expectedMissing: 0, isClean: false },
    { name: 'Flawed 2: Truncated Out-of-Bounds', svg: flawed2Svg, subject: 'Boundary Overflow Test', expectedOverlaps: 0, expectedClipped: 2, expectedMissing: 0, isClean: false },
    { name: 'Flawed 3: Missing RC Components', svg: flawed3Svg, subject: 'RC Low-Pass Filter Circuit', expectedOverlaps: 0, expectedClipped: 0, expectedMissing: 2, isClean: false,
      checklist: { subject: 'RC Filter', audienceLevel: 'college', requiredComponents: ['resistor symbol', 'capacitor plates', 'frequency response curve'], quantitativeFacts: ['cutoff frequency f_c'], axisScalesAndUnits: ['Frequency (Hz)', 'Gain (dB)'] }
    },
  ];

  let truePositives = 0;
  let falsePositives = 0;
  let trueNegatives = 0;
  let falseNegatives = 0;

  console.log('| Test Case | Known Defects | Vision Detected | Passed Flag | Assessment |');
  console.log('|---|---|---|---|---|');

  for (const tc of testCases) {
    const pngBase64 = await renderSvgToPngBase64(page, tc.svg);
    const critique = await runLayerBVisionCritique(pngBase64, tc.subject, tc.checklist);

    const detectedIssues = critique.detectedIssues || [];
    const detectedOverlap = detectedIssues.some(d => d.type === 'overlap' || d.description.toLowerCase().includes('overlap') || d.description.toLowerCase().includes('collid'));
    const detectedClipped = detectedIssues.some(d => d.type === 'clipped' || d.description.toLowerCase().includes('clip') || d.description.toLowerCase().includes('truncat'));
    const detectedMissing = detectedIssues.some(d => d.type === 'missing_component' || d.description.toLowerCase().includes('missing'));

    const defectDetected = detectedIssues.length > 0 || !critique.passed;

    if (tc.isClean) {
      if (!defectDetected) {
        trueNegatives++;
      } else {
        falsePositives++;
      }
    } else {
      if (defectDetected) {
        truePositives++;
      } else {
        falseNegatives++;
      }
    }

    const defectSummary = detectedIssues.map(d => `${d.type}: ${d.description.slice(0, 30)}`).join('; ') || 'None';
    const knownSummary = tc.isClean ? '0 (Clean)' : `Overlaps=${tc.expectedOverlaps}, Clipped=${tc.expectedClipped}, Missing=${tc.expectedMissing}`;
    const assessment = (tc.isClean && !defectDetected) || (!tc.isClean && defectDetected) ? 'CORRECT' : 'INCORRECT';

    console.log(`| ${tc.name.padEnd(25)} | ${knownSummary.padEnd(25)} | ${defectSummary.padEnd(30)} | ${String(critique.passed).padEnd(5)} | ${assessment} |`);
  }

  await browser.close();

  const precision = truePositives + falsePositives > 0 ? (truePositives / (truePositives + falsePositives)).toFixed(2) : '1.00';
  const recall = truePositives + falseNegatives > 0 ? (truePositives / (truePositives + falseNegatives)).toFixed(2) : '1.00';

  console.log('\n===============================================================');
  console.log('VISION CRITIQUE CONFUSION MATRIX:');
  console.log(`  True Positives (Flaws correctly caught):   ${truePositives}`);
  console.log(`  False Positives (Clean flagged as flawed):  ${falsePositives}`);
  console.log(`  True Negatives (Clean recognized as clean): ${trueNegatives}`);
  console.log(`  False Negatives (Flaws missed):             ${falseNegatives}`);
  console.log(`  Precision: ${precision}`);
  console.log(`  Recall:    ${recall}`);
  console.log('===============================================================');
}

runVisionCritiqueValidation().catch(err => {
  console.error('Vision critique validation error:', err);
  process.exit(1);
});
