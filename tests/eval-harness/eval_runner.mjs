import fs from 'fs';

// Extract current prompt from slippad-service.ts
const slippadSrc = fs.readFileSync('./src/lib/slippad-service.ts', 'utf8');
const match = slippadSrc.match(/const SLIPPAD_PROMPT = `([\s\S]*?)`\.trim\(\);/);
if (!match) throw new Error('Could not extract SLIPPAD_PROMPT');
const CURRENT_PROMPT = match[1];

const fixtures = JSON.parse(fs.readFileSync('./tests/eval-harness/fixtures.json', 'utf8'));

// Helper: approximate text bounding box
function getTextBBox(text, x, y, fontSize = 14, anchor = 'start') {
  const w = text.length * fontSize * 0.58;
  const h = fontSize * 1.15;
  let minX = x;
  if (anchor === 'middle') minX = x - w / 2;
  else if (anchor === 'end') minX = x - w;
  const minY = y - h * 0.82; // text baseline offset
  return { minX, minY, maxX: minX + w, maxY: minY + h, w, h };
}

// Helper: check AABB overlap
function doBoxesOverlap(b1, b2, padding = 2) {
  return !(
    b1.maxX + padding <= b2.minX ||
    b1.minX - padding >= b2.maxX ||
    b1.maxY + padding <= b2.minY ||
    b1.minY - padding >= b2.maxY
  );
}

// Evaluate an SVG string against metric rules
function evaluateSvg(svgMarkup, checklist = []) {
  if (!svgMarkup || typeof svgMarkup !== 'string') {
    return {
      labelOverlaps: 0,
      clippedText: 0,
      outOfBounds: 0,
      fontSizeViolations: 0,
      checklistCoveragePct: 0,
      textCount: 0,
      elementsCount: 0,
      hasMultiPanel: false
    };
  }

  // Extract texts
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
    const fontSize = sizeMatch ? parseFloat(sizeMatch[1]) : 14;
    const anchor = anchorMatch ? anchorMatch[1] : 'start';

    const bbox = getTextBBox(rawContent, x, y, fontSize, anchor);
    parsedTexts.push({ text: rawContent, x, y, fontSize, anchor, bbox });
  }

  // 1. Label overlaps
  let labelOverlaps = 0;
  for (let i = 0; i < parsedTexts.length; i++) {
    for (let j = i + 1; j < parsedTexts.length; j++) {
      if (doBoxesOverlap(parsedTexts[i].bbox, parsedTexts[j].bbox, 1)) {
        labelOverlaps++;
      }
    }
  }

  // 2. Clipped text (viewBox 0 0 640 400 with 10px margin)
  let clippedText = 0;
  for (const t of parsedTexts) {
    if (t.bbox.minX < 6 || t.bbox.maxX > 634 || t.bbox.minY < 6 || t.bbox.maxY > 394) {
      clippedText++;
    }
  }

  // 3. Font size violations (< 12px)
  let fontSizeViolations = 0;
  for (const t of parsedTexts) {
    if (t.fontSize < 12) fontSizeViolations++;
  }

  // 4. Out of bounds elements
  let outOfBounds = 0;
  const numMatches = [...svgMarkup.matchAll(/(?:x|cx|x1|x2)=['"]?([0-9.-]+)|(?:y|cy|y1|y2)=['"]?([0-9.-]+)/g)];
  for (const m of numMatches) {
    const val = parseFloat(m[1] || m[2]);
    if (val < 0 || val > 650) outOfBounds++;
  }

  // 5. Checklist coverage
  const combinedText = (svgMarkup + ' ' + parsedTexts.map(t => t.text).join(' ')).toLowerCase();
  let matchedChecklist = 0;
  for (const item of checklist) {
    // split item into keywords (length >= 3)
    const keywords = item.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length >= 3 && !['with', 'the', 'and', 'for'].includes(w));
    const isMatched = keywords.some(kw => combinedText.includes(kw));
    if (isMatched) matchedChecklist++;
  }
  const checklistCoveragePct = checklist.length > 0 ? Math.round((matchedChecklist / checklist.length) * 100) : 100;

  // 6. Multi-panel check
  const hasMultiPanel = svgMarkup.includes('<g id=\'panel') || svgMarkup.includes('panel-') || (svgMarkup.match(/<rect\b/g) || []).length >= 3;

  return {
    labelOverlaps,
    clippedText,
    outOfBounds,
    fontSizeViolations,
    checklistCoveragePct,
    textCount: parsedTexts.length,
    elementsCount: (svgMarkup.match(/<[a-z]+/gi) || []).length,
    hasMultiPanel
  };
}

async function runBenchmarkBaseline() {
  console.log(`Starting Phase 1 Baseline Eval on ${fixtures.length} fixtures...`);
  const results = [];

  for (let i = 0; i < fixtures.length; i++) {
    const f = fixtures[i];
    console.log(`\n[${i + 1}/${fixtures.length}] Testing fixture: ${f.id} (${f.domain})`);

    const startTime = Date.now();
    try {
      const res = await fetch('http://127.0.0.1:31415/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer freellmapi-916bbb002996579858d36073864328aaeed3a9d1ed4dbbca',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'auto',
          messages: [
            { role: 'system', content: CURRENT_PROMPT },
            {
              role: 'user',
              content: `User query: "${f.prompt}".\nObserved Screen Context: {}`,
            },
          ],
          response_format: { type: 'json_object' },
          max_tokens: 2500,
          temperature: 0.2,
        }),
      });

      const totalTimeMs = Date.now() - startTime;
      if (!res.ok) {
        console.error(`HTTP error ${res.status}`);
        results.push({ id: f.id, error: `HTTP ${res.status}`, totalTimeMs });
        continue;
      }

      const json = await res.json();
      const raw = json.choices?.[0]?.message?.content?.trim() || '';
      let parsed = {};
      try {
        const firstBrace = raw.indexOf('{');
        const lastBrace = raw.lastIndexOf('}');
        parsed = JSON.parse(raw.substring(firstBrace, lastBrace + 1));
      } catch (err) {
        console.error('JSON parse error:', err.message);
      }

      const evalMetrics = evaluateSvg(parsed.sketchSvg, f.checklist);

      const record = {
        id: f.id,
        domain: f.domain,
        title: parsed.title || '',
        totalTimeMs,
        timeToFirstStrokeMs: totalTimeMs, // In current system, all-or-nothing (no streaming)
        ...evalMetrics
      };

      console.log(`  -> Time: ${totalTimeMs}ms | Overlaps: ${record.labelOverlaps} | Clipped: ${record.clippedText} | OutOfBounds: ${record.outOfBounds} | Coverage: ${record.checklistCoveragePct}%`);
      results.push(record);

      // Save raw output for inspection
      fs.writeFileSync(`./tests/eval-harness/baseline_${f.id}.json`, JSON.stringify({ fixture: f, output: parsed, metrics: record }, null, 2));

    } catch (err) {
      console.error(`Error on fixture ${f.id}:`, err);
      results.push({ id: f.id, error: err.message, totalTimeMs: Date.now() - startTime });
    }
  }

  // Aggregate before-numbers
  const valid = results.filter(r => !r.error);
  const aggregate = {
    totalEvaluated: results.length,
    validJsonCount: valid.length,
    avgTotalTimeMs: Math.round(valid.reduce((s, r) => s + r.totalTimeMs, 0) / (valid.length || 1)),
    avgTimeToFirstStrokeMs: Math.round(valid.reduce((s, r) => s + r.timeToFirstStrokeMs, 0) / (valid.length || 1)),
    totalLabelOverlaps: valid.reduce((s, r) => s + r.labelOverlaps, 0),
    totalClippedText: valid.reduce((s, r) => s + r.clippedText, 0),
    totalOutOfBounds: valid.reduce((s, r) => s + r.outOfBounds, 0),
    totalFontSizeViolations: valid.reduce((s, r) => s + r.fontSizeViolations, 0),
    avgChecklistCoveragePct: Math.round(valid.reduce((s, r) => s + r.checklistCoveragePct, 0) / (valid.length || 1)),
    multiPanelSupportedPct: Math.round((valid.filter(r => r.hasMultiPanel).length / (valid.length || 1)) * 100),
    fixtures: results
  };

  fs.writeFileSync('./tests/eval-harness/baseline_results.json', JSON.stringify(aggregate, null, 2));
  console.log('\n======================================================');
  console.log('PHASE 1 BASELINE BEFORE-NUMBERS (CURRENT SYSTEM):');
  console.log(`- Total Fixtures Evaluated: ${aggregate.totalEvaluated}`);
  console.log(`- Avg Time to First Stroke: ${aggregate.avgTimeToFirstStrokeMs}ms (Monolithic, non-streamed)`);
  console.log(`- Avg Total Generation Time: ${aggregate.avgTotalTimeMs}ms`);
  console.log(`- Total Label Overlaps: ${aggregate.totalLabelOverlaps}`);
  console.log(`- Total Clipped Text Elements: ${aggregate.totalClippedText}`);
  console.log(`- Total Out-of-Bounds Elements: ${aggregate.totalOutOfBounds}`);
  console.log(`- Font Size Violations (<12px): ${aggregate.totalFontSizeViolations}`);
  console.log(`- Avg Checklist Coverage: ${aggregate.avgChecklistCoveragePct}% (Target: >=95%)`);
  console.log(`- Multi-Panel Support: ${aggregate.multiPanelSupportedPct}%`);
  console.log('======================================================\n');
}

runBenchmarkBaseline().catch(console.error);
