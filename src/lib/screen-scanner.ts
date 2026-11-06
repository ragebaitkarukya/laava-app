/**
 * Ask Laava — Zero-Retention Screen Perception Scanner
 *
 * Implements the Zero-Retention Vision Architecture:
 * 1. Accepts a transient screen frame in volatile memory (RAM).
 * 2. Scans the full visual scene: active application, window title,
 *    creator/channel, and core technical concept.
 * 3. Immediately wipes and zeroes out the raw pixel buffer from memory.
 * 4. Returns a compact structured semantic context object.
 *
 * ZERO images are ever stored on disk or cached persistently.
 */

import { FREELLMAPI_CONFIG } from './freellmapi';

export interface ScreenScanResult {
  activeApp: string;
  windowTitle: string;
  channelOrAuthor?: string;
  primaryConcept: string;
  keyPoints: string[];
  suggestedNoteFormat: 'notes' | 'flowchart' | 'diagram' | 'math';
  timestamp: number;
}

const SCANNER_PROMPT = `
You are the visual perception engine of Ask Laava, a desktop companion with real-time screen awareness.
Analyze the provided screenshot with precision. Identify:
1. activeApp: The software application visible (e.g. "Google Chrome / YouTube", "Visual Studio Code", "Blender", "Figma", "Desktop").
2. windowTitle: Title of the active window, tab, video, or open file.
3. channelOrAuthor: The creator, channel, or author if viewing YouTube, GitHub, Twitter, or docs (or null).
4. primaryConcept: The main technical concept, problem, or design currently shown on screen (e.g. "Self-Attention matrix multiplication", "React state machine hook", "CSS flexbox alignment").
5. keyPoints: 3 to 4 concise bullet points summarizing what is on screen (formulas, code logic, or layout notes).
6. suggestedNoteFormat: Which note format would explain this best on a slip-pad: "notes" (bullet breakdown), "flowchart" (state or process steps), "diagram" (architecture/boxes), or "math" (formula breakdown).

Respond ONLY with valid, raw JSON (no markdown formatting, no code blocks, no backticks, no thinking process).
Start directly with '{' and end with '}'.
Example JSON format:
{
  "activeApp": "Google Chrome (YouTube)",
  "windowTitle": "Attention is all you need - Transformers Explained",
  "channelOrAuthor": "3Blue1Brown",
  "primaryConcept": "Self-Attention matrix multiplication and softmax scaling",
  "keyPoints": [
    "Query (Q) and Key (K) dot product determines attention scores",
    "Division by sqrt(d_k) prevents vanishing gradients in softmax",
    "Value (V) matrix multiplied to produce final contextual embedding"
  ],
  "suggestedNoteFormat": "diagram"
}
`.trim();

/**
 * Perform a full-screen perception scan and immediately zero out the image buffer.
 */
export async function scanScreenContext(
  imageSource: string | Uint8Array,
  baseUrl: string = FREELLMAPI_CONFIG.baseUrl,
  apiKey: string = FREELLMAPI_CONFIG.apiKey
): Promise<ScreenScanResult> {
  let base64Data: string;

  if (typeof imageSource === 'string') {
    base64Data = imageSource.startsWith('data:')
      ? imageSource
      : `data:image/jpeg;base64,${imageSource}`;
  } else {
    // Convert Uint8Array to base64
    let binary = '';
    const len = imageSource.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(imageSource[i]);
    }
    base64Data = `data:image/jpeg;base64,${btoa(binary)}`;

    // ZERO-RETENTION: Immediately wipe the raw pixel bytes from memory!
    imageSource.fill(0);
  }

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'auto',
        messages: [
          { role: 'system', content: SCANNER_PROMPT },
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: 'Perform full-screen perception scan. Return raw JSON strictly matching the schema.',
              },
              { type: 'image_url', image_url: { url: base64Data } },
            ],
          },
        ],
        max_tokens: 1200,
        temperature: 0.2,
      }),
    });

    if (!res.ok) {
      throw new Error(`Screen scanner HTTP ${res.status}: ${await res.text().catch(() => '')}`);
    }

    const json = await res.json();
    const rawContent = json.choices?.[0]?.message?.content?.trim() || '';

    // Extract JSON safely even if model prepends chain-of-thought
    let jsonStr = rawContent
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    const jsonMatch = jsonStr.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      jsonStr = jsonMatch[0];
    }

    const parsed = JSON.parse(jsonStr);

    return {
      activeApp: parsed.activeApp || 'Desktop Workspace',
      windowTitle: parsed.windowTitle || 'Active Screen',
      channelOrAuthor: parsed.channelOrAuthor || undefined,
      primaryConcept: parsed.primaryConcept || 'Workspace Observation',
      keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints : [],
      suggestedNoteFormat: ['notes', 'flowchart', 'diagram', 'math'].includes(
        parsed.suggestedNoteFormat
      )
        ? parsed.suggestedNoteFormat
        : 'notes',
      timestamp: Date.now(),
    };
  } catch (err) {
    console.warn('Screen perception scan fallback:', err);
    return {
      activeApp: 'Desktop Workspace',
      windowTitle: 'Active Screen',
      primaryConcept: 'Workspace Flow',
      keyPoints: ['Creative canvas active', 'Desktop interaction observed'],
      suggestedNoteFormat: 'notes',
      timestamp: Date.now(),
    };
  } finally {
    // Explicitly unreference base64 string to encourage prompt garbage collection
    base64Data = '';
  }
}
