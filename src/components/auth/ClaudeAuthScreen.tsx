import React, { useState } from 'react';
import { signInWithGoogle } from '../../lib/supabase';
import { AsciiPortraitCanvas } from './AsciiPortraitCanvas';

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
      {/* Left Half: Pure White, Logo Only, Standalone Google Button */}
      <div className="w-full lg:w-1/2 h-full flex flex-col justify-between p-8 sm:p-14 lg:p-20 z-10">
        {/* Top Left: Logo ONLY (No text) */}
        <div className="flex items-center">
          <img
            src="/logo.png"
            alt="Laava Logo"
            className="w-8 h-auto object-contain"
          />
        </div>

        {/* Center Content Stack */}
        <div className="max-w-xl w-full my-auto flex flex-col items-start">
          <h1
            className="text-3xl sm:text-4xl lg:text-[2.75rem] xl:text-[3.15rem] font-bold text-[#1D1D1D] tracking-normal leading-[1.15] mb-3"
            style={{ fontFamily: "'Clash Display', sans-serif" }}
          >
            Question what's next
          </h1>

          <p className="text-[#1D1D1D]/60 text-base sm:text-lg mb-8 font-normal">
            Your thinking partner for creative workflows
          </p>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-mono mb-4 w-full">
              {error}
            </div>
          )}

          {/* Standalone "Continue with Google" Button (NOT in a card) */}
          <button
            onClick={handleGoogleLogin}
            disabled={loading}
            className="w-full sm:w-auto h-12 px-8 rounded-full bg-[#1D1D1D] hover:bg-black text-white font-medium text-sm transition-transform active:scale-[0.98] flex items-center justify-center gap-3 cursor-pointer shadow-tactile"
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
            <span>{loading ? 'Connecting...' : 'Continue with Google'}</span>
          </button>
        </div>

        {/* Footer Note */}
        <div className="flex items-center gap-2 text-xs font-mono text-[#1D1D1D]/30">
          <span>Private on-device awareness</span>
          <span>·</span>
          <span>Ask Laava 2026</span>
        </div>
      </div>

      {/* Right Half: Full Edge-to-Edge Canvas (NO curved card) */}
      <div className="hidden lg:block w-1/2 h-full border-l border-[#1D1D1D]/8">
        <AsciiPortraitCanvas sourceImage="/auth0pic.jpg" cellSize={7} />
      </div>
    </div>
  );
};

export default ClaudeAuthScreen;
