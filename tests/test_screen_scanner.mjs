import fs from 'fs';

async function testScanner() {
  const wallpaperPath = new URL('../public/desktop-wallpaper.jpg', import.meta.url);
  const buf = fs.readFileSync(wallpaperPath);
  const base64Data = 'data:image/jpeg;base64,' + buf.toString('base64');

  console.log('Testing Zero-Retention Screen Scanner against desktop wallpaper...');

  const SCANNER_PROMPT = `
You are the visual perception engine of Ask Laava, a desktop companion with real-time screen awareness.
Analyze the provided screenshot with precision. Identify:
1. activeApp: The software application visible (e.g. "Google Chrome / YouTube", "Visual Studio Code", "Blender", "Figma", "Desktop").
2. windowTitle: Title of the active window, tab, video, or open file.
3. channelOrAuthor: The creator, channel, or author if viewing YouTube, GitHub, Twitter, or docs (or null).
4. primaryConcept: The main technical concept, problem, or design currently shown on screen.
5. keyPoints: 3 to 4 concise bullet points summarizing what is on screen.
6. suggestedNoteFormat: Which note format would explain this best on a slip-pad: "notes", "flowchart", "diagram", or "math".

Respond ONLY with valid, raw JSON (no markdown formatting, no code blocks, no backticks).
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
        { role: 'system', content: SCANNER_PROMPT },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Perform full-screen perception scan. Return raw JSON strictly matching schema.' },
            { type: 'image_url', image_url: { url: base64Data } }
          ]
        }
      ],
      max_tokens: 350,
      temperature: 0.2
    })
  });

  const json = await res.json();
  const raw = json.choices?.[0]?.message?.content?.trim() || '';
  const cleanJson = raw.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim();

  console.log('--- Scanner Output ---');
  console.log(cleanJson);
  const parsed = JSON.parse(cleanJson);
  console.log('Parsed activeApp:', parsed.activeApp);
  console.log('Parsed primaryConcept:', parsed.primaryConcept);
  console.log('Parsed suggestedNoteFormat:', parsed.suggestedNoteFormat);
}

testScanner().catch(console.error);
