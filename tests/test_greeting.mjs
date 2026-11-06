async function run() {
  const name = 'GC';
  const hour = new Date().getHours();
  const period =
    hour >= 5 && hour < 12
      ? 'morning'
      : hour >= 12 && hour < 17
      ? 'afternoon'
      : hour >= 17 && hour < 22
      ? 'evening'
      : 'late night';
  const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const res = await fetch('http://127.0.0.1:31415/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer freellmapi-916bbb002996579858d36073864328aaeed3a9d1ed4dbbca',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: 'auto',
      messages: [
        {
          role: 'user',
          content: `You are Laava, a witty desktop companion. The user is ${name} at ${timeStr} (${period}). Say ONE short, unscripted, warm opening thought or question to ${name} right now (under 10 words). Output ONLY your spoken words, no chain of thought or preamble.`
        }
      ],
      max_tokens: 120,
      temperature: 0.8
    })
  });

  const data = await res.json();
  const raw = data.choices?.[0]?.message?.content?.trim();
  console.log('Raw output:', raw);

  // Clean filter
  let clean = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const lines = clean.split('\n').map(l => l.trim()).filter(Boolean);
  const nonMetaLines = lines.filter(l => !/^(we need|thought|let's|user wants|need produce|in this case)/i.test(l));
  const chosen = (nonMetaLines.length > 0 ? nonMetaLines[nonMetaLines.length - 1] : lines[lines.length - 1]) || '';
  const finalThought = chosen.replace(/^["']|["']$/g, '').trim();

  console.log('Sanitized greeting:', finalThought);
}

run().catch(console.error);
