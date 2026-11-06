/**
 * Laava Generic Parametric Geometry Generators (Amendment A)
 * 
 * Generates technical, mathematical, anatomical, and physical drawing paths
 * from generic numeric primitives. NEVER subject-named.
 * Uses deterministic PRNG seed for reproducible hand-drawn nuances.
 */

import type { SceneAnchor } from './types.ts';

// Deterministic Pseudo-Random Number Generator (Linear Congruential Generator)
function createPRNG(seed: number = 42) {
  let s = Math.abs(seed) % 2147483647;
  if (s === 0) s = 1;
  return function next() {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646; // [0, 1)
  };
}

/**
 * 1. branchingTree: Generates an organic or hierarchical branching structure.
 * Used for: dendrite arbors, vascular trees, decision trees, lightning, river deltas.
 */
export function generateBranchingTree(
  start: { x: number; y: number },
  angleRad: number,
  initialLength: number,
  depth: number,
  branchAngleRad: number = 0.5,
  taper: number = 0.72,
  seed: number = 101
): { paths: string[]; anchors: SceneAnchor[] } {
  const rand = createPRNG(seed);
  const paths: string[] = [];
  const anchors: SceneAnchor[] = [];

  function branch(
    origin: { x: number; y: number },
    currAngle: number,
    len: number,
    currentDepth: number,
    branchId: string
  ) {
    if (currentDepth <= 0 || len < 4) {
      anchors.push({
        id: `branchTip.${branchId}`,
        x: origin.x,
        y: origin.y,
        normal: { dx: Math.cos(currAngle), dy: Math.sin(currAngle) },
      });
      return;
    }

    // Jittered control points for natural curvature
    const midLen = len * 0.5;
    const curveDeviation = (rand() - 0.5) * 0.35;
    const cpX = origin.x + midLen * Math.cos(currAngle + curveDeviation);
    const cpY = origin.y + midLen * Math.sin(currAngle + curveDeviation);

    const endX = origin.x + len * Math.cos(currAngle);
    const endY = origin.y + len * Math.sin(currAngle);

    paths.push(`M ${origin.x.toFixed(1)} ${origin.y.toFixed(1)} Q ${cpX.toFixed(1)} ${cpY.toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)}`);

    // Fork into 2 or 3 branches
    const forkCount = rand() > 0.85 && currentDepth > 1 ? 3 : 2;
    const nextLen = len * (taper + (rand() - 0.5) * 0.1);

    if (forkCount === 2) {
      const angle1 = currAngle - branchAngleRad * (0.8 + rand() * 0.4);
      const angle2 = currAngle + branchAngleRad * (0.8 + rand() * 0.4);
      branch({ x: endX, y: endY }, angle1, nextLen, currentDepth - 1, `${branchId}.L`);
      branch({ x: endX, y: endY }, angle2, nextLen, currentDepth - 1, `${branchId}.R`);
    } else {
      const angle1 = currAngle - branchAngleRad;
      const angle2 = currAngle;
      const angle3 = currAngle + branchAngleRad;
      branch({ x: endX, y: endY }, angle1, nextLen * 0.9, currentDepth - 1, `${branchId}.1`);
      branch({ x: endX, y: endY }, angle2, nextLen, currentDepth - 1, `${branchId}.2`);
      branch({ x: endX, y: endY }, angle3, nextLen * 0.9, currentDepth - 1, `${branchId}.3`);
    }
  }

  branch(start, angleRad, initialLength, depth, 'root');
  return { paths, anchors };
}

/**
 * 2. closedOrganicBlob: Generates a smooth, closed organic perimeter.
 * Used for: soma/cell bodies, organelles, amoeba silhouettes, irregular blobs.
 */
export function generateClosedOrganicBlob(
  center: { x: number; y: number },
  radius: number,
  irregularity: number = 0.25,
  spikiness: number = 0.2,
  pointsCount: number = 10,
  seed: number = 202
): { path: string; anchors: SceneAnchor[] } {
  const rand = createPRNG(seed);
  const points: { x: number; y: number }[] = [];
  const anchors: SceneAnchor[] = [
    { id: 'center', x: center.x, y: center.y, normal: { dx: 0, dy: -1 } }
  ];

  const angleStep = (Math.PI * 2) / pointsCount;
  for (let i = 0; i < pointsCount; i++) {
    const angle = i * angleStep;
    const rVariation = 1 + (rand() - 0.5) * irregularity + Math.sin(angle * 3) * spikiness * 0.5;
    const r = Math.max(radius * 0.4, radius * rVariation);
    const px = center.x + r * Math.cos(angle);
    const py = center.y + r * Math.sin(angle);
    points.push({ x: px, y: py });

    // Major compass anchors
    if (i % Math.floor(pointsCount / 4) === 0) {
      anchors.push({
        id: `lobe.${i}`,
        x: px,
        y: py,
        normal: { dx: Math.cos(angle), dy: Math.sin(angle) }
      });
    }
  }

  // Generate smooth closed Catmull-Rom spline as SVG cubic Beziers
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  d += ' Z';

  return { path: d, anchors };
}

/**
 * 3. segmentedTubeAlongPath: Generates segmented rounded sheaths along a guide curve.
 * Used for: myelinated axon segments, sausage chains, segmented worm bodies, beaded structures.
 */
export function generateSegmentedTubeAlongPath(
  pathPoints: { x: number; y: number }[],
  segmentLength: number = 44,
  gapLength: number = 8,
  radius: number = 11,
  _seed: number = 303
): { paths: string[]; nodeGaps: SceneAnchor[]; segmentAnchors: SceneAnchor[] } {
  const paths: string[] = [];
  const nodeGaps: SceneAnchor[] = [];
  const segmentAnchors: SceneAnchor[] = [];

  // Compute cumulative length along path points
  const segments: { p1: { x: number; y: number }; p2: { x: number; y: number }; len: number }[] = [];
  let totalPathLen = 0;
  for (let i = 0; i < pathPoints.length - 1; i++) {
    const dx = pathPoints[i + 1].x - pathPoints[i].x;
    const dy = pathPoints[i + 1].y - pathPoints[i].y;
    const len = Math.hypot(dx, dy);
    segments.push({ p1: pathPoints[i], p2: pathPoints[i + 1], len });
    totalPathLen += len;
  }

  // Interpolate position along path
  function getPointAndTangentAtDistance(dist: number): { pt: { x: number; y: number }; nx: number; ny: number; tx: number; ty: number } {
    let accumulated = 0;
    for (const seg of segments) {
      if (accumulated + seg.len >= dist || seg === segments[segments.length - 1]) {
        const t = Math.max(0, Math.min(1, (dist - accumulated) / (seg.len || 1)));
        const x = seg.p1.x + t * (seg.p2.x - seg.p1.x);
        const y = seg.p1.y + t * (seg.p2.y - seg.p1.y);
        const tx = (seg.p2.x - seg.p1.x) / (seg.len || 1);
        const ty = (seg.p2.y - seg.p1.y) / (seg.len || 1);
        return { pt: { x, y }, nx: -ty, ny: tx, tx, ty };
      }
      accumulated += seg.len;
    }
    const last = segments[segments.length - 1];
    return { pt: last.p2, nx: 0, ny: 1, tx: 1, ty: 0 };
  }

  let currentDist = 0;
  let segIndex = 0;

  while (currentDist + segmentLength <= totalPathLen) {
    const startInfo = getPointAndTangentAtDistance(currentDist);
    const midInfo = getPointAndTangentAtDistance(currentDist + segmentLength / 2);
    const endInfo = getPointAndTangentAtDistance(currentDist + segmentLength);

    // Segment capsule path
    const p1_top = { x: startInfo.pt.x + startInfo.nx * radius, y: startInfo.pt.y + startInfo.ny * radius };
    const p1_bot = { x: startInfo.pt.x - startInfo.nx * radius, y: startInfo.pt.y - startInfo.ny * radius };
    const p2_top = { x: endInfo.pt.x + endInfo.nx * radius, y: endInfo.pt.y + endInfo.ny * radius };
    const p2_bot = { x: endInfo.pt.x - endInfo.nx * radius, y: endInfo.pt.y - endInfo.ny * radius };

    const capsuleD = `
      M ${p1_top.x.toFixed(1)} ${p1_top.y.toFixed(1)}
      L ${p2_top.x.toFixed(1)} ${p2_top.y.toFixed(1)}
      A ${radius} ${radius} 0 0 1 ${p2_bot.x.toFixed(1)} ${p2_bot.y.toFixed(1)}
      L ${p1_bot.x.toFixed(1)} ${p1_bot.y.toFixed(1)}
      A ${radius} ${radius} 0 0 1 ${p1_top.x.toFixed(1)} ${p1_top.y.toFixed(1)}
      Z
    `.replace(/\s+/g, ' ').trim();

    paths.push(capsuleD);

    segmentAnchors.push({
      id: `segment.${segIndex}`,
      x: midInfo.pt.x,
      y: midInfo.pt.y - radius - 6,
      normal: { dx: midInfo.nx, dy: midInfo.ny },
    });

    currentDist += segmentLength;

    // Node gap between segments (e.g. Node of Ranvier)
    if (currentDist + gapLength <= totalPathLen) {
      const gapInfo = getPointAndTangentAtDistance(currentDist + gapLength / 2);
      nodeGaps.push({
        id: `nodeGap.${segIndex}`,
        x: gapInfo.pt.x,
        y: gapInfo.pt.y,
        normal: { dx: gapInfo.nx, dy: gapInfo.ny },
      });
      currentDist += gapLength;
    }
    segIndex++;
  }

  return { paths, nodeGaps, segmentAnchors };
}

/**
 * 4. functionPlot: Generates calibrated Cartesian axes and mathematical function curve.
 * Used for: action potential V_m(t), resonance curves, calculus integrals, economics supply/demand.
 */
export function generateFunctionPlot(
  fn: (x: number) => number,
  xDomain: [number, number],
  yDomain: [number, number],
  viewport: { x: number; y: number; w: number; h: number },
  options: {
    samples?: number;
    xTicks?: number[];
    yTicks?: number[];
    xLabel?: string;
    yLabel?: string;
    shadeAreaUnderCurve?: boolean;
    integralLimits?: [number, number];
  } = {}
): {
  curvePath: string;
  shadedPath?: string;
  axesPaths: string[];
  ticks: { x: number; y: number; label: string; axis: 'x' | 'y' }[];
  anchors: SceneAnchor[];
} {
  const {
    samples = 60,
    xTicks = [],
    yTicks = [],
    xLabel: _xLabel = 't',
    yLabel: _yLabel = 'V',
    shadeAreaUnderCurve = false,
    integralLimits,
  } = options;

  const [xMin, xMax] = xDomain;
  const [yMin, yMax] = yDomain;
  const { x: vx, y: vy, w: vw, h: vh } = viewport;

  // Coordinate mapper: math (x, y) -> SVG canvas pixels
  function mapX(x: number) {
    return vx + ((x - xMin) / (xMax - xMin)) * vw;
  }
  function mapY(y: number) {
    return vy + vh - ((y - yMin) / (yMax - yMin)) * vh; // Invert for SVG y-down
  }

  // 1. Axes
  const axesPaths: string[] = [];
  const originPxX = mapX(Math.max(xMin, Math.min(xMax, 0)));
  const originPxY = mapY(Math.max(yMin, Math.min(yMax, 0)));

  // X-Axis line
  axesPaths.push(`M ${vx} ${originPxY.toFixed(1)} L ${(vx + vw + 10).toFixed(1)} ${originPxY.toFixed(1)}`);
  // Y-Axis line
  axesPaths.push(`M ${originPxX.toFixed(1)} ${(vy + vh).toFixed(1)} L ${originPxX.toFixed(1)} ${(vy - 10).toFixed(1)}`);

  // 2. Ticks
  const ticks: { x: number; y: number; label: string; axis: 'x' | 'y' }[] = [];
  for (const xt of xTicks) {
    const px = mapX(xt);
    axesPaths.push(`M ${px.toFixed(1)} ${(originPxY - 3).toFixed(1)} L ${px.toFixed(1)} ${(originPxY + 3).toFixed(1)}`);
    ticks.push({ x: px, y: originPxY + 14, label: xt.toString(), axis: 'x' });
  }
  for (const yt of yTicks) {
    const py = mapY(yt);
    axesPaths.push(`M ${(originPxX - 3).toFixed(1)} ${py.toFixed(1)} L ${(originPxX + 3).toFixed(1)} ${py.toFixed(1)}`);
    ticks.push({ x: originPxX - 8, y: py + 4, label: yt.toString(), axis: 'y' });
  }

  // 3. Sample function curve
  const points: { x: number; y: number; mathX: number; mathY: number }[] = [];
  const dx = (xMax - xMin) / samples;
  let maxYPoint = { x: 0, y: 0, mathX: 0, mathY: -Infinity };
  let minYPoint = { x: 0, y: 0, mathX: 0, mathY: Infinity };

  for (let i = 0; i <= samples; i++) {
    const mx = xMin + i * dx;
    const my = fn(mx);
    const px = mapX(mx);
    const py = mapY(my);
    const pt = { x: px, y: py, mathX: mx, mathY: my };
    points.push(pt);

    if (my > maxYPoint.mathY) maxYPoint = pt;
    if (my < minYPoint.mathY) minYPoint = pt;
  }

  let curvePath = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length; i++) {
    curvePath += ` L ${points[i].x.toFixed(1)} ${points[i].y.toFixed(1)}`;
  }

  // 4. Shaded area (for integrals)
  let shadedPath: string | undefined;
  if (shadeAreaUnderCurve && integralLimits) {
    const [limA, limB] = integralLimits;
    const subset = points.filter(p => p.mathX >= limA - 0.001 && p.mathX <= limB + 0.001);
    if (subset.length >= 2) {
      const bottomA = { x: subset[0].x, y: originPxY };
      const bottomB = { x: subset[subset.length - 1].x, y: originPxY };
      shadedPath = `M ${bottomA.x.toFixed(1)} ${bottomA.y.toFixed(1)}`;
      for (const p of subset) {
        shadedPath += ` L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
      }
      shadedPath += ` L ${bottomB.x.toFixed(1)} ${bottomB.y.toFixed(1)} Z`;
    }
  }

  // 5. Anchors at key curve locations
  const anchors: SceneAnchor[] = [
    { id: 'plot.origin', x: originPxX, y: originPxY, normal: { dx: -1, dy: 1 } },
    { id: 'plot.peak', x: maxYPoint.x, y: maxYPoint.y, normal: { dx: 0, dy: -1 } },
    { id: 'plot.trough', x: minYPoint.x, y: minYPoint.y, normal: { dx: 0, dy: 1 } },
    { id: 'plot.start', x: points[0].x, y: points[0].y, normal: { dx: -1, dy: 0 } },
    { id: 'plot.end', x: points[points.length - 1].x, y: points[points.length - 1].y, normal: { dx: 1, dy: 0 } },
  ];

  return { curvePath, shadedPath, axesPaths, ticks, anchors };
}

/**
 * 5. dimensionLine: Generates calibrated dimension guides with ticks and arrows.
 */
export function generateDimensionLine(
  start: { x: number; y: number },
  end: { x: number; y: number },
  offset: number = 20
): { linePath: string; extensionPaths: string[]; midAnchor: SceneAnchor } {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;

  const sOff = { x: start.x + nx * offset, y: start.y + ny * offset };
  const eOff = { x: end.x + nx * offset, y: end.y + ny * offset };

  const linePath = `M ${sOff.x.toFixed(1)} ${sOff.y.toFixed(1)} L ${eOff.x.toFixed(1)} ${eOff.y.toFixed(1)}`;
  const extensionPaths = [
    `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} L ${(sOff.x + nx * 4).toFixed(1)} ${(sOff.y + ny * 4).toFixed(1)}`,
    `M ${end.x.toFixed(1)} ${end.y.toFixed(1)} L ${(eOff.x + nx * 4).toFixed(1)} ${(eOff.y + ny * 4).toFixed(1)}`
  ];

  const midAnchor: SceneAnchor = {
    id: 'dimension.mid',
    x: (sOff.x + eOff.x) / 2,
    y: (sOff.y + eOff.y) / 2,
    normal: { dx: nx, dy: ny }
  };

  return { linePath, extensionPaths, midAnchor };
}

/**
 * 6. angleArc: Generates precise circular arc between two rays.
 */
export function generateAngleArc(
  vertex: { x: number; y: number },
  armA: { x: number; y: number },
  armB: { x: number; y: number },
  radius: number = 24
): { arcPath: string; bisectorAnchor: SceneAnchor } {
  const a1 = Math.atan2(armA.y - vertex.y, armA.x - vertex.x);
  const a2 = Math.atan2(armB.y - vertex.y, armB.x - vertex.x);

  let diff = a2 - a1;
  while (diff < 0) diff += Math.PI * 2;
  while (diff >= Math.PI * 2) diff -= Math.PI * 2;

  const sweepFlag = diff < Math.PI ? 1 : 0;

  const startPt = { x: vertex.x + radius * Math.cos(a1), y: vertex.y + radius * Math.sin(a1) };
  const endPt = { x: vertex.x + radius * Math.cos(a1 + diff), y: vertex.y + radius * Math.sin(a1 + diff) };

  const arcPath = `M ${startPt.x.toFixed(1)} ${startPt.y.toFixed(1)} A ${radius} ${radius} 0 0 ${sweepFlag} ${endPt.x.toFixed(1)} ${endPt.y.toFixed(1)}`;

  const midAngle = a1 + (diff < Math.PI ? diff / 2 : diff / 2 + Math.PI);
  const bisectorAnchor: SceneAnchor = {
    id: 'angle.bisector',
    x: vertex.x + (radius + 8) * Math.cos(midAngle),
    y: vertex.y + (radius + 8) * Math.sin(midAngle),
    normal: { dx: Math.cos(midAngle), dy: Math.sin(midAngle) }
  };

  return { arcPath, bisectorAnchor };
}

/**
 * 7. gear: Generates mechanical gear teeth.
 */
export function generateGear(
  center: { x: number; y: number },
  radius: number = 40,
  teeth: number = 8,
  toothDepth: number = 8,
  holeRadius: number = 10
): { path: string; centerAnchor: SceneAnchor } {
  let d = '';
  const totalSteps = teeth * 4;
  const angleStep = (Math.PI * 2) / totalSteps;

  for (let i = 0; i < totalSteps; i++) {
    const angle = i * angleStep;
    const isTooth = i % 4 === 1 || i % 4 === 2;
    const r = isTooth ? radius + toothDepth : radius;
    const x = center.x + r * Math.cos(angle);
    const y = center.y + r * Math.sin(angle);
    if (i === 0) d += `M ${x.toFixed(1)} ${y.toFixed(1)}`;
    else d += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  d += ' Z';

  // Inner shaft hole
  if (holeRadius > 0) {
    d += ` M ${(center.x - holeRadius).toFixed(1)} ${center.y.toFixed(1)} A ${holeRadius} ${holeRadius} 0 1 0 ${(center.x + holeRadius).toFixed(1)} ${center.y.toFixed(1)} A ${holeRadius} ${holeRadius} 0 1 0 ${(center.x - holeRadius).toFixed(1)} ${center.y.toFixed(1)} Z`;
  }

  return { path: d, centerAnchor: { id: 'gear.center', x: center.x, y: center.y } };
}

/**
 * 8. coil: Generates an electrical inductor or spring coil.
 */
export function generateCoil(
  start: { x: number; y: number },
  end: { x: number; y: number },
  turns: number = 5,
  radius: number = 12
): { path: string; anchors: SceneAnchor[] } {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const tx = dx / len;
  const ty = dy / len;

  const samples = turns * 16;
  let d = `M ${start.x.toFixed(1)} ${start.y.toFixed(1)}`;

  for (let i = 1; i <= samples; i++) {
    const fraction = i / samples;
    const angle = fraction * turns * Math.PI * 2;
    const axial = fraction * len;
    const radial = Math.sin(angle) * radius;

    const x = start.x + tx * axial + nx * radial;
    const y = start.y + ty * axial + ny * radial;
    d += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
  }

  const anchors: SceneAnchor[] = [
    { id: 'coil.start', x: start.x, y: start.y, normal: { dx: -tx, dy: -ty } },
    { id: 'coil.end', x: end.x, y: end.y, normal: { dx: tx, dy: ty } }
  ];

  return { path: d, anchors };
}
