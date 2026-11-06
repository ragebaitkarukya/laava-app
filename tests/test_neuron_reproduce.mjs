import fs from 'fs';

async function testNeuron() {
  const slippadSrc = fs.readFileSync('./src/lib/slippad-service.ts', 'utf8');
  const match = slippadSrc.match(/const SLIPPAD_PROMPT = `([\s\S]*?)`\.trim\(\);/);
  if (!match) throw new Error('Could not extract SLIPPAD_PROMPT');
  const prompt = match[1];

  console.log('Extracted prompt length:', prompt.length);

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
        {
          role: 'user',
          content: 'User query: "Neuron firing and action potential with diagram and steps".\nObserved Screen Context: {}',
        },
      ],
      response_format: { type: 'json_object' },
      max_tokens: 2500,
      temperature: 0.2,
    }),
  });

  const json = await res.json();
  const raw = json.choices?.[0]?.message?.content?.trim() || '';
  fs.writeFileSync('./tests/neuron_raw_output.json', raw, 'utf8');
  console.log('Response saved to ./tests/neuron_raw_output.json');

  const parsed = JSON.parse(raw);
  console.log('Title:', parsed.title);
  console.log('Subtitle:', parsed.subtitle);
  console.log('sketchSvg length:', parsed.sketchSvg?.length);
  console.log('Notes count:', parsed.handwrittenNotes?.length);
  console.log('SVG content preview:', parsed.sketchSvg?.substring(0, 300));
}

testNeuron().catch(console.error);
