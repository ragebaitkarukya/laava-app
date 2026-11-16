/**
 * Signing in: a card in the middle of the screen to sign in with Google. Someone who has signed in before is
 * welcomed back and taken straight to AskLaava. On an account's first sign-in ever: a hello by name, then the
 * card itself rises to where AskLaava lives. Asked to meet AskLaava, the same surface draws
 * in to the island's small bar, the island takes its place (one black shape
 * from the first card to the app), and the introduction tour begins there, on
 * the real island (components/tour).
 *
 * Every surface here is a `.laava-surface`, so on the desktop the mouse
 * reaches it and passes through to the user's own apps everywhere else.
 */

import React, { useEffect, useState } from 'react';
import { SafeMarkdown } from '../chat/SafeMarkdown';
import { firstName, isFirstSignIn, signedInName, signInWithGoogle } from '../../lib/supabase';
import { settingsStore } from '../../lib/settings';
import { playSound, tapOnPress } from '../../lib/sounds';
import privacy from '../../../docs/privacy-policy.md?raw';
import terms from '../../../docs/terms-of-service.md?raw';
type Step = 'welcome' | 'hello' | 'home' | 'leaving';

export interface OnboardingProps {
  /** Onboarding is over; the island is next, with the introduction tour when the user asked to meet AskLaava. */
  onDone: (withTour: boolean) => void;
  /** Signs in and gives the user's name. The real one by default; tests pass their own. */
  signIn?: () => Promise<string>;
}

/** How long "Welcome back" stays before someone who has met AskLaava before is taken straight to it. */
const WELCOME_BACK_MS = 1400;

const button = 'laava-raised laava-press rounded-full bg-white px-5 py-2.5 text-[14px] font-semibold text-[#111] disabled:opacity-60';
const quiet = 'text-[12px] text-[var(--laava-muted)] underline decoration-[var(--laava-border-strong)] underline-offset-2 transition-colors duration-150 hover:text-white';
/** How long the surface takes to become the island's small bar before the island itself takes over (the CSS transition's length). */
const LEAVE_MS = 620;

/** AskLaava's mark (public/logo.svg), in white, on a soft glow of its colours. Still: it only breathes a little while the introduction is spoken. */
const Mark = ({ speaking = false, small = false }: { speaking?: boolean; small?: boolean }) => (
  <span className="laava-onboard-glow" data-small={small}>
    <span className="laava-onboard-mark" data-speaking={speaking} role="img" aria-label="AskLaava" />
  </span>
);

export const Onboarding: React.FC<OnboardingProps> = ({ onDone, signIn = signInWithGoogle }) => {
  const [step, setStep] = useState<Step>('welcome');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [reading, setReading] = useState<'terms' | 'privacy' | null>(null);
  /** Someone signing in again: no introduction, they have heard it. */
  const [back, setBack] = useState(false);
  useEffect(() => tapOnPress(), []);

  /** Each step lands with a low thump; the last one, the island coming to rest, with a brighter one. */
  const go = (next: Step) => {
    playSound(next === 'leaving' ? 'settle' : 'thump');
    setStep(next);
  };

  const greet = async (full: string) => {
    const first = firstName(full);
    setName(first);
    if (first) settingsStore.set({ userName: first });
    setBack(!(await isFirstSignIn().catch(() => false)));
    go('hello');
  };

  // Back from Google in a browser, or already signed in on this computer: straight to the hello.
  useEffect(() => {
    let alive = true;
    void signedInName().then((full) => alive && full !== null && void greet(full));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the card first shows
  }, []);

  // The surface becomes the island's small bar, and only then is the island itself put in its place.
  useEffect(() => {
    if (step !== 'leaving') return;
    const timer = window.setTimeout(() => onDone(!back), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [step, onDone, back]);
  useEffect(() => {
    if (step !== 'hello' || !back) return;
    const timer = window.setTimeout(() => go('leaving'), WELCOME_BACK_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the welcome back shows
  }, [step, back]);

  const start = async () => {
    setBusy(true);
    setTrouble(null);
    try {
      await greet(await signIn());
    } catch (err) {
      setTrouble(err instanceof Error ? err.message : "Couldn't sign in. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    // One surface from the first card to the island: it changes shape and place, and what is in it changes with it.
    <div className="laava-surface laava-onboard" data-step={step} data-reading={reading !== null} role="dialog" aria-label="Welcome to AskLaava">
      <div className="laava-onboard-body" key={reading ?? step}>
        {reading ? (
          <>
            <div className="min-h-0 flex-1 select-text overflow-y-auto pr-2 text-left text-[13px] leading-[1.55] text-[#d6d6da]">
              <SafeMarkdown text={reading === 'terms' ? terms : privacy} />
            </div>
            <button type="button" className={`${button} mt-4 self-center`} onClick={() => setReading(null)}>
              Back
            </button>
          </>
        ) : step === 'welcome' ? (
          <>
            <h1 className="text-[22px] font-bold tracking-[-0.02em]">Welcome to AskLaava.</h1>
            <p className="mt-1.5 text-[14px] text-[var(--laava-muted)]">A small AI companion that lives at the top of your screen.</p>
            <div className="grid flex-1 place-items-center">
              <Mark />
            </div>
            <button type="button" className={button} disabled={busy} onClick={start}>
              {busy ? 'Waiting for Google…' : 'Sign in with Google'}
            </button>
            {busy && <p className="mt-2 text-[12px] text-[var(--laava-muted)]">Finish signing in in your browser, then come back here.</p>}
            {trouble && (
              <p role="alert" className="mt-2 text-[12.5px] text-[var(--laava-status-error)]">
                {trouble}
              </p>
            )}
            <p className="mt-4 text-[12px] text-[var(--laava-muted)]">
              By signing in you agree to the{' '}
              <button type="button" className={quiet} onClick={() => setReading('terms')}>
                Terms
              </button>{' '}
              and the{' '}
              <button type="button" className={quiet} onClick={() => setReading('privacy')}>
                Privacy Policy
              </button>
              .
            </p>
          </>
        ) : step === 'hello' ? (
          <>
            <h1 className="text-[22px] font-bold tracking-[-0.02em]">{back ? `Welcome back${name ? `, ${name}` : ''}.` : name ? `Hi, ${name}.` : 'Hi.'}</h1>
            <p className="mt-1.5 text-[14px] text-[var(--laava-muted)]">{back ? 'Right where you left me.' : "I'm AskLaava."}</p>
            <div className="grid flex-1 place-items-center">
              <Mark />
            </div>
            {!back && (
              <button type="button" className={button} onClick={() => go('home')}>
                Give me a home
              </button>
            )}
          </>
        ) : step === 'home' ? (
          <>
            <p className="text-[16px] font-semibold">I live up here now.</p>
            <p className="mt-1 text-[13px] text-[var(--laava-muted)]">Turn your sound on and press the button.</p>
            <button type="button" className={`${button} mt-4`} onClick={() => go('leaving')}>
              Meet AskLaava
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
};

