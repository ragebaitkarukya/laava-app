import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const { generateIllustrationPlan } = await import('../src/lib/drawing-engine/planner.ts');

console.log('Generating plan for molecule-bond-angles...');
try {
  const plan = await generateIllustrationPlan(
    'Water molecule and benzene ring geometry with accurate bond angles',
    {},
    AbortSignal.timeout(60000)
  );
  fs.writeFileSync(path.join(__dirname, 'molecule-bond-angles_plan_cached.json'), JSON.stringify(plan, null, 2));
  console.log('Saved molecule-bond-angles_plan_cached.json successfully!');
} catch (e) {
  console.error('Failed:', e);
}
