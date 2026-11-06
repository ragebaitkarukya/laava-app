import React, { useState, useEffect, useRef, useCallback } from 'react';
import { LaavaMountainCanvas } from './LaavaMountainCanvas';
import { ArrowRight } from 'lucide-react';

function cubicBezier(p1x: number, p1y: number, p2x: number, p2y: number) {
  return function (t: number) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let u = t;
    for (let i = 0; i < 5; i++) {
      const currentSlope = 3 * (1 - u) * (1 - u) * p1x + 6 * (1 - u) * u * (p2x - p1x) + 3 * u * u * (1 - p2x);
      if (currentSlope === 0) break;
      const currentX = 3 * (1 - u) * (1 - u) * u * p1x + 3 * (1 - u) * u * u * p2x + u * u * u - t;
      u -= currentX / currentSlope;
      u = Math.max(0, Math.min(1, u));
    }
    return 3 * (1 - u) * (1 - u) * u * p1y + 3 * (1 - u) * u * u * p2y + u * u * u;
  };
}

const ease1 = cubicBezier(0.5, 0, 0.3, 1);
const ease2 = cubicBezier(0.45, 0, 0.3, 1);
const ease3 = cubicBezier(0.4, 0, 0.2, 1);

interface LaavaHeroPreloaderProps {
  onContinue: () => void;
}

export const LaavaHeroPreloader: React.FC<LaavaHeroPreloaderProps> = ({ onContinue }) => {
  const [progress, setProgress] = useState(0);
  const [showWelcome, setShowWelcome] = useState(false);
  const [showContinue, setShowContinue] = useState(false);
  const animRef = useRef<number | null>(null);
  const startTimeRef = useRef<number | null>(null);
  const duration = 2100;

  const runAnimation = useCallback(() => {
    const step = (timestamp: number) => {
      if (!startTimeRef.current) startTimeRef.current = timestamp;
      const elapsed = timestamp - startTimeRef.current;
      const rawProgress = Math.min(1, Math.max(0, elapsed / duration));
      setProgress(rawProgress);

      if (rawProgress < 1) {
        animRef.current = requestAnimationFrame(step);
      } else {
        // Animation finished -> reveal "welcome" then fade into continue button
        setShowWelcome(true);
        setTimeout(() => {
          setShowContinue(true);
        }, 800);
      }
    };
    animRef.current = requestAnimationFrame(step);
  }, [duration]);

  useEffect(() => {
    const timer = setTimeout(() => {
      runAnimation();
    }, 150);
    return () => {
      clearTimeout(timer);
      if (animRef.current) cancelAnimationFrame(animRef.current);
    };
  }, [runAnimation]);

  const p = progress;

  // Pill Width calculations matching website
  let pillWidthEm = 0.012;
  let pillClipInsetY = 50;

  if (p <= 0.14) {
    const t = p / 0.14;
    pillWidthEm = 0.012;
    pillClipInsetY = 50 * (1 - t);
  } else if (p <= 0.30) {
    const t = (p - 0.14) / (0.30 - 0.14);
    const easedT = ease1(t);
    pillWidthEm = 0.012 + (0.16 - 0.012) * easedT;
    pillClipInsetY = 0;
  } else if (p <= 0.58) {
    const t = (p - 0.30) / (0.58 - 0.30);
    const easedT = ease2(t);
    pillWidthEm = 0.16 + (1.81 - 0.16) * easedT;
    pillClipInsetY = 0;
  } else {
    const t = (p - 0.58) / (1.0 - 0.58);
    const easedT = ease3(t);
    pillWidthEm = 1.81 + (3.62 - 1.81) * easedT;
    pillClipInsetY = 0;
  }

  // Word Gap calculations
  let wordGapEm = 0.03;
  if (p <= 0.14) {
    wordGapEm = 0.03;
  } else if (p <= 0.58) {
    const t = (p - 0.14) / (0.58 - 0.14);
    wordGapEm = 0.03 + (0.10 - 0.03) * t;
  } else {
    const t = (p - 0.58) / (1.0 - 0.58);
    wordGapEm = 0.10 + (0.19 - 0.10) * t;
  }

  return (
    <div
      className="relative w-screen h-screen overflow-hidden select-none flex flex-col items-center justify-center bg-white text-[#1D1D1D]"
      style={{
        ['--fs' as string]: 'clamp(44px, min(14vh, 7.2vw), 100px)',
        fontSize: 'var(--fs)',
        fontFamily: "'Clash Display', 'Cabinet Grotesk', sans-serif",
      }}
    >
      {/* Ridgeline Mountain Canvas in background */}
      <LaavaMountainCanvas
        className="absolute bottom-0 left-0 w-full h-[38vh] overflow-visible pointer-events-none"
        paper="#ffffff"
        seed={42}
        ridges={6}
        pixel={2}
        mist={0.76}
        drift={0.9}
        radius={140}
        interactive={false}
        altimeter={false}
      />

      {/* Brand Top Header */}
      <header className="absolute top-0 left-0 w-full px-8 py-8 flex items-center justify-between z-30 pointer-events-none">
        <div className="flex items-center gap-3">
          <img
            src="/logo.png"
            alt="Laava"
            className="w-7 h-auto object-contain opacity-90"
          />
        </div>
      </header>

      {/* Hero Centerpiece: ASK · [ Expanding Pill ] · LAAVA */}
      <div
        className="relative z-20 flex items-center justify-center font-black tracking-tight uppercase"
        style={{
          lineHeight: 1,
          letterSpacing: '-0.04em',
        }}
      >
        <span>ASK</span>

        <div
          className="relative flex items-center justify-center overflow-hidden rounded-full mx-2"
          style={{
            width: `${pillWidthEm}em`,
            height: '1.24em',
            margin: `0 ${wordGapEm}em`,
            clipPath: `inset(${pillClipInsetY}% 0% round 9999px)`,
            backgroundColor: '#000000',
            boxShadow: '0 4px 20px rgba(0,0,0,0.18)',
            transition: 'clip-path 0.05s linear',
          }}
        >
          <img
            src="/1st-frame.png"
            alt="Laava Fire Particle"
            className="w-full h-full object-cover scale-110"
          />
        </div>

        <span>LAAVA</span>
      </div>

      {/* Welcome & Continue CTA container below centerpiece */}
      <div className="absolute bottom-[28vh] z-30 flex flex-col items-center justify-center transition-all duration-700">
        {!showContinue && (
          <div
            className={`transition-opacity duration-700 text-center font-body ${
              showWelcome ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
            }`}
          >
            <span className="text-sm sm:text-base font-mono tracking-widest uppercase text-[#1D1D1D]/70">
              Welcome
            </span>
          </div>
        )}

        {showContinue && (
          <button
            onClick={onContinue}
            className="tactile-btn !px-8 !py-3 text-sm font-body tracking-wide flex items-center gap-2 shadow-tactile animate-fade-in hover:scale-105 transition-transform"
          >
            <span>Continue</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};

export default LaavaHeroPreloader;
