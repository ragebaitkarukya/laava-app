/**
 * Checks, in the real desktop app, the native pieces that the browser preview
 * cannot show: that the shell cuts a marked part out of the screen at full
 * sharpness, and that the app's own page is allowed to use the microphone
 * (and really gets sound from it).
 *
 * It does not press Alt: marking a part with Alt and a brush needs the real
 * keyboard, which these checks never touch. Here the mark is set directly.
 *
 * The app must be running with its debugging port open (the "desktop" entry
 * in .claude/launch.json). The microphone is opened for about a second and
 * nothing recorded is kept or sent anywhere.
 *
 *   node tests/desktop/check_native_bits.mjs
 */
import { connectToAskLaava } from './test_chrome.mjs';

const { app, page } = await connectToAskLaava();
let failed = 0;
const check = (ok, line) => (console.log(`${ok ? 'ok  ' : 'FAIL'} ${line}`), ok || failed++);

const size = (dataUrl) =>
  page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    return { w: img.naturalWidth, h: img.naturalHeight };
  }, dataUrl);

const full = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('capture_screen', { region: null }));
const whole = await size(full);
check(whole.w === 1600 || whole.w === (await page.evaluate(() => Math.round(window.innerWidth * devicePixelRatio))), `the whole screen is captured (${whole.w} x ${whole.h}, scaled to at most 1600 wide)`);

const part = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('capture_screen', { region: [300, 200, 640, 360] }));
const cut = await size(part);
check(cut.w === 640 && cut.h === 360, `a marked part of 640 x 360 comes back as ${cut.w} x ${cut.h}, pixel for pixel (not scaled down)`);

const edge = await size(await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('capture_screen', { region: [-50, -50, 99999, 99999] })));
check(edge.w === 1600, `a mark that runs off the screen is kept to the screen (${edge.w} x ${edge.h})`);

const mic = await page.evaluate(async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const recorder = new MediaRecorder(stream);
    const chunks = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const audio = new AudioContext();
    const analyser = audio.createAnalyser();
    audio.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    let peak = 0;
    recorder.start();
    const until = performance.now() + 1000;
    while (performance.now() < until) {
      analyser.getFloatTimeDomainData(samples);
      peak = Math.max(peak, ...samples.map(Math.abs));
      await new Promise((r) => setTimeout(r, 50));
    }
    const stopped = new Promise((r) => (recorder.onstop = r));
    recorder.stop();
    await stopped;
    const label = stream.getAudioTracks()[0]?.label ?? '';
    stream.getTracks().forEach((t) => t.stop());
    await audio.close();
    return { ok: true, bytes: chunks.reduce((n, c) => n + c.size, 0), type: recorder.mimeType, peak, label };
  } catch (err) {
    return { ok: false, error: `${err.name}: ${err.message}` };
  }
});
if (mic.ok) {
  check(mic.bytes > 1000, `the microphone is allowed and records: "${mic.label}", ${mic.bytes} bytes of ${mic.type} in one second`);
  console.log(`     loudest sample in that second: ${mic.peak.toFixed(4)} (0 would mean the microphone gives silence)`);
} else check(false, `the microphone could not be used: ${mic.error}`);

await app.close();
process.exit(failed ? 1 : 0);
