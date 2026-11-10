import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const API_KEY = 'freellmapi-916bbb002996579858d36073864328aaeed3a9d1ed4dbbca';
const BASE_URL = 'http://127.0.0.1:31415/v1';
const ARTIFACTS_DIR = 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8';

function sha256(str) {
  return crypto.createHash('sha256').update(str).digest('hex').slice(0, 12);
}

const SUBJECTS = [
  {
    id: 'pythagorean',
    title: 'Pythagorean Theorem',
    prompt: 'Generate a 6-beat lesson explaining the Pythagorean theorem: a right triangle with legs a=3, b=4, hypotenuse c=5, and squares on each side.'
  },
  {
    id: 'action_potential',
    title: 'Action Potential',
    prompt: 'Generate a 6-beat lesson explaining an action potential: resting potential (-70mV), depolarization spike to +40mV, repolarization, and refractory period.'
  },
  {
    id: 'neural_net',
    title: 'Neural Network',
    prompt: 'Generate a 6-beat lesson explaining an artificial neural network classification layer: 3 inputs, 4 hidden nodes with one active focus node, and 2 outputs.'
  }
];

const CANDIDATE_MODELS = [
  'claude-sonnet-4-5',
  'claude-haiku-4-5',
  'auto',
  'gemini-flash'
];

const SYSTEM_PROMPT = `You are Laava SlipPad's streaming lesson drawer. Output ONLY newline-delimited JSON events conforming to protocol v1.
Every line MUST be a single valid JSON object starting with {"v":1,"scene":"s1","seq":<int>,"t":"<type>", ...}.
NO markdown fences (no \`\`\`json). NO conversational prose.
Protocol events across 6 beats:
- {"v":1,"scene":"s1","seq":0,"t":"scene.begin","title":"...","canvas":{"w":640,"h":400},"mode":"card"}
- {"v":1,"scene":"s1","seq":1,"t":"group.begin","group":"g1","beat":1}
- {"v":1,"scene":"s1","seq":2,"t":"object.add","group":"g1","obj":{"type":"polygon"|"rect"|"line"|"ellipse"|"text"|"badge","id":"...","role":"primary"|"emphasis"|"context"|"output",...}}
- {"v":1,"scene":"s1","seq":3,"t":"narration.add","beat":1,"text":"..."}
- {"v":1,"scene":"s1","seq":4,"t":"group.commit","group":"g1","ids":[...]}
- ... beats 2 to 6 ...
- {"v":1,"scene":"s1","seq":N,"t":"scene.end"}
Keep coordinates strictly inside canvas bounds: x in [20, 620], y in [20, 380].`;

function validateLine(rawLine) {
  const line = rawLine.trim();
  if (!line) return { empty: true };
  if (line.startsWith('```')) return { isMarkdownFence: true, ok: false };
  let parsed;
  try {
    parsed = JSON.parse(line);
  } catch (e) {
    return { isJson: false, ok: false, error: e.message };
  }

  if (parsed.v !== 1 || typeof parsed.seq !== 'number' || typeof parsed.t !== 'string') {
    return { isJson: true, schemaPass: false, ok: false, error: 'Missing v, seq, or t' };
  }

  const validTypes = ['scene.begin', 'group.begin', 'object.add', 'constraint.add', 'narration.add', 'group.commit', 'object.patch', 'chips.add', 'scene.end'];
  if (!validTypes.includes(parsed.t)) {
    return { isJson: true, schemaPass: false, ok: false, error: `Invalid event type ${parsed.t}` };
  }

  if (parsed.t === 'object.add') {
    if (!parsed.obj || !parsed.obj.id || !parsed.obj.type) {
      return { isJson: true, schemaPass: false, ok: false, error: 'object.add missing obj.id or obj.type' };
    }
  }

  return { isJson: true, schemaPass: true, ok: true, event: parsed };
}

async function runSingleBenchmark(model, subject, runIndex) {
  const promptHash = sha256(SYSTEM_PROMPT + subject.prompt + runIndex);
  const t0 = performance.now();
  let firstGroupCommitTime = null;
  let totalTime = null;
  let isTimeout = false;
  let rawChunks = [];

  const timeoutMs = model === 'gemini-flash' ? 5000 : 12000;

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
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: subject.prompt }
        ],
        stream: true,
        temperature: 0.1,
        max_tokens: 1500
      }),
      signal: AbortSignal.timeout(timeoutMs)
    });

    if (!res.ok) {
      return {
        model,
        subject: subject.id,
        runIndex,
        ok: false,
        isTimeout: false,
        error: `HTTP ${res.status}`,
        ttfgMs: null,
        totalMs: Math.round(performance.now() - t0),
        promptHash
      };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let emittedContent = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      rawChunks.push(chunk);

      const lines = chunk.split('\n');
      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const dataStr = line.slice(6).trim();
          if (dataStr === '[DONE]') continue;
          try {
            const parsed = JSON.parse(dataStr);
            const delta = parsed.choices?.[0]?.delta?.content || '';
            emittedContent += delta;
            if (!firstGroupCommitTime && emittedContent.includes('"group.commit"')) {
              firstGroupCommitTime = performance.now() - t0;
            }
          } catch {}
        }
      }
    }

    totalTime = performance.now() - t0;

    const rawLines = emittedContent.split('\n');
    let totalLinesEmitted = 0;
    let validJsonLines = 0;
    let schemaPassLines = 0;
    let declaredObjIds = new Set();
    let refErrors = 0;
    let boundsViolations = 0;

    for (const r of rawLines) {
      const trimmed = r.trim();
      if (!trimmed) continue;
      totalLinesEmitted++;
      const val = validateLine(trimmed);
      if (val.isJson) validJsonLines++;
      if (val.schemaPass) {
        schemaPassLines++;
        const ev = val.event;
        if (ev.t === 'object.add') {
          declaredObjIds.add(ev.obj.id);
          if (ev.obj.center) {
            const [x, y] = ev.obj.center;
            if (x < 0 || x > 640 || y < 0 || y > 400 || isNaN(x) || isNaN(y)) boundsViolations++;
          }
          if (ev.obj.at) {
            const [x, y] = ev.obj.at;
            if (x < 0 || x > 640 || y < 0 || y > 400 || isNaN(x) || isNaN(y)) boundsViolations++;
          }
        }
        if (ev.t === 'group.commit') {
          for (const id of ev.ids || []) {
            if (!declaredObjIds.has(id)) refErrors++;
          }
        }
      }
    }

    return {
      model,
      subject: subject.id,
      runIndex,
      ok: true,
      isTimeout: false,
      totalLinesEmitted,
      validJsonLines,
      validLineRatePct: totalLinesEmitted ? Math.round((validJsonLines / totalLinesEmitted) * 100) : 0,
      schemaPassLines,
      schemaPassRatePct: validJsonLines ? Math.round((schemaPassLines / validJsonLines) * 100) : 0,
      refErrors,
      refErrorRatePct: schemaPassLines ? Math.round((refErrors / schemaPassLines) * 100) : 0,
      boundsViolations,
      geometricValidityPct: schemaPassLines ? Math.round(((schemaPassLines - boundsViolations) / schemaPassLines) * 100) : 100,
      ttfgMs: firstGroupCommitTime ? Math.round(firstGroupCommitTime) : null,
      totalMs: Math.round(totalTime),
      promptHash
    };
  } catch (err) {
    const elapsed = Math.round(performance.now() - t0);
    return {
      model,
      subject: subject.id,
      runIndex,
      ok: false,
      isTimeout: err.name === 'TimeoutError' || err.message.includes('timeout'),
      error: err.name === 'TimeoutError' ? 'TIMEOUT' : err.message,
      ttfgMs: null,
      totalMs: elapsed,
      promptHash
    };
  }
}

async function main() {
  console.log('=== PHASE 2 PRE-STEP A: REAL-LESSON MODEL BENCHMARK (60 RUNS) ===\n');
  const allRuns = [];

  for (const model of CANDIDATE_MODELS) {
    console.log(`\n=================== MODEL: ${model} ===================`);
    for (const subject of SUBJECTS) {
      console.log(`\n--- Subject: ${subject.id} (${subject.title}) ---`);
      for (let r = 1; r <= 5; r++) {
        process.stdout.write(`  Run ${r}/5... `);
        const res = await runSingleBenchmark(model, subject, r);
        allRuns.push(res);
        if (res.ok) {
          console.log(`OK | Lines: ${res.validJsonLines}/${res.totalLinesEmitted} (${res.validLineRatePct}%) | Schema: ${res.schemaPassRatePct}% | TTFG: ${res.ttfgMs}ms | Total: ${res.totalMs}ms | RefErrs: ${res.refErrors}`);
        } else {
          console.log(`FAIL | ${res.error} (${res.totalMs}ms)`);
        }
      }
    }
  }

  console.log('\n\n=== AGGREGATE MODEL BENCHMARK TABLE ===\n');
  const summary = {};
  for (const m of CANDIDATE_MODELS) {
    const runs = allRuns.filter(r => r.model === m);
    const totalRuns = runs.length;
    const timeouts = runs.filter(r => r.isTimeout).length;
    const successful = runs.filter(r => r.ok);

    const avgValidLineRate = successful.length ? (successful.reduce((acc, r) => acc + r.validLineRatePct, 0) / successful.length).toFixed(1) : 'N/A';
    const avgSchemaPass = successful.length ? (successful.reduce((acc, r) => acc + r.schemaPassRatePct, 0) / successful.length).toFixed(1) : 'N/A';
    const avgRefErrorRate = successful.length ? (successful.reduce((acc, r) => acc + r.refErrorRatePct, 0) / successful.length).toFixed(1) : 'N/A';
    const avgGeomValidity = successful.length ? (successful.reduce((acc, r) => acc + r.geometricValidityPct, 0) / successful.length).toFixed(1) : 'N/A';
    const ttfgs = successful.map(r => r.ttfgMs).filter(Boolean);
    const avgTtfg = ttfgs.length ? Math.round(ttfgs.reduce((a, b) => a + b, 0) / ttfgs.length) : 'N/A';
    const avgTotal = successful.length ? Math.round(successful.reduce((acc, r) => acc + r.totalMs, 0) / successful.length) : 'N/A';
    const timeoutRatePct = Math.round((timeouts / totalRuns) * 100);

    summary[m] = {
      totalRuns,
      successfulRuns: successful.length,
      timeoutRatePct: `${timeoutRatePct}%`,
      avgValidLineRatePct: `${avgValidLineRate}%`,
      avgSchemaPassRatePct: `${avgSchemaPass}%`,
      avgRefErrorRatePct: `${avgRefErrorRate}%`,
      avgGeomValidityPct: `${avgGeomValidity}%`,
      avgTtfgMs: avgTtfg,
      avgTotalMs: avgTotal
    };
  }

  console.table(summary);

  const outPath = path.join(ARTIFACTS_DIR, 'phase2_prestep_a_model_benchmark_results.json');
  fs.writeFileSync(outPath, JSON.stringify({ summary, allRuns }, null, 2));
  console.log(`\nWrote complete results artifact to: ${outPath}`);
}

main();
