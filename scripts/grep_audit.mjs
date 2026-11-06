import fs from 'fs';
import path from 'path';

function walk(dir) {
  let results = [];
  const list = fs.readdirSync(dir);
  list.forEach(file => {
    const full = path.join(dir, file);
    const stat = fs.statSync(full);
    if (stat && stat.isDirectory()) {
      if (!full.includes('node_modules') && !full.includes('.git') && !full.includes('dist') && !full.includes('tests')) {
        results = results.concat(walk(full));
      }
    } else {
      if (file.endsWith('.tsx') || file.endsWith('.ts') || file.endsWith('.html') || file.endsWith('.json') || file.endsWith('.js') || file.endsWith('.mjs')) {
        results.push(full);
      }
    }
  });
  return results;
}

const terms = ['neuron', 'axon', 'soma', 'dendrite', 'myelin', 'ranvier', 'synap', 'heart', 'atrium', 'ventricle', 'cell', 'chloroplast', 'lens', 'unit circle'];
const files = walk('C:/Users/GC/Desktop/laava-app/src');
const hits = [];

files.forEach(f => {
  const content = fs.readFileSync(f, 'utf8');
  const lines = content.split('\n');
  lines.forEach((line, idx) => {
    terms.forEach(term => {
      const regex = new RegExp('\\b' + term, 'i');
      if (regex.test(line)) {
        hits.push({
          file: path.relative('C:/Users/GC/Desktop/laava-app', f).replace(/\\/g, '/'),
          lineNum: idx + 1,
          term,
          line: line.trim()
        });
      }
    });
  });
});

console.log('TOTAL HITS:', hits.length);
hits.forEach(h => {
  console.log(`${h.file}:${h.lineNum} [${h.term}] ${h.line}`);
});
