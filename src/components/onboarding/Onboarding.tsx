/**
 * The first minutes with AskLaava, once per computer: a card in the middle of
 * the screen to sign in with Google, a hello by name, then the card itself
 * rises to where AskLaava lives and the introduction is spoken there, line by
 * line. When it ends the same surface draws in to the island's small bar, and
 * the island takes its place: one black shape from the first card to the app.
 *
 * Every surface here is a `.laava-surface`, so on the desktop the mouse
 * reaches it and passes through to the user's own apps everywhere else.
 */

import React, { useEffect, useRef, useState } from 'react';
import { SafeMarkdown } from '../chat/SafeMarkdown';
import { firstName, signedInName, signInWithGoogle } from '../../lib/supabase';
import { settingsStore } from '../../lib/settings';
import { playSound, tapOnPress } from '../../lib/sounds';
import privacy from '../../../docs/privacy-policy.md?raw';
import terms from '../../../docs/terms-of-service.md?raw';
import { INTRO_AUDIO, INTRO_LENGTH, INTRO_LINES, lineAt } from './intro';
import { IntroDemo, sceneAt } from './IntroDemo';

type Step = 'welcome' | 'hello' | 'home' | 'intro' | 'leaving';

export interface OnboardingProps {
  onDone: () => void;
  /** Signs in and gives the user's name. The real one by default; tests pass their own. */
  signIn?: () => Promise<string>;
}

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
  useEffect(() => tapOnPress(), []);

  /** Each step lands with a low thump; the last one, the island coming to rest, with a brighter one. */
  const go = (next: Step) => {
    playSound(next === 'leaving' ? 'settle' : 'thump');
    setStep(next);
  };

  const greet = (full: string) => {
    const first = firstName(full);
    setName(first);
    if (first) settingsStore.set({ userName: first });
    go('hello');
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

  // The surface becomes the island's small bar, and only then is the island itself put in its place.
  useEffect(() => {
    if (step !== 'leaving') return;
    const timer = window.setTimeout(onDone, LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [step, onDone]);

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
            {import.meta.env.DEV && (
              // While the app is still being built: a way past the door without an account.
              <button type="button" className={`${quiet} mt-2`} onClick={() => greet('')}>
                Continue without signing in (development only)
              </button>
            )}
          </>
        ) : step === 'hello' ? (
          <>
            <h1 className="text-[22px] font-bold tracking-[-0.02em]">{name ? `Hi, ${name}.` : 'Hi.'}</h1>
            <p className="mt-1.5 text-[14px] text-[var(--laava-muted)]">I'm AskLaava.</p>
            <div className="grid flex-1 place-items-center">
              <Mark />
            </div>
            <button type="button" className={button} onClick={() => go('home')}>
              Give me a home
            </button>
          </>
        ) : step === 'home' ? (
          <>
            <p className="text-[16px] font-semibold">I live up here now.</p>
            <p className="mt-1 text-[13px] text-[var(--laava-muted)]">Turn your sound on and press the button.</p>
            <button type="button" className={`${button} mt-4`} onClick={() => go('intro')}>
              Meet AskLaava
            </button>
          </>
        ) : step === 'intro' ? (
          <Intro onDone={() => go('leaving')} />
        ) : null}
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
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const audio = new Audio(INTRO_AUDIO);
    let heard = false;
    let over = false;
    audio.play().then(
      () => (heard = true),
      () => {} // no recording, or the sound is blocked: the clock carries the lines
    );
    const began = performance.now();
    const timer = window.setInterval(() => {
      const t = heard && !audio.paused ? audio.currentTime : (performance.now() - began) / 1000;
      setNow(t);
      if (!over && (heard ? audio.ended : t >= INTRO_LENGTH)) {
        over = true;
        done.current();
      }
    }, 100);
    return () => {
      window.clearInterval(timer);
      audio.pause();
    };
  }, []);

  const index = lineAt(now);
  const scene = sceneAt(index);
  return (
    <>
      {scene === 'mark' || scene === 'end' ? (
        <div className="laava-onboard-demo-mark">
          <Mark speaking />
        </div>
      ) : (
        <IntroDemo scene={scene} />
      )}
      <p key={index} className="laava-onboard-line" aria-live="polite">
        {INTRO_LINES[index].text}
      </p>
      <div className="laava-onboard-progress" aria-hidden>
        <span style={{ transform: `scaleX(${Math.min(1, now / INTRO_LENGTH)})` }} />
      </div>
    </>
  );
}
