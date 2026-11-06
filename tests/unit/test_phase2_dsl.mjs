import {
  generateBranchingTree,
  generateClosedOrganicBlob,
  generateSegmentedTubeAlongPath,
  generateFunctionPlot,
  generateDimensionLine,
  generateAngleArc,
  generateGear,
  generateCoil
} from '../../src/lib/drawing-engine/generators.ts';

import { routeMathExpression, isComplexMath, latexToUnicode } from '../../src/lib/drawing-engine/katex-router.ts';
import { compileSceneGraph, parseNDJSONStream, DEFAULT_THEME } from '../../src/lib/drawing-engine/compiler.ts';

console.log('--- Phase 2: Scene Graph & Drawing DSL Unit Tests ---');

// 1. Generic Generators
console.log('\n[1] Testing Generic Parametric Generators:');

const blob = generateClosedOrganicBlob({ x: 180, y: 180 }, 45, 0.2, 0.15, 12, 42);
console.log('✓ closedOrganicBlob generated path length:', blob.path.length, '| anchors:', blob.anchors.length);
if (!blob.path.startsWith('M ') || blob.anchors.length < 3) throw new Error('Blob generator failed');

const tube = generateSegmentedTubeAlongPath(
  [{ x: 220, y: 180 }, { x: 340, y: 180 }],
  35, 6, 12, 101
);
console.log('✓ segmentedTubeAlongPath segment paths:', tube.paths.length, '| nodeGaps:', tube.nodeGaps.length);
if (tube.paths.length < 2 || tube.nodeGaps.length < 1) throw new Error('Tube generator failed');

const tree = generateBranchingTree({ x: 140, y: 180 }, Math.PI, 30, 3, 0.45, 0.7, 77);
console.log('✓ branchingTree paths count:', tree.paths.length, '| terminal tips:', tree.anchors.length);
if (tree.paths.length < 4 || tree.anchors.length < 3) throw new Error('Tree generator failed');

const plot = generateFunctionPlot(
  (t) => (t < 1 ? -70 : t < 1.4 ? 30 : -70),
  [0, 4], [-90, 40],
  { x: 380, y: 80, w: 220, h: 220 },
  { xTicks: [0, 1, 2, 3, 4], yTicks: [-70, 0, 30] }
);
console.log('✓ functionPlot curve length:', plot.curvePath.length, '| anchors:', plot.anchors.length);
if (!plot.curvePath.includes('L ') || plot.anchors.length < 4) throw new Error('Plot generator failed');

const dim = generateDimensionLine({ x: 50, y: 50 }, { x: 150, y: 50 }, 15);
console.log('✓ dimensionLine path:', dim.linePath, '| midAnchor:', dim.midAnchor.id);

const arc = generateAngleArc({ x: 100, y: 100 }, { x: 150, y: 100 }, { x: 100, y: 50 }, 20);
console.log('✓ angleArc path length:', arc.arcPath.length, '| bisector:', arc.bisectorAnchor.id);

const gear = generateGear({ x: 200, y: 200 }, 30, 8, 6, 8);
console.log('✓ gear path length:', gear.path.length);

const coil = generateCoil({ x: 50, y: 50 }, { x: 150, y: 50 }, 4, 8);
console.log('✓ coil path length:', coil.path.length);

// 2. Hybrid Math Router
console.log('\n[2] Testing Hybrid Math Router:');
const simpleMath = routeMathExpression('a^2 + b^2 = c^2');
console.log('✓ Simple math routed to Unicode:', simpleMath.unicodeText, '| isComplex:', simpleMath.isComplex);
if (simpleMath.isComplex || !simpleMath.unicodeText.includes('²')) throw new Error('Simple math routing failed');

const complexMath = routeMathExpression('\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}');
console.log('✓ Complex math routed to KaTeX HTML | isComplex:', complexMath.isComplex, '| HTML length:', complexMath.htmlOrText.length);
if (!complexMath.isComplex || !complexMath.htmlOrText.includes('katex')) throw new Error('Complex math routing failed');

// 3. Scene Graph Compilation
console.log('\n[3] Testing SceneGraph Compilation:');
const testScene = {
  id: 'neuron-slice-v1',
  version: '2.0-scenegraph',
  title: 'Neuron Action Potential',
  subtitle: 'Anatomy and Voltage Trace Linked Representation',
  viewBox: '0 0 640 400',
  theme: DEFAULT_THEME,
  panels: [
    {
      id: 'anatomy-panel',
      title: 'Neuron Anatomy',
      rect: { x: 20, y: 40, w: 320, h: 320 },
      coordinateSpace: 'pixel',
      entities: [
        {
          id: 'soma',
          type: 'generator-blob',
          panelId: 'anatomy-panel',
          geometry: {
            generator: 'closedOrganicBlob',
            params: { center: { x: 100, y: 200 }, radius: 36, irregularity: 0.2, spikiness: 0.15, pointsCount: 10 },
            seed: 42
          },
          style: { stroke: '#1F2937', strokeWidth: 2.5, fill: '#FDE7DC', fillOpacity: 0.6 },
          anchors: []
        },
        {
          id: 'axon',
          type: 'generator-tube',
          panelId: 'anatomy-panel',
          geometry: {
            generator: 'segmentedTubeAlongPath',
            params: { pathPoints: [{ x: 136, y: 200 }, { x: 300, y: 200 }], segmentLength: 36, gapLength: 8, radius: 10 },
            seed: 88
          },
          style: { stroke: '#1E3A8A', strokeWidth: 2, fill: '#DBEAFE', fillOpacity: 0.6 },
          anchors: []
        }
      ],
      labels: [
        {
          id: 'lbl-soma',
          text: 'Soma',
          targetAnchorId: 'soma.center',
          preferredSide: 'top',
          fontSize: 14
        },
        {
          id: 'lbl-node',
          text: 'Node of Ranvier',
          targetAnchorId: 'axon.nodeGap.0',
          preferredSide: 'bottom',
          fontSize: 13
        }
      ],
      constraints: []
    },
    {
      id: 'voltage-panel',
      title: 'Action Potential V_m(t)',
      rect: { x: 360, y: 40, w: 260, h: 320 },
      coordinateSpace: 'linear',
      domain: { xMin: 0, xMax: 4, yMin: -90, yMax: 40, xUnit: 'ms', yUnit: 'mV' },
      entities: [
        {
          id: 'plot-ap',
          type: 'generator-plot',
          panelId: 'voltage-panel',
          geometry: {
            generator: 'functionPlot',
            params: {
              fnType: 'action-potential',
              xDomain: [0, 4],
              yDomain: [-90, 40],
              viewport: { x: 390, y: 90, w: 210, h: 220 },
              xTicks: [0, 1, 2, 3, 4],
              yTicks: [-70, -55, 0, 30]
            }
          },
          style: { stroke: '#C45E3B', strokeWidth: 2.5, fill: 'none' },
          anchors: []
        }
      ],
      labels: [
        {
          id: 'lbl-peak',
          text: 'Peak (+30 mV)',
          targetAnchorId: 'plot-ap.plot.peak',
          preferredSide: 'top',
          fontSize: 13
        }
      ],
      constraints: []
    }
  ],
  handwrittenNotes: [
    'Step 1: Depolarization threshold is -55 mV.',
    'Step 2: Voltage-gated Na+ channels open, rushing Na+ in to +30 mV.'
  ]
};

const compiled = compileSceneGraph(testScene);
console.log('✓ Compiled SVG markup length:', compiled.svgMarkup.length);
console.log('✓ Extracted total anchors:', compiled.allAnchors.size);
console.log('✓ Collected labels to solve:', compiled.labelsToSolve.length);

if (compiled.allAnchors.size < 6 || compiled.labelsToSolve.length !== 3) {
  throw new Error('SceneGraph compilation anchor extraction failed');
}

// 4. NDJSON Streaming Action Parser (Amendment B)
console.log('\n[4] Testing NDJSON Action Streaming Parser:');
const ndjsonPayload = `
{"action":"setMetadata","title":"Neuron AP","subtitle":"Two-Panel Representation"}
{"action":"createPanel","panel":{"id":"p1","rect":{"x":0,"y":0,"w":320,"h":400},"coordinateSpace":"pixel"}}
{"action":"addLabel","panelId":"p1","label":{"id":"l1","text":"Axon","targetAnchorId":"a1","preferredSide":"top","fontSize":14}}
`.trim();

const actionsReceived = [];
parseNDJSONStream(ndjsonPayload, (a) => actionsReceived.push(a));
console.log('✓ Actions received from stream:', actionsReceived.length);
if (actionsReceived.length !== 3) throw new Error('NDJSON parser failed');

console.log('\nALL PHASE 2 UNIT TESTS PASSED SUCCESSFULLY! ✓');
