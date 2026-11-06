import React, { useState } from 'react';
import { signInWithGoogle } from '../../lib/supabase';
import { AsciiPortraitCanvas } from './AsciiPortraitCanvas';
import { ArrowRight } from 'lucide-react';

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
        // Proceed to Setup
        onSuccess();
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-screen h-screen bg-[#141413] text-[#FAF8F5] select-none flex overflow-hidden font-body">
      {/* Left Column: Brand & Google Auth */}
      <div className="w-full lg:w-1/2 h-full flex flex-col justify-between p-8 sm:p-12 lg:p-16 z-10">
        {/* Brand Header */}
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

        {/* Center Content Stack */}
        <div className="max-w-md w-full my-auto flex flex-col items-start">
          <h1 className="text-4xl sm:text-5xl lg:text-[3.25rem] font-display font-normal text-white tracking-tight leading-[1.08] mb-4">
            Question what's next
          </h1>
          <p className="text-white/60 text-base sm:text-lg mb-10 font-normal">
            Your thinking partner for creative workflows
          </p>

          {/* Auth Card (Google Only) */}
          <div className="w-full bg-[#1C1C1A] border border-white/[0.08] rounded-2xl p-6 sm:p-8 shadow-2xl flex flex-col gap-4">
            {error && (
              <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-300 text-xs font-mono">
                {error}
              </div>
            )}

            {/* Continue with Google Button */}
            <button
              onClick={handleGoogleLogin}
              disabled={loading}
              className="w-full h-12 rounded-xl bg-[#2C2C2A] hover:bg-[#343431] active:scale-[0.99] border border-white/10 text-white font-medium text-sm transition-all flex items-center justify-center gap-3 cursor-pointer shadow-sm group"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24">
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
              <span>{loading ? 'Opening Google Auth...' : 'Continue with Google'}</span>
            </button>

            {/* Instant Sandbox Bypass for Development / Offline testing */}
            <div className="pt-2 flex items-center justify-between">
              <span className="text-[11px] font-mono text-white/30">Local development bypass</span>
              <button
                type="button"
                onClick={onSuccess}
                className="text-xs font-mono text-white/50 hover:text-white transition-colors flex items-center gap-1 cursor-pointer"
              >
                <span>Continue as Guest</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>

        {/* Footer Note */}
        <div className="flex items-center gap-2 text-xs font-mono text-white/30">
          <span>Private on-device awareness</span>
          <span>·</span>
          <span>Ask Laava 2026</span>
        </div>
      </div>

      {/* Right Column: 21st.dev Dither ASCII Portrait Canvas */}
      <div className="hidden lg:flex w-1/2 h-full p-8 pl-0 items-center justify-center">
        <div className="w-full h-full max-h-[88vh] rounded-3xl overflow-hidden border border-white/[0.08] shadow-2xl relative">
          <AsciiPortraitCanvas sourceImage="/auth0pic.jpg" />
        </div>
      </div>
    </div>
  );
};

export default ClaudeAuthScreen;
