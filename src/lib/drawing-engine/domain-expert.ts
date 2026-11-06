/**
 * Laava Independent Domain Expert Stage (Item 2)
 * 
 * An isolated, independent model call that sees ONLY the subject and audience level.
 * It NEVER sees the illustration plan, fixtures.json, or the compiled scene graph.
 * 
 * Returns:
 * - requiredComponents: Essential topological/physical/structural parts that must appear.
 * - quantitativeFacts: Numerical values, thresholds, equations, or key constants.
 * - axisScalesAndUnits: Expected coordinate axis labels, ranges, and units (if applicable).
 */

import { FREELLMAPI_CONFIG } from './planner.ts';

export interface DomainExpertChecklist {
  subject: string;
  audienceLevel: string;
  requiredComponents: string[];
  quantitativeFacts: string[];
  axisScalesAndUnits: string[];
}

const EXPERT_SYSTEM_PROMPT = `
You are an independent scientific and technical curriculum reviewer.
Your job is to provide the authoritative ground-truth specification for an accurate technical illustration.

CONTRACT:
- You see ONLY the subject title and the target audience level.
- You must identify the non-negotiable physical, anatomical, or mathematical components that must be present for the diagram to be scientifically and technically correct.
- You must specify quantitative facts (ranges, thresholds, formulas) and axis scales/units where relevant.
- Do NOT provide rendering code, coordinate numbers for canvas, or visual styles. Only domain facts.

Return strictly a JSON object:
{
  "subject": string,
  "audienceLevel": string,
  "requiredComponents": string[], // 4 to 8 required physical/structural components
  "quantitativeFacts": string[],   // 2 to 5 key numerical values, thresholds, equations
  "axisScalesAndUnits": string[]   // Axis labels, units, and typical ranges (or empty array if not a Cartesian plot)
}
`.trim();

export async function generateDomainExpertChecklist(
  subject: string,
  audienceLevel: string = 'college / technical',
  signal?: AbortSignal
): Promise<DomainExpertChecklist> {
  const cleanSubject = subject.replace(/[<>{}\\]/g, '').trim().slice(0, 200);

  const res = await fetch(`${FREELLMAPI_CONFIG.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${FREELLMAPI_CONFIG.apiKey}`,
    },
    body: JSON.stringify({
      model: 'auto',
      messages: [
        { role: 'system', content: EXPERT_SYSTEM_PROMPT },
        {
          role: 'user',
          content: `Subject: "${cleanSubject}"\nAudience Level: "${audienceLevel}"\nProvide the rigorous checklist requirements in raw JSON.`,
        },
      ],
      response_format: { type: 'json_object' },
      max_tokens: 1500,
      temperature: 0.1,
    }),
    signal: signal || AbortSignal.timeout(30000),
  });

  if (!res.ok) {
    throw new Error(`Domain expert stage failed with HTTP ${res.status}: ${await res.text()}`);
  }

function extractFirstJsonObject(str: string): string {
  const firstBrace = str.indexOf('{');
  if (firstBrace === -1) return str;
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = firstBrace; i < str.length; i++) {
    const char = str[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (char === '\\') {
      escape = true;
      continue;
    }
    if (char === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (char === '{') {
        depth++;
      } else if (char === '}') {
        depth--;
        if (depth === 0) {
          return str.substring(firstBrace, i + 1);
        }
      }
    }
  }
  const lastBrace = str.lastIndexOf('}');
  return str.substring(firstBrace, lastBrace + 1);
}

  const json = await res.json();
  const raw = json.choices?.[0]?.message?.content?.trim() || '';

  let parsed: any = {};
  try {
    parsed = JSON.parse(extractFirstJsonObject(raw));
  } catch (err: any) {
    throw new Error(`Failed to parse Domain Expert output: ${err.message}`);
  }

  return {
    subject: cleanSubject,
    audienceLevel,
    requiredComponents: Array.isArray(parsed.requiredComponents) ? parsed.requiredComponents : [],
    quantitativeFacts: Array.isArray(parsed.quantitativeFacts) ? parsed.quantitativeFacts : [],
    axisScalesAndUnits: Array.isArray(parsed.axisScalesAndUnits) ? parsed.axisScalesAndUnits : [],
  };
}
