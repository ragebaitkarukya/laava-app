import React, { useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { ArrowRight } from 'lucide-react';

interface LaavaHeroPreloaderProps {
  onContinue: () => void;
}

export const LaavaHeroPreloader: React.FC<LaavaHeroPreloaderProps> = ({ onContinue }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLDivElement | null>(null);
  const askRef = useRef<HTMLSpanElement | null>(null);
  const laavaRef = useRef<HTMLSpanElement | null>(null);
  const welcomeRef = useRef<HTMLDivElement | null>(null);
  const continueBtnRef = useRef<HTMLButtonElement | null>(null);

  const [canContinue, setCanContinue] = useState(false);

  useGSAP(
    () => {
      // Timeline using GSAP best practices
      const tl = gsap.timeline();

      // Initial state
      gsap.set(pillRef.current, {
        width: '0.012em',
        clipPath: 'inset(50% 0% round 9999px)',
      });
      gsap.set(welcomeRef.current, { autoAlpha: 0, y: 14 });
      gsap.set(continueBtnRef.current, { autoAlpha: 0, scale: 0.95 });

      // 1. Expand pill from vertical sliver to full width
      tl.to(pillRef.current, {
        clipPath: 'inset(0% 0% round 9999px)',
        duration: 0.35,
        ease: 'power2.out',
      })
        .to(
          pillRef.current,
          {
            width: '3.62em',
            duration: 1.75,
            ease: 'power3.inOut',
          },
          '-=0.1'
        )
        // 2. Word gap separation between ASK and LAAVA
        .to(
          askRef.current,
          {
            x: '-0.15em',
            duration: 1.75,
            ease: 'power3.inOut',
          },
          '<'
        )
        .to(
          laavaRef.current,
          {
            x: '0.15em',
            duration: 1.75,
            ease: 'power3.inOut',
          },
          '<'
        )
        // 3. Welcome text fades in below centerpiece
        .to(welcomeRef.current, {
          autoAlpha: 1,
          y: 0,
          duration: 0.8,
          ease: 'power2.out',
        })
        // Hold for breath
        .to({}, { duration: 0.9 })
        // Smoothly fade away welcome
        .to(welcomeRef.current, {
          autoAlpha: 0,
          y: -10,
          duration: 0.7,
          ease: 'power2.in',
        })
        // 4. Continue button appears smoothly at the bottom-right
        .to(continueBtnRef.current, {
          autoAlpha: 1,
          scale: 1,
          duration: 0.6,
          ease: 'back.out(1.4)',
          onComplete: () => setCanContinue(true),
        });
    },
    { scope: containerRef }
  );

  return (
    <div
      ref={containerRef}
      className="relative w-screen h-screen overflow-hidden select-none flex flex-col items-center justify-center bg-white text-[#1D1D1D]"
      style={{
        ['--fs' as string]: 'clamp(48px, min(14vh, 7.5vw), 110px)',
        fontSize: 'var(--fs)',
        fontFamily: "'Clash Display', sans-serif",
      }}
    >
      {/* Top Left: Logo Only */}
      <header className="absolute top-0 left-0 w-full px-8 py-8 flex items-center z-30 pointer-events-none">
        <img
          src="/logo.png"
          alt="Laava Logo"
          className="w-7 h-auto object-contain"
        />
      </header>

      {/* Hero Centerpiece: ASK · [ Expanding Pill ] · LAAVA */}
      <div
        className="relative z-20 flex items-center justify-center font-black tracking-tight uppercase"
        style={{
          lineHeight: 1,
          letterSpacing: '-0.04em',
        }}
      >
        <span ref={askRef} className="will-change-transform inline-block">
          ASK
        </span>

        <div
          ref={pillRef}
          className="relative flex items-center justify-center overflow-hidden rounded-full mx-2"
          style={{
            height: '1.24em',
            backgroundColor: '#000000',
            boxShadow: '0 4px 24px rgba(0,0,0,0.18)',
          }}
        >
          <img
            src="/1st-frame.png"
            alt="Laava Flame"
            className="w-full h-full object-cover scale-110"
          />
        </div>

        <span ref={laavaRef} className="will-change-transform inline-block">
          LAAVA
        </span>
      </div>

      {/* Welcome text smoothly appears and fades away */}
      <div
        ref={welcomeRef}
        className="absolute bottom-[36vh] z-20 text-center font-body pointer-events-none"
      >
        <span className="text-sm font-mono tracking-widest uppercase text-[#1D1D1D]/70">
          welcome
        </span>
      </div>

      {/* Continue Button — Bottom Right */}
      <button
        ref={continueBtnRef}
        onClick={() => {
          if (canContinue) onContinue();
        }}
        className="fixed bottom-10 right-10 z-40 tactile-btn !px-7 !py-3.5 text-sm font-body tracking-wide flex items-center gap-2 shadow-tactile hover:scale-105 active:scale-95 transition-transform cursor-pointer"
      >
        <span>Continue</span>
        <ArrowRight className="w-4 h-4" />
      </button>
    </div>
  );
};

export default LaavaHeroPreloader;
