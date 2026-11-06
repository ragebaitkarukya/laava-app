import React, { useState, useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { ArrowRight, Check } from 'lucide-react';

interface SetupLaavaScreenProps {
  onComplete: (config: {
    companionName: string;
    keybind: string;
    userName: string;
    userContext: string;
  }) => void;
}

export const SetupLaavaScreen: React.FC<SetupLaavaScreenProps> = ({ onComplete }) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Form State
  const [companionName, setCompanionName] = useState('Laava');
  const [keybind, setKeybind] = useState('Alt + Space');
  const [userName, setUserName] = useState('');
  const [userContext, setUserContext] = useState('');

  const containerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);

  // Smooth GSAP transition on step change
  useGSAP(
    () => {
      gsap.fromTo(
        contentRef.current,
        { autoAlpha: 0, y: 16 },
        { autoAlpha: 1, y: 0, duration: 0.55, ease: 'power3.out' }
      );
    },
    { dependencies: [step], scope: containerRef }
  );

  const handleNext = () => {
    if (step === 1) {
      setStep(2);
    } else if (step === 2) {
      setStep(3);
    } else {
      onComplete({
        companionName: companionName.trim() || 'Laava',
        keybind,
        userName: userName.trim() || 'Friend',
        userContext: userContext.trim(),
      });
    }
  };

  return (
    <div
      ref={containerRef}
      className="w-screen h-screen bg-white text-[#1D1D1D] select-none flex flex-col justify-between p-8 sm:p-14 lg:p-20 font-body overflow-hidden"
    >
      {/* Top Header: Logo ONLY (No text) */}
      <div className="flex items-center justify-between">
        <div className="flex items-center">
          <img
            src="/logo.png"
            alt="Laava Logo"
            className="w-8 h-auto object-contain"
          />
        </div>

        {/* Step Progress Line */}
        <div className="flex items-center gap-2">
          {[1, 2, 3].map((s) => (
            <div
              key={s}
              className={`h-1 rounded-full transition-all duration-300 ${
                s === step ? 'w-8 bg-[#1D1D1D]' : s < step ? 'w-3 bg-[#1D1D1D]/30' : 'w-3 bg-[#1D1D1D]/10'
              }`}
            />
          ))}
        </div>
      </div>

      {/* Main Content (NO rounded card wrappers, clean open typography) */}
      <div ref={contentRef} className="max-w-md w-full mx-auto my-auto flex flex-col">
        {/* STEP 1: Companion Name */}
        {step === 1 && (
          <div className="flex flex-col">
            <span className="text-xs font-mono uppercase tracking-widest text-[#1D1D1D]/40 mb-3 block">
              Step 1 of 3
            </span>
            <h1
              className="text-3xl sm:text-4xl lg:text-5xl font-bold text-[#1D1D1D] tracking-normal mb-3 leading-tight"
              style={{ fontFamily: "'Clash Display', sans-serif" }}
            >
              Name your companion
            </h1>
            <p className="text-[#1D1D1D]/60 text-base mb-8">
              Give your desktop agent a name. By default, it's Laava.
            </p>

            <div className="flex flex-col gap-6">
              <div className="border-b-2 border-[#1D1D1D] py-2">
                <input
                  type="text"
                  value={companionName}
                  onChange={(e) => setCompanionName(e.target.value)}
                  placeholder="Laava"
                  className="w-full bg-transparent text-2xl font-bold text-[#1D1D1D] border-none outline-none placeholder-[#1D1D1D]/20"
                  style={{ fontFamily: "'Clash Display', sans-serif" }}
                  autoFocus
                />
              </div>

              <button
                onClick={handleNext}
                className="tactile-btn self-start !px-8 !py-3 text-sm mt-4 cursor-pointer"
              >
                <span>Continue</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 2: Summon Keybind */}
        {step === 2 && (
          <div className="flex flex-col">
            <span className="text-xs font-mono uppercase tracking-widest text-[#1D1D1D]/40 mb-3 block">
              Step 2 of 3
            </span>
            <h1
              className="text-3xl sm:text-4xl lg:text-5xl font-bold text-[#1D1D1D] tracking-normal mb-3 leading-tight"
              style={{ fontFamily: "'Clash Display', sans-serif" }}
            >
              Set your summon key
            </h1>
            <p className="text-[#1D1D1D]/60 text-base mb-8">
              Press this global shortcut anywhere to talk or point at your active screen.
            </p>

            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3 mb-2">
                {['Alt + Space', 'Ctrl + Space', 'Cmd + Shift + L', 'F13'].map((kb) => (
                  <button
                    key={kb}
                    type="button"
                    onClick={() => setKeybind(kb)}
                    className={`py-3.5 px-4 rounded-full border text-xs font-mono transition-all text-left flex items-center justify-between cursor-pointer ${
                      keybind === kb
                        ? 'bg-[#1D1D1D] border-[#1D1D1D] text-white font-bold shadow-tactile'
                        : 'bg-white border-[#1D1D1D]/15 text-[#1D1D1D] hover:border-[#1D1D1D]/40'
                    }`}
                  >
                    <span>{kb}</span>
                    {keybind === kb && <Check className="w-3.5 h-3.5 text-white" />}
                  </button>
                ))}
              </div>

              <button
                onClick={handleNext}
                className="tactile-btn self-start !px-8 !py-3 text-sm mt-4 cursor-pointer"
              >
                <span>Continue</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: Tell Laava About You (Craft buttons removed!) */}
        {step === 3 && (
          <div className="flex flex-col">
            <span className="text-xs font-mono uppercase tracking-widest text-[#1D1D1D]/40 mb-3 block">
              Step 3 of 3
            </span>
            <h1
              className="text-3xl sm:text-4xl lg:text-5xl font-bold text-[#1D1D1D] tracking-normal mb-3 leading-tight"
              style={{ fontFamily: "'Clash Display', sans-serif" }}
            >
              Tell Laava about you
            </h1>
            <p className="text-[#1D1D1D]/60 text-base mb-8">
              Tell Laava your name and any rules or habits you want it to remember.
            </p>

            <div className="flex flex-col gap-6">
              <div className="border-b border-[#1D1D1D]/20 pb-2">
                <label className="text-[11px] font-mono uppercase tracking-wider text-[#1D1D1D]/40 block mb-1">
                  Your Name
                </label>
                <input
                  type="text"
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                  placeholder="e.g. Alex"
                  className="w-full bg-transparent text-lg font-medium text-[#1D1D1D] border-none outline-none placeholder-[#1D1D1D]/20"
                  autoFocus
                />
              </div>

              <div className="border-b border-[#1D1D1D]/20 pb-2">
                <label className="text-[11px] font-mono uppercase tracking-wider text-[#1D1D1D]/40 block mb-1">
                  Habits & Context
                </label>
                <textarea
                  value={userContext}
                  onChange={(e) => setUserContext(e.target.value)}
                  placeholder="e.g. I overcomplicate state. Call out messy CSS. Keep advice super brief."
                  rows={3}
                  className="w-full bg-transparent text-sm text-[#1D1D1D] border-none outline-none placeholder-[#1D1D1D]/20 resize-none font-sans leading-relaxed"
                />
              </div>

              <button
                onClick={handleNext}
                className="tactile-btn self-start !px-8 !py-3 text-sm mt-2 cursor-pointer"
              >
                <span>Complete Setup</span>
                <Check className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="text-xs font-mono text-[#1D1D1D]/30">
        You can reconfigure these preferences at any time.
      </div>
    </div>
  );
};

export default SetupLaavaScreen;
