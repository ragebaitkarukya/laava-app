import React, { useRef, useState, useEffect, useCallback } from 'react';
import { flushSync } from 'react-dom';
import { toCanvas } from 'html-to-image';
import { DesktopFloatingMascot } from '../mascot/DesktopFloatingMascot';
import { LaavaCompanionChat } from '../chat/LaavaCompanionChat';
import { LaavaSlipPad } from '../notepad/LaavaSlipPad';
import { LessonController } from '../../lib/lesson-controller';
import { renderGenie, Point, GenieDirection } from '../../lib/genie';
import { scanScreenContext, ScreenScanResult } from '../../lib/screen-scanner';

interface DesktopGenieCompanionProps {
  companionName?: string;
  summonKey?: string;
  userName?: string;
  userContext?: string;
}

const WIN_W = 680;
const WIN_H = 580;
const DUR = 500;

export const DesktopGenieCompanion: React.FC<DesktopGenieCompanionProps> = ({
  companionName = 'AskLaava',
  summonKey = 'Alt + Space',
  userName = '',
  userContext = '',
}) => {
  // Phase of the companion: idle (mascot visible), opening (genie expand), open (live chat), minimizing (genie suction)
  const [phase, setPhase] = useState<'idle' | 'opening' | 'open' | 'minimizing'>('idle');
  const [slipPadOpen, setSlipPadOpen] = useState(false);
  const [scannedContext, setScannedContext] = useState<ScreenScanResult | null>(null);

  // Mascot position (center point)
  const [mascotCenter, setMascotCenter] = useState<Point>({
    x: typeof window !== 'undefined' ? window.innerWidth - 88 : 800,
    y: typeof window !== 'undefined' ? window.innerHeight - 128 : 600,
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveChatRef = useRef<HTMLDivElement | null>(null);
  const hiddenSnapshotRef = useRef<HTMLDivElement | null>(null);
  const offCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const screenSnapshotRef = useRef<string | null>(null);
  const rafRef = useRef<number>(0);
  const isAnimatingRef = useRef(false);

  // Pre-cache desktop wallpaper image as base64 for ambient vision perception
  useEffect(() => {
    let cancelled = false;
    const cacheDesktop = async () => {
      try {
        const res = await fetch('/desktop-wallpaper.jpg');
        const blob = await res.blob();
        const reader = new FileReader();
        reader.onloadend = () => {
          if (!cancelled && typeof reader.result === 'string') {
            screenSnapshotRef.current = reader.result;
          }
        };
        reader.readAsDataURL(blob);
      } catch (err) {
        console.warn('Failed to pre-cache desktop snapshot:', err);
      }
    };
    cacheDesktop();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleCaptureScreen = useCallback(async (): Promise<string | null> => {
    return screenSnapshotRef.current;
  }, []);

  // Compute centered window coordinates
  const getWinPos = useCallback((): Point => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 1440;
    const h = typeof window !== 'undefined' ? window.innerHeight : 900;
    return {
      x: Math.max(16, (w - WIN_W) / 2),
      y: Math.max(16, (h - WIN_H) / 2),
    };
  }, []);

  const setupCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.getContext('2d')!.setTransform(dpr, 0, 0, dpr, 0, 0);
  }, []);

  const clearCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.getContext('2d')!.clearRect(0, 0, canvas.width, canvas.height);
  }, []);

  // Pre-snapshot hidden stage on mount
  useEffect(() => {
    let cancelled = false;

    const captureInitialSnapshot = async () => {
      try {
        await new Promise((r) => requestAnimationFrame(r));
        if (cancelled || !hiddenSnapshotRef.current) return;

        const cvs = await toCanvas(hiddenSnapshotRef.current, {
          pixelRatio: 1,
          cacheBust: false,
          width: WIN_W,
          height: WIN_H,
        });

        if (!cancelled && cvs) {
          offCanvasRef.current = cvs;
        }
      } catch (err) {
        console.warn('Initial offscreen genie snapshot deferred:', err);
      }
    };

    const timer = setTimeout(captureInitialSnapshot, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  // Genie Animation Engine Frame Loop
  const startGenieAnimation = useCallback(
    (dir: GenieDirection, dock: Point, onDone: () => void) => {
      cancelAnimationFrame(rafRef.current);
      isAnimatingRef.current = true;

      setupCanvas();
      const win = getWinPos();
      const cw = window.innerWidth;
      const ch = window.innerHeight;
      const off = offCanvasRef.current;

      // Fallback: If offscreen canvas hasn't captured yet, synthesize a clean frosted rectangle
      let sourceTexture = off;
      if (!sourceTexture) {
        const fallback = document.createElement('canvas');
        fallback.width = WIN_W;
        fallback.height = WIN_H;
        const fCtx = fallback.getContext('2d')!;
        fCtx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        fCtx.roundRect(0, 0, WIN_W, WIN_H, 28);
        fCtx.fill();
        sourceTexture = fallback;
      }

      let start: number | null = null;

      const frame = (ts: number) => {
        if (!start) start = ts;
        const rawT = Math.max(0, Math.min(1, (ts - start) / DUR));
        const canvas = canvasRef.current;
        if (!canvas) return;

        const ctx = canvas.getContext('2d')!;
        renderGenie(ctx, sourceTexture!, cw, ch, rawT, dir, dock, win, WIN_W, WIN_H);

        if (rawT < 1) {
          rafRef.current = requestAnimationFrame(frame);
        } else {
          isAnimatingRef.current = false;
          onDone();
        }
      };

      rafRef.current = requestAnimationFrame(frame);
    },
    [getWinPos, setupCanvas]
  );

  // OPEN: Mascot -> Chat Window
  const handleOpen = useCallback(
    (dockOverride?: Point) => {
      if (isAnimatingRef.current || phase === 'open') return;

      const dock = dockOverride || mascotCenter;
      setPhase('opening');

      startGenieAnimation('open', dock, () => {
        flushSync(() => {
          setPhase('open');
        });
        clearCanvas();
      });
    },
    [mascotCenter, phase, startGenieAnimation, clearCanvas]
  );

  // MINIMIZE: Chat Window -> Mascot
  const handleMinimize = useCallback(async () => {
    if (isAnimatingRef.current || phase !== 'open') return;

    // Snapshot the live chat window so the suction effect preserves exact current messages
    if (liveChatRef.current) {
      try {
        const liveCanvas = await toCanvas(liveChatRef.current, {
          pixelRatio: 1,
          cacheBust: false,
          width: WIN_W,
          height: WIN_H,
        });
        if (liveCanvas) {
          offCanvasRef.current = liveCanvas;
        }
      } catch {
        // Fallback to pre-cached snapshot
      }
    }

    setPhase('minimizing');

    startGenieAnimation('minimize', mascotCenter, () => {
      flushSync(() => {
        setPhase('idle');
      });
      clearCanvas();
    });
  }, [mascotCenter, phase, startGenieAnimation, clearCanvas]);

  const handleToggleSlipPad = useCallback(() => {
    setSlipPadOpen((prev) => {
      const next = !prev;
      if (next && screenSnapshotRef.current && !scannedContext) {
        scanScreenContext(screenSnapshotRef.current).then((ctx) => {
          setScannedContext(ctx);
        });
      }
      return next;
    });
  }, [scannedContext]);

  // Live lesson stream. Lesson updates re-render only the card (it subscribes to
  // the controller); the host re-renders once per lesson, to open the card when
  // a new lesson commits its first group.
  const [lesson] = useState(() => new LessonController());
  useEffect(() => {
    let openedFor = 0;
    return lesson.subscribe(() => {
      const { id, status } = lesson.getSnapshot();
      if (status === 'drawing' && id !== openedFor) {
        openedFor = id;
        setSlipPadOpen(true);
      }
    });
  }, [lesson]);
  const startLesson = useCallback((history: Parameters<LessonController['start']>[0]) => lesson.start(history), [lesson]);

  // Global keybind listener: Alt + Space toggles chat, Esc minimizes
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && (e.code === 'Space' || e.key === ' ')) {
        e.preventDefault();
        if (phase === 'open') {
          handleMinimize();
        } else if (phase === 'idle') {
          handleOpen();
        }
      } else if (e.key === 'Escape' && slipPadOpen) {
        setSlipPadOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [phase, slipPadOpen, handleOpen, handleMinimize]);

  // Clean up RAF on unmount and handle window resizing
  useEffect(() => {
    const handleResize = () => setupCanvas();
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      cancelAnimationFrame(rafRef.current);
    };
  }, [setupCanvas]);

  const winPos = getWinPos();
  const isMascotVisible = phase === 'idle';
  const isChatOpen = phase === 'open';

  return (
    <div className="relative w-screen h-screen overflow-hidden select-none bg-transparent">
      {/* Simulated User Desktop Wallpaper (for preview) */}
      <div
        className="absolute inset-0 bg-cover bg-center select-none pointer-events-none filter brightness-95"
        style={{ backgroundImage: `url('/desktop-wallpaper.jpg')` }}
      />

      {/* 1. Genie Effect Scanline Canvas */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 pointer-events-none z-50"
        style={{ width: '100%', height: '100%' }}
      />

      {/* 2. Floating Desktop Mascot (Hidden while chat is open or animating) */}
      <DesktopFloatingMascot
        companionName={companionName}
        visible={isMascotVisible}
        onPositionChange={setMascotCenter}
        onInteract={(center) => handleOpen(center)}
        onOpenNotes={handleToggleSlipPad}
      />

      {/* 2.5 Pure Vector Slip-Pad Card (AI Automatically Controls This) */}
      <LaavaSlipPad
        visible={slipPadOpen}
        dockPosition={mascotCenter}
        lesson={lesson}
        onClose={() => setSlipPadOpen(false)}
      />

      {/* 3. Live Interactive Glassmorphism Chat Palette (Positioned Centered) */}
      {isChatOpen && (
        <div
          className="absolute z-40"
          style={{
            left: winPos.x,
            top: winPos.y,
            width: WIN_W,
            height: WIN_H,
          }}
        >
          <LaavaCompanionChat
            companionName={companionName}
            summonKey={summonKey}
            userProfile={{ name: userName || 'GC', context: userContext }}
            domRef={liveChatRef}
            onCaptureScreen={handleCaptureScreen}
            onUserMessage={startLesson}
            onClose={handleMinimize}
            onMinimize={handleMinimize}
          />
        </div>
      )}

      {/* 4. Offscreen Hidden Snapshot Stage for Pre-caching */}
      <div
        aria-hidden
        style={{
          position: 'fixed',
          left: -10000,
          top: 0,
          width: WIN_W,
          height: WIN_H,
          pointerEvents: 'none',
        }}
      >
        <div ref={hiddenSnapshotRef} style={{ width: WIN_W, height: WIN_H }}>
          <LaavaCompanionChat
            companionName={companionName}
            summonKey={summonKey}
            userProfile={{ name: userName || 'GC', context: userContext }}
            onClose={() => {}}
            onMinimize={() => {}}
          />
        </div>
      </div>
    </div>
  );
};

export default DesktopGenieCompanion;
