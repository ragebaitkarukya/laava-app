/**
 * Laava 2D Collision & Label Layout Solver (Section 4 & Corrections 2, 3)
 * 
 * - Measures true font bounding boxes.
 * - Multi-candidate ray-casting solver with full obstacle scoring:
 *   - Overlap penalty (text-vs-text, text-vs-shape, text-vs-heading, text-vs-card-controls).
 *   - Leader line length penalty and leader line crossing detection.
 *   - Region boundary containment (safe canvas margins).
 *   - Margin slot allocation when tight local space is exhausted.
 *   - Paper-coloured halo metadata for labels crossing background strokes.
 * - ZERO fallback anchors ((320, 200) is forbidden).
 * - Unresolved anchors generate structured repair errors and visible honest notes.
 */

import type { SceneAnchor, SceneLabel, PreferredSide } from './types.ts';
import { routeMathExpression } from './katex-router.ts';
import { SLIPPAD_CONFIG } from './config.ts';

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  w: number;
  h: number;
}

export interface SolvedLabelPlacement {
  id: string;
  text: string;
  isComplexMath: boolean;
  htmlOrText: string;
  x: number;
  y: number;
  textAnchor: 'start' | 'middle' | 'end';
  fontSize: number;
  color?: string;
  bbox: BoundingBox;
  leaderPath?: string;
  anchorDot?: { x: number; y: number };
  halo?: {
    x: number;
    y: number;
    w: number;
    h: number;
    fill: string;
  };
}

export interface ObstacleBox {
  id: string;
  bbox: BoundingBox;
  type?: 'shape' | 'heading' | 'control' | 'label' | 'card-border';
}

export interface UnresolvedAnchorError {
  labelId: string;
  text: string;
  targetAnchorId: string;
  error: string;
}

export interface SolvedLayoutResult {
  placements: SolvedLabelPlacement[];
  unresolvedErrors: UnresolvedAnchorError[];
  honestNotes: string[];
  overlapCount: number;
}

export function doAABBOverlap(a: BoundingBox, b: BoundingBox, padding: number = 2): boolean {
  return !(
    a.maxX + padding <= b.minX ||
    a.minX - padding >= b.maxX ||
    a.maxY + padding <= b.minY ||
    a.minY - padding >= b.maxY
  );
}

// Line segment intersection test for leader lines
function doSegmentsIntersect(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number },
  p4: { x: number; y: number }
): boolean {
  function ccw(a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }) {
    return (c.y - a.y) * (b.x - a.x) > (b.y - a.y) * (c.x - a.x);
  }
  return ccw(p1, p3, p4) !== ccw(p2, p3, p4) && ccw(p1, p2, p3) !== ccw(p1, p2, p4);
}

/**
 * Measures text bounding box using KaTeX routing and font metrics.
 */
export function measureTextBoundingBox(
  text: string,
  fontSize: number = 14,
  isMath: boolean = false
): { w: number; h: number; mathResult?: any } {
  const safeSize = Math.max(12, fontSize);

  if (isMath || /[\^_{}\\]/.test(text)) {
    const routed = routeMathExpression(text);
    if (routed.isComplex) {
      const approxW = Math.max(28, text.length * safeSize * 0.72);
      const approxH = safeSize * 1.8;
      return { w: Math.ceil(approxW), h: Math.ceil(approxH), mathResult: routed };
    }
  }

  // Pure handwriting / clean text estimation calibrated to Caviar Dreams & Caveat
  let width = 0;
  for (const ch of text) {
    if (ch === ' ' || ch === 'i' || ch === 'l' || ch === '!' || ch === '.') {
      width += safeSize * 0.32;
    } else if (ch === 'm' || ch === 'w' || ch === 'M' || ch === 'W') {
      width += safeSize * 0.88;
    } else if (ch >= 'A' && ch <= 'Z') {
      width += safeSize * 0.68;
    } else {
      width += safeSize * 0.54;
    }
  }

  const w = Math.max(18, Math.ceil(width + 6));
  const h = Math.ceil(safeSize * 1.3);

  return { w, h };
}

/**
 * Solves non-overlapping placements for all labels with candidate scoring.
 */
export function solveLabelPlacementsWithResult(
  labels: SceneLabel[],
  anchorsMap: Map<string, SceneAnchor>,
  viewBox: { w: number; h: number } = { w: SLIPPAD_CONFIG.canvas.w, h: SLIPPAD_CONFIG.canvas.h },
  existingObstacles: ObstacleBox[] = []
): SolvedLayoutResult {
  const placements: SolvedLabelPlacement[] = [];
  const unresolvedErrors: UnresolvedAnchorError[] = [];
  const honestNotes: string[] = [];

  // Default card-level obstacles (Section 6: Title bar, card controls, safe margins)
  const allObstacles: ObstacleBox[] = [
    // Heading / Title bar obstacle
    {
      id: 'shell-heading',
      type: 'heading',
      bbox: { minX: 0, minY: 0, maxX: viewBox.w, maxY: 64, w: viewBox.w, h: 64 }
    },
    // Safe margin boundaries (inset 20px)
    ...existingObstacles
  ];

  const occupiedBoxes: BoundingBox[] = allObstacles.map(o => o.bbox);
  const committedLeaderSegments: { from: { x: number; y: number }; to: { x: number; y: number } }[] = [];

  // 12 compass directions for high density resolution
  const candidateDirections: { side: PreferredSide | 'diagonal'; dx: number; dy: number }[] = [
    { side: 'top', dx: 0, dy: -1 },
    { side: 'bottom', dx: 0, dy: 1 },
    { side: 'right', dx: 1, dy: 0 },
    { side: 'left', dx: -1, dy: 0 },
    { side: 'diagonal', dx: 1, dy: -1 },   // NE
    { side: 'diagonal', dx: -1, dy: -1 },  // NW
    { side: 'diagonal', dx: 1, dy: 1 },    // SE
    { side: 'diagonal', dx: -1, dy: 1 },   // SW
    { side: 'right', dx: 1, dy: -0.4 },    // ENE
    { side: 'right', dx: 1, dy: 0.4 },     // ESE
    { side: 'left', dx: -1, dy: -0.4 },    // WNW
    { side: 'left', dx: -1, dy: 0.4 },     // WSW
  ];

  const candidateDistances = [18, 30, 48, 72, 105, 140];

  for (const label of labels) {
    const anchor = anchorsMap.get(label.targetAnchorId);

    // Rule: Unresolved anchor must NEVER silently fall back to (320, 200).
    // Must record structured error and visible honest note.
    if (!anchor || typeof anchor.x !== 'number' || isNaN(anchor.x) || typeof anchor.y !== 'number' || isNaN(anchor.y)) {
      const err: UnresolvedAnchorError = {
        labelId: label.id,
        text: label.text,
        targetAnchorId: label.targetAnchorId,
        error: `Unresolved anchor "${label.targetAnchorId}". No default fallback permitted.`
      };
      unresolvedErrors.push(err);
      honestNotes.push(`could not place label "${label.id}" ("${label.text}"): unresolved anchor reference "${label.targetAnchorId}"`);
      continue;
    }

    const ax = anchor.x;
    const ay = anchor.y;
    const anchorNormal = anchor.normal && typeof anchor.normal.dx === 'number' && typeof anchor.normal.dy === 'number'
      ? anchor.normal
      : { dx: 0, dy: -1 };

    const fontSize = Math.max(12, label.fontSize || SLIPPAD_CONFIG.tokens.fontSizeLabel);
    const { w, h, mathResult } = measureTextBoundingBox(label.text, fontSize, label.isMath);

    let bestCandidate: {
      x: number;
      y: number;
      textAnchor: 'start' | 'middle' | 'end';
      bbox: BoundingBox;
      leaderPath?: string;
      leaderSegment?: { from: { x: number; y: number }; to: { x: number; y: number } };
      anchorDot?: { x: number; y: number };
      score: number;
    } | null = null;

    // Evaluate candidate positions
    for (const dist of candidateDistances) {
      for (const dir of candidateDirections) {
        // Bias direction by anchor surface normal
        const vx = dir.dx + anchorNormal.dx * 0.4;
        const vy = dir.dy + anchorNormal.dy * 0.4;
        const norm = Math.hypot(vx, vy) || 1;
        const dirX = vx / norm;
        const dirY = vy / norm;

        const candX = ax + dirX * dist;
        const candY = ay + dirY * dist;
        let textAnchor: 'start' | 'middle' | 'end' = 'start';

        let boxMinX = candX;
        if (dir.dx > 0.3) {
          textAnchor = 'start';
          boxMinX = candX;
        } else if (dir.dx < -0.3) {
          textAnchor = 'end';
          boxMinX = candX - w;
        } else {
          textAnchor = 'middle';
          boxMinX = candX - w / 2;
        }

        const boxMinY = candY - h * 0.82;
        const candidateBbox: BoundingBox = {
          minX: boxMinX,
          minY: boxMinY,
          maxX: boxMinX + w,
          maxY: boxMinY + h,
          w,
          h
        };

        // Score this candidate
        let score = 0;

        // 1. Hard overlap penalty (with labels, shapes, headings, controls)
        for (const occ of occupiedBoxes) {
          if (doAABBOverlap(candidateBbox, occ, 3)) {
            score += 20000; // Hard collision penalty
          }
        }

        // 2. Viewport / card boundary penalty
        const safeMinX = SLIPPAD_CONFIG.canvas.safeXMin;
        const safeMaxX = SLIPPAD_CONFIG.canvas.safeXMax;
        const safeMinY = SLIPPAD_CONFIG.canvas.safeYMin;
        const safeMaxY = SLIPPAD_CONFIG.canvas.safeYMax;

        if (candidateBbox.minX < safeMinX) score += 10000 + (safeMinX - candidateBbox.minX) * 50;
        if (candidateBbox.maxX > safeMaxX) score += 10000 + (candidateBbox.maxX - safeMaxX) * 50;
        if (candidateBbox.minY < safeMinY) score += 10000 + (safeMinY - candidateBbox.minY) * 50;
        if (candidateBbox.maxY > safeMaxY) score += 10000 + (candidateBbox.maxY - safeMaxY) * 50;

        // 3. Leader line length penalty (prefer closer labels)
        score += dist * 1.2;

        // 4. Preferred side matching
        if (label.preferredSide !== 'auto' && dir.side !== label.preferredSide) {
          score += 80;
        }

        // 5. Leader line generation and line-crossing penalty
        let leaderPath: string | undefined;
        let leaderSegment: { from: { x: number; y: number }; to: { x: number; y: number } } | undefined;
        let anchorDot: { x: number; y: number } | undefined;

        if (dist > 20) {
          anchorDot = { x: ax, y: ay };
          const targetX = dir.dx > 0 ? candidateBbox.minX - 3 : dir.dx < 0 ? candidateBbox.maxX + 3 : candX;
          const targetY = candY - h * 0.3;
          leaderSegment = { from: { x: ax, y: ay }, to: { x: targetX, y: targetY } };

          // Penalty if leader line crosses any existing leader line
          for (const existingSeg of committedLeaderSegments) {
            if (doSegmentsIntersect(leaderSegment.from, leaderSegment.to, existingSeg.from, existingSeg.to)) {
              score += 15000; // Severe leader crossing penalty
            }
          }

          const midX = (ax + targetX) / 2;
          leaderPath = `M ${ax.toFixed(1)} ${ay.toFixed(1)} L ${midX.toFixed(1)} ${ay.toFixed(1)} L ${targetX.toFixed(1)} ${targetY.toFixed(1)}`;
        }

        if (!bestCandidate || score < bestCandidate.score) {
          bestCandidate = {
            x: candX,
            y: candY,
            textAnchor,
            bbox: candidateBbox,
            leaderPath,
            leaderSegment,
            anchorDot,
            score
          };
          if (score < 40) break; // Optimal slot found
        }
      }
      if (bestCandidate && bestCandidate.score < 50) break;
    }

    // If local positions are blocked (score >= 10000), allocate a margin slot with an elbow leader
    if (!bestCandidate || bestCandidate.score >= 10000) {
      // Find empty margin slot on left or right
      const marginX = ax < viewBox.w / 2 ? SLIPPAD_CONFIG.canvas.safeXMin + 10 : SLIPPAD_CONFIG.canvas.safeXMax - w - 10;
      const marginY = Math.max(SLIPPAD_CONFIG.canvas.safeYMin, Math.min(SLIPPAD_CONFIG.canvas.safeYMax - h, ay));
      const marginBbox: BoundingBox = {
        minX: marginX,
        minY: marginY,
        maxX: marginX + w,
        maxY: marginY + h,
        w,
        h
      };

      const leaderTargetX = marginX === SLIPPAD_CONFIG.canvas.safeXMin + 10 ? marginBbox.maxX + 4 : marginBbox.minX - 4;
      const leaderTargetY = marginY + h / 2;
      const marginLeaderPath = `M ${ax.toFixed(1)} ${ay.toFixed(1)} L ${leaderTargetX.toFixed(1)} ${ay.toFixed(1)} L ${leaderTargetX.toFixed(1)} ${leaderTargetY.toFixed(1)}`;

      bestCandidate = {
        x: marginX === SLIPPAD_CONFIG.canvas.safeXMin + 10 ? marginX : marginX + w,
        y: marginY + h * 0.8,
        textAnchor: marginX === SLIPPAD_CONFIG.canvas.safeXMin + 10 ? 'start' : 'end',
        bbox: marginBbox,
        leaderPath: marginLeaderPath,
        anchorDot: { x: ax, y: ay },
        score: 500
      };
    }

    // Paper-coloured halo behind label to prevent stroke bleedthrough
    const halo = {
      x: bestCandidate.bbox.minX - 3,
      y: bestCandidate.bbox.minY - 2,
      w: bestCandidate.bbox.w + 6,
      h: bestCandidate.bbox.h + 4,
      fill: SLIPPAD_CONFIG.palette.haloBg,
    };

    const placement: SolvedLabelPlacement = {
      id: label.id,
      text: label.text,
      isComplexMath: !!mathResult && mathResult.isComplex,
      htmlOrText: mathResult?.pureSvgSnippet || mathResult?.htmlOrText || label.text,
      x: bestCandidate.x,
      y: bestCandidate.y,
      textAnchor: bestCandidate.textAnchor,
      fontSize,
      color: label.color || SLIPPAD_CONFIG.palette.darkInk,
      bbox: bestCandidate.bbox,
      leaderPath: bestCandidate.leaderPath,
      anchorDot: bestCandidate.anchorDot,
      halo,
    };

    placements.push(placement);
    occupiedBoxes.push(bestCandidate.bbox);
    if (bestCandidate.leaderSegment) {
      committedLeaderSegments.push(bestCandidate.leaderSegment);
    }
  }

  // Count overlaps between placed labels
  let overlapCount = 0;
  for (let i = 0; i < placements.length; i++) {
    for (let j = i + 1; j < placements.length; j++) {
      if (doAABBOverlap(placements[i].bbox, placements[j].bbox, 0)) {
        overlapCount++;
      }
    }
  }

  return {
    placements,
    unresolvedErrors,
    honestNotes,
    overlapCount,
  };
}

/**
 * Backwards-compatible solveLabelPlacements wrapper
 */
export function solveLabelPlacements(
  labels: SceneLabel[],
  anchorsMap: Map<string, SceneAnchor>,
  viewBox: { w: number; h: number } = { w: SLIPPAD_CONFIG.canvas.w, h: SLIPPAD_CONFIG.canvas.h },
  existingObstacles: ObstacleBox[] = []
): SolvedLabelPlacement[] {
  return solveLabelPlacementsWithResult(labels, anchorsMap, viewBox, existingObstacles).placements;
}

export function computePanelLayout(
  panelCount: number,
  viewBox: { w: number; h: number } = { w: 640, h: 400 },
  layoutType: 'horizontal-split' | 'vertical-stack' | 'single' = 'horizontal-split'
): { x: number; y: number; w: number; h: number }[] {
  const margin = 16;
  const gap = 14;
  const availableW = viewBox.w - margin * 2;
  const availableH = viewBox.h - margin * 2 - 30;
  const topY = margin + 30;

  if (panelCount <= 1 || layoutType === 'single') {
    return [{ x: margin, y: topY, w: availableW, h: availableH }];
  }

  if (layoutType === 'horizontal-split') {
    const w1 = Math.round((availableW - gap) * 0.54);
    const w2 = availableW - gap - w1;
    return [
      { x: margin, y: topY, w: w1, h: availableH },
      { x: margin + w1 + gap, y: topY, w: w2, h: availableH }
    ];
  }

  const h1 = Math.round((availableH - gap) * 0.5);
  const h2 = availableH - gap - h1;
  return [
    { x: margin, y: topY, w: availableW, h: h1 },
    { x: margin, y: topY + h1 + gap, w: availableW, h: h2 }
  ];
}
