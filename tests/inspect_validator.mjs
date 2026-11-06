import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const { compilePlanToSceneGraph } = await import('../src/lib/drawing-engine/planner.ts');
const { DOMAIN_CHECKLIST_RULES, validateLayerA } = await import('../src/lib/drawing-engine/validator.ts');

const plan = JSON.parse(fs.readFileSync(path.join(__dirname, 'neuron_plan_cached.json'), 'utf-8'));
const { scene } = compilePlanToSceneGraph(plan);
const rule = DOMAIN_CHECKLIST_RULES[0];

console.log('--- Initial Scene Evaluation ---');
rule.requiredItems.forEach(item => {
  console.log(item.key, item.validator(scene));
});

console.log('\n--- Running validateLayerA ---');
const res = validateLayerA(scene, { autoRepair: true });
console.log('Result:', {
  score: res.score,
  valid: res.valid,
  checklistCoverage: res.checklistCoverage,
  unmatchedItems: res.unmatchedItems,
  repairsApplied: res.repairsApplied,
  violations: res.violations
});
