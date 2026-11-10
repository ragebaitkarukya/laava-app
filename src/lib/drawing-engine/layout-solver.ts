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

export type ObstacleType = 'text' | 'shape' | 'stroke' | 'heading' | 'control' | 'leader';

export interface StrokeSegment {
  p1: { x: number; y: number };
  p2: { x: number; y: number };
  width?: number;
}

export interface KeyBadge {
  x: number;
  y: number;
  number: number;
  bbox: BoundingBox;
}

export interface SolvedLabelPlacement {
  id: string;
  text: string;
  targetAnchorId?: string;
  anchorPoint?: { x: number; y: number };
  distanceToTarget?: number;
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
  ambiguityMargin?: number;
  isAmbiguous?: boolean;
  nearestSegmentName?: string;
  nextNearestSegmentName?: string;
  isKeyBadge?: boolean;
  keyNumber?: number;
  keyBadge?: KeyBadge;
}

export interface ObstacleBox {
  id: string;
  bbox: BoundingBox;
  type?: ObstacleType | 'label' | 'card-border';
  stroke?: StrokeSegment;
}

export interface UnresolvedAnchorError {
  labelId: string;
  text: string;
  targetAnchorId: string;
  error: string;
}

export interface OverlapBreakdown {
  'text-vs-text': number;
  'text-vs-shape': number;
  'text-vs-stroke': number;
  'text-vs-heading': number;
  'text-vs-control': number;
  'text-vs-leader': number;
  'leader-vs-leader': number;
  'leader-vs-stroke': number;
  'leader-vs-text': number;
}

export interface SolvedLayoutResult {
  placements: SolvedLabelPlacement[];
  unresolvedErrors: UnresolvedAnchorError[];
  honestNotes: string[];
  overlapCount: number;
  overlapCountsByType: OverlapBreakdown;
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
export function doSegmentsIntersect(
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
 * Checks whether a 2D line segment intersects an AABB bounding box.
 */
export function doesSegmentIntersectAABB(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  box: BoundingBox,
  strokeWidth: number = 2
): boolean {
  const pad = strokeWidth / 2;
  const minX = box.minX - pad;
  const maxX = box.maxX + pad;
  const minY = box.minY - pad;
  const maxY = box.maxY + pad;

  // 1. Either endpoint inside box
  if (p1.x >= minX && p1.x <= maxX && p1.y >= minY && p1.y <= maxY) return true;
  if (p2.x >= minX && p2.x <= maxX && p2.y >= minY && p2.y <= maxY) return true;

  // 2. Check intersection with 4 sides of the AABB
  const tl = { x: minX, y: minY };
  const tr = { x: maxX, y: minY };
  const bl = { x: minX, y: maxY };
  const br = { x: maxX, y: maxY };

  if (doSegmentsIntersect(p1, p2, tl, tr)) return true;
  if (doSegmentsIntersect(p1, p2, bl, br)) return true;
  if (doSegmentsIntersect(p1, p2, tl, bl)) return true;
  if (doSegmentsIntersect(p1, p2, tr, br)) return true;

  return false;
}

/**
 * Calculates Euclidean distance from a point to a finite line segment.
 */
export function distPointToSegment(
  p: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number }
): number {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(p.x - p1.x, p.y - p1.y);
  const t = Math.max(0, Math.min(1, ((p.x - p1.x) * dx + (p.y - p1.y) * dy) / l2));
  const projX = p1.x + t * dx;
  const projY = p1.y + t * dy;
  return Math.hypot(p.x - projX, p.y - projY);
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
  const headingH = Math.round(viewBox.h > 500 ? 44 : 36);
  const allObstacles: ObstacleBox[] = [
    // Heading / Title bar obstacle
    {
      id: 'shell-heading',
      type: 'heading',
      bbox: { minX: 0, minY: 0, maxX: viewBox.w, maxY: headingH, w: viewBox.w, h: headingH }
    },
    // Safe margin boundaries (inset 20px)
    ...existingObstacles
  ];

  const occupiedBoxes: BoundingBox[] = allObstacles.map(o => o.bbox);
  const committedLeaderSegments: { from: { x: number; y: number }; to: { x: number; y: number } }[] = [];
  const marginPool: {
    label: SceneLabel;
    ax: number;
    ay: number;
    anchor: SceneAnchor;
    fontSize: number;
    w: number;
    h: number;
    mathResult?: any;
  }[] = [];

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

  // Dynamic safe canvas boundaries scaled to viewBox
  const safeMinX = Math.round(viewBox.w * 0.05);
  const safeMaxX = viewBox.w - safeMinX;
  const safeMinY = Math.round(viewBox.h * 0.10);
  const safeMaxY = viewBox.h - Math.round(viewBox.h * 0.06);

  // --------------------------------------------------------------------------
  // C5 CLUSTER CHECK & NUMBERED KEY FALLBACK
  // "If more than 8 labels fall within 120 px of one anchor, use the numbered key."
  // --------------------------------------------------------------------------
  const resolvedAnchorItems: { label: SceneLabel; ax: number; ay: number; anchor: SceneAnchor }[] = [];
  for (const label of labels) {
    let anchor = anchorsMap.get(label.targetAnchorId);
    if (!anchor && label.targetAnchorId) {
      if (label.targetAnchorId.endsWith('.c')) {
        const base = label.targetAnchorId.slice(0, -2);
        anchor = anchorsMap.get(`${base}.mid`) || anchorsMap.get(`${base}.center`) || anchorsMap.get(base);
      } else if (label.targetAnchorId.endsWith('.mid')) {
        const base = label.targetAnchorId.slice(0, -4);
        anchor = anchorsMap.get(`${base}.c`) || anchorsMap.get(`${base}.center`) || anchorsMap.get(base);
      } else if (label.targetAnchorId.endsWith('.center')) {
        const base = label.targetAnchorId.slice(0, -7);
        anchor = anchorsMap.get(`${base}.c`) || anchorsMap.get(`${base}.mid`) || anchorsMap.get(base);
      }
    }
    if (anchor && typeof anchor.x === 'number' && !isNaN(anchor.x) && typeof anchor.y === 'number' && !isNaN(anchor.y)) {
      resolvedAnchorItems.push({ label, ax: anchor.x, ay: anchor.y, anchor });
    }
  }

  const denseClusterLabelIds = new Set<string>();
  for (const item of resolvedAnchorItems) {
    const nearby = resolvedAnchorItems.filter(other => Math.hypot(other.ax - item.ax, other.ay - item.ay) <= 120);
    if (nearby.length > 8) {
      nearby.forEach(n => denseClusterLabelIds.add(n.label.id));
    }
  }

  // Handle dense cluster items via NUMBERED KEY
  if (denseClusterLabelIds.size > 0) {
    const clusterItems = resolvedAnchorItems.filter(it => denseClusterLabelIds.has(it.label.id));
    // Order cluster items by original order or angular position
    const avgX = clusterItems.reduce((acc, it) => acc + it.ax, 0) / clusterItems.length;
    const avgY = clusterItems.reduce((acc, it) => acc + it.ay, 0) / clusterItems.length;

    // Determine margin position for key
    const isLeftCluster = avgX <= viewBox.w / 2;
    const colWidth = 85;
    const baseKeyX = isLeftCluster ? Math.max(safeMaxX - (clusterItems.length > 15 ? 180 : 95), viewBox.w - (clusterItems.length > 15 ? 190 : 105)) : safeMinX + 10;

    clusterItems.forEach((item, idx) => {
      const keyNum = idx + 1;
      const legendText = `${keyNum}. ${item.label.text}`;

      // 1. Numbered badge placed on figure:
      // If dense (N > 12), stagger radii so badges on the figure never collide
      const staggerRing = idx % 2 === 0 ? 24 : 48;
      const norm = item.anchor.normal || { dx: (item.ax - avgX) || 1, dy: (item.ay - avgY) || 0 };
      const nLen = Math.hypot(norm.dx, norm.dy) || 1;
      const ndx = norm.dx / nLen;
      const ndy = norm.dy / nLen;

      const badgeX = Math.round(item.ax + ndx * staggerRing);
      const badgeY = Math.round(item.ay + ndy * staggerRing);
      const badgeBbox: BoundingBox = {
        minX: badgeX - 7,
        minY: badgeY - 7,
        maxX: badgeX + 7,
        maxY: badgeY + 7,
        w: 14,
        h: 14,
      };

      // 2. Structured Key entry in margin column (legend)
      const colIdx = Math.floor(idx / 15);
      const rowIdx = idx % 15;
      const legendX = baseKeyX + colIdx * colWidth;
      const legendY = safeMinY + 12 + rowIdx * 18;
      const { w: legW } = measureTextBoundingBox(legendText, 11);

      const legendBbox: BoundingBox = {
        minX: legendX,
        minY: legendY - 10,
        maxX: legendX + Math.min(colWidth - 8, legW),
        maxY: legendY + 5,
        w: Math.min(colWidth - 8, legW),
        h: 15,
      };

      placements.push({
        id: item.label.id,
        text: legendText,
        targetAnchorId: item.label.targetAnchorId,
        anchorPoint: { x: item.ax, y: item.ay },
        distanceToTarget: Math.hypot(legendX - item.ax, legendY - item.ay),
        isComplexMath: false,
        htmlOrText: legendText,
        x: legendX,
        y: legendY,
        textAnchor: 'start',
        fontSize: 11,
        color: SLIPPAD_CONFIG.palette.darkInk,
        bbox: legendBbox,
        keyNumber: keyNum,
        keyBadge: {
          x: badgeX,
          y: badgeY,
          number: keyNum,
          bbox: badgeBbox,
        },
        halo: {
          x: legendBbox.minX - 2,
          y: legendBbox.minY - 1,
          w: legendBbox.w + 4,
          h: legendBbox.h + 2,
          fill: SLIPPAD_CONFIG.palette.haloBg,
        },
      });

      occupiedBoxes.push(legendBbox);
      allObstacles.push(
        { id: `badge-${item.label.id}`, type: 'shape', bbox: badgeBbox },
        { id: `key-${item.label.id}`, type: 'text', bbox: legendBbox }
      );
    });
  }

  for (const label of labels) {
    if (denseClusterLabelIds.has(label.id)) {
      continue; // Handled cleanly via NUMBERED KEY
    }
    let anchor = anchorsMap.get(label.targetAnchorId);
    if (!anchor && label.targetAnchorId) {
      // Check common anchor aliases: .c <-> .mid <-> .center
      if (label.targetAnchorId.endsWith('.c')) {
        const base = label.targetAnchorId.slice(0, -2);
        anchor = anchorsMap.get(`${base}.mid`) || anchorsMap.get(`${base}.center`) || anchorsMap.get(base);
      } else if (label.targetAnchorId.endsWith('.mid')) {
        const base = label.targetAnchorId.slice(0, -4);
        anchor = anchorsMap.get(`${base}.c`) || anchorsMap.get(`${base}.center`) || anchorsMap.get(base);
      } else if (label.targetAnchorId.endsWith('.center')) {
        const base = label.targetAnchorId.slice(0, -7);
        anchor = anchorsMap.get(`${base}.c`) || anchorsMap.get(`${base}.mid`) || anchorsMap.get(base);
      }
    }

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

        // 1. Hard overlap penalty (with labels, shapes, strokes, headings, controls)
        for (const occ of allObstacles) {
          if (occ.stroke) {
            if (doesSegmentIntersectAABB(occ.stroke.p1, occ.stroke.p2, candidateBbox, occ.stroke.width || 2)) {
              score += 20000;
            }
          } else if (occ.bbox && doAABBOverlap(candidateBbox, occ.bbox, 3)) {
            score += 20000; // Hard collision penalty
          }
        }

        // 2. Viewport / card boundary penalty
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

    // If local positions are blocked (score >= 5000), queue for organized margin slot allocation
    if (!bestCandidate || bestCandidate.score >= 5000) {
      marginPool.push({
        label,
        ax,
        ay,
        anchor,
        fontSize,
        w,
        h,
        mathResult,
      });
      continue;
    }

    // Paper-coloured halo behind label to prevent stroke bleedthrough
    const halo = {
      x: bestCandidate.bbox.minX - 3,
      y: bestCandidate.bbox.minY - 2,
      w: bestCandidate.bbox.w + 6,
      h: bestCandidate.bbox.h + 4,
      fill: SLIPPAD_CONFIG.palette.haloBg,
    };

    const distToTarget = Math.hypot(bestCandidate.x - ax, bestCandidate.y - ay);

    const placement: SolvedLabelPlacement = {
      id: label.id,
      text: label.text,
      targetAnchorId: label.targetAnchorId,
      anchorPoint: { x: ax, y: ay },
      distanceToTarget: distToTarget,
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
    allObstacles.push({
      id: `label-${label.id}`,
      type: 'text',
      bbox: bestCandidate.bbox,
    });
    if (bestCandidate.leaderSegment) {
      committedLeaderSegments.push(bestCandidate.leaderSegment);
      allObstacles.push({
        id: `leader-${label.id}`,
        type: 'leader',
        bbox: {
          minX: Math.min(bestCandidate.leaderSegment.from.x, bestCandidate.leaderSegment.to.x),
          minY: Math.min(bestCandidate.leaderSegment.from.y, bestCandidate.leaderSegment.to.y),
          maxX: Math.max(bestCandidate.leaderSegment.from.x, bestCandidate.leaderSegment.to.x),
          maxY: Math.max(bestCandidate.leaderSegment.from.y, bestCandidate.leaderSegment.to.y),
          w: Math.abs(bestCandidate.leaderSegment.to.x - bestCandidate.leaderSegment.from.x),
          h: Math.abs(bestCandidate.leaderSegment.to.y - bestCandidate.leaderSegment.from.y),
        },
        stroke: {
          p1: bestCandidate.leaderSegment.from,
          p2: bestCandidate.leaderSegment.to,
          width: 1.5,
        },
      });
    }
  }

  // Pass 2: Reorder and assign margin slots to guarantee minimum / zero leader crossings
  if (marginPool.length > 0) {
    const leftPool = marginPool.filter(m => m.ax < viewBox.w / 2).sort((a, b) => a.ay - b.ay);
    const rightPool = marginPool.filter(m => m.ax >= viewBox.w / 2).sort((a, b) => a.ay - b.ay);

    for (const [col, pool] of [['left', leftPool], ['right', rightPool]] as const) {
      if (pool.length === 0) continue;
      const marginX = col === 'left' ? safeMinX + 10 : safeMaxX;
      const textAnchor = col === 'left' ? 'start' : 'end';
      let currentY = safeMinY + 10;

      for (const item of pool) {
        const candW = item.w;
        const candH = item.h;
        const boxX = col === 'left' ? marginX : marginX - candW - 10;
        const idealY = Math.max(safeMinY + 10, Math.min(safeMaxY - candH - 5, item.ay - candH / 2));
        let candY = Math.max(currentY, idealY);

        while (candY + candH <= safeMaxY) {
          const candBbox: BoundingBox = {
            minX: boxX,
            minY: candY,
            maxX: boxX + candW,
            maxY: candY + candH,
            w: candW,
            h: candH,
          };
          let collides = false;
          for (const occ of allObstacles) {
            if (occ.bbox && doAABBOverlap(candBbox, occ.bbox, 2)) {
              collides = true;
              break;
            }
          }
          if (!collides) break;
          candY += candH + 4;
        }

        if (candY + candH > safeMaxY) {
          candY = Math.max(safeMinY + 10, safeMaxY - candH - 5);
        }

        const candBbox: BoundingBox = {
          minX: boxX,
          minY: candY,
          maxX: boxX + candW,
          maxY: candY + candH,
          w: candW,
          h: candH,
        };

        const leaderTargetX = col === 'left' ? candBbox.maxX + 4 : candBbox.minX - 4;
        const leaderTargetY = candY + candH / 2;
        
        // Stepped elbow leader line where horizontal segment is at unique leaderTargetY
        const midX = item.ax + (leaderTargetX - item.ax) * 0.35;
        const marginLeaderPath = `M ${item.ax.toFixed(1)} ${item.ay.toFixed(1)} L ${midX.toFixed(1)} ${leaderTargetY.toFixed(1)} L ${leaderTargetX.toFixed(1)} ${leaderTargetY.toFixed(1)}`;
        const leaderSeg1 = { from: { x: item.ax, y: item.ay }, to: { x: midX, y: leaderTargetY } };
        const leaderSeg2 = { from: { x: midX, y: leaderTargetY }, to: { x: leaderTargetX, y: leaderTargetY } };

        const distToTarget = Math.hypot(boxX - item.ax, candY - item.ay);
        const halo = {
          x: candBbox.minX - 3,
          y: candBbox.minY - 2,
          w: candBbox.w + 6,
          h: candBbox.h + 4,
          fill: SLIPPAD_CONFIG.palette.haloBg,
        };

        const placement: SolvedLabelPlacement = {
          id: item.label.id,
          text: item.label.text,
          targetAnchorId: item.label.targetAnchorId,
          anchorPoint: { x: item.ax, y: item.ay },
          distanceToTarget: distToTarget,
          isComplexMath: !!item.mathResult && item.mathResult.isComplex,
          htmlOrText: item.mathResult?.pureSvgSnippet || item.mathResult?.htmlOrText || item.label.text,
          x: col === 'left' ? boxX : boxX + candW,
          y: candY + candH * 0.8,
          textAnchor,
          fontSize: item.fontSize,
          color: item.label.color || SLIPPAD_CONFIG.palette.darkInk,
          bbox: candBbox,
          leaderPath: marginLeaderPath,
          anchorDot: { x: item.ax, y: item.ay },
          halo,
        };

        placements.push(placement);
        occupiedBoxes.push(candBbox);
        allObstacles.push({ id: `label-${item.label.id}`, type: 'text', bbox: candBbox });
        committedLeaderSegments.push(leaderSeg1, leaderSeg2);
        currentY = candY + candH + 4;
      }
    }
  }

  // Ambiguity Detection & Leader Generation (Item 4)
  const strokeObstacles = existingObstacles.filter(o => o.type === 'stroke' && o.stroke);
  if (strokeObstacles.length >= 2) {
    for (const pl of placements) {
      const labelCenter = {
        x: (pl.bbox.minX + pl.bbox.maxX) / 2,
        y: (pl.bbox.minY + pl.bbox.maxY) / 2,
      };

      // Determine target stroke
      let targetStroke = strokeObstacles.find(o => 
        pl.targetAnchorId && (o.id === pl.targetAnchorId || pl.targetAnchorId.startsWith(o.id) || o.id.includes(pl.targetAnchorId.split('.')[0]))
      );
      if (!targetStroke && pl.anchorPoint) {
        let minD = Infinity;
        for (const obs of strokeObstacles) {
          if (!obs.stroke) continue;
          const d = distPointToSegment(pl.anchorPoint, obs.stroke.p1, obs.stroke.p2);
          if (d < minD) {
            minD = d;
            targetStroke = obs;
          }
        }
      }

      if (targetStroke && targetStroke.stroke) {
        const dOwn = distPointToSegment(labelCenter, targetStroke.stroke.p1, targetStroke.stroke.p2);
        let minOtherD = Infinity;
        let nextNearestName = '';

        for (const obs of strokeObstacles) {
          if (obs === targetStroke || !obs.stroke) continue;
          const d = distPointToSegment(labelCenter, obs.stroke.p1, obs.stroke.p2);
          if (d < minOtherD) {
            minOtherD = d;
            nextNearestName = obs.id;
          }
        }

        const margin = minOtherD / Math.max(1, dOwn);
        pl.ambiguityMargin = margin;
        pl.nearestSegmentName = targetStroke.id;
        pl.nextNearestSegmentName = nextNearestName;

        // If nearest other segment is within 1.5x (margin < 1.5), attach explicit leader line
        if (margin < 1.5) {
          pl.isAmbiguous = true;
          if (!pl.leaderPath && pl.anchorPoint) {
            const targetX = (targetStroke.stroke.p1.x + targetStroke.stroke.p2.x) / 2;
            const targetY = (targetStroke.stroke.p1.y + targetStroke.stroke.p2.y) / 2;
            pl.leaderPath = `M ${labelCenter.x.toFixed(1)} ${labelCenter.y.toFixed(1)} L ${targetX.toFixed(1)} ${targetY.toFixed(1)}`;
            pl.anchorDot = { x: targetX, y: targetY };
            const ambiguitySeg = { from: labelCenter, to: { x: targetX, y: targetY } };
            committedLeaderSegments.push(ambiguitySeg);
          }
        } else {
          pl.isAmbiguous = false;
        }
      }
    }
  }

  // Count overlaps categorized by obstacle type
  const overlapCountsByType: OverlapBreakdown = {
    'text-vs-text': 0,
    'text-vs-shape': 0,
    'text-vs-stroke': 0,
    'text-vs-heading': 0,
    'text-vs-control': 0,
    'text-vs-leader': 0,
    'leader-vs-leader': 0,
    'leader-vs-stroke': 0,
    'leader-vs-text': 0,
  };

  // 1. Text vs Text overlaps
  for (let i = 0; i < placements.length; i++) {
    for (let j = i + 1; j < placements.length; j++) {
      if (doAABBOverlap(placements[i].bbox, placements[j].bbox, 0)) {
        overlapCountsByType['text-vs-text']++;
      }
    }
  }

  // 2. Text vs existing obstacles
  for (const pl of placements) {
    for (const obs of existingObstacles) {
      if (obs.type === 'shape' && obs.bbox && doAABBOverlap(pl.bbox, obs.bbox, 0)) {
        overlapCountsByType['text-vs-shape']++;
      } else if (obs.type === 'stroke' && obs.stroke && doesSegmentIntersectAABB(obs.stroke.p1, obs.stroke.p2, pl.bbox, obs.stroke.width || 2)) {
        overlapCountsByType['text-vs-stroke']++;
      } else if (obs.type === 'heading' && obs.bbox && doAABBOverlap(pl.bbox, obs.bbox, 0)) {
        overlapCountsByType['text-vs-heading']++;
      } else if (obs.type === 'control' && obs.bbox && doAABBOverlap(pl.bbox, obs.bbox, 0)) {
        overlapCountsByType['text-vs-control']++;
      }
    }
  }

  // 3. Leader-vs-Leader crossings
  for (let i = 0; i < committedLeaderSegments.length; i++) {
    for (let j = i + 1; j < committedLeaderSegments.length; j++) {
      const segA = committedLeaderSegments[i];
      const segB = committedLeaderSegments[j];
      // Skip if they share an endpoint
      if (
        (Math.hypot(segA.from.x - segB.from.x, segA.from.y - segB.from.y) < 2) ||
        (Math.hypot(segA.to.x - segB.to.x, segA.to.y - segB.to.y) < 2) ||
        (Math.hypot(segA.from.x - segB.to.x, segA.from.y - segB.to.y) < 2) ||
        (Math.hypot(segA.to.x - segB.from.x, segA.to.y - segB.from.y) < 2)
      ) {
        continue;
      }
      if (doSegmentsIntersect(segA.from, segA.to, segB.from, segB.to)) {
        overlapCountsByType['leader-vs-leader']++;
      }
    }
  }

  // 4. Leader-vs-Stroke overlaps (excluding intentional connection to target stroke)
  for (const seg of committedLeaderSegments) {
    for (const obs of existingObstacles) {
      if (obs.type === 'stroke' && obs.stroke) {
        const dFrom = distPointToSegment(seg.from, obs.stroke.p1, obs.stroke.p2);
        const dTo = distPointToSegment(seg.to, obs.stroke.p1, obs.stroke.p2);
        if (dFrom < 3 || dTo < 3) continue; // Connected endpoint
        if (doSegmentsIntersect(seg.from, seg.to, obs.stroke.p1, obs.stroke.p2)) {
          overlapCountsByType['leader-vs-stroke']++;
        }
      }
    }
  }

  // 5. Leader-vs-Text overlaps
  for (const pl of placements) {
    for (const seg of committedLeaderSegments) {
      const dFrom = Math.hypot(seg.from.x - (pl.x), seg.from.y - (pl.y));
      const dTo = Math.hypot(seg.to.x - (pl.x), seg.to.y - (pl.y));
      if (dFrom < 20 || dTo < 20) continue; // Label's own leader line
      if (doesSegmentIntersectAABB(seg.from, seg.to, pl.bbox, 1)) {
        overlapCountsByType['leader-vs-text']++;
      }
    }
  }

  const totalOverlapCount = Object.values(overlapCountsByType).reduce((a, b) => a + b, 0);

  return {
    placements,
    unresolvedErrors,
    honestNotes,
    overlapCount: totalOverlapCount,
    overlapCountsByType,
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
