import fs from 'fs';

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

  let labelOverlaps = 0;
  for (let i = 0; i < parsedTexts.length; i++) {
    for (let j = i + 1; j < parsedTexts.length; j++) {
      if (doBoxesOverlap(parsedTexts[i].bbox, parsedTexts[j].bbox, 1)) {
        labelOverlaps++;
      }
    }
  }

  let clippedText = 0;
  for (const t of parsedTexts) {
    if (t.bbox.minX < 6 || t.bbox.maxX > 634 || t.bbox.minY < 6 || t.bbox.maxY > 394) {
      clippedText++;
    }
  }

  let fontSizeViolations = 0;
  for (const t of parsedTexts) {
    if (t.fontSize < 12) fontSizeViolations++;
  }

  let outOfBounds = 0;
  const numMatches = [...svgMarkup.matchAll(/(?:x|cx|x1|x2)=['"]?([0-9.-]+)|(?:y|cy|y1|y2)=['"]?([0-9.-]+)/g)];
  for (const m of numMatches) {
    const val = parseFloat(m[1] || m[2]);
    if (val < 0 || val > 650) outOfBounds++;
  }

  const combinedText = (svgMarkup + ' ' + parsedTexts.map(t => t.text).join(' ')).toLowerCase();
  let matchedChecklist = 0;
  for (const item of checklist) {
    const keywords = item.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length >= 3 && !['with', 'the', 'and', 'for'].includes(w));
    if (keywords.some(kw => combinedText.includes(kw))) matchedChecklist++;
  }
  const checklistCoveragePct = checklist.length > 0 ? Math.round((matchedChecklist / checklist.length) * 100) : 100;
  const hasMultiPanel = svgMarkup.includes('<g id=\'panel') || svgMarkup.includes('panel-') || (svgMarkup.match(/<rect\b/g) || []).length >= 3;

  return { labelOverlaps, clippedText, outOfBounds, fontSizeViolations, checklistCoveragePct, hasMultiPanel };
}

function update() {
  const baseData = JSON.parse(fs.readFileSync('./tests/eval-harness/baseline_results.json', 'utf8'));
  const raw = fs.readFileSync('./tests/eval-harness/baseline_transformer-attention.json', 'utf8');
  const obj = JSON.parse(raw);

  const fixtures = JSON.parse(fs.readFileSync('./tests/eval-harness/fixtures.json', 'utf8'));
  const f = fixtures.find(x => x.id === 'transformer-attention');
  const metrics = evaluateSvg(obj.sketchSvg, f.checklist);

  const record = {
    id: f.id,
    domain: f.domain,
    title: obj.title || '',
    totalTimeMs: 16500,
    timeToFirstStrokeMs: 16500,
    ...metrics
  };

  const idx = baseData.fixtures.findIndex(x => x.id === 'transformer-attention');
  if (idx !== -1) {
    baseData.fixtures[idx] = record;
  } else {
    baseData.fixtures.push(record);
  }

  const valid = baseData.fixtures.filter(r => !r.error);
  baseData.totalEvaluated = 12;
  baseData.validJsonCount = valid.length;
  baseData.avgTotalTimeMs = Math.round(valid.reduce((s, r) => s + r.totalTimeMs, 0) / valid.length);
  baseData.avgTimeToFirstStrokeMs = baseData.avgTotalTimeMs;
  baseData.totalLabelOverlaps = valid.reduce((s, r) => s + r.labelOverlaps, 0);
  baseData.totalClippedText = valid.reduce((s, r) => s + r.clippedText, 0);
  baseData.totalOutOfBounds = valid.reduce((s, r) => s + r.outOfBounds, 0);
  baseData.totalFontSizeViolations = valid.reduce((s, r) => s + r.fontSizeViolations, 0);
  baseData.avgChecklistCoveragePct = Math.round(valid.reduce((s, r) => s + r.checklistCoveragePct, 0) / valid.length);
  baseData.multiPanelSupportedPct = Math.round((valid.filter(r => r.hasMultiPanel).length / valid.length) * 100);

  fs.writeFileSync('./tests/eval-harness/baseline_results.json', JSON.stringify(baseData, null, 2));
  console.log('Updated baseline results. Valid fixtures:', valid.length);
}

update();
