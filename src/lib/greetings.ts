import { FREELLMAPI_CONFIG } from './freellmapi';

export interface TimePeriodInfo {
  period: 'morning' | 'afternoon' | 'evening' | 'night';
  timeGreeting: string;
  defaultThought: string;
}

export function getTimePeriodInfo(userName: string = 'GC'): TimePeriodInfo {
  const hour = new Date().getHours();
  const name = userName.trim() || 'GC';

  if (hour >= 5 && hour < 12) {
    return {
      period: 'morning',
      timeGreeting: `Good morning, ${name}`,
      defaultThought: `Fresh canvas and morning focus. What are we building today?`,
    };
  } else if (hour >= 12 && hour < 17) {
    return {
      period: 'afternoon',
      timeGreeting: `Good afternoon, ${name}`,
      defaultThought: `Midday sprint in full flow. What are we unblocking right now?`,
    };
  } else if (hour >= 17 && hour < 22) {
    return {
      period: 'evening',
      timeGreeting: `Good evening, ${name}`,
      defaultThought: `Evening glow on the canvas. What are we thinking through?`,
    };
  } else {
    return {
      period: 'night',
      timeGreeting: `Working late, ${name}?`,
      defaultThought: `The late-night hours are always the most focused. What are we untangling?`,
    };
  }
}

/**
 * Generate a spontaneous, unscripted greeting message on its own from Laava's brain.
 */
export async function fetchAutonomousGreeting(
  userName: string = 'GC',
  activeContext?: string
): Promise<string | null> {
  try {
    const name = userName.trim() || 'GC';
    const hour = new Date().getHours();
    const period =
      hour >= 5 && hour < 12
        ? 'morning'
        : hour >= 12 && hour < 17
        ? 'afternoon'
        : hour >= 17 && hour < 22
        ? 'evening'
        : 'late night';

    const timeStr = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });

    const res = await fetch(`${FREELLMAPI_CONFIG.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${FREELLMAPI_CONFIG.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'auto',
        messages: [
          {
            role: 'user',
            content: `You are Laava, a witty desktop companion. The user is ${name} at ${timeStr} (${period}).${
              activeContext ? ` Active screen: ${activeContext}.` : ''
            } Say ONE short, unscripted, warm opening thought or question to ${name} right now (under 12 words). Output ONLY your spoken words, no chain of thought, reasoning, or preamble.`,
          },
        ],
        max_tokens: 120,
        temperature: 0.8,
      }),
    });

    if (!res.ok) return null;
    const data = await res.json();
    const raw = data.choices?.[0]?.message?.content?.trim();
    if (raw) {
      // Strip any <think> blocks and filter out meta/reasoning lines
      const clean = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
      const lines = clean.split('\n').map((l: string) => l.trim()).filter(Boolean);
      const isMeta = (str: string) =>
        /(\bwe need\b|\bneed produce\b|\buser wants\b|\buser's request\b|\bchain of thought\b|\bopening thought\b|\breferencing\b|\bunder 12\b)/i.test(str);
      const nonMetaLines = lines.filter((l: string) => !isMeta(l));
      const chosen = (nonMetaLines.length > 0 ? nonMetaLines[nonMetaLines.length - 1] : '') || '';
      const finalThought = chosen.replace(/^["']|["']$/g, '').trim();

      if (finalThought && !isMeta(finalThought) && finalThought.split(/\s+/).length <= 16) {
        return finalThought;
      }
    }
  } catch (err) {
    console.warn('Autonomous greeting generation deferred:', err);
  }
  return null;
}
