/**
 * The desktop companion: the island (AskLaava's only surface, at the top edge
 * of the screen) and the SlipPad cards, all inside the one app window.
 *
 * - How much of the island shows is a reducer (hidden: the bead; capsule: one
 *   line of status; expanded: the open island). Everything in it stays
 *   mounted, so the conversation, draft and scroll position survive closing;
 *   nothing here cancels a reply, a sketch or an agent.
 * - Only a user action (a click, the shortcut, sending from the peek) opens
 *   the island and focuses the composer. Background work shows as the status
 *   line, and a finished agent as a notice, without opening anything.
 * - When an agent puts its result on screen in another app, the island steps
 *   down to its status line so it is not in front of what the user asked for.
 */

import React, { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { LaavaCompanionChat } from '../chat/LaavaCompanionChat';
import { LaavaSlipPad } from '../notepad/LaavaSlipPad';
import { LessonJobCard } from '../chat/LessonJobCard';
import { LessonController } from '../../lib/lesson-controller';
import { useLesson } from '../notepad/useLesson';
import { AgentHub, type AgentJob } from '../../lib/agents/agent-hub';
import { agentLine, useAgentJobs } from '../agents/useAgents';
import { Island, type IslandProps, type IslandTab } from '../island/Island';
import { IslandHome, IslandNotice, useHomeJobs } from '../island/IslandViews';
import { IslandSettings } from '../island/IslandSettings';
import { settingsSection } from '../../lib/settings-section';
import { settingsStore, useSettings } from '../../lib/settings';
import { surfaceReducer, type ConversationMode } from '../../lib/assistant-surface';
import { playSound, tapOnPress } from '../../lib/sounds';
import type { Area } from '../../lib/focus-area';
import { FocusArea } from './FocusArea';
import { ScreenInk } from './ScreenInk';
import { screenInk } from '../../lib/screen-marks/ink';
import { lookAtScreen, type Look } from '../../lib/screen-marks/look';
import { pointAt } from '../../lib/screen-marks/ground';
import { onScreenMoved, stopWatching, watchMarks } from '../../lib/screen-marks/watch';
import type { InkMark } from '../../lib/screen-marks/place';
import { Tour, TourAskNotice } from '../tour/Tour';
import { gmailDraftUrl } from '../tour/tour-script';
import { keepUpToDate, useUpdateState } from '../../lib/updates';
import { useDictation } from '../chat/useDictation';
import { DICTATION_TROUBLE } from '../chat/LaavaComposer';
import { focusArea } from '../../lib/focus-area';
import { isDesktopShell, callShell, captureScreen, keyboardWishChanged, onFocusKey, onSummon, openInBrowser, trackKeyboardWish } from '../../lib/desktop-shell';

interface DesktopCompanionProps {
  companionName?: string;
  /** Start with the introduction tour (just after onboarding). */
  tour?: boolean;
}

/** Asks for the introduction tour again (Settings > General). */
export const TOUR_REQUEST = 'laava:tour';

/** Alt + Space held longer than this is "hold to talk": letting go ends the listening. Shorter is a tap. */
export const HOLD_TO_TALK_MS = 350;

export const DesktopCompanion: React.FC<DesktopCompanionProps> = ({ companionName = 'AskLaava', tour = false }) => {
  const [surface, dispatch] = useReducer(surfaceReducer, 'hidden');
  const [tab, setTab] = useState<IslandTab>('home');
  // The introduction tour: on after onboarding, or when asked for again from Settings.
  const [touring, setTouring] = useState(tour);
  const [tourListening, setTourListening] = useState(false);
  const [tourAsk, setTourAsk] = useState(false);
  const [tourLevel, setTourLevel] = useState(0.06);
  useEffect(() => {
    const again = () => setTouring(true);
    window.addEventListener(TOUR_REQUEST, again);
    return () => window.removeEventListener(TOUR_REQUEST, again);
  }, []);
  // The tour's "Listening…": the bars move as if someone were talking (no microphone is used).
  useEffect(() => {
    if (!tourListening) return;
    const timer = window.setInterval(() => setTourLevel(0.04 + Math.abs(Math.sin(performance.now() / 140)) * 0.08), 90);
    return () => window.clearInterval(timer);
  }, [tourListening]);
  const [focusRequest, setFocusRequest] = useState(0);
  const settings = useSettings();

  // Two settings that live in Windows rather than in the page: whether captures may show AskLaava, and whether it
  // starts at login. (Starting at login is only ever set by an installed copy, never by a development build.)
  useEffect(() => {
    if (isDesktopShell) void callShell('set_capture_visible', { visible: settings.showInCaptures }).catch(() => {});
  }, [settings.showInCaptures]);
  useEffect(() => {
    if (!isDesktopShell || !import.meta.env.PROD) return;
    import('@tauri-apps/plugin-autostart')
      .then(async ({ enable, disable, isEnabled }) => {
        const on = await isEnabled();
        if (settings.startWithWindows && !on) await enable();
        if (!settings.startWithWindows && on) await disable();
      })
      .catch((err) => console.warn('Start with Windows could not be changed:', err));
  }, [settings.startWithWindows]);
  const [conversation, setConversation] = useState<ConversationMode>('idle');
  /** Which cards are open, by index (the lesson's cards, or the notes card at index 0). */
  const [openCards, setOpenCards] = useState<boolean[]>([]);
  const setCardOpen = useCallback((index: number, open: boolean) => setOpenCards((prev) => { const next = [...prev]; next[index] = open; return next; }), []);
  /** Where the SlipPad cards arrange themselves around: the bottom-right of the screen. */
  const [cardsAnchor] = useState(() => ({ x: window.innerWidth - 88, y: window.innerHeight - 128 }));
  const screenSnapshotRef = useRef<string | null>(null);
  const slipPadRef = useRef<HTMLDivElement | null>(null);

  /** A user asked for AskLaava: open the island on the chat and put the cursor in the composer. */
  const openPanel = useCallback(() => {
    setTab('chat');
    setNoticeJob(null);
    dispatch({ type: 'open' });
    setFocusRequest((n) => n + 1);
  }, []);
  /** The pointer rested on the island: open it where it was last, and leave the keyboard alone. */
  const openIsland = useCallback(
    (byPointer: boolean) => {
      if (!byPointer) return openPanel();
      setNoticeJob(null);
      dispatch({ type: 'open' });
    },
    [openPanel]
  );
  const closeIsland = useCallback(() => dispatch({ type: 'close' }), []);

  // Pre-cache the (simulated) desktop image for ambient screen context (browser preview only).
  useEffect(() => {
    if (isDesktopShell) return;
    let cancelled = false;
    fetch('/desktop-wallpaper.jpg')
      .then((res) => res.blob())
      .then((blob) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          if (!cancelled && typeof reader.result === 'string') screenSnapshotRef.current = reader.result;
        };
        reader.readAsDataURL(blob);
      })
      .catch((err) => console.warn('Failed to pre-cache desktop snapshot:', err));
    return () => {
      cancelled = true;
    };
  }, []);
  // On the desktop this is a real screenshot, taken when the question is asked; in the browser preview, the stand-in image.
  // With a part of the screen marked, only that part is captured.
  const handleCaptureScreen = useCallback(async (area: Area | null = null) => (isDesktopShell ? captureScreen(area) : screenSnapshotRef.current), []);
  // On the desktop a question about the screen also reads every word on it, so the answer can mark the screen.
  const handleLookAtScreen = useCallback((area: Area | null) => lookAtScreen(area), []);
  const handlePointAt = useCallback((look: Look) => (things: readonly string[]) => pointAt(look.image, things, look.shown), []);

  // Marks stay on the screen until it moves under them or Esc is pressed. They are compared with the look they
  // were made from as each one arrives; when AskLaava shows in captures (its marks are then in every shot), with
  // the screen as it is once they are drawn.
  const showInCapturesRef = useRef(settings.showInCaptures);
  showInCapturesRef.current = settings.showInCaptures;
  useEffect(() => {
    const offMoved = onScreenMoved(() => screenInk.clear());
    let watched = 0;
    const offInk = screenInk.subscribe(() => {
      const { marks, fading } = screenInk.getSnapshot();
      if (fading || !marks.length) {
        if (watched) stopWatching();
        watched = 0;
        return;
      }
      if (showInCapturesRef.current || marks.length === watched) return;
      watched = marks.length;
      watchMarks(marks, true);
    });
    return () => {
      offMoved();
      offInk();
      stopWatching();
    };
  }, []);
  const handleInkDrawn = useCallback((_sheet: number, marks: readonly InkMark[]) => {
    if (showInCapturesRef.current) watchMarks(marks, false);
  }, []);

  // Live lesson: lesson updates re-render only the card and the job status;
  // this host listens just to open the card when a new lesson starts drawing.
  const [lesson] = useState(() => new LessonController());
  const lessonState = useLesson(lesson);
  useEffect(() => {
    // Open each card of the current lesson once, as it arrives; a card the user closed stays closed.
    let lessonId = 0;
    let opened = 0;
    return lesson.subscribe(() => {
      const { id, status, cards } = lesson.getSnapshot();
      if (status !== 'drawing') return;
      if (id !== lessonId) {
        lessonId = id;
        opened = 0;
        setOpenCards([]);
      }
      if (cards.length > opened) {
        const from = opened;
        opened = cards.length;
        setOpenCards((prev) => {
          const next = [...prev];
          for (let i = from; i < cards.length; i++) next[i] = true;
          return next;
        });
      }
    });
  }, [lesson]);
  // Background agents. When one shows its result in another app, the island steps down to its status line;
  // when one finishes while the island is not open, the island shows what it did for a few seconds.
  const [agents] = useState(() => new AgentHub());
  const agentJobs = useAgentJobs(agents);
  const homeRows = useHomeJobs(agents).length;
  const [noticeJob, setNoticeJob] = useState<number | null>(null);
  const surfaceNow = useRef(surface);
  surfaceNow.current = surface;
  // AskLaava wants the keyboard only while the island is open (or the user is in one of its controls);
  // otherwise its window is invisible and the shell gives the keyboard back to the app the user was in.
  useEffect(() => trackKeyboardWish(() => surfaceNow.current === 'expanded'), []);
  useEffect(() => keyboardWishChanged(), [surface]);
  // During the tour the island stays open on the job it is showing (the video opening in the browser is the point).
  const touringNow = useRef(touring);
  touringNow.current = touring;
  useEffect(() => agents.on('shownElsewhere', () => settingsStore.get().stepAside && !touringNow.current && dispatch({ type: 'collapse' })), [agents]);
  // Small sounds: a tap on anything pressed, notes when a job starts and when it ends (Settings can turn them off).
  useEffect(() => tapOnPress(), []);
  useEffect(() => agents.on('started', () => playSound('start')), [agents]);
  // A newer version is fetched in the background and put in place only when nothing is in the way.
  const [updating, setUpdating] = useState<string | null>(null);
  useEffect(
    () =>
      keepUpToDate({
        busy: () => surfaceNow.current === 'expanded' || agents.getSnapshot().some((job) => job.status === 'running'),
        installing: (version) => setUpdating(version),
      }),
    [agents]
  );
  useEffect(() => agents.on('finished', (job) => job.status !== 'stopped' && playSound(job.status === 'done' ? 'done' : 'fail')), [agents]);
  useEffect(
    () =>
      agents.on('asking', (job) => {
        setNoticeJob(job.id);
        playSound('start');
      }),
    [agents]
  );
  useEffect(
    () =>
      agents.on('finished', (job) => {
        // A job the user stopped needs no notice (they were there), nor does one whose card is in front of them.
        if (job.status !== 'stopped' && surfaceNow.current !== 'expanded' && settingsStore.get().notifyWhenDone) setNoticeJob(job.id);
      }),
    [agents]
  );

  // A follow-up chip on a card: bring the chat forward and ask about that topic there.
  const [askRequest, setAskRequest] = useState<{ id: number; text: string } | undefined>();
  const askInChat = useCallback(
    (text: string) => {
      openPanel();
      setAskRequest((prev) => ({ id: (prev?.id ?? 0) + 1, text }));
    },
    [openPanel]
  );
  const startLesson = useCallback((history: Parameters<LessonController['start']>[0], seen?: string, turn?: string) => lesson.start(history, seen, undefined, turn), [lesson]);

  // Alt + Space (and marking a part of the screen with Alt) start listening right there on the island: no chat
  // opens until something has been said. What was said is then asked, and the chat opens on the answer.
  const voice = useDictation((text) => text.trim() && askInChat(text.trim()));
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  /** When the keys that started listening went down (null once they are let go, or when a press stops it). */
  const heldSince = useRef<number | null>(null);
  const listenOrStop = useCallback(() => {
    const v = voiceRef.current;
    heldSince.current = null;
    if (v.state === 'listening') return v.stop();
    if (v.state === 'writing') return;
    if (surfaceNow.current === 'expanded') dispatch({ type: 'toggle' });
    heldSince.current = performance.now();
    void v.start('');
  }, []);
  // Hold to talk: keys held down past a tap, then let go, end the listening at once and what was said is asked
  // (owner, 2026-11-13: it went on listening after the keys were released). The keys are Alt + Space, and Alt is
  // what is watched: it is still down while a part of the screen is being marked. A quick tap keeps listening
  // until the pause at the end of what is said, or the next press.
  useEffect(() => {
    const released = () => {
      const since = heldSince.current;
      heldSince.current = null;
      if (since === null || voiceRef.current.state !== 'listening') return;
      if (performance.now() - since >= HOLD_TO_TALK_MS) voiceRef.current.stop();
    };
    const offShell = onFocusKey((down) => !down && released());
    const onKeyUp = (e: KeyboardEvent) => e.key === 'Alt' && released();
    window.addEventListener('keyup', onKeyUp);
    return () => {
      offShell();
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);
  // A part of the screen was just marked: listen for the question about it.
  useEffect(() => {
    let last = focusArea.get();
    return focusArea.subscribe(() => {
      const now = focusArea.get();
      if (now && now !== last && voiceRef.current.state !== 'listening') void voiceRef.current.start('');
      last = now;
    });
  }, []);
  // A problem with the microphone is said on the island for a few seconds, then it goes back to how it was.
  const voiceTrouble = DICTATION_TROUBLE[voice.state]?.(voice.microphone) ?? null;
  useEffect(() => {
    if (!voiceTrouble) return;
    const timer = window.setTimeout(() => voiceRef.current.clearError(), 6000);
    return () => window.clearTimeout(timer);
  }, [voiceTrouble]);

  // Shortcut toggles the panel; Escape closes the card if focus is in it,
  // otherwise steps the surface down (panel -> capsule -> hidden).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && (e.code === 'Space' || e.key === ' ')) {
        e.preventDefault();
        listenOrStop();
      } else if (e.key === 'Escape' && voiceRef.current.state === 'listening') {
        voiceRef.current.stop();
      } else if (e.key === 'Escape') {
        const card = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-card-index]');
        if (card && slipPadRef.current?.contains(card)) setCardOpen(Number(card.dataset.cardIndex), false);
        else if (surface !== 'hidden') dispatch({ type: 'escape' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    // From outside the page (system-wide shortcut, tray): put the panel away only if the user was
    // already in it; if they were working in another app, bring it to them (open, or just focus it).
    // The system-wide shortcut (Alt + Space anywhere): listen, or stop listening.
    const stopSummon = onSummon(() => listenOrStop());
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      stopSummon();
    };
  }, [surface, openPanel, setCardOpen, listenOrStop]);

  const cardCount = Math.max(1, lessonState.cards.length);
  const update = useUpdateState();
  const installingVersion = updating ?? (update.status === 'installing' ? update.version : null);
  const status: IslandProps['status'] = installingVersion
    ? { label: `Updating to ${installingVersion}. Back in a moment.`, tone: 'working' }
    : tourListening
      ? { label: 'Listening…', tone: 'working', voice: tourLevel }
      : voice.state === 'listening'
      ? { label: 'Listening…', tone: 'working', voice: voice.level }
      : voice.state === 'writing'
        ? { label: 'Writing down what you said…', tone: 'working' }
        : voiceTrouble
          ? { label: voiceTrouble, tone: 'error' }
          : islandStatus(conversation, agentJobs, lessonState.status, lessonState.title, companionName);

  return (
    <div className="relative h-screen w-screen select-none overflow-hidden bg-transparent">
      {/* Simulated user desktop (browser preview only; on the desktop the real screen shows through) */}
      {!isDesktopShell && (
        <div
          className="pointer-events-none absolute inset-0 select-none bg-cover bg-center brightness-95"
          style={{ backgroundImage: `url('/desktop-wallpaper.jpg')` }}
        />
      )}

      {/* Marks drawn right on the screen, under AskLaava's own surfaces. */}
      <ScreenInk onDrawn={handleInkDrawn} />

      <div ref={slipPadRef}>
        {Array.from({ length: cardCount }, (_, i) => (
          <div key={i} data-card-index={i}>
            <LaavaSlipPad
              visible={!!openCards[i]}
              dockPosition={cardsAnchor}
              lesson={lesson}
              cardIndex={i}
              cardCount={cardCount}
              onAsk={askInChat}
              onClose={() => setCardOpen(i, false)}
            />
          </div>
        ))}
      </div>

      <FocusArea />
      {touring && (
        <Tour
          onDone={() => {
            setTouring(false);
            setTourListening(false);
            setTourAsk(false);
            dispatch({ type: 'close' });
          }}
          controls={{
            open: (to) => {
              setTab(to);
              setNoticeJob(null);
              dispatch({ type: 'open' });
              playSound('open');
            },
            close: () => dispatch({ type: 'close' }),
            setTab,
            listening: setTourListening,
            closeDrawings: () => setOpenCards([]),
            draw: (lines) => lesson.start([{ role: 'user', content: 'Draw the four chambers of the heart' }], undefined, lines),
            youtube: (video) =>
              agents.runScripted(`Open YouTube and play the latest video from ${video.channel}`, [() => ({ tool: 'open_in_browser', args: { url: video.url } })], () => `Playing ${video.channel}'s latest video on YouTube.`),
            ask: setTourAsk,
            integrations: () => {
              settingsSection.set('integrations');
              setTab('settings');
              dispatch({ type: 'open' });
            },
            gmail: () => void openInBrowser(gmailDraftUrl()).catch(() => window.open(gmailDraftUrl(), '_blank', 'noopener')),
          }}
        />
      )}

      <Island
        surface={surface}
        tab={tab}
        onTab={setTab}
        onOpen={openIsland}
        onClose={closeIsland}
        held={touring}
        status={status}
        busy={status.tone === 'working' || !!voiceTrouble}
        homeRows={homeRows}
        notice={tourAsk ? <TourAskNotice /> : noticeJob === null ? null : <IslandNotice hub={agents} jobId={noticeJob} onOpen={openPanel} onGone={() => setNoticeJob(null)} />}
        home={
          <IslandHome
            hub={agents}
            userName={settings.userName}
            onIntegrations={() => {
              settingsSection.set('integrations');
              setTab('settings');
            }}
          />
        }
        settings={<IslandSettings />}
        chat={
          <LaavaCompanionChat
            companionName={companionName}
            userProfile={{ name: settings.userName || 'GC', context: settings.userContext }}
            onCaptureScreen={handleCaptureScreen}
            onLookAtScreen={handleLookAtScreen}
            onPointAt={handlePointAt}
            onUserMessage={startLesson}
            onConversationModeChange={setConversation}
            focusRequest={focusRequest}
            askRequest={askRequest}
            agents={agents}
            jobCard={<LessonJobCard lesson={lesson} onShowCard={() => setOpenCards(Array.from({ length: cardCount }, () => true))} />}
          />
        }
      />
    </div>
  );
};

/** The island's one line of status: the conversation first, then agents at work, then the sketch job, then an invitation. */
function islandStatus(
  conversation: ConversationMode,
  agentJobs: readonly AgentJob[],
  lessonStatus: ReturnType<LessonController['getSnapshot']>['status'],
  lessonTitle: string | null,
  name: string
): IslandProps['status'] {
  if (conversation === 'listening') return { label: 'Listening…', tone: 'working' };
  if (conversation === 'thinking') return { label: 'Thinking…', tone: 'working' };
  if (conversation === 'streaming') return { label: 'Replying…', tone: 'working' };
  const working = agentJobs.filter((job) => job.status === 'running');
  // Agents at work: how many (a number on the left), and for one alone, what it is doing.
  if (working.length > 1) return { label: 'jobs working', tone: 'working', count: working.length };
  if (working.length === 1) return { label: agentLine(working[0]).text, tone: 'working', count: 1 };
  if (lessonStatus === 'sketching' || lessonStatus === 'drawing') return { label: `Sketching${lessonTitle ? `: ${lessonTitle}` : '…'}`, tone: 'working' };
  if (conversation === 'error') return { label: 'Reply failed. Open to see why.', tone: 'error' };
  if (lessonStatus === 'failed') return { label: "Couldn't sketch that", tone: 'error' };
  // The newest agent's outcome stays on the capsule until something newer replaces it.
  const lastAgent = agentJobs[agentJobs.length - 1];
  if (lastAgent?.status === 'failed') return { label: "A job couldn't finish", tone: 'error', glyph: 'failed' };
  if (lastAgent?.status === 'done') return { label: lastAgent.result ?? 'Job finished', tone: 'done', glyph: 'done' };
  if (lessonStatus === 'done') return { label: `Sketch ready${lessonTitle ? `: ${lessonTitle}` : ''}`, tone: 'done' };
  return { label: `Ask ${name}`, tone: 'idle' };
}

export default DesktopCompanion;
