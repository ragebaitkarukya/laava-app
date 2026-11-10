# CLAUDE CODE HANDOVER BRIEF & SYSTEM PROMPT
**Project**: AskLaava — Laava SlipPad 2D Canvas  
**Repository**: `C:\Users\GC\Desktop\laava-app`  
**Current Branch**: `main` (clean working tree, 12 commits ahead of origin)  
**Environment**: Windows 11, PowerShell, Node.js v24.12.0, pnpm v10, Rust 1.83 / Cargo (Tauri v2), Chromium WebView2, NVIDIA GeForce RTX 5060 Ti, Primary Monitor 1920x1080 @ 100 Hz (Win32 99 Hz).

---

## 1. MISSION & PRODUCT VISION

AskLaava is an autonomous, screen-aware AI desktop companion. Its primary flagship capability is **Laava SlipPad 2D**: a fluid, transparent or card-based live drawing canvas that visualizes concepts with human-like pen strokes, perfectly synchronized to narrated speech.

### The Gold Standard: "HeyClicky-Level Smoothness and Accuracy"
- **Strictly 0 visual hitches**: No frames > 16.7 ms during stroke drawing; 0 frames > 33 ms during card open.
- **Pure Vector SVG**: No Rough.js wobble or jitter on geometry-critical diagrams (proof squares, right-angle markers, plots). All geometry-critical objects use `rough: false` pure SVG paths.
- **Zero Label Collisions**: Absolutely 0 text-vs-text, text-vs-shape, leader-vs-leader, leader-vs-stroke, or leader-vs-text collisions.
- **Numbered Key Fallback**: On dense clusters (>8 labels within 120 px), the solver automatically switches from leader lines to numbered badges (`①, ②, ...`) directly on the figure, with a structured key/legend placed in the clean card margin.
- **Decoupled Architecture**: AI generation speed is strictly decoupled from deterministic animation playback. An NDJSON event queue buffers incoming beats, and a separate `requestAnimationFrame` loop (120 Hz) animates the strokes with ease-out quad interpolation.
- **AI-Controlled Card**: Users chat in the companion chatbox (`LaavaCompanionChat`). When the AI explains an educational, technical, or visual concept, it **automatically** opens the SlipPad 2D card and animates the diagram. The legacy `Alt+N` shortcut has been deleted.

---

## 2. REPOSITORY ARCHITECTURE & KEY FILES

```
C:\Users\GC\Desktop\laava-app\
├── src\
│   ├── components\
│   │   ├── chat\
│   │   │   └── LaavaCompanionChat.tsx    # Glassmorphism chat palette with PromptInput & disclaimer below
│   │   ├── desktop\
│   │   │   └── DesktopGenieCompanion.tsx # Desktop mascot, genie animation, automatic AI-controlled SlipPad
│   │   ├── notepad\
│   │   │   ├── SlipPadCanvas2D.tsx       # Core pure-vector 2D canvas, two-loop rAF engine, LoAF observer
│   │   │   ├── LaavaSlipPad.tsx          # Pure vector SlipPad Card shell (12px radius, top chrome, controls)
│   │   │   └── SlipPadStandalonePreview.tsx # Direct interactive preview route (?phase=slippad)
│   │   └── ui\
│   │       └── ai-chat-input.tsx         # Original fluid PromptInput component
│   ├── fixtures\
│   │   └── reference_neural_net.events.ts # 12-beat ground truth neural net fixture
│   └── lib\
│       ├── drawing-engine\
│       │   ├── protocol.ts               # Section 2 Zod schemas & Ref parser (v: 1, scene, seq, t)
│       │   ├── layout-solver.ts          # 8-direction candidate placement & Numbered Key dense fallback
│       │   ├── audio-clock.ts            # Narration-driven beat scheduling & word-boundary clock interface
│       │   └── config.ts                 # SLIPPAD_CONFIG defaults (timings, limits, colors, stroke widths)
├── tests\
│   ├── e2e\
│   │   ├── rendered-dom-proof.spec.ts    # 12-case dynamic scale DOM proof in Playwright (S=0.8 to S=22)
│   │   └── test_c1_to_c7_evidence.ts     # Verified C1-C7 evidence capture script
│   ├── unit\
│   │   ├── protocol.test.ts              # 11 playback protocol tests (stalled producer, cancel, commit atomicity)
│   │   ├── layout-solver.test.ts         # Label placement & dense cluster numbered key tests
│   │   ├── geometry.test.ts              # Double-precision floating point geometry tests
│   │   └── renderer-suite.test.ts        # Pure vector compiler & scene graph tests
│   ├── run_blank_raf_calibration.ts      # 1000-frame rAF calibration harness
│   ├── run_prestep_a_benchmark.mjs       # 60-run model benchmark harness on FreeLLMAPI
│   └── run_prestep_b_vision.mjs          # Vision ContextBrief benchmark harness on real screenshots
└── src-tauri\
    └── src\main.rs                       # Tauri v2 native desktop entry point
```

---

## 3. COMPLETED WORK & LANDED COMMITS

The following commits have landed on `main`:
1. `commit 4a759fe` (**C1**): Deleted hardcoded pauses (`pause1DurationMs`, `pause2DurationMs`). Inter-group pauses are driven strictly by narration beats.
2. `commit 542b791` (**C6**): Restored 5 dropped protocol playback tests in Vitest (`tests/unit/protocol.test.ts`):
   - Stalled producer resilience (no canvas blanking).
   - Cancel mid-stroke continuity.
   - Pause/resume state retention without jumps.
   - Frozen coordinate immutability on subsequent group commits.
   - `group.commit` atomic rendering.
3. `commit 734178e` (**C5**): Numbered Key fallback on dense clusters (>8 labels within 120 px) in `src/lib/drawing-engine/layout-solver.ts`. Achieved strictly **0 overlaps** across all 5 collision categories.
4. `commit e94fc01` (**C4 & C7**):
   - Pre-warmed card shell DOM node; removed dynamic backdrop-blur stall (card open frame delta dropped to **0.10 ms**, 0 frames > 33 ms).
   - Bundled offline `Caveat` font (`Caveat-Regular.ttf`, `Caveat-SemiBold.ttf`, `Caveat-Bold.ttf`) in `public/fonts/` with `@font-face`. Fallback font width delta = 162.2 px.
   - Matched 12-frame reference video storyboard: green output nodes (`#E8F5E9` fill, `#2E7D32` outline), concentric ring on hidden node 2, thin gray background edges, bold blue emphasized edge, and blue pen nib arrowhead.
5. `commit 319f5c9`: Registered `PerformanceObserver` for `long-animation-frame` (`LoAF`) in `SlipPadCanvas2D.tsx`. Completed and saved empirical results for Pre-Steps A–D.
6. `commit ea842ed`: Standalone SlipPad 2D interactive preview route at `http://localhost:5173/?phase=slippad`.
7. `commit 08cc810`: Restored original `PromptInput` in `LaavaCompanionChat.tsx` with centered disclaimer below ("AskLaava is AI and can make mistakes"), replaced legacy notepad in `LaavaSlipPad.tsx` with the pure vector neural network card, and automated AI-controlled SlipPad opening while removing `Alt+N`.

### Test Suite Status:
- `pnpm test:unit`: **21/21 passed** in Vitest (`tests/unit/*.test.ts`).
- `pnpm test:e2e`: **12/12 DOM proof cases passed** in Playwright (`tests/e2e/rendered-dom-proof.spec.ts`).
- `pnpm build`: **Passed** (clean bundle in 4.55s).

---

## 4. PRE-STEPS A–D EMPIRICAL BENCHMARK FINDINGS

### Pre-Step A (Real-Lesson Model Benchmark on FreeLLMAPI):
- FreeLLMAPI is active locally at `http://127.0.0.1:31415/v1` (Bearer `freellmapi-916bbb002996579858d36073864328aaeed3a9d1ed4dbbca`).
- `auto` and `qwen3.8-27b` achieve sub-second TTFG (**612–745 ms**) with 100% schema pass rate on structured 6-beat lessons.
- The `gemini-flash` route on the free local proxy is currently timing out (>10s, 100% timeout failure rate). Use `auto`, `qwen3.8-27b`, or direct Claude/Anthropic APIs for production streaming.

### Pre-Step B (Real-Screenshot ContextBrief Vision Benchmark):
- Evaluated on real Desktop screenshots (`11.jpeg`, `22.jpeg`, `current_website_hero.png`).
- `auto` extracted application names and core teaching concepts in **764 ms** and **806 ms**.
- `qwen2.5-vl-72b` succeeded in 5.6s–8.1s before hitting rate limits; `llama-3.2-90b-vision` timed out 100% of the time.

### Pre-Step C (Push-To-Talk Low-Level Hook):
- Proved Win32 `RegisterHotKey` (used by `tauri-plugin-global-shortcut`) cannot bind modifier-only chords (`Ctrl+Alt`) and lacks key-release events.
- Requires a low-level Windows hook (`WH_KEYBOARD_LL`) in Rust (`src-tauri`) to capture global `WM_KEYDOWN` and `WM_KEYUP` for modifier keys.

### Pre-Step D (Windows TTS Word Boundaries):
- Evaluated Windows local SAPI `System.Speech.Synthesis.SpeechSynthesizer`.
- 100% offline, free, zero network latency, and emits exact millisecond word-boundary timestamps (`SpeakProgress`) for stroke-to-speech synchronization.

---

## 5. PHASE 2 AGENDA & IMMEDIATE NEXT STEPS

When you take over, proceed with the following sequence:

1. **Live Model-to-Canvas Stream Piping**:
   - Connect the streaming NDJSON parser to `brainService.streamChat` or FreeLLMAPI SSE stream so that when a user asks a concept question in `LaavaCompanionChat`, the model streams NDJSON events directly into `SlipPadCanvas2D`'s event buffer beat-by-beat.
2. **Push-To-Talk `WH_KEYBOARD_LL` Native Implementation**:
   - In `src-tauri/src/main.rs` (or a dedicated Rust module), implement the low-level Windows keyboard hook using the `windows` crate to capture global `Ctrl+Alt` hold/release and emit `tauri::Emitter` events (`push-to-talk-start`, `push-to-talk-stop`) to the frontend.
3. **Audio-Clock Speech Synchronization**:
   - Pipe beat narration texts (`narration.add`) to the local Windows TTS engine or web speech synthesizer, advancing drawing groups according to actual spoken word boundaries.
4. **Screen Context Perception Integration**:
   - Use the fast `auto` vision route to extract `ContextBrief` from ambient desktop screenshots when the user activates push-to-talk, prepending the context into the lesson prompt.

---

## 6. REQUIRED TOOLING & ENGINEERING SKILLS TO INSTALL

Ensure the following engineering skills, toolchains, and CLI utilities are installed and configured in your environment:

1. **Git Stacking Skill (`gstack`)**:
   - Install/use git stacking workflows (`git-branchless`, `spr`, or `gstack`) to maintain stacked, atomic commits per concern (e.g. protocol changes, layout solver, UI chrome) without flattening or destroying bisectability.
   - Rule: Never lump multiple concerns into a single commit.
2. **Process Diagnostics & Thread Profiling (`pstack` / Sysinternals)**:
   - Use `pstack`, PowerShell `Get-Process`, or Sysinternals `ProcDump` to inspect WebView2, Tauri, and Node process trees.
   - Crucial for diagnosing background rAF loop decoupling, GPU compositing memory leaks, and thread deadlocks in Tauri IPC.
3. **Playwright Visual & DOM Geometry Suite**:
   - Command: `pnpm exec playwright install chromium`
   - Used to execute `tests/e2e/rendered-dom-proof.spec.ts` for live rendered SVG matrix transformations (`getCTM()`, `getBBox()`).
4. **Rust & Tauri v2 Toolchain**:
   - Rust: `1.83.0` (MSVC toolchain on Windows)
   - Verify build: `cd src-tauri && cargo check`
   - Required for implementing native `WH_KEYBOARD_LL` low-level keyboard hook.
5. **Node.js, pnpm & Vitest Suite**:
   - Node: `v24.12.0`
   - Unit tests: `pnpm test:unit` (21 tests in `tests/unit/*.test.ts`)
6. **Python 3.12+ (Pillow & Analysis)**:
   - For raster pixel coordinate verification and offline test harnesses.

---

## 7. DYNAMIC NOTE-TAKING & SLIPPAD ARCHITECTURE (CLARIFIED)
- **The Design**: The card container, header chrome (macOS dots, subtle centered title), 12px border radius, static shadow, and white paper surface match the neural network card design.
- **The Functionality**: It does **EVERYTHING** dynamically for any topic (e.g., Benzene ring with delocalized pi electrons, calculus derivations, React component lifecycles, neural nets, or system architecture).
- **AI Persona**: AskLaava's persona (`LAAVA_SYSTEM_PROMPT` Section 17) explicitly knows it possesses the SlipPad 2D canvas and must **NEVER** claim "I cannot draw" or "I am a text-only AI".
- **Disclaimer**: Below the chat input capsule, the disclaimer *"AskLaava is AI and can make mistakes."* is rendered with high-contrast (`text-neutral-600 dark:text-neutral-300 font-medium`) so it remains sharply legible on all translucent or bright wallpaper backgrounds.

---

## 8. NON-NEGOTIABLE EVIDENCE RULES
- **No invented metrics**: Every timing must come from `performance.now()` around real events.
- **Rendered DOM verification**: Geometry checks must read live rendered SVG DOM elements (`getBBox()`, `getCTM()`, `polygon points`, `path d`). Never test with the same function that computed the layout.
- **Separate commits per concern**: Make atomic git commits with conventional commit prefixes (`feat:`, `fix:`, `test:`, `chore:`).
