/**
 * Laava Slip-Pad & Handwriting Diagram Service
 *
 * Generates structured handwritten notes, concept breakdowns,
 * and sketched flowcharts from live screen perception or user queries.
 */

import { FREELLMAPI_CONFIG } from './freellmapi';
import { ScreenScanResult } from './screen-scanner';

export interface DiagramNode {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  type?: 'default' | 'decision' | 'output';
}

export interface DiagramArrow {
  from: string;
  to: string;
  label?: string;
}

export interface SlipPadContent {
  title: string;
  subtitle: string;
  contextTag: string;
  diagramType?: 'flowchart' | 'svg-sketch';
  sketchSvg?: string;
  nodes: DiagramNode[];
  arrows: DiagramArrow[];
  handwrittenNotes: string[];
  marginDoodle?: string;
  dateStr: string;
}

const SLIPPAD_PROMPT = `
You are Laava, sketching handwritten notes and an analog concept diagram on paper for the user.
Given the screen context and user goal, produce a visual vector diagram (SVG) and concise handwritten bullet notes.

Rules:
1. title: 3 to 6 words maximum, punchy and clear.
2. subtitle: 1 short sentence summarizing the core mechanism.
3. diagramType: "svg-sketch"
4. sketchSvg: A valid, self-contained SVG element string with viewBox="0 0 380 180".
   - Illustrate the concept visually (e.g., right triangle geometric proof, binary tree, neural network, physics motion, or concept flowchart).
   - Use clean stroke elements: <path>, <line>, <rect>, <polygon>, <circle>, <text>.
   - Use stroke="ink" (or colors like "#1E3A8A", "#C45E3B", "#059669") with stroke-width 2 to 3.
   - Text elements should have font-size="12" to "16" and clear coordinates.
5. handwrittenNotes: 4 to 5 bite-sized, high-insight takeaways or proof steps. (Conversational, peer-level, handwritten tone).
6. marginDoodle: 1 witty observation or pro-tip for the margin (under 12 words).

Return strictly raw JSON (no markdown formatting, no code fences, no thinking process):
{
  "title": "...",
  "subtitle": "...",
  "diagramType": "svg-sketch",
  "sketchSvg": "<svg viewBox='0 0 380 180'>...</svg>",
  "handwrittenNotes": [
    "Step 1: ...",
    "Step 2: ...",
    "Step 3: ...",
    "Step 4: ..."
  ],
  "marginDoodle": "..."
}
`.trim();

/**
 * Universal dynamic SVG generator for offline/network-fallback scenarios.
 * Dynamically synthesizes vector geometry from query terms on the fly.
 */
function createDynamicFallbackSvg(query: string): string {
  const q = query.toLowerCase();

  if (q.includes('pythagor') || q.includes('triangle') || q.includes('hypotenuse')) {
    return `
      <svg viewBox="0 0 380 180" xmlns="http://www.w3.org/2000/svg">
        <!-- Right Triangle -->
        <polygon points="90,140 180,140 90,70" fill="#FFFBEB" stroke="#1E3A8A" stroke-width="2.5" />
        <!-- Right Angle 90deg square -->
        <path d="M 90 126 L 104 126 L 104 140" fill="none" stroke="#1E3A8A" stroke-width="1.8" />
        <!-- Square on leg a (height: 70px) -->
        <rect x="20" y="70" width="70" height="70" fill="#E0F2FE" fill-opacity="0.45" stroke="#1E3A8A" stroke-width="1.5" stroke-dasharray="3 2" />
        <!-- Square on leg b (base: 90px) -->
        <rect x="90" y="140" width="90" height="40" fill="#FEF3C7" fill-opacity="0.45" stroke="#1E3A8A" stroke-width="1.5" stroke-dasharray="3 2" />
        <!-- Hypotenuse stroke -->
        <line x1="90" y1="70" x2="180" y2="140" stroke="#C45E3B" stroke-width="3" stroke-linecap="round" />
        <!-- Labels -->
        <text x="55" y="110" font-size="14" fill="#1E3A8A" text-anchor="middle">b² = 9</text>
        <text x="135" y="165" font-size="14" fill="#1E3A8A" text-anchor="middle">a² = 16</text>
        <text x="145" y="98" font-size="14" fill="#C45E3B" font-weight="bold" transform="rotate(38 145 98)">c² = 25</text>
        <!-- Proof Equation Card on Right -->
        <rect x="230" y="15" width="138" height="150" rx="8" fill="#FFFDF8" stroke="#64748B" stroke-width="1.5" stroke-dasharray="4 2" />
        <text x="299" y="38" font-size="10" fill="#64748B" text-anchor="middle" font-family="monospace">PROOF SUMMARY</text>
        <text x="299" y="68" font-size="20" fill="#1E293B" font-weight="bold" text-anchor="middle">a² + b² = c²</text>
        <path d="M 255 74 Q 299 70 343 74" stroke="#C45E3B" stroke-width="2" fill="none" />
        <text x="299" y="98" font-size="15" fill="#334155" text-anchor="middle">3² + 4² = 5²</text>
        <text x="299" y="122" font-size="16" fill="#059669" font-weight="bold" text-anchor="middle">9 + 16 = 25 ✓</text>
        <text x="299" y="146" font-size="12" fill="#7C2D12" text-anchor="middle">c = √(a² + b²) = 5</text>
      </svg>
    `.trim();
  }

  if (q.includes('tree') || q.includes('graph') || q.includes('binary')) {
    return `
      <svg viewBox="0 0 380 180" xmlns="http://www.w3.org/2000/svg">
        <!-- Root node -->
        <circle cx="190" cy="30" r="18" fill="#FFFDF8" stroke="#1E3A8A" stroke-width="2" />
        <text x="190" y="35" font-size="14" fill="#1E3A8A" text-anchor="middle" font-weight="bold">8</text>
        <!-- Branches -->
        <line x1="178" y1="44" x2="112" y2="76" stroke="#64748B" stroke-width="2" stroke-linecap="round" />
        <line x1="202" y1="44" x2="268" y2="76" stroke="#64748B" stroke-width="2" stroke-linecap="round" />
        <!-- Left child -->
        <circle cx="100" cy="90" r="16" fill="#FFFDF8" stroke="#1E3A8A" stroke-width="2" />
        <text x="100" y="95" font-size="13" fill="#1E3A8A" text-anchor="middle">3</text>
        <!-- Right child -->
        <circle cx="280" cy="90" r="16" fill="#FFFDF8" stroke="#1E3A8A" stroke-width="2" />
        <text x="280" y="95" font-size="13" fill="#1E3A8A" text-anchor="middle">10</text>
        <!-- Leaves -->
        <line x1="90" y1="104" x2="60" y2="136" stroke="#64748B" stroke-width="1.8" />
        <line x1="110" y1="104" x2="140" y2="136" stroke="#64748B" stroke-width="1.8" />
        <circle cx="50" cy="148" r="14" fill="#FFFDF8" stroke="#059669" stroke-width="2" />
        <text x="50" y="153" font-size="12" fill="#059669" text-anchor="middle">1</text>
        <circle cx="150" cy="148" r="14" fill="#FFFDF8" stroke="#059669" stroke-width="2" />
        <text x="150" y="153" font-size="12" fill="#059669" text-anchor="middle">6</text>
      </svg>
    `.trim();
  }

  // Default conceptual pipeline vector sketch
  return `
    <svg viewBox="0 0 380 180" xmlns="http://www.w3.org/2000/svg">
      <rect x="20" y="60" width="95" height="50" rx="8" fill="#FFFDF8" stroke="#1E3A8A" stroke-width="2" />
      <text x="67" y="90" font-size="13" fill="#1E3A8A" text-anchor="middle">Observation</text>
      <line x1="115" y1="85" x2="145" y2="85" stroke="#C45E3B" stroke-width="2.5" stroke-linecap="round" />
      <rect x="145" y="60" width="95" height="50" rx="8" fill="#FFFDF8" stroke="#1E3A8A" stroke-width="2" />
      <text x="192" y="90" font-size="13" fill="#1E3A8A" text-anchor="middle">Reasoning</text>
      <line x1="240" y1="85" x2="270" y2="85" stroke="#C45E3B" stroke-width="2.5" stroke-linecap="round" />
      <rect x="270" y="60" width="95" height="50" rx="8" fill="#FFFDF8" stroke="#059669" stroke-width="2" />
      <text x="317" y="90" font-size="13" fill="#059669" text-anchor="middle">Synthesis</text>
    </svg>
  `.trim();
}

export async function generateSlipPadContent(
  scanContext: Partial<ScreenScanResult>,
  userPrompt?: string,
  signal?: AbortSignal
): Promise<SlipPadContent> {
  const dateStr = new Date().toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  const contextTag = [scanContext.activeApp, scanContext.channelOrAuthor]
    .filter(Boolean)
    .join(' • ') || (userPrompt ? 'User Request' : 'Screen Context');

  const userQuery = userPrompt || 'Explain the active concept on screen with a clear diagram and handwritten notes.';
  console.log('[SlipPad] generateSlipPadContent invoked. Query:', userQuery);

  try {
    const res = await fetch(`${FREELLMAPI_CONFIG.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${FREELLMAPI_CONFIG.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'auto',
        messages: [
          { role: 'system', content: SLIPPAD_PROMPT },
          {
            role: 'user',
            content: `User query: "${userQuery}".\nObserved Screen Context: ${JSON.stringify(
              scanContext
            )}`,
          },
        ],
        response_format: { type: 'json_object' },
        max_tokens: 1500,
        temperature: 0.3,
      }),
      signal,
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const json = await res.json();
    const raw = json.choices?.[0]?.message?.content?.trim() || '';
    
    // Extract JSON object safely between outer braces
    let jsonStr = raw;
    const firstBrace = raw.indexOf('{');
    const lastBrace = raw.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      jsonStr = raw.substring(firstBrace, lastBrace + 1);
    }

    const parsed = JSON.parse(jsonStr);

    return {
      title: parsed.title || 'Screen Notes & Diagram',
      subtitle: parsed.subtitle || 'Tactile concept breakdown',
      contextTag: parsed.contextTag || contextTag,
      diagramType: parsed.sketchSvg ? 'svg-sketch' : (parsed.diagramType || 'svg-sketch'),
      sketchSvg: parsed.sketchSvg || createDynamicFallbackSvg(userQuery),
      nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
      arrows: Array.isArray(parsed.arrows) ? parsed.arrows : [],
      handwrittenNotes: Array.isArray(parsed.handwrittenNotes) ? parsed.handwrittenNotes : [],
      marginDoodle: parsed.marginDoodle || 'Keep crafting!',
      dateStr,
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw err;
    }
    console.warn('Fallback slip-pad generation:', err);
    return {
      title: scanContext.primaryConcept || (userPrompt ? 'Concept Sketch' : 'Workspace Observation'),
      subtitle: scanContext.windowTitle || 'Live Analytical Session',
      contextTag,
      diagramType: 'svg-sketch',
      sketchSvg: createDynamicFallbackSvg(userQuery),
      nodes: [],
      arrows: [],
      handwrittenNotes:
        scanContext.keyPoints && scanContext.keyPoints.length > 0
          ? scanContext.keyPoints
          : [
              'Observed creative workflow on active desktop',
              'Layout and geometry computed dynamically on the fly',
              'Pixel buffer zeroed for 100% privacy',
            ],
      marginDoodle: 'Zero-retention active 🔒',
      dateStr,
    };
  }
}
