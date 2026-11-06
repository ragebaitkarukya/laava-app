import React, { useState } from 'react';
import type { ReactNode } from 'react';
import { signInWithGoogle } from '../../lib/supabase';

interface LaavaAuthScreenProps {
  onSuccess: () => void;
}

const termsText = (
  <>
    By creating an account, you agree to our{' '}
    <a href="#" className="font-medium text-black/60 underline underline-offset-2 hover:text-black">
      Terms of Service
    </a>{' '}
    and{' '}
    <a href="#" className="font-medium text-black/60 underline underline-offset-2 hover:text-black">
      Privacy Policy
    </a>
  </>
);

export const LaavaAuthScreen: React.FC<LaavaAuthScreenProps> = ({ onSuccess }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form state
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [noPromoEmails, setNoPromoEmails] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(true);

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setError('Please enter your email address');
      return;
    }
    // Simulate / proceed
    onSuccess();
  };

  return (
    <section className="min-h-screen bg-white p-3 text-black antialiased [font-synthesis:none] select-none flex flex-col justify-center">
      <div className="grid min-h-[calc(100vh-1.5rem)] gap-4 lg:gap-6 lg:grid-cols-[1fr_1fr] max-w-[1700px] w-full mx-auto">
        {/* Left Half: Pure Clean Light Mode Form */}
        <div className="flex items-center rounded-2xl border border-black/10 bg-white px-6 py-10 sm:px-10 lg:px-12 xl:px-16 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
          <div className="mx-auto w-full max-w-[500px]">
            {/* Top Left: Logo */}
            <div className="flex items-center gap-3 mb-8">
              <img
                src="/logo.png"
                alt="Laava Logo"
                className="w-8 h-auto object-contain"
              />
              <span
                className="text-xl font-black tracking-tight uppercase"
                style={{ fontFamily: "'Clash Display', sans-serif" }}
              >
                Laava
              </span>
            </div>

            {/* Header Titles */}
            <div>
              <h1
                className="text-3xl font-bold tracking-tight sm:text-4xl lg:text-[40px] lg:leading-[1.08]"
                style={{ fontFamily: "'Clash Display', sans-serif" }}
              >
                Create an account
              </h1>
              <p className="mt-2 text-base text-black/60 sm:text-lg">
                Brainstorm in chat, build in cowork
              </p>
            </div>

            {error && (
              <div className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-mono w-full">
                {error}
              </div>
            )}

            {/* Only Google Button per requirement */}
            <div className="mt-8">
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={loading}
                className="w-full flex h-12 items-center justify-center gap-3 rounded-xl border border-black/20 bg-white px-5 text-sm font-semibold text-black transition-all hover:bg-neutral-50 active:scale-[0.99] cursor-pointer shadow-sm"
              >
                <GoogleIcon />
                <span>{loading ? 'Connecting...' : 'Sign up with Google'}</span>
              </button>
            </div>

            <div className="my-7 flex items-center gap-4 text-center text-xs font-medium uppercase tracking-wider text-black/40">
              <div className="h-px flex-1 bg-black/10" />
              <span>or</span>
              <div className="h-px flex-1 bg-black/10" />
            </div>

            {/* Form Fields: First Name, Last Name, Email, Password */}
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid gap-3.5 sm:grid-cols-2">
                <FieldBox
                  label="First Name"
                  placeholder="Harshit"
                  value={firstName}
                  onChange={setFirstName}
                />
                <FieldBox
                  label="Last Name"
                  placeholder="Sharma"
                  value={lastName}
                  onChange={setLastName}
                />
              </div>

              <FieldBox
                label="Email"
                type="email"
                placeholder="harshitlog@gmail.com"
                value={email}
                onChange={setEmail}
              />

              <FieldBox
                label="Password"
                type="password"
                placeholder="••••••••••••"
                value={password}
                onChange={setPassword}
              />

              <div className="space-y-2.5 pt-2 text-xs leading-relaxed text-black/50">
                <CheckboxLine checked={noPromoEmails} onChange={setNoPromoEmails}>
                  I don't want to receive emails about product updates
                </CheckboxLine>
                <CheckboxLine checked={agreeTerms} onChange={setAgreeTerms}>
                  {termsText}
                </CheckboxLine>
              </div>

              <button
                type="submit"
                className="mt-6 flex h-12 w-full items-center justify-center rounded-xl bg-black text-base font-semibold text-white transition-all hover:bg-neutral-800 active:scale-[0.99] cursor-pointer shadow-sm"
              >
                Submit
              </button>
            </form>
          </div>
        </div>

        {/* Right Half: Visual side with new-ob.jpg, Think Fast / Build Faster overlay */}
        <div className="relative hidden lg:flex min-h-[700px] overflow-hidden rounded-2xl border border-black/10 bg-neutral-900 p-10 xl:p-14 text-white">
          {/* Image Background (new-ob.jpg) */}
          <img
            src="/new-ob.jpg"
            alt="Laava Artwork"
            className="absolute inset-0 w-full h-full object-cover object-center select-none"
          />
          {/* Ambient overlay */}
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-black/35 pointer-events-none" />

          {/* Typography overlay matching prompt */}
          <div className="relative z-10 flex h-full w-full flex-col justify-between">
            <h2
              className="max-w-[580px] pt-4 text-5xl font-bold tracking-tight text-white sm:text-6xl lg:text-[56px] xl:text-[64px] lg:leading-[1.02]"
              style={{ fontFamily: "'Clash Display', sans-serif" }}
            >
              Think fast,
              <br />
              Build faster.
            </h2>

            <div className="flex items-center justify-between pt-6 border-t border-white/20">
              <div className="inline-flex items-center gap-3 rounded-xl border border-white/30 bg-black/30 backdrop-blur-md px-5 py-3 text-sm font-medium text-white/90">
                <WindowsIcon className="w-4 h-4 text-white" />
                <span>Download the windows app</span>
              </div>

              <span className="text-xs font-mono text-white/70">Ask Laava · 2026</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

function FieldBox({
  label,
  value,
  placeholder,
  type = 'text',
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  type?: string;
  onChange: (val: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-xs font-medium text-black/70">{label}</label>
      <div className="flex h-12 items-center rounded-xl border border-black/15 bg-white px-4 text-sm transition-colors focus-within:border-black/50">
        <input
          type={type}
          value={value}
          placeholder={placeholder}
          aria-label={label}
          onChange={(e) => onChange(e.target.value)}
          className="min-w-0 flex-1 bg-transparent text-black outline-none placeholder:text-black/30 text-sm"
        />
      </div>
    </div>
  );
}

function CheckboxLine({
  children,
  checked,
  onChange,
}: {
  children: ReactNode;
  checked: boolean;
  onChange: (val: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-2.5 cursor-pointer">
      <span className="relative mt-0.5 size-4 shrink-0">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="peer size-full appearance-none rounded-[4px] border border-black/25 bg-white checked:border-black checked:bg-black transition-colors"
        />
        <svg
          viewBox="0 0 12 12"
          className="pointer-events-none absolute inset-0 hidden size-full p-0.5 text-white peer-checked:block"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M3 6.2 5 8.1 9 3.9"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <span>{children}</span>
    </label>
  );
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09Z"
        fill="#4285F4"
      />
      <path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23Z"
        fill="#34A853"
      />
      <path
        d="M5.84 14.1c-.22-.66-.35-1.36-.35-2.1s.13-1.44.35-2.1V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l3.66-2.84Z"
        fill="#FBBC05"
      />
      <path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84C6.71 7.3 9.14 5.38 12 5.38Z"
        fill="#EB4335"
      />
    </svg>
  );
}

function WindowsIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M3 4.7 10.7 3.6v7.7H3V4.7Zm8.8-1.25L21 2.1v9.2h-9.2V3.45ZM3 12.7h7.7v7.7L3 19.3v-6.6Zm8.8 0H21v9.2l-9.2-1.3v-7.9Z" />
    </svg>
  );
}

export default LaavaAuthScreen;
