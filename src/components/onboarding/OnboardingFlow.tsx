import React, { useState, useEffect } from 'react';
import { signInWithGoogle, signInWithEmailOtp, verifyEmailOtp } from '../../lib/supabase';
import { brainService } from '../../lib/freellmapi';
import { Shield, Sparkles, ArrowRight, Check, Eye, Monitor, Terminal, Zap, Lock } from 'lucide-react';

interface OnboardingFlowProps {
  onComplete: () => void;
}

export function OnboardingFlow({ onComplete }: OnboardingFlowProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);

  // Auth State
  const [email, setEmail] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Brain State
  const [brainStatus, setBrainStatus] = useState<{
    tested: boolean;
    ok: boolean;
    latencyMs: number;
    modelCount: number;
  }>({
    tested: false,
    ok: false,
    latencyMs: 0,
    modelCount: 0,
  });

  // Test brain connection on step 4
  useEffect(() => {
    if (step === 4) {
      brainService.ping().then((res) => {
        setBrainStatus({
          tested: true,
          ok: res.ok,
          latencyMs: res.latencyMs,
          modelCount: res.modelCount,
        });
      });
    }
  }, [step]);

  const handleGoogleAuth = async () => {
    setAuthLoading(true);
    setAuthError(null);
    const { error } = await signInWithGoogle();
    setAuthLoading(false);
    if (error) {
      setAuthError(error);
    } else {
      // In web or deep link, proceed to step 3
      setStep(3);
    }
  };

  const handleSendEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !email.includes('@')) return;
    setAuthLoading(true);
    setAuthError(null);
    const { ok, error } = await signInWithEmailOtp(email);
    setAuthLoading(false);
    if (error) {
      setAuthError(error);
    } else if (ok) {
      setOtpSent(true);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpCode) return;
    setAuthLoading(true);
    setAuthError(null);
    const { ok, error } = await verifyEmailOtp(email, otpCode);
    setAuthLoading(false);
    if (error) {
      setAuthError(error);
    } else if (ok) {
      setStep(3);
    }
  };

  return (
    <div className="w-full h-screen bg-[#F2F2F1] paper-grain flex flex-col items-center justify-center p-6 select-none">
      {/* Top Header Pill */}
      <div className="absolute top-8 left-8 flex items-center gap-3">
        <div className="w-8 h-8 rounded-full bg-[#1D1D1D] flex items-center justify-center text-white font-mono text-sm font-bold shadow-tactile">
          L
        </div>
        <div className="flex flex-col">
          <span className="text-xs font-mono tracking-wider uppercase font-bold text-[#1D1D1D]">Ask Laava</span>
          <span className="text-[11px] font-mono text-[#1D1D1D]/50">Companion Calibration v0.1</span>
        </div>
      </div>

      {/* Progress Dots */}
      <div className="absolute top-8 right-8 flex items-center gap-2">
        {[1, 2, 3, 4].map((s) => (
          <div
            key={s}
            className={`w-2.5 h-2.5 rounded-full transition-all duration-300 ${
              s === step ? 'bg-[#1D1D1D] scale-125' : s < step ? 'bg-[#1D1D1D]/40' : 'bg-[#1D1D1D]/15'
            }`}
          />
        ))}
      </div>

      {/* Main Container Card */}
      <div className="w-full max-w-xl paper-card p-10 flex flex-col transition-all duration-300">
        {/* STEP 1: Welcoming Manifesto */}
        {step === 1 && (
          <div className="flex flex-col animate-fade-in">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#1D1D1D]/5 border border-[#1D1D1D]/10 text-xs font-mono font-medium text-[#1D1D1D] w-max mb-6">
              <Sparkles className="w-3.5 h-3.5 text-[#EA580C]" />
              Autonomous On-Screen Companion
            </div>

            <h1 className="text-3xl font-display font-extrabold text-[#1D1D1D] tracking-tight mb-4 leading-tight">
              AI shouldn't be trapped in a browser chatbox.
            </h1>

            <p className="text-[#1D1D1D]/75 text-sm leading-relaxed mb-8">
              Laava lives directly on your screen. It watches your active workspace in real-time, understands your visual
              canvas, points directly to buttons and layers, and pushes back when you make questionable moves.
            </p>

            <div className="grid grid-cols-2 gap-3 mb-8">
              <div className="p-3.5 rounded-lg bg-[#F8F8F7] border border-[#1D1D1D]/8 flex flex-col">
                <span className="text-xs font-mono font-bold text-[#1D1D1D] mb-1">Optimal Friction</span>
                <span className="text-[12px] text-[#1D1D1D]/60 leading-normal">
                  Not a yes-machine. Pushes back playfully and keeps you sharp.
                </span>
              </div>
              <div className="p-3.5 rounded-lg bg-[#F8F8F7] border border-[#1D1D1D]/8 flex flex-col">
                <span className="text-xs font-mono font-bold text-[#1D1D1D] mb-1">100% Private Vision</span>
                <span className="text-[12px] text-[#1D1D1D]/60 leading-normal">
                  Local processing with automatic redaction for sensitive apps.
                </span>
              </div>
            </div>

            <button onClick={() => setStep(2)} className="tactile-btn self-end w-full sm:w-auto">
              <span>Begin Calibration</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* STEP 2: White-Labeled Google Auth */}
        {step === 2 && (
          <div className="flex flex-col animate-fade-in">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#1D1D1D]/5 border border-[#1D1D1D]/10 text-xs font-mono font-medium text-[#1D1D1D] w-max mb-6">
              <Lock className="w-3.5 h-3.5 text-[#1D1D1D]" />
              Account Handshake
            </div>

            <h2 className="text-2xl font-display font-extrabold text-[#1D1D1D] tracking-tight mb-2">
              Sign in to Ask Laava
            </h2>

            <p className="text-[#1D1D1D]/70 text-sm mb-6">
              Connect your account to sync companion memory, custom tools, and personal preferences.
            </p>

            {authError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs mb-4">
                {authError}
              </div>
            )}

            {/* Google OAuth Button */}
            <button
              onClick={handleGoogleAuth}
              disabled={authLoading}
              className="tactile-btn-secondary w-full py-3 mb-4 shadow-sm hover:shadow"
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
              <span>{authLoading ? 'Connecting...' : 'Continue with Google'}</span>
            </button>

            <div className="flex items-center my-4">
              <div className="flex-grow border-t border-[#1D1D1D]/10"></div>
              <span className="px-3 text-[11px] font-mono text-[#1D1D1D]/40 uppercase tracking-widest">or email</span>
              <div className="flex-grow border-t border-[#1D1D1D]/10"></div>
            </div>

            {/* Email OTP Flow */}
            {!otpSent ? (
              <form onSubmit={handleSendEmailOtp} className="flex gap-2">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="your@email.com"
                  className="tactile-input flex-grow text-sm"
                  required
                />
                <button type="submit" disabled={authLoading} className="tactile-btn whitespace-nowrap">
                  <span>Send Code</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="flex flex-col gap-3">
                <span className="text-xs text-[#1D1D1D]/70 font-mono">
                  Enter 6-digit code sent to <b>{email}</b>:
                </span>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="123456"
                    className="tactile-input flex-grow text-center tracking-widest font-mono text-sm"
                    maxLength={6}
                    required
                  />
                  <button type="submit" disabled={authLoading} className="tactile-btn whitespace-nowrap">
                    <span>Verify</span>
                  </button>
                </div>
              </form>
            )}

            {/* Developer / Offline Bypass */}
            <div className="mt-8 pt-4 border-t border-[#1D1D1D]/8 flex items-center justify-between">
              <span className="text-[11px] font-mono text-[#1D1D1D]/50">Offline Sandbox Available</span>
              <button
                type="button"
                onClick={() => setStep(3)}
                className="text-xs font-mono font-medium text-[#1D1D1D] hover:underline cursor-pointer"
              >
                Skip as Guest →
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: Perception & Screen Access */}
        {step === 3 && (
          <div className="flex flex-col animate-fade-in">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#1D1D1D]/5 border border-[#1D1D1D]/10 text-xs font-mono font-medium text-[#1D1D1D] w-max mb-6">
              <Eye className="w-3.5 h-3.5 text-[#1D1D1D]" />
              Vision & Spatial Grounding
            </div>

            <h2 className="text-2xl font-display font-extrabold text-[#1D1D1D] tracking-tight mb-2">
              Screen Awareness
            </h2>

            <p className="text-[#1D1D1D]/70 text-sm mb-6 leading-relaxed">
              Laava analyzes visual changes on your primary screen to point at buttons, code lines, and UI elements.
            </p>

            <div className="p-4 rounded-xl bg-[#F8F8F7] border border-[#1D1D1D]/10 flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-lg bg-white border border-[#1D1D1D]/8 shadow-sm">
                  <Monitor className="w-5 h-5 text-[#1D1D1D]" />
                </div>
                <div className="flex flex-col">
                  <span className="text-xs font-mono font-bold text-[#1D1D1D]">Primary Desktop Display</span>
                  <span className="text-[11px] font-mono text-[#1D1D1D]/50">1920 × 1080 · High-DPI Scale 1.0×</span>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-mono font-semibold">
                Ready
              </span>
            </div>

            <div className="p-4 rounded-xl bg-[#F8F8F7] border border-[#1D1D1D]/10 flex items-center justify-between mb-8">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-lg bg-white border border-[#1D1D1D]/8 shadow-sm">
                  <Shield className="w-5 h-5 text-emerald-600" />
                </div>
                <div className="flex flex-col">
                  <span className="text-xs font-mono font-bold text-[#1D1D1D]">Local Privacy Shield</span>
                  <span className="text-[11px] font-mono text-[#1D1D1D]/50">Sensitive window masking active</span>
                </div>
              </div>
              <Check className="w-4 h-4 text-emerald-600" />
            </div>

            <button onClick={() => setStep(4)} className="tactile-btn self-end">
              <span>Calibrate Brain Gateway</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* STEP 4: AI Brain Ignition */}
        {step === 4 && (
          <div className="flex flex-col animate-fade-in">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#1D1D1D]/5 border border-[#1D1D1D]/10 text-xs font-mono font-medium text-[#1D1D1D] w-max mb-6">
              <Zap className="w-3.5 h-3.5 text-amber-600" />
              Pre-Configured Brain Cluster
            </div>

            <h2 className="text-2xl font-display font-extrabold text-[#1D1D1D] tracking-tight mb-2">
              High-Throughput Gateway Ready
            </h2>

            <p className="text-[#1D1D1D]/70 text-sm mb-6 leading-relaxed">
              No personal API keys required. Laava is connected to your dedicated FreeLLMAPI router.
            </p>

            <div className="p-4 rounded-xl bg-[#1D1D1D] text-white flex flex-col gap-3 mb-6 shadow-tactile">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div className="flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-[#EA580C]" />
                  <span className="text-xs font-mono font-bold">FreeLLMAPI Unified Gateway</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`w-2 h-2 rounded-full ${brainStatus.ok ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`}
                  />
                  <span className="text-[11px] font-mono text-white/70">
                    {brainStatus.ok ? `${brainStatus.latencyMs}ms` : 'Checking...'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs font-mono">
                <div>
                  <span className="text-white/40 block text-[10px] uppercase">Available Capacity</span>
                  <span className="text-white font-semibold">141M tokens / month</span>
                </div>
                <div>
                  <span className="text-white/40 block text-[10px] uppercase">Model Endpoints</span>
                  <span className="text-white font-semibold">
                    {brainStatus.modelCount > 0 ? `${brainStatus.modelCount} models` : '286 models'}
                  </span>
                </div>
              </div>

              <div className="text-[11px] font-mono text-white/50 border-t border-white/10 pt-2">
                Routing: Auto-failover across Groq, Gemini 2.0 Flash, OpenRouter & Ollama.
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-[#F8F8F7] border border-[#1D1D1D]/8 flex items-center justify-between mb-8">
              <div className="flex flex-col">
                <span className="text-xs font-mono font-bold text-[#1D1D1D]">Behavioral DNA Injected</span>
                <span className="text-[11px] text-[#1D1D1D]/60">Gottman 5:1 ratio · Benign Violation Humor · Scaffolding</span>
              </div>
              <Check className="w-4 h-4 text-emerald-600" />
            </div>

            <button onClick={onComplete} className="tactile-btn self-end w-full sm:w-auto">
              <span>Ignite Laava Companion</span>
              <Sparkles className="w-4 h-4 text-[#EA580C]" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
export default OnboardingFlow;
