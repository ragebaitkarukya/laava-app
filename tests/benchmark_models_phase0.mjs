import crypto from 'crypto';

const API_KEY = 'freellmapi-916bbb002996579858d36073864328aaeed3a9d1ed4dbbca';
const BASE_URL = 'http://127.0.0.1:31415/v1';

function sha256(str) {
  return crypto.createHash('sha256').update(str).digest('hex').slice(0, 12);
}

const CANDIDATE_MODELS = [
  'qwen3.8-27b',
  'llama-3.3-70b',
  'claude-sonnet-4-5',
  'auto'
];

const VISION_MODELS = [
  'qwen2.5-vl-72b',
  'llama-3.2-90b-vision',
  'auto'
];

// Test 1: Streaming NDJSON Lesson Stream
async function benchmarkLessonStream(model) {
  const systemPrompt = `You are Laava's lesson drawer. Output ONLY newline-delimited JSON events. Every event: {"v":1,"scene":"s1","seq":<int>,"t":"<type>", ...}. No markdown, no prose.
Emit scene.begin, then one group.begin with beat 1, two object.add (a rect and a line), one label constraint, and group.commit.`;
  const userPrompt = `Explain an electrical battery cell with positive and negative terminals.`;
  const promptHash = sha256(systemPrompt + userPrompt);

  const t0 = performance.now();
  let firstTokenTime = 0;
  let rawChunks = [];

  try {
    const res = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        stream: true,
        temperature: 0.1,
        max_tokens: 1000
      }),
      signal: AbortSignal.timeout(15000)
    });

    if (!res.ok) {
      return {
        model,
        ok: false,
        status: res.status,
        error: `HTTP ${res.status}: ${await res.text()}`,
        promptHash
      };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let done = false;

    while (!done) {
      const { value, done: readerDone } = await reader.read();
      done = readerDone;
      if (value) {
        if (!firstTokenTime) {
          firstTokenTime = performance.now() - t0;
        }
        rawChunks.push(decoder.decode(value, { stream: true }));
      }
    }

    const totalTime = performance.now() - t0;
    const fullText = rawChunks.join('');

    const lines = fullText.split('\n');
    let emittedContent = '';
    for (const line of lines) {
      if (line.startsWith('data: ')) {
        const dataStr = line.slice(6).trim();
        if (dataStr === '[DONE]') continue;
        try {
          const parsed = JSON.parse(dataStr);
          const delta = parsed.choices?.[0]?.delta?.content || '';
          emittedContent += delta;
        } catch {}
      }
    }

    const ndjsonLines = emittedContent.trim().split('\n').map(l => l.trim()).filter(Boolean);
    let validJsonLines = 0;
    let errors = [];

    for (const l of ndjsonLines) {
      if (l.startsWith('```')) {
        errors.push('Markdown fence detected');
        continue;
      }
      try {
        const obj = JSON.parse(l);
        if (obj.v === 1 && typeof obj.seq === 'number' && obj.t) {
          validJsonLines++;
        } else {
          errors.push(`Missing v, seq, or t in: ${l.slice(0, 40)}`);
        }
      } catch (e) {
        errors.push(`JSON parse error: ${e.message} on line: ${l.slice(0, 40)}`);
      }
    }

    return {
      model,
      ok: validJsonLines >= 3 && errors.length === 0,
      ttftMs: Math.round(firstTokenTime),
      totalMs: Math.round(totalTime),
      linesCount: ndjsonLines.length,
      validJsonLines,
      errors,
      promptHash,
      sampleOutput: ndjsonLines.slice(0, 2)
    };
  } catch (err) {
    return {
      model,
      ok: false,
      error: err.message,
      promptHash
    };
  }
}

// Test 2: Domain Expert Stage (Structured JSON object)
async function benchmarkExpertCall(model) {
  const systemPrompt = `You are an independent domain expert. Return JSON ONLY with:
{"requiredComponents": string[], "quantitativeFacts": string[], "axisScalesAndUnits": string[]}.
No markdown fences, no prose.`;
  const userPrompt = `Subject: RC low-pass filter with frequency response curve. Audience: undergraduate engineering.`;
  const promptHash = sha256(systemPrompt + userPrompt);

  const t0 = performance.now();
  try {
    const res = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        response_format: { type: 'json_object' },
        temperature: 0.1,
        max_tokens: 1000
      }),
      signal: AbortSignal.timeout(15000)
    });

    const elapsed = Math.round(performance.now() - t0);
    if (!res.ok) {
      return { model, ok: false, status: res.status, error: await res.text(), promptHash };
    }

    const data = await res.json();
    const content = data.choices?.[0]?.message?.content || '';
    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch (e) {
      const cleaned = content.replace(/```json\n?|\n?```/g, '').trim();
      parsed = JSON.parse(cleaned);
    }

    const hasReq = Array.isArray(parsed.requiredComponents) && parsed.requiredComponents.length >= 3;
    const hasFacts = Array.isArray(parsed.quantitativeFacts);
    const hasScales = Array.isArray(parsed.axisScalesAndUnits);

    return {
      model,
      ok: hasReq && hasFacts && hasScales,
      elapsedMs: elapsed,
      componentCount: parsed.requiredComponents?.length || 0,
      factsCount: parsed.quantitativeFacts?.length || 0,
      scalesCount: parsed.axisScalesAndUnits?.length || 0,
      promptHash,
      sampleComponent: parsed.requiredComponents?.[0]
    };
  } catch (err) {
    return { model, ok: false, error: err.message, promptHash };
  }
}

// Test 3: Vision/ContextBrief Stage
async function benchmarkContextBrief(model) {
  const systemPrompt = `You are a screen context extractor. Return JSON ONLY:
{"activeApp": string, "whatUserIsDoingNow": string, "topic": string, "userGoal": string, "namedEntitiesOnScreen": [{"kind": string, "text": string}], "audienceLevel": string, "ambiguity": null, "outputMode": "card"|"marker"|"speech"}`;
  const userPrompt = `Utterance: "Explain how this capacitor charges up"
Active Window: "CircuitLab - RC Transients"
Process: "chrome.exe"`;
  const promptHash = sha256(systemPrompt + userPrompt);

  const t0 = performance.now();
  try {
    const res = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        response_format: { type: 'json_object' },
        temperature: 0.1,
        max_tokens: 600
      }),
      signal: AbortSignal.timeout(15000)
    });

    const elapsed = Math.round(performance.now() - t0);
    if (!res.ok) {
      return { model, ok: false, status: res.status, error: await res.text(), promptHash };
    }

    const data = await res.json();
    const content = data.choices?.[0]?.message?.content || '';
    const parsed = JSON.parse(content.replace(/```json\n?|\n?```/g, '').trim());

    return {
      model,
      ok: !!(parsed.activeApp && parsed.topic && parsed.outputMode),
      elapsedMs: elapsed,
      outputMode: parsed.outputMode,
      topic: parsed.topic,
      promptHash
    };
  } catch (err) {
    return { model, ok: false, error: err.message, promptHash };
  }
}

async function run() {
  console.log('=== BENCHMARKING CANDIDATE MODELS ON FREELLMAPI ===\n');

  console.log('--- 1. Lesson Stream (NDJSON Streaming) ---');
  const streamResults = [];
  for (const m of CANDIDATE_MODELS) {
    process.stdout.write(`Testing ${m}... `);
    const res = await benchmarkLessonStream(m);
    streamResults.push(res);
    console.log(res.ok ? `OK (TTFT ${res.ttftMs}ms, Total ${res.totalMs}ms, ${res.validJsonLines} lines)` : `FAIL (${res.error || res.errors?.[0]})`);
  }

  console.log('\n--- 2. Domain Expert Stage (Structured JSON) ---');
  const expertResults = [];
  for (const m of CANDIDATE_MODELS) {
    process.stdout.write(`Testing ${m}... `);
    const res = await benchmarkExpertCall(m);
    expertResults.push(res);
    console.log(res.ok ? `OK (Elapsed ${res.elapsedMs}ms, ${res.componentCount} components)` : `FAIL (${res.error})`);
  }

  console.log('\n--- 3. ContextBrief Stage ---');
  const briefResults = [];
  for (const m of VISION_MODELS) {
    process.stdout.write(`Testing ${m}... `);
    const res = await benchmarkContextBrief(m);
    briefResults.push(res);
    console.log(res.ok ? `OK (Elapsed ${res.elapsedMs}ms, Mode: ${res.outputMode})` : `FAIL (${res.error})`);
  }

  console.log('\n=== RAW BENCHMARK SUMMARY TABLE ===');
  console.log(JSON.stringify({ streamResults, expertResults, briefResults }, null, 2));
}

run();
