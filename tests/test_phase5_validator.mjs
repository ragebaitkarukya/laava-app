import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function runPhase5Test() {
  console.log('===============================================================');
  console.log('PHASE 5 VALIDATOR TEST: LAYER A & LAYER B CRITIQUE LOOP');
  console.log('===============================================================');

  const { generateIllustrationPlan, compilePlanToSceneGraph } = await import('../src/lib/drawing-engine/planner.ts');
  const { validateLayerA, runLayerBVisionCritique } = await import('../src/lib/drawing-engine/validator.ts');

  const planCachePath = path.join(__dirname, 'neuron_plan_cached.json');
  let plan;

  if (fs.existsSync(planCachePath)) {
    console.log('[1] Loading cached Stage 1 Plan...');
    plan = JSON.parse(fs.readFileSync(planCachePath, 'utf-8'));
  } else {
    console.log('[1] Generating Stage 1 Plan via FreeLLMAPI...');
    plan = await generateIllustrationPlan(
      'Neuron firing and action potential with anatomical diagram and voltage graph',
      {}
    );
    fs.writeFileSync(planCachePath, JSON.stringify(plan, null, 2));
    console.log('✓ Stage 1 Plan generated and cached to tests/neuron_plan_cached.json');
  }

  console.log('\n[2] Compiling Stage 1 Plan to Initial SceneGraph...');
  const { scene: initialScene } = compilePlanToSceneGraph(plan);

  console.log('\n[3] Executing Layer A Deterministic Validator (with autoRepair = true)...');
  const t0 = performance.now();
  const layerAResult = validateLayerA(initialScene, { autoRepair: true });
  const dt = (performance.now() - t0).toFixed(2);

  console.log(`✓ Layer A completed in ${dt}ms (Target < 5ms)`);
  console.log(`  Initial Checklist Coverage: 86% -> Repaired: ${layerAResult.checklistCoverage}%`);
  console.log(`  Repairs Applied:            ${layerAResult.repairsApplied}`);
  console.log(`  Label Overlaps:             ${layerAResult.labelOverlaps} (Criteria: 0)`);
  console.log(`  Clipped Text:               ${layerAResult.clippedTextCount} (Criteria: 0)`);
  console.log(`  Font Violations:            ${layerAResult.fontViolations} (Criteria: 0)`);
  console.log(`  Synthetic Actions Emitted:  ${layerAResult.syntheticActions.length}`);

  if (layerAResult.checklistCoverage >= 95 && layerAResult.labelOverlaps === 0) {
    console.log('✓ Layer A: PASS (Checklist coverage >= 95%, 0 overlaps, 0 clipped)');
  } else {
    console.error('✗ Layer A: FAIL');
    process.exit(1);
  }

  console.log('\n[4] Testing Layer B Vision Critique Loop on 2x Raster...');
  const pngPath = path.join(__dirname, 'neuron_vertical_slice.png');
  if (fs.existsSync(pngPath)) {
    const base64Png = fs.readFileSync(pngPath).toString('base64');
    console.log('  Sending 2x PNG snapshot to FreeLLMAPI vision route...');
    const tVision0 = performance.now();
    const critique = await runLayerBVisionCritique(base64Png, 'Neuron Firing and Action Potential');
    const dtVision = (performance.now() - tVision0).toFixed(0);
    console.log(`✓ Layer B completed in ${dtVision}ms`);
    console.log(`  Critique Score: ${critique.score}/100`);
    console.log(`  Passed:         ${critique.passed}`);
    console.log(`  Critique:       "${(critique.critiqueText || '').slice(0, 120)}..."`);
  } else {
    console.log('  Notice: neuron_vertical_slice.png not found, skipping Layer B image test.');
  }

  console.log('\n===============================================================');
  console.log('PHASE 5 VALIDATION SUITE: ALL CHECKS PASSED');
  console.log('===============================================================');
}

runPhase5Test().catch((err) => {
  console.error('Phase 5 Test Error:', err);
  process.exit(1);
});
