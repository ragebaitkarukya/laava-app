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
        // 3. Welcome text and Continue button enter at the EXACT same time, aligned on the same X-axis
        .to(welcomeRef.current, {
          autoAlpha: 1,
          y: 0,
          duration: 0.8,
          ease: 'power2.out',
        })
        .to(
          continueBtnRef.current,
          {
            autoAlpha: 1,
            scale: 1,
            duration: 0.8,
            ease: 'back.out(1.2)',
            onComplete: () => setCanContinue(true),
          },
          '<'
        )
        // 4. Hold momentarily so user sees Welcome and Continue together
        .to({}, { duration: 1.2 })
        // 5. Welcome text smoothly fades away
        .to(welcomeRef.current, {
          autoAlpha: 0,
          y: -10,
          duration: 0.7,
          ease: 'power2.inOut',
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
          {/* Seamless Looping Flame Video with 1st Frame Poster */}
          <video
            src="https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260808_064556_051587f1-74a1-4336-8c05-4dde3594ed05.mp4"
            poster="/1st-frame.png"
            autoPlay
            loop
            muted
            playsInline
            className="absolute inset-0 w-full h-full object-cover pointer-events-none"
            style={{
              width: '100%',
              height: '100%',
              objectPosition: 'center center',
            }}
          />
        </div>

        <span ref={laavaRef} className="will-change-transform inline-block">
          LAAVA
        </span>
      </div>

      {/* Bottom Center Container: Both Welcome and Continue aligned on the same central X-axis */}
      <div className="absolute bottom-10 sm:bottom-12 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center justify-center">
        {/* Welcome text — bold, uppercase, solid black, aligned directly on the same X-axis, above Continue */}
        <div
          ref={welcomeRef}
          className="absolute bottom-full mb-4 sm:mb-5 left-1/2 -translate-x-1/2 whitespace-nowrap text-center pointer-events-none select-none"
        >
          <span className="text-xl sm:text-2xl font-black tracking-[0.22em] uppercase text-black">
            WELCOME
          </span>
        </div>

        {/* Continue Button — centered on the exact same X-axis, solid black with white text */}
        <button
          ref={continueBtnRef}
          onClick={() => {
            if (canContinue) onContinue();
          }}
          className="bg-black text-white hover:bg-neutral-900 border border-black/80 px-8 py-3.5 rounded-full text-sm font-bold tracking-wide flex items-center gap-2 shadow-[0_8px_24px_rgba(0,0,0,0.25)] hover:scale-105 active:scale-95 transition-all cursor-pointer"
        >
          <span>Continue</span>
          <ArrowRight className="w-4 h-4 text-white" />
        </button>
      </div>
    </div>
  );
};

export default LaavaHeroPreloader;
