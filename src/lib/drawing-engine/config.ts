/**
 * Laava SlipPad 2D: Configuration & Design Tokens
 * 
 * Central registry of all tunable animation constants, design tokens,
 * resource limits, and pen styles as mandated by Sections 5, 6, and 7.
 */

export interface SlipPadConfig {
  // Canvas & Safe Region
  canvas: {
    w: number;
    h: number;
    safeXMin: number;
    safeXMax: number;
    safeYMin: number;
    safeYMax: number;
  };
  
  // Design Tokens (Section 6)
  tokens: {
    outerRadius: number;
    titleBarHeight: number;
    padding: number;
    fontSizeH1: number;
    fontSizeSubtitle: number;
    fontSizeLabel: number;
    fontSizeNote: number;
    labelGap: number;
    intraGroupGap: number;
    interGroupGap: number;
    sectionGap: number;
    contentWidthMin: number;
    contentWidthMax: number;
    contentHeightMax: number;
  };

  // Semantic Role Palette (Section 2 & 5)
  palette: {
    paperBg: string;
    paperBorder: string;
    gridColor: string;
    primary: string;    // Main parts (Blue)
    secondary: string;  // Supporting elements
    output: string;     // Output or positive (Green)
    error: string;      // Error or feedback (Red)
    structure: string;  // Structure & frames (Purple)
    context: string;    // Background / reference (Gray)
    emphasis: string;   // Accent highlight
    ink: string;        // Neutral dark strokes (textbook structures, marked points)
    darkInk: string;
    haloBg: string;
  };

  // Tunable Animation Constants (Section 5 & Measured Reference Defaults)
  timing: {
    textMsPerChar: number;
    circleMs: number;
    lineBaseMs: number;
    lineMsPerPx: number;
    curveMsPerPx: number;
    /** Pen speed for every stroke (ms per px of path length). */
    penMsPerPx: number;
    edgeDurationSec: number;
    edgeSpeedPxPerSec: number;
    gapBetweenOpsMs: number;
    fillFadeMs: number;
    emphasisPulseMs: number;
    easing: 'easeOutQuad' | 'linear' | 'easeOutCubic' | 'easeInOutQuad';
  };

  // Pen Configuration
  pen: {
    style: 'dot' | 'arrow' | 'nib' | 'laava';
    dotRadius: number;
    dotColor: string;
  };

  // Audio & Captions (Section 5)
  audio: {
    wordsPerSecond: number;
  };

  // Resource Validation Bounds (Section 2 & 4)
  limits: {
    maxLineLengthBytes: number;
    maxObjectsPerGroup: number;
    maxObjectsPerScene: number;
    maxPolygonPoints: number;
    maxCurvePoints: number;
    maxPathSegments: number;
    maxTitleLength: number;
    maxNarrationLength: number;
    maxLabelWords: number;
    maxTextChars: number;
    canvasCoordMarginPct: number;
  };
}

export const SLIPPAD_CONFIG: SlipPadConfig = {
  canvas: {
    w: 1000,
    h: 600,
    safeXMin: 40,
    safeXMax: 960,
    safeYMin: 70,
    safeYMax: 560,
  },
  tokens: {
    outerRadius: 12,
    titleBarHeight: 28,
    padding: 24,
    fontSizeH1: 26,
    fontSizeSubtitle: 18,
    fontSizeLabel: 17,
    fontSizeNote: 15,
    labelGap: 8,
    intraGroupGap: 12,
    interGroupGap: 24,
    sectionGap: 32,
    contentWidthMin: 480,
    contentWidthMax: 640,
    contentHeightMax: 360,
  },
  palette: {
    paperBg: '#FDFBF7',
    paperBorder: '#E2DEC9',
    gridColor: 'rgba(215, 208, 185, 0.28)',
    primary: '#2563EB',    // Blue
    secondary: '#0284C7',  // Sky
    output: '#16A34A',     // Green
    error: '#DC2626',      // Red
    structure: '#7C3AED',  // Purple
    context: '#64748B',    // Slate / Gray
    emphasis: '#D97706',   // Amber
    ink: '#1F2937',
    darkInk: '#0F172A',
    haloBg: '#FDFBF7',
  },
  timing: {
    // Measured Reference Defaults from Desktop 2026.11.07 - 17.28.55.01.mp4
    textMsPerChar: 14.6,       // Measured: 0.467s / 32 chars = 14.58 ms/char
    circleMs: 380,             // Measured: 380 ms single node trace
    lineBaseMs: 400,           // Measured: 0.40s edge growth
    edgeDurationSec: 0.40,     // Measured: 0.40s
    edgeSpeedPxPerSec: 596.6,  // Measured: 596.6 px/s normalized to card width
    lineMsPerPx: 0.40 / 240 * 1000,
    curveMsPerPx: 0.40 / 240 * 1000,
    penMsPerPx: 1.4,
    gapBetweenOpsMs: 33.3,     // Measured: 1 frame gap @ 30fps
    fillFadeMs: 200,           // Measured: 200 ms fill fade-in
    emphasisPulseMs: 400,
    easing: 'easeOutQuad',     // Measured best fit: RMSE 0.0417 (3.4x lower than linear)
  },
  pen: {
    style: 'laava', // AskLaava's own shiny triangle (owner, 2026-11-16), the same cursor as everywhere else
    dotRadius: 3.5,
    dotColor: '#2563EB',
  },
  audio: {
    wordsPerSecond: 2.6,
  },
  limits: {
    maxLineLengthBytes: 8192,
    maxObjectsPerGroup: 14,
    maxObjectsPerScene: 120,
    maxPolygonPoints: 64,
    maxCurvePoints: 32,
    maxPathSegments: 200,
    maxTitleLength: 60,
    maxNarrationLength: 160,
    maxLabelWords: 4,
    maxTextChars: 80,
    canvasCoordMarginPct: 0.10,
  },
};
