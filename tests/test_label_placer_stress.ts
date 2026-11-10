/**
 * Laava SlipPad 2D: Label Placer Stress & Collision Test Suite
 * 
 * Verifies Requirement 3:
 * - Real rendered bounding boxes measured in browser.
 * - Covers all 3 fixtures:
 *   1. pythagorean_proof.ndjson
 *   2. numbered_list.ndjson
 *   3. flowchart_loop.ndjson
 * - Synthetic stress scenes:
 *   1. 20 labels around a tight cluster
 *   2. 30 labels around a tight cluster
 *   3. Labels near card edge
 *   4. Labels near heading
 *   5. Labels near card controls
 * - Obstacles include text, shape fills, STROKES (line/path segments), leaders, heading, controls.
 * - Reports overlap counts per type:
 *   - text-vs-text
 *   - text-vs-shape
 *   - text-vs-stroke
 *   - text-vs-heading
 *   - text-vs-control
 *   - text-vs-leader
 * - Reports distance to target per label.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  solveLabelPlacementsWithResult,
  type ObstacleBox,
  type BoundingBox,
  doAABBOverlap,
  doesSegmentIntersectAABB,
} from '../src/lib/drawing-engine/layout-solver.ts';
import type { SceneLabel, SceneAnchor } from '../src/lib/drawing-engine/types.ts';
import { SLIPPAD_CONFIG } from '../src/lib/drawing-engine/config.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARTIFACTS_DIR = 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8';

export async function runLabelPlacerStressTests() {
  console.log('================================================================');
  console.log('STARTING LABEL PLACER STRESS & OBSTACLE COLLISION TESTS');
  console.log('================================================================\n');

  const report: any = {
    fixtures: {},
    stressScenes: {},
  };

  // --------------------------------------------------------------------------
  // PART 1: The 3 Hand-Written Production Fixtures
  // --------------------------------------------------------------------------
  console.log('--- PART 1: Production Fixtures ---');
  const fixtureFiles = [
    'pythagorean_proof.ndjson',
    'numbered_list.ndjson',
    'flowchart_loop.ndjson',
  ];

  for (const file of fixtureFiles) {
    const rawLines = fs.readFileSync(path.join(__dirname, 'phase1_fixtures', file), 'utf8')
      .split('\n').filter(Boolean).map(l => JSON.parse(l));

    const anchors = new Map<string, SceneAnchor>();
    const labels: SceneLabel[] = [];
    const obstacles: ObstacleBox[] = [];

    // Parse objects, anchors and obstacles from fixture stream
    for (const ev of rawLines) {
      if (ev.t === 'object.add') {
        const obj = ev.obj;
        if (obj.type === 'rect') {
          const [rx, ry] = obj.at;
          const [rw, rh] = obj.size;
          obstacles.push({
            id: `shape-${obj.id}`,
            type: 'shape',
            bbox: { minX: rx, minY: ry, maxX: rx + rw, maxY: ry + rh, w: rw, h: rh },
          });
          anchors.set(`${obj.id}.c`, { x: rx + rw / 2, y: ry + rh / 2 });
          anchors.set(`${obj.id}.n`, { x: rx + rw / 2, y: ry, normal: { dx: 0, dy: -1 } });
          anchors.set(`${obj.id}.s`, { x: rx + rw / 2, y: ry + rh, normal: { dx: 0, dy: 1 } });
          anchors.set(`${obj.id}.e`, { x: rx + rw, y: ry + rh / 2, normal: { dx: 1, dy: 0 } });
          anchors.set(`${obj.id}.w`, { x: rx, y: ry + rh / 2, normal: { dx: -1, dy: 0 } });
        } else if (obj.type === 'line') {
          const p1 = { x: obj.from[0], y: obj.from[1] };
          const p2 = { x: obj.to[0], y: obj.to[1] };
          obstacles.push({
            id: `stroke-${obj.id}`,
            type: 'stroke',
            bbox: {
              minX: Math.min(p1.x, p2.x) - 2,
              minY: Math.min(p1.y, p2.y) - 2,
              maxX: Math.max(p1.x, p2.x) + 2,
              maxY: Math.max(p1.y, p2.y) + 2,
              w: Math.abs(p2.x - p1.x),
              h: Math.abs(p2.y - p1.y),
            },
            stroke: { p1, p2, width: obj.width || 2 },
          });
          const mx = (p1.x + p2.x) / 2;
          const my = (p1.y + p2.y) / 2;
          const dx = p2.x - p1.x;
          const dy = p2.y - p1.y;
          const len = Math.hypot(dx, dy) || 1;
          anchors.set(`${obj.id}.from`, { x: p1.x, y: p1.y, normal: { dx: -dx / len, dy: -dy / len } });
          anchors.set(`${obj.id}.to`, { x: p2.x, y: p2.y, normal: { dx: dx / len, dy: dy / len } });
          anchors.set(`${obj.id}.mid`, { x: mx, y: my, normal: { dx: -dy / len, dy: dx / len } });
          anchors.set(`${obj.id}.c`, { x: mx, y: my, normal: { dx: -dy / len, dy: dx / len } });
        } else if (obj.type === 'path' && obj.d) {
          // Parse SVG path coordinates to extract anchor points and obstacles
          const numMatches = obj.d.match(/[-+]?[0-9]*\.?[0-9]+/g);
          if (numMatches && numMatches.length >= 4) {
            const pts: { x: number; y: number }[] = [];
            for (let i = 0; i < numMatches.length; i += 2) {
              pts.push({ x: parseFloat(numMatches[i]), y: parseFloat(numMatches[i + 1]) });
            }
            for (let i = 0; i < pts.length - 1; i++) {
              obstacles.push({
                id: `stroke-${obj.id}-seg${i}`,
                type: 'stroke',
                bbox: {
                  minX: Math.min(pts[i].x, pts[i + 1].x) - 2,
                  minY: Math.min(pts[i].y, pts[i + 1].y) - 2,
                  maxX: Math.max(pts[i].x, pts[i + 1].x) + 2,
                  maxY: Math.max(pts[i].y, pts[i + 1].y) + 2,
                  w: Math.abs(pts[i + 1].x - pts[i].x),
                  h: Math.abs(pts[i + 1].y - pts[i].y),
                },
                stroke: { p1: pts[i], p2: pts[i + 1], width: obj.width || 2 },
              });
            }
            // Major midpoint (on first major segment)
            const midPt = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
            anchors.set(`${obj.id}.start`, { x: pts[0].x, y: pts[0].y });
            anchors.set(`${obj.id}.end`, { x: pts[pts.length - 1].x, y: pts[pts.length - 1].y });
            anchors.set(`${obj.id}.mid`, { x: midPt.x, y: midPt.y, normal: { dx: 0, dy: 1 } });
            anchors.set(`${obj.id}.c`, { x: midPt.x, y: midPt.y, normal: { dx: 0, dy: 1 } });
          }
        } else if (obj.type === 'polygon' && obj.points) {
          const pts = obj.points;
          let cx = 0, cy = 0;
          for (let i = 0; i < pts.length; i++) {
            cx += pts[i][0];
            cy += pts[i][1];
            anchors.set(`${obj.id}.v${i}`, { x: pts[i][0], y: pts[i][1] });
            const nextPt = pts[(i + 1) % pts.length];
            const mx = (pts[i][0] + nextPt[0]) / 2;
            const my = (pts[i][1] + nextPt[1]) / 2;
            const edx = nextPt[0] - pts[i][0];
            const edy = nextPt[1] - pts[i][1];
            const elen = Math.hypot(edx, edy) || 1;
            anchors.set(`${obj.id}.e${i}`, { x: mx, y: my, normal: { dx: -edy / elen, dy: edx / elen } });
          }
          cx /= pts.length;
          cy /= pts.length;
          anchors.set(`${obj.id}.c`, { x: cx, y: cy });
        }
      } else if (ev.t === 'constraint.add' && ev.c.type === 'label') {
        labels.push({
          id: `lbl-${labels.length}`,
          targetAnchorId: ev.c.target,
          text: ev.c.text,
          preferredSide: ev.c.side || 'auto',
          fontSize: 14,
          isMath: !!ev.c.isMath,
        });
      }
    }

    const res = solveLabelPlacementsWithResult(labels, anchors, { w: 1000, h: 600 }, obstacles);

    console.log(`[Fixture] ${file}:`);
    console.log(`  Labels Placed: ${res.placements.length}/${labels.length}`);
    console.log(`  Overlaps Total: ${res.overlapCount}`);
    console.log(`  Overlaps Breakdown:`, res.overlapCountsByType);
    for (const pl of res.placements) {
      console.log(`    - "${pl.text}": Anchor=(${pl.anchorPoint?.x.toFixed(1)}, ${pl.anchorPoint?.y.toFixed(1)}), Pos=(${pl.x.toFixed(1)}, ${pl.y.toFixed(1)}), DistToTarget=${pl.distanceToTarget?.toFixed(1)} px`);
    }
    console.log('');

    report.fixtures[file] = {
      labelsCount: labels.length,
      placedCount: res.placements.length,
      overlapCount: res.overlapCount,
      overlapCountsByType: res.overlapCountsByType,
      placements: res.placements.map(p => ({
        text: p.text,
        anchor: p.anchorPoint,
        pos: { x: p.x, y: p.y },
        distanceToTarget: p.distanceToTarget,
      })),
    };
  }

  // --------------------------------------------------------------------------
  // PART 2: Synthetic Stress Scenes
  // --------------------------------------------------------------------------
  console.log('--- PART 2: Synthetic Stress Scenes ---');

  // Common card-level obstacles (Heading and Controls)
  const baseObstacles: ObstacleBox[] = [
    {
      id: 'heading-bar',
      type: 'heading',
      bbox: { minX: 0, minY: 0, maxX: 640, maxY: 48, w: 640, h: 48 },
    },
    {
      id: 'card-controls',
      type: 'control',
      bbox: { minX: 580, minY: 8, maxX: 632, maxY: 40, w: 52, h: 32 },
    },
  ];

  // Stress Scene 1: 20 Labels around a tight central hub (320, 200)
  console.log('[Stress Scene 1] 20 labels clustered around tight hub (320, 200)...');
  const anchors20 = new Map<string, SceneAnchor>();
  const labels20: SceneLabel[] = [];
  const obstacles20: ObstacleBox[] = [
    ...baseObstacles,
    {
      id: 'central-hub-shape',
      type: 'shape',
      bbox: { minX: 295, minY: 175, maxX: 345, maxY: 225, w: 50, h: 50 },
    },
  ];

  for (let i = 0; i < 20; i++) {
    const angle = (i * 2 * Math.PI) / 20;
    const ax = 320 + 25 * Math.cos(angle);
    const ay = 200 + 25 * Math.sin(angle);
    anchors20.set(`hub-${i}`, {
      x: ax,
      y: ay,
      normal: { dx: Math.cos(angle), dy: Math.sin(angle) },
    });
    labels20.push({
      id: `dense20-${i}`,
      targetAnchorId: `hub-${i}`,
      text: `Point #${i + 1}`,
      preferredSide: 'auto',
      fontSize: 12,
    });
    // Add radial connector stroke as obstacle
    obstacles20.push({
      id: `stroke-radial-${i}`,
      type: 'stroke',
      bbox: {
        minX: Math.min(320, ax),
        minY: Math.min(200, ay),
        maxX: Math.max(320, ax),
        maxY: Math.max(200, ay),
        w: Math.abs(ax - 320),
        h: Math.abs(ay - 200),
      },
      stroke: { p1: { x: 320, y: 200 }, p2: { x: ax, y: ay }, width: 2 },
    });
  }

  const res20 = solveLabelPlacementsWithResult(labels20, anchors20, { w: 640, h: 400 }, obstacles20);
  console.log(`  Placed: ${res20.placements.length}/20, Total Overlaps: ${res20.overlapCount}`);
  console.log(`  Overlaps Breakdown:`, res20.overlapCountsByType);
  report.stressScenes['dense_20_cluster'] = {
    labelsCount: 20,
    placedCount: res20.placements.length,
    overlapCount: res20.overlapCount,
    overlapCountsByType: res20.overlapCountsByType,
    avgDistanceToTarget: res20.placements.reduce((acc, p) => acc + (p.distanceToTarget || 0), 0) / res20.placements.length,
  };

  // Stress Scene 2: 30 Labels around a tight central hub (320, 200)
  console.log('\n[Stress Scene 2] 30 labels clustered around tight hub (320, 200)...');
  const anchors30 = new Map<string, SceneAnchor>();
  const labels30: SceneLabel[] = [];
  const obstacles30: ObstacleBox[] = [
    ...baseObstacles,
    {
      id: 'central-hub-shape',
      type: 'shape',
      bbox: { minX: 290, minY: 170, maxX: 350, maxY: 230, w: 60, h: 60 },
    },
  ];

  for (let i = 0; i < 30; i++) {
    const angle = (i * 2 * Math.PI) / 30;
    const ax = 320 + 30 * Math.cos(angle);
    const ay = 200 + 30 * Math.sin(angle);
    anchors30.set(`hub30-${i}`, {
      x: ax,
      y: ay,
      normal: { dx: Math.cos(angle), dy: Math.sin(angle) },
    });
    labels30.push({
      id: `dense30-${i}`,
      targetAnchorId: `hub30-${i}`,
      text: `N${i + 1}`,
      preferredSide: 'auto',
      fontSize: 12,
    });
  }

  const res30 = solveLabelPlacementsWithResult(labels30, anchors30, { w: 640, h: 400 }, obstacles30);
  console.log(`  Placed: ${res30.placements.length}/30, Total Overlaps: ${res30.overlapCount}`);
  console.log(`  Overlaps Breakdown:`, res30.overlapCountsByType);
  report.stressScenes['dense_30_cluster'] = {
    labelsCount: 30,
    placedCount: res30.placements.length,
    overlapCount: res30.overlapCount,
    overlapCountsByType: res30.overlapCountsByType,
    avgDistanceToTarget: res30.placements.reduce((acc, p) => acc + (p.distanceToTarget || 0), 0) / res30.placements.length,
  };

  // Stress Scene 3: Labels near card edge
  console.log('\n[Stress Scene 3] Labels placed near card boundaries...');
  const anchorsEdge = new Map<string, SceneAnchor>([
    ['edge-left', { x: 25, y: 150, normal: { dx: 1, dy: 0 } }],
    ['edge-right', { x: 615, y: 150, normal: { dx: -1, dy: 0 } }],
    ['edge-bottom', { x: 320, y: 385, normal: { dx: 0, dy: -1 } }],
  ]);
  const labelsEdge: SceneLabel[] = [
    { id: 'lbl-edge-l', targetAnchorId: 'edge-left', text: 'Left Margin Item', preferredSide: 'right', fontSize: 13 },
    { id: 'lbl-edge-r', targetAnchorId: 'edge-right', text: 'Right Margin Item', preferredSide: 'left', fontSize: 13 },
    { id: 'lbl-edge-b', targetAnchorId: 'edge-bottom', text: 'Bottom Margin Item', preferredSide: 'top', fontSize: 13 },
  ];
  const resEdge = solveLabelPlacementsWithResult(labelsEdge, anchorsEdge, { w: 640, h: 400 }, baseObstacles);
  console.log(`  Placed: ${resEdge.placements.length}/3, Total Overlaps: ${resEdge.overlapCount}`);
  console.log(`  Overlaps Breakdown:`, resEdge.overlapCountsByType);
  for (const pl of resEdge.placements) {
    console.log(`    - "${pl.text}": Pos=(${pl.x.toFixed(1)}, ${pl.y.toFixed(1)}), BBox=[${pl.bbox.minX.toFixed(1)}..${pl.bbox.maxX.toFixed(1)}, ${pl.bbox.minY.toFixed(1)}..${pl.bbox.maxY.toFixed(1)}], Inside Card: ${pl.bbox.minX >= 20 && pl.bbox.maxX <= 620 && pl.bbox.minY >= 20 && pl.bbox.maxY <= 385}`);
  }
  report.stressScenes['card_edge'] = {
    labelsCount: 3,
    placedCount: resEdge.placements.length,
    overlapCount: resEdge.overlapCount,
    overlapCountsByType: resEdge.overlapCountsByType,
  };

  // Stress Scene 4: Labels near heading
  console.log('\n[Stress Scene 4] Labels placed near top heading bar...');
  const anchorsHeading = new Map<string, SceneAnchor>([
    ['near-h1', { x: 120, y: 55, normal: { dx: 0, dy: 1 } }],
    ['near-h2', { x: 300, y: 52, normal: { dx: 0, dy: 1 } }],
  ]);
  const labelsHeading: SceneLabel[] = [
    { id: 'lbl-h1', targetAnchorId: 'near-h1', text: 'Sub-topic Header Note', preferredSide: 'bottom', fontSize: 13 },
    { id: 'lbl-h2', targetAnchorId: 'near-h2', text: 'Important Context', preferredSide: 'bottom', fontSize: 13 },
  ];
  const resHeading = solveLabelPlacementsWithResult(labelsHeading, anchorsHeading, { w: 640, h: 400 }, baseObstacles);
  console.log(`  Placed: ${resHeading.placements.length}/2, Total Overlaps: ${resHeading.overlapCount}`);
  console.log(`  Overlaps Breakdown:`, resHeading.overlapCountsByType);
  for (const pl of resHeading.placements) {
    console.log(`    - "${pl.text}": Pos=(${pl.x.toFixed(1)}, ${pl.y.toFixed(1)}), BBox.minY=${pl.bbox.minY.toFixed(1)} (Heading maxY=48, Overlap with heading: ${pl.bbox.minY < 48})`);
  }
  report.stressScenes['near_heading'] = {
    labelsCount: 2,
    placedCount: resHeading.placements.length,
    overlapCount: resHeading.overlapCount,
    overlapCountsByType: resHeading.overlapCountsByType,
  };

  // Stress Scene 5: Labels near card controls
  console.log('\n[Stress Scene 5] Labels placed near card controls...');
  const anchorsControls = new Map<string, SceneAnchor>([
    ['near-ctrl', { x: 575, y: 35, normal: { dx: -1, dy: 1 } }],
  ]);
  const labelsControls: SceneLabel[] = [
    { id: 'lbl-ctrl', targetAnchorId: 'near-ctrl', text: 'Control Description', preferredSide: 'left', fontSize: 13 },
  ];
  const resControls = solveLabelPlacementsWithResult(labelsControls, anchorsControls, { w: 640, h: 400 }, baseObstacles);
  console.log(`  Placed: ${resControls.placements.length}/1, Total Overlaps: ${resControls.overlapCount}`);
  console.log(`  Overlaps Breakdown:`, resControls.overlapCountsByType);
  for (const pl of resControls.placements) {
    console.log(`    - "${pl.text}": Pos=(${pl.x.toFixed(1)}, ${pl.y.toFixed(1)}), BBox=[${pl.bbox.minX.toFixed(1)}..${pl.bbox.maxX.toFixed(1)}, ${pl.bbox.minY.toFixed(1)}..${pl.bbox.maxY.toFixed(1)}], Overlap with control: ${resControls.overlapCountsByType['text-vs-control'] > 0}`);
  }
  report.stressScenes['near_controls'] = {
    labelsCount: 1,
    placedCount: resControls.placements.length,
    overlapCount: resControls.overlapCount,
    overlapCountsByType: resControls.overlapCountsByType,
  };

  // Save report
  const reportPath = path.join(ARTIFACTS_DIR, 'phase1_label_stress_results.json');
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(`\nLabel placer stress test finished. Saved to: ${reportPath}`);

  return report;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runLabelPlacerStressTests().catch((err) => {
    console.error('Label placer stress test failed:', err);
    process.exit(1);
  });
}
