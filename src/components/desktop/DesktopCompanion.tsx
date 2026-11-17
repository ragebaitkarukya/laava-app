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

import React, { lazy, Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { LaavaCompanionChat } from '../chat/LaavaCompanionChat';
import { Scene3DController, type Scene3DSnapshot } from '../../lib/scene3d/controller';
import { asksFor3D } from '../../lib/scene3d/offer';
import { LaavaSlipPad } from '../notepad/LaavaSlipPad';
import { LessonJobCard } from '../chat/LessonJobCard';
import { LessonController } from '../../lib/lesson-controller';
import { useLesson } from '../notepad/useLesson';
import { AgentHub, type AgentJob } from '../../lib/agents/agent-hub';
import { agentLine, useAgentJobs } from '../agents/useAgents';
import { Island, type Glow, type IslandProps, type IslandTab } from '../island/Island';
import { IslandHome, IslandNotice, Offer3DNotice, useHomeJobs } from '../island/IslandViews';
import { IslandSettings } from '../island/IslandSettings';
import { settingsSection } from '../../lib/settings-section';
import { settingsStore, useSettings } from '../../lib/settings';
import { surfaceReducer, type ConversationMode } from '../../lib/assistant-surface';
import { playSound, tapOnPress } from '../../lib/sounds';
import type { Area } from '../../lib/focus-area';
import { FocusArea } from './FocusArea';
import { SpokenSubtitles } from './SpokenSubtitles';
import { speaker, warmVoice } from '../../lib/voice/app-speaker';
import { useViewport } from '../ui/useViewport';
import { ScreenInk } from './ScreenInk';
import { lookAtScreen, type Look } from '../../lib/screen-marks/look';
import { pointAt } from '../../lib/screen-marks/ground';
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


/** The 3D card brings three.js with it: loaded the first time something is built in 3D, not before. */
const Scene3DCard = lazy(() => import('../scene3d/Scene3DCard').then((m) => ({ default: m.Scene3DCard })));

export const DesktopCompanion: React.FC<DesktopCompanionProps> = ({ companionName = 'AskLaava', tour = false }) => {
  const [surface, dispatch] = useReducer(surfaceReducer, 'hidden');
  const [tab, setTab] = useState<IslandTab>('home');
  // The introduction tour: once, straight after an account's first sign-in (see isFirstSignIn).
  const [touring, setTouring] = useState(tour);
  const [tourListening, setTourListening] = useState(false);
  const [tourAsk, setTourAsk] = useState(false);
  const [tourLevel, setTourLevel] = useState(0.06);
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
  /** Where the SlipPad cards arrange themselves around: the bottom-right of the screen (of the monitor AskLaava is on). */
  const viewport = useViewport();
  const cardsAnchor = useMemo(() => ({ x: viewport.w - 88, y: viewport.h - 128 }), [viewport]);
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
  /** "Make it in 3D?" on the island, answered as the chat's buttons would; only while the chat is not in front. */
  const [offer3d, setOffer3d] = useState<{ answer: (yes: boolean) => void } | null>(null);
  const tabNow = useRef(tab);
  tabNow.current = tab;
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
  // A job has started: the island folds away at once, so whatever the job does on the screen can be seen (owner,
  // 2026-11-17: it stayed open over the work until the pointer went over it and away). Its progress is in the pill.
  useEffect(() => agents.on('started', () => settingsStore.get().stepAside && !touringNow.current && dispatch({ type: 'collapse' })), [agents]);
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
  const [askRequest, setAskRequest] = useState<{ id: number; text: string; spoken?: boolean } | undefined>();
  /** `spoken`: the user said it (Alt + Space), so the answer is said aloud too. */
  const askInChat = useCallback(
    (text: string, spoken = false) => {
      openPanel();
      setAskRequest((prev) => ({ id: (prev?.id ?? 0) + 1, text, spoken }));
    },
    [openPanel]
  );
  // Live 3D: built only when asked for in so many words, or when the user says yes to "Make it in 3D?" (owner,
  // 2026-11-14); a message that asks for 3D gets no SlipPad sketch.
  const [scene3d] = useState(() => new Scene3DController());
  const scene: Scene3DSnapshot = useSyncExternalStore(scene3d.subscribe, scene3d.getSnapshot);
  const [sceneOpen, setSceneOpen] = useState(false);
  const make3D = useCallback(
    (history: Parameters<Scene3DController['start']>[0], seen?: string, turn?: string) => {
      setSceneOpen(true);
      scene3d.start(history, seen, turn);
    },
    [scene3d]
  );
  const startLesson = useCallback(
    (history: Parameters<LessonController['start']>[0], seen?: string, turn?: string) => {
      if (asksFor3D(history[history.length - 1]?.content ?? '')) make3D(history, seen, turn);
      else lesson.start(history, seen, undefined, turn);
    },
    [lesson, make3D]
  );

  // Alt + Space (and marking a part of the screen with Alt) start listening right there on the island: no chat
  // opens until something has been said. What was said is then asked, and the chat opens on the answer.
  const voice = useDictation((text) => text.trim() && askInChat(text.trim(), true));
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  /** Alt is down: watched by the shell everywhere, and by the page while it has the keyboard. */
  const altDown = useRef(false);
  /** The listening under way was started by the keys: it lasts only while Alt is held. */
  const byKeys = useRef(false);
  const listenOrStop = useCallback(() => {
    const v = voiceRef.current;
    // The same press, still held (a held key repeats): listening goes on until Alt is let go.
    if (byKeys.current) return;
    if (v.state === 'listening') return v.stop(); // listening started by the mic button: the keys stop it
    if (v.state === 'writing') return;
    if (surfaceNow.current === 'expanded') dispatch({ type: 'toggle' });
    byKeys.current = true;
    // Talking over AskLaava stops it, as it would a person; and its voice gets ready while the user talks.
    speaker.stop();
    warmVoice();
    void v.start('');
  }, []);
  // Hold to talk: listening lasts exactly as long as the keys are held, and ends the moment they are let go, even
  // when they are let go before the microphone has opened (owner, 2026-11-13 and again 2026-11-14: "as soon as the
  // user removes their hands ... it should not listen"; it once went on for a minute). The keys are Alt + Space, and
  // Alt is what is watched: it is still down while a part of the screen is being marked.
  useEffect(() => {
    const pressed = (down: boolean) => {
      altDown.current = down;
      if (down || !byKeys.current) return;
      byKeys.current = false;
      voiceRef.current.stop();
    };
    const offShell = onFocusKey(pressed);
    const onKeyDown = (e: KeyboardEvent) => e.key === 'Alt' && pressed(true);
    const onKeyUp = (e: KeyboardEvent) => e.key === 'Alt' && pressed(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      offShell();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);
  // Listening that ended by itself (a pause, the time limit, a problem) is no longer held by the keys.
  const wasListening = useRef(false);
  useEffect(() => {
    if (wasListening.current && voice.state !== 'listening') byKeys.current = false;
    wasListening.current = voice.state === 'listening';
  }, [voice.state]);
  // A part of the screen was just marked: listen for the question about it, for as long as Alt is still held (if it
  // was already let go, until the pause at the end of what is said).
  useEffect(() => {
    let last = focusArea.get();
    return focusArea.subscribe(() => {
      const now = focusArea.get();
      if (now && now !== last && voiceRef.current.state !== 'listening') {
        warmVoice();
        byKeys.current = altDown.current;
        void voiceRef.current.start('');
      }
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
        if (card && slipPadRef.current?.contains(card)) {
          playSound('erase');
          setCardOpen(Number(card.dataset.cardIndex), false);
        } else if ((document.activeElement as HTMLElement | null)?.closest('[data-scene3d]')) {
          playSound('erase');
          setSceneOpen(false);
        }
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
  // Only whether AskLaava is speaking (not every word it says) re-renders the island.
  const speaking = useSyncExternalStore(speaker.subscribe, () => speaker.getSnapshot().speaking);
  const update = useUpdateState();
  const installingVersion = updating ?? (update.status === 'installing' ? update.version : null);
  const status: IslandProps['status'] = installingVersion
    ? { label: `Updating to ${installingVersion}. Back in a moment.`, tone: 'working' }
    : tourListening
      ? { label: 'Listening', tone: 'working', voice: tourLevel, mood: 'listening' }
      : voice.state === 'listening'
      ? { label: 'Listening', tone: 'working', voice: voice.level, mood: 'listening' }
      : voice.state === 'writing'
        ? { label: 'Thinking', tone: 'working', mood: 'thinking' }
        : voiceTrouble
          ? { label: voiceTrouble, tone: 'error' }
          : speaking
            ? { label: 'Speaking', tone: 'working', mood: 'speaking' }
            : islandStatus(conversation, agentJobs, lessonState.status, lessonState.title, scene, companionName);

  return (
    <div className="relative h-screen w-screen select-none overflow-hidden bg-transparent">
      {/* Simulated user desktop (browser preview only; on the desktop the real screen shows through) */}
      {!isDesktopShell && (
        <div
          className="pointer-events-none absolute inset-0 select-none bg-cover bg-center brightness-95"
          style={{ backgroundImage: `url('/desktop-wallpaper.jpg')` }}
        />
      )}

      {/* Marks drawn right on the screen (until Vanish is clicked), under AskLaava's own surfaces. */}
      <ScreenInk />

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
              onClose={() => {
                // A sketch put away is rubbed out (owner, 2026-11-16: the eraser sound on everything that vanishes).
                playSound('erase');
                setCardOpen(i, false);
              }}
            />
          </div>
        ))}
      </div>

      {/* The card comes up once the new model has a part to show; until then only the island says it is being built. */}
      {scene.lines.some((line) => line.t === 'part') && (
        <Suspense fallback={null}>
          <Scene3DCard
            lines={scene.lines}
            visible={sceneOpen}
            building={scene.status === 'building'}
            dockPosition={cardsAnchor}
            onAsk={askInChat}
            onClose={() => {
              playSound('erase');
              setSceneOpen(false);
              scene3d.cancel();
            }}
          />
        </Suspense>
      )}

      <FocusArea />
      {!touring && <SpokenSubtitles />}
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
        noticeGlow={tourAsk ? 'asking' : offer3d ? 'making' : noticeGlowOf(noticeJob === null ? undefined : agentJobs.find((job) => job.id === noticeJob))}
        notice={
          tourAsk ? (
            <TourAskNotice />
          ) : offer3d ? (
            <Offer3DNotice
              onAnswer={(yes) => {
                setOffer3d(null);
                offer3d.answer(yes);
              }}
              onGone={() => setOffer3d(null)}
            />
          ) : noticeJob === null ? null : (
            <IslandNotice hub={agents} jobId={noticeJob} onOpen={openPanel} onGone={() => setNoticeJob(null)} />
          )
        }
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
            userProfile={{ name: settings.userName || 'GC' }}
            onCaptureScreen={handleCaptureScreen}
            onLookAtScreen={handleLookAtScreen}
            onPointAt={handlePointAt}
            onUserMessage={startLesson}
            onMake3D={(history, turn) => make3D(history, undefined, turn)}
            onTeachNotes={(title, question) => lesson.notes(title, question)}
            onOffer3D={(answer) => setOffer3d(answer && !(surfaceNow.current === 'expanded' && tabNow.current === 'chat') ? { answer } : null)}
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

/** A finished (or asking) job's notice glows as it ended: done, failed, or waiting on the user. */
function noticeGlowOf(job: AgentJob | undefined): Glow | null {
  if (!job) return null;
  if (job.status === 'running') return job.asking ? 'asking' : 'working';
  return job.status === 'done' ? 'done' : job.status === 'failed' ? 'error' : null;
}

/** The island's one line of status: the conversation first, then agents at work, then the sketch or 3D job, then an invitation. */
function islandStatus(
  conversation: ConversationMode,
  agentJobs: readonly AgentJob[],
  lessonStatus: ReturnType<LessonController['getSnapshot']>['status'],
  lessonTitle: string | null,
  scene: Scene3DSnapshot,
  name: string
): IslandProps['status'] {
  if (conversation === 'listening') return { label: 'Listening', tone: 'working', mood: 'listening' };
  if (conversation === 'thinking') return { label: 'Thinking', tone: 'working', mood: 'thinking' };
  if (conversation === 'streaming') return { label: 'Replying…', tone: 'working' };
  const working = agentJobs.filter((job) => job.status === 'running');
  // Agents at work: how many (a number on the left), and for one alone, what it is doing.
  if (working.length > 1) return { label: 'jobs working', tone: 'working', count: working.length };
  if (working.length === 1) return { label: agentLine(working[0]).text, tone: 'working', count: 1 };
  if (lessonStatus === 'sketching' || lessonStatus === 'drawing') return { label: `Sketching${lessonTitle ? `: ${lessonTitle}` : '…'}`, tone: 'working', glow: 'making' };
  if (scene.status === 'building') return { label: `Building in 3D${scene.title ? `: ${scene.title}` : '…'}`, tone: 'working', glow: 'making' };
  if (conversation === 'error') return { label: 'Reply failed. Open to see why.', tone: 'error' };
  if (lessonStatus === 'failed') return { label: "Couldn't sketch that", tone: 'error' };
  if (scene.status === 'failed') return { label: "Couldn't build that in 3D", tone: 'error' };
  // The newest agent's outcome stays on the capsule until something newer replaces it.
  const lastAgent = agentJobs[agentJobs.length - 1];
  if (lastAgent?.status === 'failed') return { label: "A job couldn't finish", tone: 'error', glyph: 'failed' };
  if (lastAgent?.status === 'done') return { label: lastAgent.result ?? 'Job finished', tone: 'done', glyph: 'done' };
  if (lessonStatus === 'done') return { label: `Sketch ready${lessonTitle ? `: ${lessonTitle}` : ''}`, tone: 'done' };
  return { label: `Ask ${name}`, tone: 'idle' };
}

export default DesktopCompanion;
