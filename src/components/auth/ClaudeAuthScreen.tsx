import React, { useState } from 'react';
import { signInWithGoogle } from '../../lib/supabase';
import { Sparkles, Eye, ShieldCheck, PenTool } from 'lucide-react';

interface ClaudeAuthScreenProps {
  onSuccess: () => void;
}

export const ClaudeAuthScreen: React.FC<ClaudeAuthScreenProps> = ({ onSuccess }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleLogin = async () => {
    setLoading(true);
    setError(null);
    try {
      const { error: authError } = await signInWithGoogle();
      if (authError) {
        setError(authError);
      } else {
        onSuccess();
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-screen h-screen bg-white text-[#1D1D1D] select-none flex overflow-hidden font-body">
      {/* Left Half: Rich, balanced typography utilizing screen space comfortably */}
      <div className="w-full lg:w-[52%] h-full flex flex-col justify-between p-8 sm:p-12 lg:p-16 xl:p-20 z-10 overflow-y-auto">
        {/* Top Header: Brand Logo & Tag */}
        <header className="flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <img
              src="/logo.png"
              alt="Laava Logo"
              className="w-8 h-auto object-contain"
            />
            <span
              className="text-lg font-black tracking-tight uppercase"
              style={{ fontFamily: "'Clash Display', sans-serif" }}
            >
              Laava
            </span>
          </div>

          <div className="hidden sm:inline-flex items-center gap-2 px-3 py-1 rounded-full bg-neutral-100 border border-neutral-200/80 text-[11px] font-mono uppercase tracking-wider text-neutral-600">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            <span>Autonomous Companion</span>
          </div>
        </header>

        {/* Center Content Stack: Broad, well-spaced, and purposeful */}
        <div className="max-w-xl w-full my-auto py-8 flex flex-col items-start">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-neutral-900 text-white text-xs font-medium tracking-wide mb-6 shadow-sm">
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            <span>Living Field Notes & Visual Reasoning</span>
          </div>

          <h1
            className="text-4xl sm:text-5xl lg:text-[3.5rem] font-bold text-[#1D1D1D] tracking-tight leading-[1.06] mb-5"
            style={{ fontFamily: "'Clash Display', sans-serif" }}
          >
            Question what's next.
          </h1>

          <p className="text-neutral-600 text-base sm:text-lg lg:text-xl font-normal leading-relaxed mb-8 max-w-lg">
            Your real-time thinking partner for deep study, technical research, and creative flow.
          </p>

          {/* Three Key Value Pillars to gracefully utilize space */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 w-full mb-8">
            <div className="p-3.5 rounded-2xl bg-neutral-50 border border-neutral-200/70 flex flex-col gap-1.5">
              <div className="w-7 h-7 rounded-lg bg-neutral-200/70 flex items-center justify-center text-neutral-800">
                <PenTool className="w-3.5 h-3.5" />
              </div>
              <span className="text-xs font-bold text-neutral-900">SlipPad Engine</span>
              <span className="text-[11px] text-neutral-500 leading-tight">
                Real-time handwritten notes & diagrams
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-neutral-50 border border-neutral-200/70 flex flex-col gap-1.5">
              <div className="w-7 h-7 rounded-lg bg-neutral-200/70 flex items-center justify-center text-neutral-800">
                <Eye className="w-3.5 h-3.5" />
              </div>
              <span className="text-xs font-bold text-neutral-900">Ambient Perception</span>
              <span className="text-[11px] text-neutral-500 leading-tight">
                Understands your active screen context
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-neutral-50 border border-neutral-200/70 flex flex-col gap-1.5">
              <div className="w-7 h-7 rounded-lg bg-neutral-200/70 flex items-center justify-center text-neutral-800">
                <ShieldCheck className="w-3.5 h-3.5" />
              </div>
              <span className="text-xs font-bold text-neutral-900">Zero Retention</span>
              <span className="text-[11px] text-neutral-500 leading-tight">
                Private, on-device intelligence
              </span>
            </div>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-mono mb-5 w-full">
              {error}
            </div>
          )}

          {/* Large, Confident Google Sign-In Button */}
          <button
            onClick={handleGoogleLogin}
            disabled={loading}
            className="w-full sm:w-auto h-13 px-8 rounded-full bg-black hover:bg-neutral-800 text-white font-semibold text-sm transition-all duration-200 active:scale-[0.98] flex items-center justify-center gap-3.5 cursor-pointer shadow-[0_8px_24px_rgba(0,0,0,0.18)]"
          >
            <svg className="w-4.5 h-4.5" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
              />
            </svg>
            <span className="tracking-tight text-[15px]">
              {loading ? 'Connecting...' : 'Continue with Google'}
            </span>
          </button>
        </div>

        {/* Footer: Privacy & System Note */}
        <footer className="flex items-center justify-between text-xs font-mono text-neutral-400 shrink-0 pt-4 border-t border-neutral-100">
          <span>Private on-device awareness</span>
          <span>Ask Laava · 2026</span>
        </footer>
      </div>

      {/* Right Half: Full Edge-to-Edge High-Res Visual (new-ob.jpg) */}
      <div className="hidden lg:block w-[48%] h-full relative overflow-hidden bg-neutral-100 border-l border-neutral-200/80">
        <img
          src="/new-ob.jpg"
          alt="Laava Creative Field"
          className="w-full h-full object-cover object-center select-none"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-transparent pointer-events-none" />
      </div>
    </div>
  );
};

export default ClaudeAuthScreen;
