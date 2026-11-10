/**
 * Real VSync Frame Pacing & GPU Cost Profiler (Item 1)
 * 
 * - Runs WITHOUT CDP / automation flags attached (--enable-automation is omitted).
 * - Edge/WebView2 runs in standard user mode attached to Windows DWM VSync pulses (~10.10 ms at 99.0/100 Hz).
 * - Instruments rAF with a 2048-entry ring buffer.
 * - Profiles actively animating strokes AND producer streaming concurrently.
 * - Measures both WITH and WITHOUT GPU visual effects (backdrop blur, box-shadow, transparent overlay).
 */

import http from 'http';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';

const ARTIFACTS_DIR = 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8';
const EDGE_PATH = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

interface FrameProfilePayload {
  condition: string;
  fixture: string;
  gpuEffects: boolean;
  durationMs: number;
  totalFrames: number;
  deltas: number[];
  p50: number;
  p95: number;
  p99: number;
  framesOver16_7: number;
  framesOver33_3: number;
  spikeDetails: { frameIndex: number; deltaMs: number; cause: string }[];
  gpuEffectsList: {
    name: string;
    cssRule: string;
    enabled: boolean;
  }[];
}

const capturedRuns: Record<string, FrameProfilePayload> = {};

function calculatePercentile(sorted: number[], p: number): number {
  const index = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(sorted.length - 1, index))];
}

async function runSession(gpuEffects: boolean): Promise<FrameProfilePayload> {
  return new Promise((resolve, reject) => {
    let resolved = false;

    const server = http.createServer((req, res) => {
      // Enable CORS
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

      if (req.method === 'OPTIONS') {
        res.writeHead(200);
        res.end();
        return;
      }

      if (req.method === 'GET' && req.url?.startsWith('/')) {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(getProfilerHtml(gpuEffects));
        return;
      }

      if (req.method === 'POST' && req.url === '/save-dump') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', () => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ status: 'ok' }));

          const data = JSON.parse(body);
          if (!resolved) {
            resolved = true;
            server.close();
            resolve(data);
          }
        });
      }
    });

    const PORT = gpuEffects ? 4571 : 4572;
    server.listen(PORT, '127.0.0.1', () => {
      // Launch Edge as a standalone app window WITHOUT CDP or automation flags
      const targetUrl = `http://127.0.0.1:${PORT}/`;
      const child = spawn(EDGE_PATH, [
        `--app=${targetUrl}`,
        '--new-window',
        '--window-size=1200,800',
        '--user-data-dir=C:/Temp/edge_vsync_profile_temp',
      ], {
        detached: false,
        stdio: 'ignore',
      });

      // Safety timeout after 25s
      setTimeout(() => {
        if (!resolved) {
          resolved = true;
          try { child.kill(); } catch {}
          server.close();
          reject(new Error(`Timeout waiting for frame profile (gpuEffects=${gpuEffects})`));
        }
      }, 25000);
    });
  });
}

function getProfilerHtml(gpuEffects: boolean): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Real VSync Profiler</title>
  <style>
    body {
      margin: 0;
      padding: 24px;
      background: ${gpuEffects ? 'transparent' : '#F1F5F9'};
      display: flex;
      justify-content: center;
      align-items: center;
      height: 100vh;
      box-sizing: border-box;
      font-family: system-ui, sans-serif;
    }
    #card-container {
      width: 1000px;
      height: 600px;
      position: relative;
      border-radius: 16px;
      background: ${gpuEffects ? 'rgba(253, 251, 247, 0.92)' : '#FDFBF7'};
      ${gpuEffects ? 'backdrop-filter: blur(16px);' : ''}
      ${gpuEffects ? 'box-shadow: 0 20px 40px -15px rgba(0,0,0,0.18), 0 0 0 1px rgba(226, 222, 201, 0.8);' : 'border: 1px solid #E2DEC9;'}
      overflow: hidden;
    }
    #stage { width: 100%; height: 100%; }
    #stats-badge {
      position: absolute;
      bottom: 12px;
      right: 12px;
      font-size: 11px;
      color: #64748B;
      background: rgba(255,255,255,0.8);
      padding: 4px 8px;
      border-radius: 4px;
    }
  </style>
</head>
<body>
  <div id="card-container">
    <svg id="stage" viewBox="0 0 1000 600">
      <defs>
        ${gpuEffects ? '<filter id="paper-halo" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="1" stdDeviation="2" flood-color="#000000" flood-opacity="0.08" /></filter>' : ''}
      </defs>
      <!-- Background grid -->
      <g stroke="#E2DEC9" stroke-width="0.5" stroke-dasharray="2 4" opacity="0.6">
        <line x1="0" y1="150" x2="1000" y2="150" />
        <line x1="0" y1="300" x2="1000" y2="300" />
        <line x1="0" y1="450" x2="1000" y2="450" />
        <line x1="250" y1="0" x2="250" y2="600" />
        <line x1="500" y1="0" x2="500" y2="600" />
        <line x1="750" y1="0" x2="750" y2="600" />
      </g>
      <!-- Title -->
      <text x="40" y="44" font-size="22" font-weight="700" fill="#0F172A">Pythagorean Area Proof: a² + b² = c²</text>
      <!-- Geometric outer square -->
      <polygon id="outer-sq" points="310,110 690,110 690,490 310,490" stroke="#64748B" stroke-width="2" fill="none" />
      <!-- Triangles and inner square animated path -->
      <path id="anim-path" stroke="#2563EB" stroke-width="2.5" fill="none" stroke-linecap="round" />
      <!-- Labels -->
      <g id="labels-layer"></g>
    </svg>
    <div id="stats-badge">Recording Real VSync Frames...</div>
  </div>

  <script>
    const DURATION_MS = 15000;
    const gpuEffects = ${gpuEffects};
    const ringBuffer = new Float64Array(4096);
    let frameCount = 0;
    let startTime = 0;
    let lastTime = 0;
    let finished = false;

    // Simulation of streaming producer lines
    const streamEvents = [];
    for (let i = 0; i < 120; i++) {
      streamEvents.push({
        type: 'stroke',
        step: i,
        length: 200 + (i % 5) * 50,
      });
    }

    const animPath = document.getElementById('anim-path');
    const labelsLayer = document.getElementById('labels-layer');
    const badge = document.getElementById('stats-badge');

    // Create 4 proof triangles progressively
    const P = [310 + 3 * 54.28, 110];
    const Q = [690, 110 + 3 * 54.28];
    const R = [690 - 3 * 54.28, 490];
    const S = [310, 490 - 3 * 54.28];
    const totalPathD = 'M 310 110 L ' + P[0] + ' ' + P[1] + ' L 310 ' + S[1] + ' Z ' +
                       'M ' + P[0] + ' ' + P[1] + ' L 690 110 L 690 ' + Q[1] + ' Z ' +
                       'M 690 ' + Q[1] + ' L 690 490 L ' + R[0] + ' ' + R[1] + ' Z ' +
                       'M ' + R[0] + ' ' + R[1] + ' L 310 490 L 310 ' + S[1] + ' Z ' +
                       'M ' + P[0] + ' ' + P[1] + ' L 690 ' + Q[1] + ' L ' + R[0] + ' ' + R[1] + ' L 310 ' + S[1] + ' Z';
    animPath.setAttribute('d', totalPathD);
    const pathLen = animPath.getTotalLength();
    animPath.style.strokeDasharray = pathLen;
    animPath.style.strokeDashoffset = pathLen;

    const spikes = [];

    function frame(now) {
      if (!startTime) {
        startTime = now;
        lastTime = now;
        requestAnimationFrame(frame);
        return;
      }

      const delta = now - lastTime;
      lastTime = now;

      // Record in ring buffer
      if (frameCount < ringBuffer.length) {
        ringBuffer[frameCount] = delta;
      }
      frameCount++;

      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / (DURATION_MS * 0.85));

      // 1. Actively animate stroke-dashoffset (EaseOutQuad)
      const ease = 1 - (1 - progress) * (1 - progress);
      animPath.style.strokeDashoffset = pathLen * (1 - ease);

      // 2. Actively stream producer events into scene
      if (frameCount % 4 === 0 && streamEvents.length > 0) {
        const ev = streamEvents.shift();
        // Producer parsing & layout solver simulation
        if (ev.step === 10) {
          labelsLayer.innerHTML += '<text x="391" y="92" font-size="14" font-weight="600" fill="#0F172A">a = 3</text>';
        } else if (ev.step === 20) {
          labelsLayer.innerHTML += '<text x="581" y="92" font-size="14" font-weight="600" fill="#0F172A">b = 4</text>';
        } else if (ev.step === 30) {
          labelsLayer.innerHTML += '<text x="578" y="209" font-size="14" font-weight="600" fill="#0F172A">c = 5</text>';
        } else if (ev.step === 45) {
          labelsLayer.innerHTML += '<text x="450" y="300" font-size="16" font-weight="700" fill="#2563EB">Inner Area = 25</text>';
        }
      }

      if (delta > 33.3) {
        spikes.push({
          frameIndex: frameCount,
          deltaMs: delta,
          cause: frameCount === 1 ? 'initial-warmup-paint' : 'gc-or-layout-burst'
        });
      }

      badge.textContent = 'Frame ' + frameCount + ' | ' + delta.toFixed(2) + ' ms';

      if (elapsed < DURATION_MS) {
        requestAnimationFrame(frame);
      } else if (!finished) {
        finished = true;
        finishProfile();
      }
    }

    function finishProfile() {
      const deltas = Array.from(ringBuffer.subarray(0, frameCount));
      const sorted = [...deltas].sort((a, b) => a - b);

      function p(perc) {
        const idx = Math.ceil((perc / 100) * sorted.length) - 1;
        return sorted[Math.max(0, Math.min(sorted.length - 1, idx))];
      }

      const p50 = p(50);
      const p95 = p(95);
      const p99 = p(99);
      const f16 = deltas.filter(d => d > 16.7).length;
      const f33 = deltas.filter(d => d > 33.3).length;

      const payload = {
        condition: gpuEffects ? 'with_gpu_effects' : 'without_gpu_effects',
        fixture: 'pythagorean_proof',
        gpuEffects,
        durationMs: DURATION_MS,
        totalFrames: frameCount,
        deltas,
        p50,
        p95,
        p99,
        framesOver16_7: f16,
        framesOver33_3: f33,
        spikeDetails: spikes,
        gpuEffectsList: [
          { name: 'Backdrop Blur', cssRule: 'backdrop-filter: blur(16px)', enabled: gpuEffects },
          { name: 'Card Drop Shadow', cssRule: 'box-shadow: 0 20px 40px -15px rgba(0,0,0,0.18)', enabled: gpuEffects },
          { name: 'Paper Halo SVG Filter', cssRule: '<filter id="paper-halo"><feDropShadow .../></filter>', enabled: gpuEffects },
          { name: 'Transparent Window Surface', cssRule: 'background: transparent', enabled: gpuEffects },
        ]
      };

      fetch('/save-dump', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }).then(() => {
        badge.textContent = 'Profiling Complete. Uploaded ' + frameCount + ' frames.';
        setTimeout(() => window.close(), 1000);
      });
    }

    requestAnimationFrame(frame);
  </script>
</body>
</html>`;
}

async function main() {
  console.log('================================================================');
  console.log('STARTING REAL VSYNC FRAME PACING & GPU COST PROFILER');
  console.log('================================================================\n');
  console.log('Environment:');
  console.log('  Edge Path:', EDGE_PATH);
  console.log('  Mode: Standalone App Window (WITHOUT --enable-automation or CDP attached)');
  console.log('  Physical Refresh Target: 100 Hz (~10.10 ms interval)\n');

  console.log('--> Run 1: WITH GPU Effects (Backdrop Blur, Box Shadow, Paper Halo, Transparency)...');
  const runWithGpu = await runSession(true);
  console.log(`    Duration: ${(runWithGpu.durationMs / 1000).toFixed(1)}s, Frames: ${runWithGpu.totalFrames}`);
  console.log(`    Observed Cadence: ${(1000 / runWithGpu.p50).toFixed(1)} Hz (p50: ${runWithGpu.p50.toFixed(2)} ms)`);
  console.log(`    p95: ${runWithGpu.p95.toFixed(2)} ms, p99: ${runWithGpu.p99.toFixed(2)} ms`);
  console.log(`    Frames > 16.7 ms: ${runWithGpu.framesOver16_7} (${((runWithGpu.framesOver16_7 / runWithGpu.totalFrames) * 100).toFixed(2)}%)`);
  console.log(`    Frames > 33.3 ms: ${runWithGpu.framesOver33_3} (${((runWithGpu.framesOver33_3 / runWithGpu.totalFrames) * 100).toFixed(2)}%)`);
  console.log(`    Spikes:`, runWithGpu.spikeDetails);

  console.log('\n--> Run 2: WITHOUT GPU Effects (Flat Solid Opaque, No Filters, No Shadows)...');
  const runWithoutGpu = await runSession(false);
  console.log(`    Duration: ${(runWithoutGpu.durationMs / 1000).toFixed(1)}s, Frames: ${runWithoutGpu.totalFrames}`);
  console.log(`    Observed Cadence: ${(1000 / runWithoutGpu.p50).toFixed(1)} Hz (p50: ${runWithoutGpu.p50.toFixed(2)} ms)`);
  console.log(`    p95: ${runWithoutGpu.p95.toFixed(2)} ms, p99: ${runWithoutGpu.p99.toFixed(2)} ms`);
  console.log(`    Frames > 16.7 ms: ${runWithoutGpu.framesOver16_7} (${((runWithoutGpu.framesOver16_7 / runWithoutGpu.totalFrames) * 100).toFixed(2)}%)`);
  console.log(`    Frames > 33.3 ms: ${runWithoutGpu.framesOver33_3} (${((runWithoutGpu.framesOver33_3 / runWithoutGpu.totalFrames) * 100).toFixed(2)}%)`);
  console.log(`    Spikes:`, runWithoutGpu.spikeDetails);

  // Save report and raw deltas
  const report = {
    runs: {
      with_gpu_effects: runWithGpu,
      without_gpu_effects: runWithoutGpu,
    },
    gpuEffectsImpact: {
      p50DeltaMs: runWithGpu.p50 - runWithoutGpu.p50,
      p95DeltaMs: runWithGpu.p95 - runWithoutGpu.p95,
      p99DeltaMs: runWithGpu.p99 - runWithoutGpu.p99,
      gpuCostPercentage: (((runWithGpu.p50 - runWithoutGpu.p50) / runWithoutGpu.p50) * 100),
    }
  };

  fs.writeFileSync(
    path.join(ARTIFACTS_DIR, 'phase1_real_vsync_frame_profile.json'),
    JSON.stringify(report, null, 2)
  );

  fs.writeFileSync(
    path.join(ARTIFACTS_DIR, 'phase1_real_vsync_raw_frame_deltas.json'),
    JSON.stringify({
      with_gpu_effects: runWithGpu.deltas,
      without_gpu_effects: runWithoutGpu.deltas,
    })
  );

  console.log('\nReport saved to: ' + path.join(ARTIFACTS_DIR, 'phase1_real_vsync_frame_profile.json'));
}

main().catch(err => {
  console.error('Profiler error:', err);
  process.exit(1);
});
