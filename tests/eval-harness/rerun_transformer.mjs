import fs from 'fs';

async function rerun() {
  const fixtures = JSON.parse(fs.readFileSync('./tests/eval-harness/fixtures.json'));
  const transformer = fixtures.find(f => f.id === 'transformer-attention');
  const slippadSrc = fs.readFileSync('./src/lib/slippad-service.ts', 'utf8');
  const match = slippadSrc.match(/const SLIPPAD_PROMPT = `([\s\S]*?)`\.trim\(\);/);
  const prompt = match[1];

  console.log('Fetching transformer-attention baseline...');
  const res = await fetch('http://127.0.0.1:31415/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer freellmapi-916bbb002996579858d36073864328aaeed3a9d1ed4dbbca',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'auto',
      messages: [
        { role: 'system', content: prompt },
        { role: 'user', content: `User query: "${transformer.prompt}".\nObserved Screen Context: {}` }
      ],
      response_format: { type: 'json_object' },
      max_tokens: 2500,
      temperature: 0.2
    })
  });

  console.log('Status:', res.status);
  const data = await res.json();
  const raw = data.choices?.[0]?.message?.content || '';
  fs.writeFileSync('./tests/eval-harness/baseline_transformer-attention.json', raw);
  console.log('Done, length:', raw.length);
}

rerun().catch(console.error);
