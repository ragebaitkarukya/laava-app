/**
 * Laava Scene Graph Compiler (Phase 2)
 * 
 * Compiles a retained SceneGraph and its generic geometric primitives into
 * renderable SVG paths, anchor points, and measured visual elements.
 * Supports NDJSON serialization and streaming per-line validation (Amendment B).
 */

import type {
  SceneGraph,
  SceneEntity,
  SceneAnchor,
  SceneLabel,
  DrawingAction,
  SceneTheme
} from './types.ts';

import {
  generateBranchingTree,
  generateClosedOrganicBlob,
  generateSegmentedTubeAlongPath,
  generateFunctionPlot,
  generateDimensionLine,
  generateAngleArc,
  generateGear,
  generateCoil,
  generateShapePolygon,
  generateShapeBox,
  generateConnector,
  generateRightAngleMarker,
  generateDiagramLayout
} from './generators.ts';
import { compile as mathCompile } from 'mathjs';

export const DEFAULT_THEME: SceneTheme = {
  paper: '#FAF7F0',
  inkPrimary: '#1F2937',   // Deep Charcoal Ink
  inkSecondary: '#1E3A8A', // Classic Navy Blue
  inkAccent: '#C45E3B',    // Rust Terracotta
  inkPurple: '#6D28D9',    // Royal Violet
  gridColor: '#E5E0D8',    // Muted Paper Dot Grid
  dotGrid: true
};

export class MathCompilationError extends Error {
  constructor(
    message: string,
    public entityId: string,
    public rawExpr?: string,
    public isRepairable: boolean = true
  ) {
    super(message);
    this.name = 'MathCompilationError';
  }
}

export interface CompiledRenderOutput {
  svgMarkup: string;
  viewBox: string;
  panels: {
    id: string;
    title?: string;
    bounds: { x: number; y: number; w: number; h: number };
  }[];
  allAnchors: Map<string, SceneAnchor>;
  labelsToSolve: SceneLabel[];
  structuredErrors: { entityId: string; error: string; isRepairable: boolean }[];
  honestNotes: string[];
}

/**
 * Evaluates an entity's generic parametric geometry and returns paths and generated anchors
 */
export function compileEntityGeometry(entity: SceneEntity): {
  paths: { d: string; style?: any }[];
  anchors: SceneAnchor[];
} {
  const { generator, params, seed = 42 } = entity.geometry;
  const paths: { d: string; style?: any }[] = [];
  const generatedAnchors: SceneAnchor[] = [];

  switch (generator) {
    case 'closedOrganicBlob': {
      const { center = { x: 200, y: 200 }, radius = 40, irregularity = 0.25, spikiness = 0.2, pointsCount = 10 } = params;
      const res = generateClosedOrganicBlob(center, radius, irregularity, spikiness, pointsCount, seed);
      paths.push({ d: res.path, style: entity.style });
      for (const a of res.anchors) {
        generatedAnchors.push({ ...a, id: `${entity.id}.${a.id}` });
      }
      break;
    }

    case 'segmentedTubeAlongPath': {
      const { pathPoints = [], segmentLength = 40, gapLength = 8, radius = 10 } = params;
      const res = generateSegmentedTubeAlongPath(pathPoints, segmentLength, gapLength, radius, seed);
      for (const d of res.paths) {
        paths.push({ d, style: entity.style });
      }
      for (const g of res.nodeGaps) {
        generatedAnchors.push({ ...g, id: `${entity.id}.${g.id}` });
      }
      for (const sa of res.segmentAnchors) {
        generatedAnchors.push({ ...sa, id: `${entity.id}.${sa.id}` });
      }
      break;
    }

    case 'branchingTree': {
      const { start = { x: 100, y: 100 }, angleRad = 0, initialLength = 40, depth = 3, branchAngleRad = 0.45, taper = 0.72 } = params;
      const res = generateBranchingTree(start, angleRad, initialLength, depth, branchAngleRad, taper, seed);
      for (const d of res.paths) {
        paths.push({ d, style: entity.style });
      }
      for (const a of res.anchors) {
        generatedAnchors.push({ ...a, id: `${entity.id}.${a.id}` });
      }
      break;
    }

    case 'functionPlot': {
      const {
        xDomain = [0, 4],
        yDomain = [-90, 40],
        viewport = { x: 380, y: 80, w: 220, h: 220 },
        xTicks,
        yTicks,
        xLabel,
        yLabel
      } = params;

      const rawExpr = params.expr || params.formula || params.equation || params.expression || params.fn;
      if (!rawExpr && typeof params.customFn !== 'function') {
        throw new MathCompilationError(
          `functionPlot entity "${entity.id}" missing mathematical expression. No default curves permitted.`,
          entity.id,
          rawExpr,
          true
        );
      }

      let fn: (x: number) => number;
      if (typeof params.customFn === 'function') {
        fn = params.customFn;
      } else {
        const exprClean = String(rawExpr).replace(/^(?:y|f\(x\)|V\(t\)|v\(t\))\s*=\s*/i, '').trim();
        try {
          const compiled = mathCompile(exprClean);
          fn = (x: number) => {
            const val = compiled.evaluate({ x, t: x });
            if (typeof val !== 'number' || !isFinite(val)) {
              throw new MathCompilationError(
                `Expression "${exprClean}" produced non-finite value at x=${x}: ${val}`,
                entity.id,
                rawExpr,
                true
              );
            }
            return val;
          };
        } catch (err: any) {
          throw new MathCompilationError(
            `functionPlot entity "${entity.id}" has unparseable mathematical expression "${rawExpr}": ${err.message}`,
            entity.id,
            rawExpr,
            true
          );
        }
      }

      const res = generateFunctionPlot(fn, xDomain, yDomain, viewport, {
        samples: params.samples || 80,
        xTicks: xTicks || [xDomain[0], (xDomain[0] + xDomain[1]) / 2, xDomain[1]],
        yTicks: yTicks || [yDomain[0], (yDomain[0] + yDomain[1]) / 2, yDomain[1]],
        xLabel: xLabel || 'x',
        yLabel: yLabel || 'y',
        shadeAreaUnderCurve: params.shadeAreaUnderCurve,
        integralLimits: params.integralLimits
      });

      // Curve
      paths.push({ d: res.curvePath, style: entity.style });
      // Shaded area
      if (res.shadedPath) {
        paths.push({
          d: res.shadedPath,
          style: { ...entity.style, fill: entity.style.fill || '#DBEAFE', fillOpacity: 0.4, strokeWidth: 0 }
        });
      }
      // Axes & ticks
      for (const ax of res.axesPaths) {
        paths.push({
          d: ax,
          style: { stroke: '#9CA3AF', strokeWidth: 1.2, fill: 'none' }
        });
      }

      for (const a of res.anchors) {
        generatedAnchors.push({ ...a, id: `${entity.id}.${a.id}` });
      }
      break;
    }

    case 'dimensionLine': {
      const { start = { x: 0, y: 0 }, end = { x: 100, y: 0 }, offset = 20 } = params;
      const res = generateDimensionLine(start, end, offset);
      paths.push({ d: res.linePath, style: entity.style });
      for (const ep of res.extensionPaths) {
        paths.push({ d: ep, style: { stroke: '#9CA3AF', strokeWidth: 1, strokeDasharray: '2 2' } });
      }
      generatedAnchors.push({ ...res.midAnchor, id: `${entity.id}.mid` });
      break;
    }

    case 'angleArc': {
      const { vertex = { x: 0, y: 0 }, armA = { x: 50, y: 0 }, armB = { x: 0, y: 50 }, radius = 24 } = params;
      const res = generateAngleArc(vertex, armA, armB, radius);
      paths.push({ d: res.arcPath, style: entity.style });
      generatedAnchors.push({ ...res.bisectorAnchor, id: `${entity.id}.bisector` });
      break;
    }

    case 'gear': {
      const { center = { x: 100, y: 100 }, radius = 30, teeth = 8, toothDepth = 6, holeRadius = 8 } = params;
      const res = generateGear(center, radius, teeth, toothDepth, holeRadius);
      paths.push({ d: res.path, style: entity.style });
      generatedAnchors.push({ ...res.centerAnchor, id: `${entity.id}.center` });
      break;
    }

    case 'coil': {
      const { start = { x: 50, y: 50 }, end = { x: 150, y: 50 }, turns = 5, radius = 10 } = params;
      const res = generateCoil(start, end, turns, radius);
      paths.push({ d: res.path, style: entity.style });
      for (const a of res.anchors) {
        generatedAnchors.push({ ...a, id: `${entity.id}.${a.id}` });
      }
      break;
    }

    case 'shapePolygon': {
      const rawPoints = params.points || params.vertices || [];
      const res = generateShapePolygon(rawPoints, params.closed ?? true);
      paths.push({ d: res.path, style: entity.style });
      for (const a of res.anchors) {
        generatedAnchors.push({ ...a, id: `${entity.id}.${a.id}` });
      }
      break;
    }

    case 'shapeBox': {
      const { x = 0, y = 0, width = 120, height = 60, radius = 6, label = '' } = params;
      const res = generateShapeBox(x, y, width, height, radius, label);
      paths.push({ d: res.path, style: entity.style });
      for (const a of res.anchors) {
        generatedAnchors.push({ ...a, id: `${entity.id}.${a.id}` });
      }
      break;
    }

    case 'connector': {
      const { from = { x: 0, y: 0 }, to = { x: 100, y: 0 }, route = 'straight', arrow = 'end' } = params;
      const res = generateConnector(from, to, route, arrow);
      paths.push({ d: res.path, style: entity.style });
      for (const a of res.anchors) {
        generatedAnchors.push({ ...a, id: `${entity.id}.${a.id}` });
      }
      break;
    }

    case 'rightAngleMarker': {
      const { vertex = { x: 0, y: 0 }, dirA = { dx: 1, dy: 0 }, dirB = { dx: 0, dy: 1 }, size = 10 } = params;
      const res = generateRightAngleMarker(vertex, dirA, dirB, size);
      paths.push({ d: res.path, style: entity.style });
      for (const a of res.anchors) {
        generatedAnchors.push({ ...a, id: `${entity.id}.${a.id}` });
      }
      break;
    }

    case 'diagramLayout': {
      const { nodes = [], edges = [], direction = 'TB', viewport = { x: 40, y: 40, w: 560, h: 320 } } = params;
      const res = generateDiagramLayout(nodes, edges, { direction, viewport });
      for (const nb of res.nodeBoxes) {
        paths.push({ d: nb.path, style: entity.style });
      }
      for (const ep of res.edgePaths) {
        paths.push({ d: ep.path, style: { ...entity.style, fill: 'none' } });
      }
      for (const a of res.anchors) {
        generatedAnchors.push({ ...a, id: `${entity.id}.${a.id}` });
      }
      break;
    }

    case 'customPath':
    default: {
      if (params.d) {
        paths.push({ d: params.d, style: entity.style });
      }
      break;
    }
  }

  // Include user-defined anchors on the entity
  const allAnchors = [...generatedAnchors, ...(entity.anchors || []).map(a => ({ ...a, id: a.id.includes('.') ? a.id : `${entity.id}.${a.id}` }))];

  return { paths, anchors: allAnchors };
}

/**
 * Compiles a full SceneGraph into an executable SVG representation
 */
export function compileSceneGraph(scene: SceneGraph): CompiledRenderOutput {
  const allAnchors = new Map<string, SceneAnchor>();
  const labelsToSolve: SceneLabel[] = [];
  const panelsSummary: { id: string; title?: string; bounds: { x: number; y: number; w: number; h: number } }[] = [];
  const structuredErrors: { entityId: string; error: string; isRepairable: boolean }[] = [];
  const honestNotes: string[] = [];

  let svgElementsMarkup = '';

  for (const panel of scene.panels) {
    panelsSummary.push({
      id: panel.id,
      title: panel.title,
      bounds: panel.rect
    });

    // Panel boundary or title header if multi-panel
    if (scene.panels.length > 1) {
      const { x, y, w, h } = panel.rect;
      svgElementsMarkup += `\n  <rect id='panel-frame-${panel.id}' x='${x}' y='${y}' width='${w}' height='${h}' rx='8' fill='none' stroke='#E5E0D8' stroke-width='1.2' stroke-dasharray='4 4'/>`;
      if (panel.title) {
        svgElementsMarkup += `\n  <text id='panel-title-${panel.id}' x='${x + 12}' y='${y + 18}' font-size='12' font-weight='700' fill='#6B7280' letter-spacing='0.05em' text-transform='uppercase'>${panel.title}</text>`;
      }
    }

    // Compile entities in this panel
    for (const entity of panel.entities) {
      if (entity.hidden) continue;

      try {
        const { paths, anchors } = compileEntityGeometry(entity);
        entity.renderedPaths = paths;

        // Register anchors
        for (const anchor of anchors) {
          allAnchors.set(anchor.id, anchor);
        }

        // Add to SVG markup
        for (const p of paths) {
          const strokeColor = p.style?.stroke || scene.theme.inkPrimary;
          const strokeWidth = p.style?.strokeWidth || 2;
          const fill = p.style?.fill || 'none';
          const fillOpacity = p.style?.fillOpacity !== undefined ? p.style.fillOpacity : 1;
          const dash = p.style?.strokeDasharray ? `stroke-dasharray='${p.style.strokeDasharray}'` : '';

          svgElementsMarkup += `\n  <path id='${entity.id}' d='${p.d}' stroke='${strokeColor}' stroke-width='${strokeWidth}' fill='${fill}' fill-opacity='${fillOpacity}' stroke-linecap='round' stroke-linejoin='round' ${dash}/>`;
        }
      } catch (err: any) {
        if (err instanceof MathCompilationError) {
          structuredErrors.push({
            entityId: err.entityId,
            error: err.message,
            isRepairable: err.isRepairable,
          });
          honestNotes.push(`could not draw: functionPlot "${err.entityId}"`);
          const vx = entity.geometry.params?.viewport?.x ?? 380;
          const vy = entity.geometry.params?.viewport?.y ?? 80;
          const vw = entity.geometry.params?.viewport?.w ?? 220;
          const vh = entity.geometry.params?.viewport?.h ?? 50;
          svgElementsMarkup += `\n  <g id='error-fallback-${entity.id}'>
    <rect x='${vx}' y='${vy}' width='${vw}' height='${vh}' rx='6' fill='#FEF2F2' stroke='#EF4444' stroke-width='1.2' stroke-dasharray='4 4'/>
    <text x='${vx + 10}' y='${vy + 22}' font-size='12' font-weight='600' fill='#DC2626'>could not draw: ${entity.id}</text>
    <text x='${vx + 10}' y='${vy + 38}' font-size='10' fill='#991B1B'>unparseable expression</text>
  </g>`;
        } else {
          throw err;
        }
      }
    }

    // Collect labels for layout solver
    for (const label of panel.labels) {
      labelsToSolve.push(label);
    }
  }

  const svgMarkup = `
<svg viewBox='${scene.viewBox || '0 0 640 400'}' xmlns='http://www.w3.org/2000/svg' font-family='Segoe Print, Comic Sans MS, cursive, sans-serif'>
  <defs>
    <marker id='arr' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='7' markerHeight='7' orient='auto-start-reverse'>
      <path d='M0 0 L10 5 L0 10 z' fill='${scene.theme.inkPrimary}'/>
    </marker>
  </defs>
  ${svgElementsMarkup}
</svg>
  `.trim();

  return {
    svgMarkup,
    viewBox: scene.viewBox || '0 0 640 400',
    panels: panelsSummary,
    allAnchors,
    labelsToSolve,
    structuredErrors,
    honestNotes
  };
}

/**
 * NDJSON Action Stream Parser with per-line validation (Amendment B)
 */
export function parseNDJSONStream(
  ndjsonString: string,
  onAction: (action: DrawingAction) => void,
  onError?: (err: { line: number; raw: string; error: string }) => void
): void {
  const lines = ndjsonString.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw) continue;
    try {
      const action = JSON.parse(raw) as DrawingAction;
      if (!action.action) throw new Error('Missing "action" property in NDJSON line');
      onAction(action);
    } catch (e: any) {
      if (onError) onError({ line: i + 1, raw, error: e.message || String(e) });
    }
  }
}
