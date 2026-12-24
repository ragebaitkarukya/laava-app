<div align="center">

<br />

<a href="https://asklaava.com">
  <img src="https://www.asklaava.com/mark.png" alt="AskLaava Logo" width="84" />
</a>

# AskLaava

### **Your on-screen companion — right at the top of your screen.**

*Hold `Alt + Space`, talk like you would to a friend at your desk, and get answers spoken out loud, sketched by hand, built in 3D, or handled across your apps — without ever leaving what you're doing.*

<br />

[![Website](https://img.shields.io/badge/asklaava.com-Visit_Site-0A4DFF?style=for-the-badge&logo=googlechrome&logoColor=white)](https://www.asklaava.com)
[![Version](https://img.shields.io/badge/Release-v0.4.8-2FE0A8?style=for-the-badge&logoColor=0B0B0C)](https://asklaava.com)
[![Windows](https://img.shields.io/badge/Windows_10_%26_11-Free_Download-0B0B0C?style=for-the-badge&logo=windows&logoColor=white)](https://gdawgslubzadzlnaywhw.supabase.co/storage/v1/object/public/downloads/AskLaava-Setup.exe)
[![Future](https://img.shields.io/badge/Coming_Next-macOS_%7C_iOS_%7C_Android-8F9BFF?style=for-the-badge)](https://asklaava.com)
[![Vision](https://img.shields.io/badge/Project-J.A.R.V.I.S._OS-FF4F93?style=for-the-badge)](https://asklaava.com)

<br />

<a href="https://www.asklaava.com">
  <img src="https://www.asklaava.com/share.jpg" alt="AskLaava — Your on-screen companion, at the top of your screen" width="860" />
</a>

<br />

[Why AskLaava](#-why-we-built-this) • [See It in Action](#-see-asklaava-in-action) • [How It Works](#-how-one-question-travels) • [Repo & Architecture](#%EF%B8%8F-repository-structure--tech-stack) • [Local Dev](#-local-development--testing) • [Privacy](#-privacy-that-actually-means-it) • [Mac, iOS & Android](#-future-scope-macos-ios--android) • [Project J.A.R.V.I.S.](#-project-jarvis--the-companion-that-controls-everything)

---

</div>

## 💬 Why We Built This

You know the drill. You're deep in a PDF, staring at a broken piece of code, or reading something confusing. You decide to ask an AI for help — and suddenly you're doing six chores just to ask one question:

| 😩 The Usual AI Loop | ⚡ With AskLaava (`Alt + Space`) |
| :--- | :--- |
| 1. Get stuck on something | 1. **Hold `Alt + Space` and say what's on your mind** |
| 2. Switch windows to open an AI chat | 2. Laava already sees the window in front of you *(or just the area you drag with `Alt + Drag`)* |
| 3. Take a screenshot and paste it in | 3. It listens, thinks, draws, or acts **right beside your work** |
| 4. Type out all the background context | 4. Never lose focus or switch tabs |
| 5. Copy the answer and switch back | — |

We went through that loop one too many times and decided to build something that feels **human, lightweight, and genuinely helpful**.

> **Our Goal:** Make people faster and more capable at the screen they already use — without making them dependent on AI.  
> **Our Dream:** Replace *"Google it"* and *"ChatGPT it"* with **"Bro, just AskLaava."**

---

## 🎨 The Four Ways AskLaava Helps

AskLaava lives inside a tiny black **Dynamic Island** (`src/components/island/`) at the top of your screen. It wakes up with **`Alt + Space`** (or when you rest your pointer on it), glows in real time as it **Listens** (`#2FE0A8` Mint), **Thinks** (`#8F9BFF` Periwinkle), and **Speaks** (`#FF4F93` Rose), and folds right back up when you're done.

| Mode | What It Does | How It Feels |
| :--- | :--- | :--- |
| **🗣️ Explain** | Gives a crisp, spoken answer about whatever is on your screen | Like asking a smart friend sitting next to you — short sentences, live subtitles, real voice (`Chris` on ElevenLabs) |
| **✏️ Show** | Opens **SlipPad** and draws diagrams by hand, or builds a rotatable **3D model** | Turns walls of text into flowcharts, circuits, molecules, or spin-around 3D parts you can inspect |
| **🧑‍🏫 Teach** | Reads any page, PDF, or slide and gives a mini-lesson while highlighting your real screen | Circles and underlines land on the **exact words** at the exact moment they're spoken, ending with a 3-line summary |
| **⚡ Do** | Opens apps, sorts files, controls media, runs deep research, and acts across **25 connected apps** | Up to **3 helper agents** handle busywork in the background with live progress cards |

---

## 📸 See AskLaava in Action

Every screenshot below is a **real Windows 11 recording** from **[asklaava.com](https://www.asklaava.com)** — no mockups, no fake renders.

### 1. 🎙️ Talk Out Loud — *"Summarise this page for me"*
Hold `Alt + Space` and speak naturally. Even if you stutter or say *"no no, I mean..."*, Whisper dictation (`src/lib/dictation.ts`) cleans it up and AskLaava replies out loud with live subtitles (`SpokenSubtitles.tsx`). Typed questions get typed answers; spoken questions get spoken replies.

<p align="center">
  <a href="https://www.asklaava.com/media/chat.mp4">
    <img src="https://www.asklaava.com/media/chat.jpg" alt="AskLaava Voice & Captions on Wikipedia" width="760" />
  </a>
  <br />
  <sub><i>James Webb Space Telescope on Wikipedia — spoken summary with live subtitles • <a href="https://www.asklaava.com/media/chat.mp4">Watch demo clip ↗</a></i></sub>
</p>

---

### 2. ✏️ SlipPad Sketches — *"Draw how a message travels from my phone to my friend's"*
Ask how something works and a floating **SlipPad** card (`src/components/notepad/LaavaSlipPad.tsx`) opens right next to you. Powered by our custom drawing engine (`src/lib/drawing-engine/`) and pen playback (`penPlayback.ts`), AskLaava draws **part by part by hand** across **15 visual formats** (flowcharts, plots, circuits, chemistry via `smiles-drawer`, ray diagrams, anatomy, and `KaTeX` math). Keep it, drag it around, or wipe it away with **Vanish**.

<p align="center">
  <a href="https://www.asklaava.com/media/drawing.mp4">
    <img src="https://www.asklaava.com/media/drawing.jpg" alt="AskLaava SlipPad Hand-Drawn Diagram" width="760" />
  </a>
  <br />
  <sub><i>SMS on Wikipedia — live hand-drawn SlipPad flowchart • <a href="https://www.asklaava.com/media/drawing.mp4">Watch demo clip ↗</a></i></sub>
</p>

---

### 3. 🧊 Interactive 3D Models — *"Show me a sodium chloride crystal lattice in 3D"*
When a flat sketch isn't enough, ask for **3D**. AskLaava doesn't pull from a pre-made stock library — `src/lib/scene3d/` builds labelled crystals, molecules, engines, organs, and machines **piece by piece** in `three.js` (`Scene3DView.tsx`) so you can spin and zoom them with your mouse.

<p align="center">
  <a href="https://www.asklaava.com/media/threed.mp4">
    <img src="https://www.asklaava.com/media/threed.jpg" alt="AskLaava Interactive 3D Crystal Lattice" width="760" />
  </a>
  <br />
  <sub><i>Sodium Chloride on PubChem — rotatable 3D lattice built from parts • <a href="https://www.asklaava.com/media/threed.mp4">Watch demo clip ↗</a></i></sub>
</p>

---

### 4. 🧑‍🏫 Teach Mode & Screen Marks — *"Teach me what this paper is about"*
Say **"Teach me"** on a dense PDF, slide deck, or webpage. Using Windows' native text reader (`src-tauri/src/screen_text.rs`) and word timings (`src/lib/teach/` & `src/lib/screen-marks/`), AskLaava turns your real screen into a whiteboard — dropping circles, underlines, and notes onto the **exact words as they are spoken**, finishing with a 3-line takeaway you can keep.

<p align="center">
  <a href="https://www.asklaava.com/media/teach.mp4">
    <img src="https://www.asklaava.com/media/teach.jpg" alt="AskLaava Teach Mode on Attention Is All You Need PDF" width="760" />
  </a>
  <br />
  <sub><i>"Attention Is All You Need" PDF — real-time screen marks synced to voice • <a href="https://www.asklaava.com/media/teach.mp4">Watch demo clip ↗</a></i></sub>
</p>

---

### 5. ⚡ Agents & Deep Research — *"Give me a very deep research on dinosaurs"*
Need real work done? AskLaava runs **26 local PC tools** (`src/lib/agents/tools.ts`, backed by `desktop.rs`, `computer.rs`, and `media.rs`) and connects to **25 apps** via Composio (`supabase/functions/apps`). For big jobs, up to **3 helper agents** (`team.ts`) team up with your **paired Chrome extension** (`extension/chrome/`), cross-checking sources quietly in the background and dropping anything it can't verify on a real page.

<p align="center">
  <a href="https://www.asklaava.com/media/research.mp4">
    <img src="https://www.asklaava.com/media/research.jpg" alt="AskLaava Deep Research & Desktop Agents" width="760" />
  </a>
  <br />
  <sub><i>Chrome Deep Research & Agent Hub — verified sources and live task cards • <a href="https://www.asklaava.com/media/research.mp4">Watch demo clip ↗</a></i></sub>
</p>

---

## 🔄 How One Question Travels

From the moment you press `Alt + Space` to the moment Laava answers, draws, or acts — everything flows through five clean steps:

```mermaid
flowchart LR
    A["1. Hold Alt + Space\n(Listening · Whisper v3)"] --> B["2. Capture Context\n(xcap + Win OCR / Alt + Drag)"]
    B --> C["3. Verify & Meter\n(Supabase PKCE + Atomic Row)"]
    C --> D["4. Smart Model Router\n(123 Keys · Power of 2)"]
    D --> E["5. Respond on Screen\n(Voice · SlipPad · 3D · Agents)"]

    style A fill:#2FE0A8,stroke:#0B0B0C,stroke-width:2px,color:#0B0B0C
    style B fill:#A9D5FF,stroke:#0B0B0C,stroke-width:2px,color:#0B0B0C
    style C fill:#8F9BFF,stroke:#0B0B0C,stroke-width:2px,color:#0B0B0C
    style D fill:#0A4DFF,stroke:#0B0B0C,stroke-width:2px,color:#FFFFFF
    style E fill:#FF4F93,stroke:#0B0B0C,stroke-width:2px,color:#FFFFFF
```

---

## 🏗️ Repository Structure & Tech Stack

> **"Hands on your PC, head on our server."**  
> **v0.4.8 Engineering Snapshot:** `334` commits since 6 Nov 2026 • `34k` lines of TypeScript • `3k` lines of Rust • `650+` automated tests.

```mermaid
flowchart TB
    subgraph LOCAL["💻 On Your PC — Local Execution & Private History"]
        direction LR
        UI["Tauri 2 + React 19 Overlay\nsrc/components/ (island, notepad, scene3d, desktop, agents)"]
        RUST["Rust Native Shell (src-tauri/src/)\ncomputer · desktop · screen_text · screens · media · signin · chrome"]
        EXT["Chrome Extension MV3 (extension/chrome/)\nBackground & Offscreen Research in Your Browser"]
        UI <--> RUST
        RUST <--> EXT
    end

    subgraph CLOUD["☁️ AskLaava Server — Stateless Brain (supabase/)"]
        direction LR
        AUTH["Google PKCE Auth\nauth.asklaava.com"]
        EDGE["Deno Edge Functions\nsupabase/functions/{model,voice,apps,account}"]
        DB["Postgres & Storage\nUsage Counts Only + Signed Updates"]
        EDGE <--> DB
    end

    subgraph ROUTER["🔀 Model & Voice Router — 123 Server-Side Keys"]
        direction LR
        GEM["Google Gemini 3.x Flash\n94 keys · Drawing, 3D, Research, Pointing"]
        GROQ["Groq\n11 keys · Qwen 3.8, gpt-oss-120b, Whisper v3"]
        EL["ElevenLabs\n8 keys · eleven_v4 Word-Timed Voice"]
        COMP["Composio + Fallbacks\n1 Composio + 3 OpenRouter + 6 Ollama"]
    end

    LOCAL <-->|"Token + Prompt + Optional Crop"| CLOUD
    CLOUD -->|"Power-of-Two-Choices + 9s Timeout"| ROUTER

    style LOCAL fill:#EEF6FF,stroke:#0A4DFF,stroke-width:2px,color:#0B0B0C
    style CLOUD fill:#F3F0FF,stroke:#8F9BFF,stroke-width:2px,color:#0B0B0C
    style ROUTER fill:#FFF0F6,stroke:#FF4F93,stroke-width:2px,color:#0B0B0C
```

### Repository Map

```text
laava-app/
├── src/
│   ├── components/
│   │   ├── island/          # Dynamic Island shell, motion physics, usage ring, settings
│   │   ├── chat/            # Companion chat, Whisper dictation, SafeMarkdown, composer
│   │   ├── notepad/         # SlipPad canvas, handwriting playback, pen nib renderer
│   │   ├── scene3d/         # three.js 3D viewer & interactive part cards
│   │   ├── desktop/         # ScreenInk overlay, FocusArea (Alt + Drag), live subtitles
│   │   ├── agents/          # Agent job cards, multi-agent tracks & previews
│   │   ├── onboarding/      # First-run onboarding flow
│   │   └── tour/            # Spoken 1-minute tour with AskLaava's drawn cursor
│   └── lib/
│       ├── drawing-engine/  # Custom drawing protocol, compiler, planner, KaTeX router
│       ├── diagram/         # Sketch curves, dagre layouts, streaming diagram specs
│       ├── scene3d/         # Procedural 3D parts language & builder
│       ├── screen-marks/    # Word grounding, OCR matching, placement & ink rendering
│       ├── teach/           # Beat-synced lesson planner & controller
│       ├── research/        # Multi-step web research, extraction & citation checks
│       ├── agents/          # Agent hub, 26 PC tools, multi-agent teams, integrations
│       ├── voice/           # ElevenLabs audio playback & word-timing sync
│       └── quota-gateway.ts # Client-side quota & edge function gateway
├── src-tauri/
│   ├── src/                 # Rust shell: desktop.rs, computer.rs, screen_text.rs,
│   │                        # screens.rs, media.rs, signin.rs, chrome.rs, ui.rs, web.rs
│   ├── installer/           # NSIS installer hooks & branding artwork
│   └── tauri.conf.json      # Window overlay config, deep-link (asklaava://), updater
├── supabase/
│   ├── functions/           # Edge Functions: model/, voice/, apps/, account/
│   └── migrations/          # Postgres schema & atomic usage metering RPCs
├── extension/chrome/        # Manifest V3 extension (background, offscreen, extract)
├── docs/                    # Architecture notes, privacy policy, terms of service
├── scripts/                 # Release publishing, asset generation, icon & grep audits
└── tests/                   # Vitest unit tests, Playwright E2E, desktop & model evals
```

### Tech Stack at a Glance

| Layer | What Powers It |
| :--- | :--- |
| **Desktop Shell** | Tauri `2.12` + Rust 2024 (`windows` 0.62 crate, `xcap`, Windows OCR, UI Automation, Media Control), NSIS installer, signed auto-updates |
| **Interface & Motion** | React 19, strict TypeScript (`5.7`), Vite 6, Tailwind CSS 3, GSAP, Motion, Web Audio API |
| **Drawing & Math** | Custom drawing language & pen engine, Zod 4, `mathjs`, `KaTeX`, `mathjax-full`, `smiles-drawer`, `dagre` |
| **3D Engine** | `three.js` (`0.170`) driven by an in-house parts language (shapes, tubes, coils, lathes) |
| **Backend & Auth** | Supabase (Postgres atomic metering, Google PKCE Auth, Deno Edge Functions, Storage) |
| **AI & Voice** | Google Gemini 3.x Flash, Groq (`gpt-oss-120b`, Qwen 3.8, Whisper Large v3), ElevenLabs (`eleven_v4`), OpenRouter, Ollama (reserve) |
| **Apps & Browser** | Composio (25 connected apps), Chrome Extension (Manifest V3) paired over local WebSocket (`tungstenite`) |
| **Quality & Testing** | Vitest (`650+` unit tests), Playwright E2E, live model checks, Rust tests |

### The 123-Key Router

Every task picks from an ordered list of models and balances traffic across **123 server-side API keys** using a **"power of two choices"** algorithm — picking the faster, lighter-loaded of two random keys, resting rate-limited keys until reset, and dropping slow keys after **9 seconds**.

| Provider | Keys | Role |
| :--- | :---: | :--- |
| **Google Gemini** | `94` | Drawing, 3D parts, deep research, screen pointing, fallbacks |
| **Groq** | `11` | Fast chat (`Qwen 3.8`), agents (`gpt-oss-120b`), Whisper dictation |
| **ElevenLabs** | `8` | Streamed spoken replies & word-timed Teach lessons |
| **Ollama** | `6` | Held in reserve until credited |
| **OpenRouter** | `3` | Free-model last-resort fallback |
| **Composio** | `1` | 25 connected apps (Gmail, GitHub, Zoom, YouTube, Notion…) |

---

## 🛠️ Local Development & Testing

```bash
# Install dependencies
pnpm install

# Run the Vite frontend dev server
pnpm dev

# Launch the full Tauri desktop app in dev mode (Windows 10/11)
pnpm tauri dev

# Type-check and build frontend assets
pnpm build

# Run unit tests (Vitest)
pnpm test:unit

# Run end-to-end tests (Playwright)
pnpm test:e2e
```

---

## 🔒 Privacy That Actually Means It

We built AskLaava so you never have to wonder who's watching your screen.

| Principle | How AskLaava Protects You |
| :--- | :--- |
| **👀 No Passive Watching** | Zero background recording. AskLaava looks at your screen **only** at the moment you hold `Alt + Space`. |
| **💾 Conversations Stay on Your PC** | Chat history lives locally on your machine (`chat-history.ts`). Postgres only stores your account and monthly usage count. |
| **🙈 Hidden From Captures** | `contentProtected: true` keeps the overlay excluded from screenshots, OBS recordings, and Zoom/Meet screen shares unless you allow it. |
| **🛡️ Sandboxed Desktop Hands** | Agents work **only inside your own folders** (never `AppData` or saved logins). Deleted files go to the **Recycle Bin** (`trash` crate), and agents never run raw scripts or force-kill apps. |
| **✋ Asks Before Acting** | Before sending messages, posting, buying, or deleting anything you didn't plainly ask for, Laava stops and checks with you first. |
| **🔐 Zero-Leak Security** | All 123 API keys stay strictly in Supabase Edge secrets, sign-in uses PKCE (`auth.asklaava.com` + `asklaava://`), and webpage text is treated strictly as data — never as instructions. |

---

## 📦 Plans & Quick Setup

| Plan | Status | What You Get |
| :--- | :--- | :--- |
| **Free** | **Available Now** | **14 Asks / month** (written, drawn, 3D, or actions) • **7 Talk-backs / month** (spoken replies & Teach lessons; falls back to text after) • **1 Deep Research / week** |
| **Pro** | **Coming Soon** | Many more Asks & Talk-backs • Fastest models tried first • Full integrations & priority support *(waitlist open at [asklaava.com](https://www.asklaava.com))* |

**Try it in 60 seconds (Windows 10 & 11):**  
Download [`AskLaava-Setup.exe`](https://gdawgslubzadzlnaywhw.supabase.co/storage/v1/object/public/downloads/AskLaava-Setup.exe) (~19 MB) from **[asklaava.com](https://www.asklaava.com)** → Sign in with Google → Hold **`Alt + Space`** and take the 1-minute guided tour! *(If Windows SmartScreen warns because the installer isn't code-signed yet, click **More info → Run anyway**; a signed installer is on the immediate roadmap.)*

---

## 🗺️ Official Roadmap (v0.4.8)

| Soon (**Next**) | After That (**Then**) | On the Horizon (**Later**) |
| :--- | :--- | :--- |
| ✨ **Your Own Skills:** Markdown instruction-only skills (no arbitrary scripts) | 🎬 **Explainer Videos:** Code-generated animations with voice & music | 📚 **Study Mode:** Turn any PDF or lecture into flashcards & quizzes |
| 🎯 **Sharper Sub-Agents:** Specialized single-purpose helpers | ⭕ **Guide Mode:** Live ring showing the exact next button to click | 🔍 **Egress Audit Page:** See every single thing that ever left your PC |
| ⏰ **Full PC Automation:** *"Every day at 9 AM, do this"* scheduled agents | 🤖 **Do Mode:** Clicks through steps for you and verifies each one | 🎙️ **Wake Word (`"Hey Laava"`):** Completely hands-free |
| 💳 **Pro Plan & Payments** | ⏪ **Put It Back:** One-click undo for everything a job changed | 🔕 **Smart Hold:** Pauses notices during games, calls & full-screen video |
| — | 🔐 **Code-Signed Installer & Chrome Web Store listing** | 🔌 **More Connected Apps** |

---

## 🌐 Future Scope: macOS, iOS & Android

AskLaava's React interface, SlipPad engine, 3D builder, and server brain are already platform-independent. Expanding beyond Windows turns AskLaava into **one continuous companion across every screen you own**.

```mermaid
flowchart TD
    BRAIN["☁️ Shared AskLaava Intelligence & Encrypted Mesh\nModel Router · Voice · Skills · E2E Encrypted Continuity"]

    WIN["🪟 Windows 10 & 11 (Live)\nTauri 2 · xcap · Win OCR · UIA"]
    MAC["🍎 macOS (Planned)\nNotch Island · ScreenCaptureKit · Vision OCR · MLX"]
    AND["🤖 Android (Future)\nFloating Pill · Accessibility · MediaProjection"]
    IOS["📱 iOS & iPadOS (Future)\nDynamic Island · Action Button · PencilKit · ARKit"]

    BRAIN <--> WIN
    BRAIN <--> MAC
    BRAIN <--> AND
    BRAIN <--> IOS

    style BRAIN fill:#0A4DFF,stroke:#0B0B0C,stroke-width:2px,color:#FFFFFF
    style WIN fill:#EEF6FF,stroke:#0B0B0C,stroke-width:2px,color:#0B0B0C
    style MAC fill:#F3F0FF,stroke:#8F9BFF,stroke-width:2px,color:#0B0B0C
    style AND fill:#EAFFF7,stroke:#2FE0A8,stroke-width:2px,color:#0B0B0C
    style IOS fill:#FFF0F6,stroke:#FF4F93,stroke-width:2px,color:#0B0B0C
```

### 🍎 AskLaava for macOS (Apple Silicon & Intel)
*Keep the Tauri 2 + React core; swap the Windows `[target.'cfg(windows)']` Rust bindings for native macOS superpowers:*
- **Notch-Native Dynamic Island:** Lives right inside/around the MacBook notch as a floating `NSPanel` across every Space and full-screen window.
- **`ScreenCaptureKit` + Apple `Vision` OCR:** Instant, hardware-accelerated window captures and sub-50ms word coordinates for **Screen Marks**.
- **`Option + Space` & System Control:** Built on `AXUIElement` (Accessibility API), Apple Shortcuts, AppleScript, and `NowPlaying` media control.
- **On-Device Apple Silicon (MLX):** Optional local inference on M-series chips for offline Whisper dictation and private screen indexing without burning cloud credits.
- **Invisible on Calls:** Native `NSWindowSharingNone` keeps Laava hidden during FaceTime, Zoom, Google Meet, and Loom recordings.

### 🤖 AskLaava for Android — *System-Wide Pocket Companion*
- **Floating Laava Pill (`SYSTEM_ALERT_WINDOW`):** Sits quietly over *any* Android app — WhatsApp, PDFs, banking, settings, YouTube — ready when tapped or spoken to.
- **Screen Marks on Mobile (`MediaProjection` + `AccessibilityService`):** Literally circles which button to tap for family members or walks you through complex app settings step by step.
- **True Assistant Replacement (`VoiceInteractionService`):** Hold the power button or say *"Hey Laava"* to read notifications, reply to messages (with your approval), toggle settings, or launch multi-step routines.

### 📱 AskLaava for iOS & iPadOS — *Dynamic Island Meets AR*
- **Native Dynamic Island & Live Activities:** Shows live voice waveforms, helper-agent progress, and deep research timers right inside the iPhone pill and Lock Screen.
- **Action Button Trigger:** Hold the iPhone Action Button for instant voice + screen context (`Broadcast Extension` + `App Intents`).
- **iPadOS Study Studio & AR 3D:** Sketch alongside Laava using **Apple PencilKit**, or tap **"View on My Desk"** to project AskLaava's **3D Parts Engine** into your room using **ARKit / RealityKit**.
- **Real-World Camera Vision:** Point your phone camera at a circuit board, textbook diagram, appliance error, or math problem and get spoken Teach Mode lessons + AR markers floating over real objects.

---

## 🤖 Project J.A.R.V.I.S. — The Companion That Controls Everything

Chatbots sit in a browser tab waiting for you to copy-paste. AskLaava already has **eyes**, **hands**, **a voice**, and **a whiteboard**. Here are the signature features that turn it into a real-life **J.A.R.V.I.S.** — an AI that can run your entire digital life *while keeping you 100% in charge*:

```mermaid
flowchart LR
    G["1. Guide Mode\n(Rings highlight where to click)"] --> C["2. Co-Pilot Ghost Cursor\n(Watches & pauses for consent)"]
    C --> A["3. Autopilot Routines\n(Scheduled & event-triggered)"]
    A --> U["4. Time-Machine Undo\n('Laava, put it back')"]

    style G fill:#2FE0A8,stroke:#0B0B0C,stroke-width:2px,color:#0B0B0C
    style C fill:#8F9BFF,stroke:#0B0B0C,stroke-width:2px,color:#0B0B0C
    style A fill:#0A4DFF,stroke:#0B0B0C,stroke-width:2px,color:#FFFFFF
    style U fill:#FF4F93,stroke:#0B0B0C,stroke-width:2px,color:#FFFFFF
```

| Unique Feature | Why It Changes Everything |
| :--- | :--- |
| **👻 Transparent "Ghost Cursor"** | Never wonder what an AI agent is doing behind closed doors. Watch AskLaava's own semi-transparent cursor click buttons, fill forms, and pause before sensitive steps — touch your mouse anytime to take back control instantly. |
| **⏪ Time-Machine Undo (*"Put It Back"*)** | Every multi-step agent job records an atomic rollback journal (local file shadow copies + action receipts). One phrase — *"Laava, undo everything you just did"* — restores your entire PC to how it looked 60 seconds ago. |
| **🧠 100% Local Episodic Memory** | An opt-in, encrypted semantic vault on your own SSD: *"Open that GitHub repo I was reading Tuesday"* or *"Find the PDF with the battery diagram from last week."* Zero screen data ever uploaded to a server. |
| **⚡ Ambient Proactive Reflexes** | **Stealth Meeting Co-Pilot** (whispers definitions & draws SlipPad diagrams during Zoom calls while staying invisible on screen share), **Error Reflex** (gently pulses when your terminal/IDE throws a crash), and **Focus Shield** during games/movies. |
| **🌐 Cross-Device Mesh (*"Control Everything"*)** | Your PC, Mac, iPhone, Android, and smart home form one encrypted mesh. Tell your phone on the bus: *"Laava, run my test suite on my home PC, summarize the failures in Notion, and switch my desk lights off."* |
| **🛠️ Hardware & Live Lab Mode** | Point your phone camera at a real PCB or mechanical part → inspect an exploded **3D model** on your desktop monitor → circle pins on the **datasheet PDF** → edit firmware code — all in one spoken conversation. |
| **🔍 "Glass Box" Trust Ledger** | One clean dashboard showing every screenshot hash, every byte that left your machine, every app permission, and every file touched — full J.A.R.V.I.S. power with zero mystery. |

---

## 📞 Connect & Say Hi

<div align="center">

**Website:** [asklaava.com](https://www.asklaava.com) • **Email:** [hello@asklaava.com](mailto:hello@asklaava.com) / [manas@asklaava.com](mailto:manas@asklaava.com)  
**Socials:** [Instagram `@asklaava`](https://www.instagram.com/asklaava/) • [X `@asklaava`](https://x.com/asklaava) • YouTube `@asklaava`  
**Legal:** [Privacy Policy](https://www.asklaava.com/privacy) • [Terms of Service](https://www.asklaava.com/terms)

<br />

<sub>Made with ❤️ by <strong>Manas</strong> — Built for speed, clarity, and privacy.</sub>

</div>
