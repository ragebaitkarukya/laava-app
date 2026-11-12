/**
 * The first minutes with AskLaava, once per computer: a card in the middle of
 * the screen to sign in with Google, a hello by name, then the card goes up
 * to where AskLaava lives and the introduction is spoken there, line by line.
 * When it ends the island itself takes over.
 *
 * Every surface here is a `.laava-surface`, so on the desktop the mouse
 * reaches it and passes through to the user's own apps everywhere else.
 */

import React, { useEffect, useRef, useState } from 'react';
import { SafeMarkdown } from '../chat/SafeMarkdown';
import { firstName, signedInName, signInWithGoogle } from '../../lib/supabase';
import { settingsStore } from '../../lib/settings';
import { tapOnPress } from '../../lib/sounds';
import privacy from '../../../docs/privacy-policy.md?raw';
import terms from '../../../docs/terms-of-service.md?raw';
import { INTRO_AUDIO, INTRO_LENGTH, INTRO_LINES, lineAt } from './intro';

type Step = 'welcome' | 'hello' | 'home' | 'intro';

export interface OnboardingProps {
  onDone: () => void;
  /** Signs in and gives the user's name. The real one by default; tests pass their own. */
  signIn?: () => Promise<string>;
}

const button = 'laava-raised laava-press rounded-full bg-white px-5 py-2.5 text-[14px] font-semibold text-[#111] disabled:opacity-60';
const quiet = 'text-[12px] text-[var(--laava-muted)] underline decoration-[var(--laava-border-strong)] underline-offset-2 transition-colors duration-150 hover:text-white';

/** AskLaava's voice: five bars that stir while it waits and move while it speaks. */
const Voice = ({ speaking = false }: { speaking?: boolean }) => (
  <span className="laava-onboard-voice" data-speaking={speaking} aria-hidden>
    {[0, 1, 2, 3, 4].map((n) => (
      <i key={n} style={{ '--n': n } as React.CSSProperties} />
    ))}
  </span>
);

export const Onboarding: React.FC<OnboardingProps> = ({ onDone, signIn = signInWithGoogle }) => {
  const [step, setStep] = useState<Step>('welcome');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [reading, setReading] = useState<'terms' | 'privacy' | null>(null);
  useEffect(() => tapOnPress(), []);

  const greet = (full: string) => {
    const first = firstName(full);
    setName(first);
    if (first) settingsStore.set({ userName: first });
    setStep('hello');
  };

  // Back from Google in a browser, or already signed in on this computer: straight to the hello.
  useEffect(() => {
    let alive = true;
    void signedInName().then((full) => alive && full !== null && greet(full));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the card first shows
  }, []);

  const start = async () => {
    setBusy(true);
    setTrouble(null);
    try {
      greet(await signIn());
    } catch (err) {
      setTrouble(err instanceof Error ? err.message : "Couldn't sign in. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (step === 'intro') return <Intro onDone={onDone} />;

  if (step === 'home') {
    return (
      <div className="laava-surface laava-onboard-top">
        <p className="text-[16px] font-semibold">I live up here now.</p>
        <p className="mt-1 text-[13px] text-[var(--laava-muted)]">Turn your sound on and press the button.</p>
        <button type="button" className={`${button} mt-4`} onClick={() => setStep('intro')}>
          Meet AskLaava
        </button>
      </div>
    );
  }

  return (
    <div className="laava-onboard-stage">
      <div className="laava-surface laava-onboard-card" key={step} role="dialog" aria-label="Welcome to AskLaava">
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
              <Voice />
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
            {import.meta.env.DEV && (
              // While the app is still being built: a way past the door when sign-in is not set up on the server yet.
              <button type="button" className={`${quiet} mt-2`} onClick={() => greet('')}>
                Continue without signing in (development only)
              </button>
            )}
          </>
        ) : (
          <>
            <h1 className="text-[22px] font-bold tracking-[-0.02em]">{name ? `Hi, ${name}.` : 'Hi.'}</h1>
            <p className="mt-1.5 text-[14px] text-[var(--laava-muted)]">I'm AskLaava.</p>
            <div className="grid flex-1 place-items-center">
              <Voice speaking />
            </div>
            <button type="button" className={button} onClick={() => setStep('home')}>
              Give me a home
            </button>
          </>
        )}
      </div>
    </div>
  );
};

/**
 * The introduction, said from where AskLaava lives. It follows the recording when there is one, and the clock
 * when there is not (or when the recording cannot be played), so the lines are always shown in time.
 */
function Intro({ onDone }: { onDone: () => void }) {
  const [now, setNow] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const audio = new Audio(INTRO_AUDIO);
    audioRef.current = audio;
    let heard = false;
    audio.play().then(
      () => (heard = true),
      () => {} // no recording yet, or the sound is blocked: the clock carries the lines
    );
    const began = performance.now();
    const timer = window.setInterval(() => {
      const t = heard && !audio.paused ? audio.currentTime : (performance.now() - began) / 1000;
      setNow(t);
      if (heard ? audio.ended : t >= INTRO_LENGTH) done.current();
    }, 100);
    return () => {
      window.clearInterval(timer);
      audio.pause();
    };
  }, []);

  const index = lineAt(now);
  return (
    <div className="laava-surface laava-onboard-top" data-speaking>
      <Voice speaking />
      <p key={index} className="laava-onboard-line" aria-live="polite">
        {INTRO_LINES[index].text}
      </p>
      <div className="laava-onboard-progress" aria-hidden>
        <span style={{ transform: `scaleX(${Math.min(1, now / INTRO_LENGTH)})` }} />
      </div>
    </div>
  );
}
