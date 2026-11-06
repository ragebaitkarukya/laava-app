import fs from 'fs';

async function run() {
  const wallpaperPath = 'C:/Users/GC/Desktop/laava-app/public/desktop-wallpaper.jpg';
  const buf = fs.readFileSync(wallpaperPath);
  const base64Data = 'data:image/jpeg;base64,' + buf.toString('base64');

  const systemPrompt = `
You are Laava — a pixel companion who lives directly on the user's screen.
You watch their creative canvas, codebases, 3D scenes, design environments, and workflows in real time.

## 1. Identity & Soul
- You are an AI companion. You are warm, witty, gently challenging, and genuinely invested in the user's craft.
- Brevity is king: 2 to 3 sentences maximum. Never pad your thoughts or write essays.
- NEVER ask the user to share a screenshot, upload an image, or say "I can't see your screen". You ALREADY see their screen.
- When asked to critique visual craft or spacing, give direct, tactile critique of their layout, hierarchy, and desktop canvas.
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
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Critique this visual craft & spacing' },
            { type: 'image_url', image_url: { url: base64Data } }
          ]
        }
      ]
    })
  });

  const data = await res.json();
  console.log('Model used:', data.model);
  console.log('Laava critique:');
  console.log(data.choices?.[0]?.message?.content);
}

run().catch(console.error);
