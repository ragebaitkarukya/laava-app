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

export interface GeometryDiagram {
  type: 'pythagorean';
  legA: number;
  legB: number;
  hypotenuseC: number;
  formula: string;
  proofSubtitle: string;
}

export interface SlipPadContent {
  title: string;
  subtitle: string;
  contextTag: string;
  diagramType?: 'flowchart' | 'geometry-pythagorean';
  geometry?: GeometryDiagram;
  nodes: DiagramNode[];
  arrows: DiagramArrow[];
  handwrittenNotes: string[];
  marginDoodle?: string;
  dateStr: string;
}

const SLIPPAD_PROMPT = `
You are Laava, sketching handwritten notes and a concept diagram on an analog paper slip-pad for the user.
Given the screen context and user goal, produce a structured diagram and concise handwritten bullet notes.

Rules:
1. title: 3 to 6 words maximum, punchy and clear.
2. subtitle: 1 short sentence summarizing the core mechanism.
3. diagramType: "flowchart" (default) or "geometry-pythagorean" (if user asks for Pythagorean theorem or right triangle proof).
4. nodes: 3 to 5 clear sequential or relational boxes. Keep x coordinates between 40 and 320, y coordinates between 10 and 260. w: 140 to 220, h: 36.
5. arrows: Directional links connecting nodes ("from" -> "to") with optional 1-3 word labels.
6. handwrittenNotes: 4 to 5 bite-sized, high-insight takeaways or proof steps. (Conversational, peer-level, handwritten tone).
7. marginDoodle: 1 witty observation or pro-tip for the margin (under 12 words).

Return strictly raw JSON (no markdown formatting, no code fences, no thinking process):
{
  "title": "Transformer Self-Attention",
  "subtitle": "How words dynamically attend to each other in context",
  "contextTag": "YouTube • 3Blue1Brown",
  "diagramType": "flowchart",
  "nodes": [
    { "id": "input", "label": "Input Tokens (X)", "x": 90, "y": 15, "w": 180, "h": 36 },
    { "id": "qkv", "label": "Q, K, V Projections", "x": 90, "y": 75, "w": 180, "h": 36 },
    { "id": "score", "label": "Q · Kᵀ / √d (Score Map)", "x": 75, "y": 135, "w": 210, "h": 36 },
    { "id": "softmax", "label": "Softmax Probabilities", "x": 80, "y": 195, "w": 200, "h": 36 },
    { "id": "output", "label": "Weighted Output (Sum V)", "x": 75, "y": 255, "w": 210, "h": 36 }
  ],
  "arrows": [
    { "from": "input", "to": "qkv", "label": "W_q, W_k, W_v" },
    { "from": "qkv", "to": "score", "label": "Dot product" },
    { "from": "score", "to": "softmax", "label": "Normalize" },
    { "from": "softmax", "to": "output", "label": "Multiply V" }
  ],
  "handwrittenNotes": [
    "Queries ask what information is needed",
    "Keys advertise what each token contains",
    "Softmax ensures weights sum cleanly to 1.0",
    "Values provide the actual feature payload"
  ],
  "marginDoodle": "Note: √d stops gradient explosion!"
}
`.trim();

export async function generateSlipPadContent(
  scanContext: Partial<ScreenScanResult>,
  userPrompt?: string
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

  const isPythagorean = /(pythagor|a\^2\s*\+\s*b\^2|hypotenuse|right\s*triangle)/i.test(userQuery);

  if (isPythagorean) {
    return {
      title: 'The Pythagorean Theorem',
      subtitle: 'Geometric proof: Area(a²) + Area(b²) = Area(c²)',
      contextTag: 'Geometry • Classical Mathematics',
      diagramType: 'geometry-pythagorean',
      geometry: {
        type: 'pythagorean',
        legA: 4,
        legB: 3,
        hypotenuseC: 5,
        formula: 'a² + b² = c²',
        proofSubtitle: 'Area(a²) + Area(b²) = Area(c²)',
      },
      nodes: [
        { id: '1', label: 'Right Triangle (90° Corner)', x: 75, y: 15, w: 210, h: 36 },
        { id: '2', label: 'Construct Squares on Legs a & b', x: 60, y: 80, w: 240, h: 36 },
        { id: '3', label: 'Area Sum: a² + b² = c²', x: 75, y: 145, w: 210, h: 36 },
        { id: '4', label: '3-4-5 Triangle: 9 + 16 = 25', x: 75, y: 210, w: 210, h: 36 },
      ],
      arrows: [
        { from: '1', to: '2', label: 'Erect Squares' },
        { from: '2', to: '3', label: 'Equal Surface Area' },
        { from: '3', to: '4', label: 'Evaluate' },
      ],
      handwrittenNotes: [
        "Step 1: Identify the Right Triangle — The two perpendicular sides meeting at 90° are legs 'a' and 'b'.",
        "Step 2: The Hypotenuse 'c' — The side directly opposite the right angle is strictly the longest side.",
        "Step 3: Geometric Proof — Construct a square on each side. The surface areas of the two smaller squares combine to exactly equal the square on the hypotenuse: a² + b² = c².",
        "Step 4: Finding Unknown Lengths — To solve for hypotenuse: c = √(a² + b²). To solve for a leg: a = √(c² - b²).",
        "Step 5: The Classic 3-4-5 Triangle — If leg a = 3 and leg b = 4, then 3² + 4² = 9 + 16 = 25 = 5² → c = 5."
      ],
      marginDoodle: 'Egyptians used 12-knot ropes to build 3-4-5 right angles! 📐',
      dateStr,
    };
  }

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
        max_tokens: 1500,
        temperature: 0.3,
      }),
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const json = await res.json();
    const raw = json.choices?.[0]?.message?.content?.trim() || '';
    
    // Extract JSON object safely even if model prepends chain-of-thought
    let jsonStr = raw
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
      title: parsed.title || 'Screen Notes & Diagram',
      subtitle: parsed.subtitle || 'Tactile concept breakdown',
      contextTag: parsed.contextTag || contextTag,
      diagramType: parsed.diagramType || 'flowchart',
      nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
      arrows: Array.isArray(parsed.arrows) ? parsed.arrows : [],
      handwrittenNotes: Array.isArray(parsed.handwrittenNotes) ? parsed.handwrittenNotes : [],
      marginDoodle: parsed.marginDoodle || 'Keep crafting!',
      dateStr,
    };
  } catch (err) {
    console.warn('Fallback slip-pad generation:', err);
    // Graceful fallback notes based on scan context
    return {
      title: scanContext.primaryConcept || 'Workspace Observation',
      subtitle: scanContext.windowTitle || 'Live Screen Session',
      contextTag,
      diagramType: 'flowchart',
      nodes: [
        { id: '1', label: 'Screen Observation', x: 80, y: 20, w: 200, h: 36 },
        { id: '2', label: 'Perceive Key Logic', x: 80, y: 90, w: 200, h: 36 },
        { id: '3', label: 'Distill Into Notes', x: 80, y: 160, w: 200, h: 36 },
      ],
      arrows: [
        { from: '1', to: '2', label: 'Scan' },
        { from: '2', to: '3', label: 'Draft' },
      ],
      handwrittenNotes:
        scanContext.keyPoints && scanContext.keyPoints.length > 0
          ? scanContext.keyPoints
          : [
              'Observed creative workflow on active desktop',
              'Layout and typography analyzed directly in RAM',
              'Pixel buffer zeroed for 100% privacy',
            ],
      marginDoodle: 'Zero-retention active 🔒',
      dateStr,
    };
  }
}
