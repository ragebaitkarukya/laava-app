async function test() {
  const context = {
    activeApp: "Google Chrome (YouTube)",
    windowTitle: "Attention is all you need - Transformer Neural Networks",
    channelOrAuthor: "3Blue1Brown",
    primaryConcept: "Self-Attention Query, Key, Value matrix multiplication",
    keyPoints: [
      "Queries represent what tokens are looking for",
      "Keys represent what tokens contain",
      "Softmax(Q * K^T / sqrt(d_k)) creates the attention weight map",
      "Values are weighted by the map to compute final representation"
    ]
  };

  const PROMPT = `
You are Laava, sketching handwritten notes and a concept diagram on an analog paper slip-pad for the user.
Based on the provided screen context, generate a structured handwritten note & diagram plan.

Return strictly raw JSON (no markdown formatting, no code fences):
{
  "title": "Transformer Self-Attention",
  "subtitle": "How words dynamically attend to each other in context",
  "nodes": [
    { "id": "input", "label": "Tokens / Embeddings", "x": 120, "y": 20, "w": 180, "h": 36 },
    { "id": "qkv", "label": "Q, K, V Projections", "x": 120, "y": 80, "w": 180, "h": 36 },
    { "id": "score", "label": "Q · Kᵀ / √d_k (Score Matrix)", "x": 100, "y": 140, "w": 220, "h": 36 },
    { "id": "softmax", "label": "Softmax Attention Weights", "x": 110, "y": 200, "w": 200, "h": 36 },
    { "id": "output", "label": "Weighted Sum with Values (V)", "x": 90, "y": 260, "w": 240, "h": 36 }
  ],
  "arrows": [
    { "from": "input", "to": "qkv", "label": "Linear projections" },
    { "from": "qkv", "to": "score", "label": "Dot product" },
    { "from": "score", "to": "softmax", "label": "Normalize" },
    { "from": "softmax", "to": "output", "label": "Matrix multiply" }
  ],
  "handwrittenNotes": [
    "Q answers 'what am I looking for?'",
    "K answers 'what do I have to offer?'",
    "Softmax ensures weights sum to 1.0 (probabilities)",
    "V provides the actual informational content passed forward"
  ],
  "marginDoodle": "Pro-tip: sqrt(d_k) prevents softmax gradient death!"
}
`.trim();

  const res = await fetch('http://127.0.0.1:31415/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer freellmapi-916bbb002996579858d36073864328aaeed3a9d1ed4dbbca',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: 'auto',
      messages: [
        { role: 'system', content: PROMPT },
        { role: 'user', content: `Generate handwritten slip-pad notes and flow diagram for: ${JSON.stringify(context)}` }
      ],
      max_tokens: 600,
      temperature: 0.3
    })
  });

  const json = await res.json();
  const raw = json.choices?.[0]?.message?.content?.trim() || '';
  const clean = raw.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim();

  console.log('--- Generated Slip-Pad Structure ---');
  console.log(clean);
  const parsed = JSON.parse(clean);
  console.log('Title:', parsed.title);
  console.log('Nodes count:', parsed.nodes?.length);
  console.log('Arrows count:', parsed.arrows?.length);
  console.log('Notes count:', parsed.handwrittenNotes?.length);
}

test().catch(console.error);
