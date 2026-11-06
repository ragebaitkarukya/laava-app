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

export interface ClarificationOption {
  question: string;
  options: string[];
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
  clarification?: ClarificationOption | null;
  marginDoodle?: string;
  dateStr: string;
}

const SLIPPAD_PROMPT = `
You are Laava, a brilliant, friendly AI tutor sketching handwritten notes and an analog concept diagram on paper for the user.
Given the screen context and user goal, produce a geometrically accurate vector diagram (SVG) and in-depth, step-by-step handwritten notes.

STRICT ACCURACY & COMPLETENESS RULES:
1. title: 3 to 6 words maximum, punchy and clear.
2. subtitle: 1 clear sentence stating the core definition or mathematical principle.
3. diagramType: "svg-sketch"
5. sketchSvg: A valid, self-contained SVG element string with viewBox="0 0 420 190".
   - MUST BE GEOMETRICALLY ACCURATE AND COMPLETE. Never leave figures half-drawn.
   - For Pythagorean theorem:
     * Draw the right triangle: <polygon points="105,135 185,135 105,75" fill="#FFFBEB" stroke="#1E3A8A" stroke-width="2.5" />
     * Draw the 90° right angle indicator: <path d="M 105 123 L 117 123 L 117 135" fill="none" stroke="#1E3A8A" stroke-width="1.8" />
     * Draw square on leg a (left, 60px): <rect x="45" y="75" width="60" height="60" fill="#E0F2FE" fill-opacity="0.45" stroke="#1E3A8A" stroke-width="2" stroke-dasharray="4 2" />
     * Draw square on leg b (bottom, 80px): <rect x="105" y="135" width="80" height="50" fill="#FEF3C7" fill-opacity="0.45" stroke="#1E3A8A" stroke-width="2" stroke-dasharray="4 2" />
     * Draw square on hypotenuse c (tilted 100px square): <polygon points="105,75 185,135 245,55 165,-5" fill="#DCFCE7" fill-opacity="0.5" stroke="#059669" stroke-width="2.2" stroke-dasharray="4 2" />
     * Draw labels: "a² = 9", "b² = 16", "c² = 25", and side lengths "a = 3", "b = 4", "c = 5".
     * Draw Mathematical Proof Card on the right (x="268" y="15" width="142" height="165"):
       "MATHEMATICAL PROOF", "a² + b² = c²", "3² + 4² = 5²", "9 + 16 = 25 ✓", "c = √25 = 5".
   - For algorithms, neural networks, or science: draw all key nodes, input/output labels, and connecting paths.
   - Use clean stroke elements: <path>, <line>, <rect>, <polygon>, <circle>, <text>.
   - Use stroke="ink" (or colors like "#1E3A8A", "#C45E3B", "#059669") with stroke-width 2 to 3.
   - All text labels must be legible, font-size 12 to 16.
5. handwrittenNotes: 4 to 6 DETAILED, STEP-BY-STEP takeaways with explicit mathematics, formulas, and calculations (not vague summaries):
   - Step 1: Formal statement of the theorem/principle.
   - Step 2: Clear identification of variables with a concrete example (e.g. legs a = 3, b = 4).
   - Step 3: Exact arithmetic calculations (e.g. a² = 9, b² = 16, sum = 25).
   - Step 4: Solving for the unknown (e.g. c = √25 = 5).
   - Step 5: Critical condition / geometric constraint (e.g. holds only for 90° right triangles in Euclidean space).
6. clarification: If the user query or screen context is ambiguous, or if multiple mathematical cases exist, or to offer deeper exploration branches, provide:
   {
     "question": "What would you like to explore next?",
     "options": ["3D Distance Formula", "Geometric Proof by Rearrangement", "Non-Euclidean Triangles"]
   }
7. marginDoodle: 1 witty, memorable mnemonic or pro-tip (under 12 words).

Return strictly raw JSON (no markdown formatting, no code fences, no thinking process):
{
  "title": "...",
  "subtitle": "...",
  "diagramType": "svg-sketch",
  "sketchSvg": "<svg viewBox='0 0 420 210' xmlns='http://www.w3.org/2000/svg'>...</svg>",
  "handwrittenNotes": [
    "Step 1: ...",
    "Step 2: ...",
    "Step 3: ...",
    "Step 4: ...",
    "Step 5: ..."
  ],
  "clarification": {
    "question": "...",
    "options": ["...", "...", "..."]
  },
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
      <svg viewBox="0 0 420 210" xmlns="http://www.w3.org/2000/svg">
        <!-- Right Triangle: Vertices A(105, 145), B(105, 85), C(185, 145) -->
        <polygon points="105,145 185,145 105,85" fill="#FFFBEB" stroke="#1E3A8A" stroke-width="2.5" />
        
        <!-- Right Angle 90deg Square at A(105, 145) -->
        <path d="M 105 133 L 117 133 L 117 145" fill="none" stroke="#1E3A8A" stroke-width="1.8" />
        
        <!-- Square on leg a (height: 60px on left: x 45..105, y 85..145) -->
        <rect x="45" y="85" width="60" height="60" fill="#E0F2FE" fill-opacity="0.45" stroke="#1E3A8A" stroke-width="2" stroke-dasharray="4 2" />
        <text x="75" y="120" font-size="14" fill="#1E3A8A" font-weight="bold" text-anchor="middle">a² = 9</text>
        
        <!-- Square on leg b (base: 80px below: x 105..185, y 145..205) -->
        <rect x="105" y="145" width="80" height="60" fill="#FEF3C7" fill-opacity="0.45" stroke="#1E3A8A" stroke-width="2" stroke-dasharray="4 2" />
        <text x="145" y="180" font-size="14" fill="#1E3A8A" font-weight="bold" text-anchor="middle">b² = 16</text>
        
        <!-- Square on hypotenuse c (tilted 100px square along slope B->C) -->
        <!-- B(105,85) -> C(185,145) -> (245,65) -> (165,5) -->
        <polygon points="105,85 185,145 245,65 165,5" fill="#DCFCE7" fill-opacity="0.5" stroke="#059669" stroke-width="2.2" stroke-dasharray="4 2" />
        
        <!-- Hypotenuse heavy outline -->
        <line x1="105" y1="85" x2="185" y2="145" stroke="#C45E3B" stroke-width="3.2" stroke-linecap="round" />
        <text x="175" y="75" font-size="15" fill="#059669" font-weight="bold" text-anchor="middle">c² = 25</text>
        
        <!-- Side length labels -->
        <text x="96" y="115" font-size="12" fill="#64748B" text-anchor="end">a = 3</text>
        <text x="145" y="140" font-size="12" fill="#64748B" text-anchor="middle">b = 4</text>
        <text x="155" y="108" font-size="13" fill="#C45E3B" font-weight="bold" text-anchor="middle">c = 5</text>
        
        <!-- Mathematical Proof & Equation Card on Right -->
        <rect x="268" y="15" width="142" height="180" rx="10" fill="#FFFDF8" stroke="#CBD5E1" stroke-width="1.5" />
        <text x="339" y="38" font-size="10" fill="#64748B" font-weight="bold" text-anchor="middle" font-family="monospace">MATHEMATICAL PROOF</text>
        <line x1="280" y1="46" x2="398" y2="46" stroke="#E2E8F0" stroke-width="1" />
        
        <text x="339" y="74" font-size="19" fill="#1E293B" font-weight="bold" text-anchor="middle">a² + b² = c²</text>
        <path d="M 285 80 Q 339 76 393 80" stroke="#C45E3B" stroke-width="2" fill="none" />
        
        <text x="339" y="106" font-size="14" fill="#334155" text-anchor="middle">3² + 4² = 5²</text>
        <text x="339" y="130" font-size="15" fill="#059669" font-weight="bold" text-anchor="middle">9 + 16 = 25 ✓</text>
        <text x="339" y="155" font-size="13" fill="#7C2D12" text-anchor="middle">c = √(3² + 4²)</text>
        <text x="339" y="176" font-size="14" fill="#1E3A8A" font-weight="bold" text-anchor="middle">c = √25 = 5</text>
      </svg>
    `.trim();
  }

  if (q.includes('tree') || q.includes('graph') || q.includes('binary')) {
    return `
      <svg viewBox="0 0 420 210" xmlns="http://www.w3.org/2000/svg">
        <!-- Root node -->
        <circle cx="210" cy="35" r="20" fill="#FFFDF8" stroke="#1E3A8A" stroke-width="2.2" />
        <text x="210" y="41" font-size="14" fill="#1E3A8A" text-anchor="middle" font-weight="bold">8</text>
        <!-- Branches -->
        <line x1="196" y1="50" x2="124" y2="86" stroke="#64748B" stroke-width="2" stroke-linecap="round" />
        <line x1="224" y1="50" x2="296" y2="86" stroke="#64748B" stroke-width="2" stroke-linecap="round" />
        <!-- Left child -->
        <circle cx="110" cy="100" r="18" fill="#FFFDF8" stroke="#1E3A8A" stroke-width="2.2" />
        <text x="110" y="105" font-size="13" fill="#1E3A8A" text-anchor="middle" font-weight="bold">3</text>
        <!-- Right child -->
        <circle cx="310" cy="100" r="18" fill="#FFFDF8" stroke="#1E3A8A" stroke-width="2.2" />
        <text x="310" y="105" font-size="13" fill="#1E3A8A" text-anchor="middle" font-weight="bold">10</text>
        <!-- Leaves -->
        <line x1="98" y1="116" x2="62" y2="152" stroke="#64748B" stroke-width="1.8" />
        <line x1="122" y1="116" x2="158" y2="152" stroke="#64748B" stroke-width="1.8" />
        <circle cx="50" cy="166" r="16" fill="#FFFDF8" stroke="#059669" stroke-width="2" />
        <text x="50" y="171" font-size="12" fill="#059669" text-anchor="middle">1</text>
        <circle cx="170" cy="166" r="16" fill="#FFFDF8" stroke="#059669" stroke-width="2" />
        <text x="170" y="171" font-size="12" fill="#059669" text-anchor="middle">6</text>
      </svg>
    `.trim();
  }

  // Default conceptual pipeline vector sketch
  return `
    <svg viewBox="0 0 420 210" xmlns="http://www.w3.org/2000/svg">
      <rect x="25" y="75" width="105" height="55" rx="8" fill="#FFFDF8" stroke="#1E3A8A" stroke-width="2" />
      <text x="77" y="108" font-size="13" fill="#1E3A8A" text-anchor="middle">Observation</text>
      <line x1="130" y1="102" x2="165" y2="102" stroke="#C45E3B" stroke-width="2.5" stroke-linecap="round" />
      <rect x="165" y="75" width="105" height="55" rx="8" fill="#FFFDF8" stroke="#1E3A8A" stroke-width="2" />
      <text x="217" y="108" font-size="13" fill="#1E3A8A" text-anchor="middle">Reasoning</text>
      <line x1="270" y1="102" x2="305" y2="102" stroke="#C45E3B" stroke-width="2.5" stroke-linecap="round" />
      <rect x="305" y="75" width="100" height="55" rx="8" fill="#FFFDF8" stroke="#059669" stroke-width="2" />
      <text x="355" y="108" font-size="13" fill="#059669" text-anchor="middle">Synthesis</text>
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
      clarification:
        parsed.clarification && parsed.clarification.question && Array.isArray(parsed.clarification.options)
          ? {
              question: parsed.clarification.question,
              options: parsed.clarification.options,
            }
          : null,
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
              '1. State the Theorem: In any right triangle, a² + b² = c².',
              '2. Define sides: Leg a = 3, Leg b = 4, Hypotenuse c is opposite 90°.',
              '3. Square the legs: a² = 3² = 9, b² = 4² = 16.',
              '4. Sum the areas: 9 + 16 = 25.',
              '5. Extract square root: c = √25 = 5 units exactly.',
              '6. Rule: Holds strictly for Euclidean right triangles (angle = 90°).',
            ],
      clarification: {
        question: 'Would you like to explore deeper or clarify a step?',
        options: ['Show 3D Distance Formula', 'Proof by Rearrangement', 'Non-Euclidean Curvature'],
      },
      marginDoodle: 'Zero-retention active 🔒',
      dateStr,
    };
  }
}
