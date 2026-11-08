/**
 * Laava Two-Stage Visual Reasoning Engine (Phase 3 & Amendments A, B, E, H)
 * 
 * Stage 1 (Visual Planner): Emits a semantic IllustrationPlan.
 * Stage 2 (Compiler & Layout Solver): Translates plan into a retained SceneGraph,
 * evaluates generic geometric generators, and solves collision-free label placements.
 */

export const FREELLMAPI_CONFIG = {
  baseUrl: 'http://127.0.0.1:31415/v1',
  apiKey: 'freellmapi-916bbb002996579858d36073864328aaeed3a9d1ed4dbbca',
};

export interface ScreenScanContext {
  activeApp?: string;
  windowTitle?: string;
  channelOrAuthor?: string;
  primaryConcept?: string;
  keyPoints?: string[];
  [key: string]: any;
}
import type {
  SceneGraph,
  ScenePanel,
  SceneEntity,
  SceneLabel,
  DrawingAction
} from './types.ts';
import { DEFAULT_THEME, compileSceneGraph } from './compiler.ts';
import { solveLabelPlacements, computePanelLayout } from './layout-solver.ts';

// Feature flag: keep old renderer as fallback (Amendment H)
export const USE_SCENE_GRAPH_ENGINE = false;

export interface IllustrationPlan {
  title: string;
  subtitle: string;
  domain?: string;
  layout: 'single' | 'horizontal-split' | 'vertical-stack';
  panels: {
    id: string;
    title?: string;
    coordinateSpace: 'pixel' | 'linear';
    domain?: { xMin: number; xMax: number; yMin: number; yMax: number; xUnit?: string; yUnit?: string };
    entities: {
      id: string;
      role: string;
      generator:
        | 'branchingTree'
        | 'segmentedTubeAlongPath'
        | 'closedOrganicBlob'
        | 'layeredMembraneAlongPath'
        | 'functionPlot'
        | 'gear'
        | 'coil'
        | 'shapePolygon'
        | 'shapeBox'
        | 'connector'
        | 'rightAngleMarker'
        | 'diagramLayout'
        | 'dimensionLine'
        | 'angleArc'
        | 'customPath';
      params: Record<string, any>;
      strokeColor?: string;
      fillColor?: string;
      strokeWidth?: number;
    }[];
    labels: {
      id: string;
      text: string;
      targetAnchorId: string;
      preferredSide: 'top' | 'bottom' | 'left' | 'right' | 'auto';
      isMath?: boolean;
    }[];
  }[];
  handwrittenNotes: string[];
  marginDoodle?: string;
  clarification?: { question: string; options: string[] } | null;
}

const STAGE1_PLANNER_PROMPT = `
You are SlipPad Visual Planner, an expert technical illustrator and cognitive cartographer.
Your job is to produce a rigorous, structured VISUAL PLAN for an illustration.

================================================================
1. CORE PRINCIPLES
================================================================
- Accuracy beats decoration. A wrong diagram is worse than no diagram.
- Never guess raw pixel coordinates for dense text labels. You declare WHAT to draw and semantic anchors; our layout engine places labels collision-free.
- Generic technical primitives only (NEVER subject-named):
  * "closedOrganicBlob": for irregular lobes, cross-sectional boundaries, organic perimeters.
  * "segmentedTubeAlongPath": for modular segmented conduits, chains, sequential tubular sheaths.
  * "branchingTree": for bifurcating networks, search trees, fractal trees, tributary distributions.
  * "functionPlot": for calibrated Cartesian curves (waveforms, parabolas, supply/demand, sinusoids).
  * "shapePolygon": for triangles, geometric polygons, cards, flowchart nodes.
  * "angleArc": for geometric angles with bisectors.
  * "dimensionLine": for dimension lines with arrows.
  * "gear": for mechanical cogs.
  * "coil": for inductors, springs, helices.
- Multi-panel native: use "horizontal-split" when the concept links structure to function (e.g. Anatomy panel on left + Function Plot on right).

================================================================
2. OUTPUT SCHEMA (RAW JSON ONLY)
================================================================
Return ONLY a valid JSON object matching:
{
  "title": string,
  "subtitle": string,
  "domain": string,
  "layout": "single" | "horizontal-split" | "vertical-stack",
  "panels": [
    {
      "id": string,
      "title": string,
      "coordinateSpace": "pixel" | "linear",
      "domain": { "xMin": number, "xMax": number, "yMin": number, "yMax": number, "xUnit": string, "yUnit": string }, // optional
      "entities": [
        {
          "id": string,
          "role": string,
          "generator": string,
          "params": object,
          "strokeColor": "#1F2937" | "#1E3A8A" | "#C45E3B" | "#059669" | "#6D28D9",
          "fillColor": string,
          "strokeWidth": number
        }
      ],
      "labels": [
        {
          "id": string,
          "text": string,
          "targetAnchorId": string, // snaps to e.g. "primary.center", "conduit.nodeGap.0", "plot.peak"
          "preferredSide": "top" | "bottom" | "left" | "right" | "auto",
          "isMath": boolean
        }
      ]
    }
  ],
  "handwrittenNotes": string[], // 4 to 6 numbered takeaways
  "marginDoodle": string, // under 12 words
  "clarification": { "question": string, "options": string[] } | null
}
`.trim();

function extractFirstJsonObject(str: string): string {
  const firstBrace = str.indexOf('{');
  if (firstBrace === -1) return str;
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = firstBrace; i < str.length; i++) {
    const char = str[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (char === '\\') {
      escape = true;
      continue;
    }
    if (char === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (char === '{') {
        depth++;
      } else if (char === '}') {
        depth--;
        if (depth === 0) {
          return str.substring(firstBrace, i + 1);
        }
      }
    }
  }
  const lastBrace = str.lastIndexOf('}');
  return str.substring(firstBrace, lastBrace + 1);
}

/**
 * Stage 1: Generate semantic illustration plan from user query & screen context
 */
export async function generateIllustrationPlan(
  userQuery: string,
  screenContext: Partial<ScreenScanContext> = {},
  signal?: AbortSignal
): Promise<IllustrationPlan> {
  const res = await fetch(`${FREELLMAPI_CONFIG.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${FREELLMAPI_CONFIG.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: (typeof process !== 'undefined' && process.env?.PLANNER_MODEL) || 'auto',
      messages: [
        { role: 'system', content: STAGE1_PLANNER_PROMPT },
        {
          role: 'user',
          content: `User query: "${userQuery}".\nObserved Screen Context: ${JSON.stringify(screenContext)}`,
        },
      ],
      response_format: { type: 'json_object' },
      max_tokens: 2500,
      temperature: 0.2,
    }),
    signal: signal || AbortSignal.timeout(45000),
  });

  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);

  const json = await res.json();
  const raw = json.choices?.[0]?.message?.content?.trim() || '';
  const cleanJson = extractFirstJsonObject(raw);

  return JSON.parse(cleanJson) as IllustrationPlan;
}

/**
 * Stage 2: Compiles the semantic plan into a solved, collision-free SceneGraph
 */
export function compilePlanToSceneGraph(rawPlan: IllustrationPlan | any): {
  scene: SceneGraph;
  compiledSvg: string;
  ndjsonActions: DrawingAction[];
} {
  let plan = { ...rawPlan };
  if (!plan.panels && (plan.entities || plan.labels || plan.coordinateSpace)) {
    plan = {
      title: plan.title || 'Technical Illustration',
      subtitle: plan.subtitle || '',
      domain: typeof plan.domain === 'string' ? plan.domain : (plan.domain?.yUnit || 'Technical'),
      layout: 'single',
      panels: [
        {
          id: plan.id || 'main',
          title: plan.title,
          coordinateSpace: plan.coordinateSpace || 'pixel',
          domain: plan.domain,
          entities: plan.entities || [],
          labels: plan.labels || [],
        }
      ],
      handwrittenNotes: plan.handwrittenNotes || [],
    };
  } else if (!Array.isArray(plan.panels)) {
    plan.panels = [];
  }

  const viewBoxSize = { w: 640, h: 400 };
  const panelLayoutBoxes = computePanelLayout(plan.panels.length, viewBoxSize, plan.layout || 'horizontal-split');

  const scenePanels: ScenePanel[] = [];
  const ndjsonActions: DrawingAction[] = [
    { action: 'setMetadata', title: plan.title, subtitle: plan.subtitle, domain: typeof plan.domain === 'string' ? plan.domain : undefined }
  ];

  for (let i = 0; i < plan.panels.length; i++) {
    const pSpec = plan.panels[i];
    const box = panelLayoutBoxes[i] || panelLayoutBoxes[0];

    const entities: SceneEntity[] = [];
    const pEntities = Array.isArray(pSpec.entities) ? pSpec.entities : [];
    for (const entSpec of pEntities) {
      // Adjust entity viewport coordinates if functionPlot
      const params = { ...entSpec.params };
      if (entSpec.generator === 'functionPlot' && !params.viewport) {
        params.viewport = {
          x: box.x + 24,
          y: box.y + 36,
          w: box.w - 48,
          h: box.h - 70,
        };
      }

      const entity: SceneEntity = {
        id: entSpec.id,
        type: entSpec.role || entSpec.generator,
        panelId: pSpec.id,
        geometry: {
          generator: entSpec.generator,
          params,
          seed: 42 + i * 17
        },
        style: {
          stroke: entSpec.strokeColor || '#1F2937',
          strokeWidth: entSpec.strokeWidth || 2,
          fill: entSpec.fillColor || 'none',
          fillOpacity: entSpec.fillColor ? 0.5 : 1
        },
        anchors: []
      };

      entities.push(entity);
      ndjsonActions.push({ action: 'addEntity', panelId: pSpec.id, entity });
    }

    const labels: SceneLabel[] = (pSpec.labels || []).map((l: any) => ({
      id: l.id,
      text: l.text,
      targetAnchorId: l.targetAnchorId.includes('.') ? l.targetAnchorId : `${entities[0]?.id || 'root'}.${l.targetAnchorId}`,
      preferredSide: l.preferredSide || 'auto',
      isMath: l.isMath,
      fontSize: 13,
      color: '#1F2937'
    }));

    for (const lbl of labels) {
      ndjsonActions.push({ action: 'addLabel', panelId: pSpec.id, label: lbl });
    }

    const panel: ScenePanel = {
      id: pSpec.id,
      title: pSpec.title,
      rect: box,
      coordinateSpace: pSpec.coordinateSpace || 'pixel',
      domain: pSpec.domain,
      entities,
      labels,
      constraints: []
    };

    scenePanels.push(panel);
    ndjsonActions.push({ action: 'createPanel', panel: { id: panel.id, title: panel.title, rect: panel.rect, coordinateSpace: panel.coordinateSpace } });
  }

  const scene: SceneGraph = {
    id: `scene-${Date.now()}`,
    version: '2.0-scenegraph',
    title: plan.title || 'Technical Notes',
    subtitle: plan.subtitle || '',
    viewBox: '0 0 640 400',
    theme: DEFAULT_THEME,
    panels: scenePanels,
    handwrittenNotes: plan.handwrittenNotes || [],
    marginDoodle: plan.marginDoodle || '',
    clarification: plan.clarification,
    metadata: {
      createdAt: new Date().toISOString(),
      domain: plan.domain,
      twoStageConfidence: 0.98
    }
  };

  ndjsonActions.push({
    action: 'complete',
    handwrittenNotes: scene.handwrittenNotes,
    marginDoodle: scene.marginDoodle,
    clarification: scene.clarification
  });

  // Compile geometries and anchors
  const compiled = compileSceneGraph(scene);

  // Solve collision-free label placements (Phase 4)
  const solvedPlacements = solveLabelPlacements(
    compiled.labelsToSolve,
    compiled.allAnchors,
    viewBoxSize
  );

  // Merge solved label placements with leader lines into SVG
  let labelsSvg = '';
  for (const sl of solvedPlacements) {
    if (sl.leaderPath) {
      labelsSvg += `\n  <path d='${sl.leaderPath}' stroke='#9CA3AF' stroke-width='1.2' stroke-dasharray='2 2' fill='none'/>`;
    }
    if (sl.anchorDot) {
      labelsSvg += `\n  <circle cx='${sl.anchorDot.x}' cy='${sl.anchorDot.y}' r='2.5' fill='#C45E3B'/>`;
    }

    labelsSvg += `\n  <text id='${sl.id}' x='${sl.x}' y='${sl.y}' text-anchor='${sl.textAnchor}' font-size='${sl.fontSize}' font-weight='600' fill='${sl.color || '#1F2937'}' paint-order='stroke' stroke='#FAF7F0' stroke-width='3'>${sl.text}</text>`;
  }

  const fullSvgMarkup = compiled.svgMarkup.replace('</svg>', `${labelsSvg}\n</svg>`);

  return {
    scene,
    compiledSvg: fullSvgMarkup,
    ndjsonActions
  };
}
