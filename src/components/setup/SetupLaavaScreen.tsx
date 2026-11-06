import React, { useState, useEffect, useRef } from 'react';
import gsap from 'gsap';
import { Sparkles, ArrowRight, Command, User, Check, Palette } from 'lucide-react';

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
  const [userRole, setUserRole] = useState('Frontend & Design');
  const [userContext, setUserContext] = useState('');

  const containerRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLDivElement>(null);

  // Animate elements when step changes
  useEffect(() => {
    if (!containerRef.current) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        titleRef.current,
        { opacity: 0, y: 16 },
        { opacity: 1, y: 0, duration: 0.6, ease: 'power3.out' }
      );
      gsap.fromTo(
        formRef.current,
        { opacity: 0, y: 24 },
        { opacity: 1, y: 0, duration: 0.7, delay: 0.1, ease: 'power3.out' }
      );
    }, containerRef);

    return () => ctx.revert();
  }, [step]);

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
        userContext: `${userRole}. ${userContext.trim()}`,
      });
    }
  };

  return (
    <div
      ref={containerRef}
      className="w-screen h-screen bg-[#141413] text-[#FAF8F5] select-none flex flex-col justify-between p-8 sm:p-12 lg:p-16 font-body overflow-hidden"
    >
      {/* Top Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <img
            src="/logo.png"
            alt="Laava"
            className="w-7 h-auto object-contain invert brightness-200"
          />
          <span className="font-display font-bold text-lg tracking-tight text-white">
            Ask Laava
          </span>
        </div>

        {/* Step Indicator */}
        <div className="flex items-center gap-2">
          {[1, 2, 3].map((s) => (
            <div
              key={s}
              className={`h-1.5 rounded-full transition-all duration-500 ${
                s === step ? 'w-8 bg-white' : s < step ? 'w-3 bg-white/40' : 'w-3 bg-white/10'
              }`}
            />
          ))}
        </div>
      </div>

      {/* Main Setup Content */}
      <div className="max-w-xl w-full mx-auto my-auto flex flex-col">
        {/* STEP 1: Companion Identity & Name */}
        {step === 1 && (
          <div className="flex flex-col">
            <span className="text-xs font-mono uppercase tracking-widest text-white/40 mb-3 block">
              Step 1 of 3 · Identity
            </span>
            <h1
              ref={titleRef}
              className="text-4xl sm:text-5xl font-display font-normal text-white tracking-tight mb-4 leading-tight"
            >
              Name your companion
            </h1>
            <p className="text-white/60 text-base mb-8">
              Give your desktop agent a name. By default, it's Laava — a screen-aware partner with personality.
            </p>

            <div ref={formRef} className="flex flex-col gap-6">
              <div className="bg-[#1C1C1A] border border-white/10 rounded-2xl p-5 flex items-center gap-4 focus-within:border-white/30 transition-all">
                <div className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-white">
                  <Sparkles className="w-5 h-5 text-amber-400" />
                </div>
                <div className="flex-1">
                  <label className="text-[11px] font-mono uppercase tracking-wider text-white/40 block mb-1">
                    Companion Name
                  </label>
                  <input
                    type="text"
                    value={companionName}
                    onChange={(e) => setCompanionName(e.target.value)}
                    placeholder="Laava"
                    className="w-full bg-transparent text-xl font-display text-white border-none outline-none placeholder-white/20"
                    autoFocus
                  />
                </div>
              </div>

              <button
                onClick={handleNext}
                className="w-full h-12 rounded-xl bg-white hover:bg-white/90 text-[#141413] font-semibold text-sm transition-all flex items-center justify-center gap-2 cursor-pointer shadow-lg active:scale-[0.99]"
              >
                <span>Continue</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 2: Shortcut & Summon Keybind */}
        {step === 2 && (
          <div className="flex flex-col">
            <span className="text-xs font-mono uppercase tracking-widest text-white/40 mb-3 block">
              Step 2 of 3 · Summon Shortcut
            </span>
            <h1
              ref={titleRef}
              className="text-4xl sm:text-5xl font-display font-normal text-white tracking-tight mb-4 leading-tight"
            >
              Set your summon key
            </h1>
            <p className="text-white/60 text-base mb-8">
              Press this global shortcut anywhere on your operating system to talk or point at your active canvas.
            </p>

            <div ref={formRef} className="flex flex-col gap-6">
              <div className="bg-[#1C1C1A] border border-white/10 rounded-2xl p-6 flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-white">
                    <Command className="w-5 h-5 text-white/70" />
                  </div>
                  <div>
                    <span className="text-sm font-medium text-white block">Global Summon</span>
                    <span className="text-xs text-white/40 font-mono">Triggers screen analysis & prompt bar</span>
                  </div>
                </div>

                <div className="px-4 py-2 rounded-lg bg-[#2C2C2A] border border-white/15 font-mono text-sm text-white font-semibold">
                  {keybind}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {['Alt + Space', 'Ctrl + Space', 'Cmd + Shift + L', 'F13'].map((kb) => (
                  <button
                    key={kb}
                    type="button"
                    onClick={() => setKeybind(kb)}
                    className={`py-3 px-4 rounded-xl border text-xs font-mono transition-all text-left flex items-center justify-between cursor-pointer ${
                      keybind === kb
                        ? 'bg-white/10 border-white text-white font-bold'
                        : 'bg-[#1C1C1A] border-white/10 text-white/60 hover:border-white/20'
                    }`}
                  >
                    <span>{kb}</span>
                    {keybind === kb && <Check className="w-3.5 h-3.5 text-white" />}
                  </button>
                ))}
              </div>

              <button
                onClick={handleNext}
                className="w-full h-12 rounded-xl bg-white hover:bg-white/90 text-[#141413] font-semibold text-sm transition-all flex items-center justify-center gap-2 cursor-pointer shadow-lg active:scale-[0.99]"
              >
                <span>Continue</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: About User & Personal Context */}
        {step === 3 && (
          <div className="flex flex-col">
            <span className="text-xs font-mono uppercase tracking-widest text-white/40 mb-3 block">
              Step 3 of 3 · Personal Context
            </span>
            <h1
              ref={titleRef}
              className="text-4xl sm:text-5xl font-display font-normal text-white tracking-tight mb-4 leading-tight"
            >
              Tell Laava about you
            </h1>
            <p className="text-white/60 text-base mb-8">
              Laava adapts its vocabulary, humor, and critique to your specific workflow and craft.
            </p>

            <div ref={formRef} className="flex flex-col gap-4">
              {/* Name */}
              <div className="bg-[#1C1C1A] border border-white/10 rounded-2xl p-4 flex items-center gap-3">
                <User className="w-5 h-5 text-white/40" />
                <div className="flex-1">
                  <label className="text-[10px] font-mono uppercase tracking-wider text-white/40 block">
                    Your Name / Nickname
                  </label>
                  <input
                    type="text"
                    value={userName}
                    onChange={(e) => setUserName(e.target.value)}
                    placeholder="e.g. Alex"
                    className="w-full bg-transparent text-sm font-medium text-white border-none outline-none placeholder-white/20"
                  />
                </div>
              </div>

              {/* Craft / Stack */}
              <div className="bg-[#1C1C1A] border border-white/10 rounded-2xl p-4 flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <Palette className="w-4 h-4 text-white/40" />
                  <label className="text-[10px] font-mono uppercase tracking-wider text-white/40">
                    Primary Creative Craft
                  </label>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    'Frontend & Design',
                    '3D & Blender',
                    'Systems & Rust',
                    'Game Dev',
                    'Music & Audio',
                    'Product & Writing',
                  ].map((role) => (
                    <button
                      key={role}
                      type="button"
                      onClick={() => setUserRole(role)}
                      className={`p-2 rounded-lg text-xs font-mono transition-all text-center cursor-pointer ${
                        userRole === role
                          ? 'bg-white text-[#141413] font-bold'
                          : 'bg-white/5 text-white/60 hover:bg-white/10'
                      }`}
                    >
                      {role}
                    </button>
                  ))}
                </div>
              </div>

              {/* Custom Habits / Context */}
              <div className="bg-[#1C1C1A] border border-white/10 rounded-2xl p-4">
                <label className="text-[10px] font-mono uppercase tracking-wider text-white/40 block mb-1">
                  Any habits or rules Laava should remember?
                </label>
                <textarea
                  value={userContext}
                  onChange={(e) => setUserContext(e.target.value)}
                  placeholder="e.g. I overcomplicate React state. Call out messy CSS. Keep advice super brief."
                  rows={3}
                  className="w-full bg-transparent text-xs text-white border-none outline-none placeholder-white/20 resize-none font-sans leading-relaxed"
                />
              </div>

              <button
                onClick={handleNext}
                className="w-full h-12 rounded-xl bg-white hover:bg-white/90 text-[#141413] font-semibold text-sm transition-all flex items-center justify-center gap-2 cursor-pointer shadow-lg active:scale-[0.99] mt-2"
              >
                <span>Complete Setup</span>
                <Check className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="text-center text-xs font-mono text-white/30">
        You can reconfigure these preferences at any time.
      </div>
    </div>
  );
};

export default SetupLaavaScreen;
