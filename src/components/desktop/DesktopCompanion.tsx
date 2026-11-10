/**
 * The desktop companion: mascot, assistant surface (capsule / panel) and the
 * SlipPad card, all inside the one app window.
 *
 * - Surface visibility is a reducer (hidden / capsule / expanded). The panel
 *   stays mounted once opened, so the conversation, draft and scroll position
 *   survive collapsing and hiding; nothing here cancels a reply or a sketch.
 * - Only a user action (mascot click, shortcut, capsule click) opens the
 *   panel and focuses the composer. Background progress shows in the capsule.
 * - The panel and the card are each dragged by their own title bar.
 * - Background agents report in three places: their card in the conversation,
 *   the capsule, and a notification when one finishes with the panel closed.
 *   When an agent puts its result on screen in another app, the panel steps
 *   down to the capsule so it is not in the way of what the user asked to see.
 */

import React, { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { DesktopFloatingMascot } from '../mascot/DesktopFloatingMascot';
import { LaavaCompanionChat } from '../chat/LaavaCompanionChat';
import { LaavaSlipPad } from '../notepad/LaavaSlipPad';
import { AssistantCapsule, type CapsuleTone } from './AssistantCapsule';
import { LessonJobCard } from '../chat/LessonJobCard';
import { LessonController } from '../../lib/lesson-controller';
import { useLesson } from '../notepad/useLesson';
import { AgentHub, type AgentJob } from '../../lib/agents/agent-hub';
import { AgentToasts, TOAST_WIDTH } from '../agents/AgentToasts';
import { agentLine, useAgentJobs } from '../agents/useAgents';
import { surfaceReducer, type ConversationMode } from '../../lib/assistant-surface';
import { useDraggable } from '../ui/useDraggable';
import { scanScreenContext, ScreenScanResult } from '../../lib/screen-scanner';
import { isDesktopShell, captureScreen, onSummon, trackHitRegions } from '../../lib/desktop-shell';

interface DesktopCompanionProps {
  companionName?: string;
  summonKey?: string;
  userName?: string;
  userContext?: string;
}

const PANEL_SIZE = { w: 400, h: 540 };
const CAPSULE_WIDTH = 300;
const CAPSULE_HEIGHT = 44;

export const DesktopCompanion: React.FC<DesktopCompanionProps> = ({
  companionName = 'AskLaava',
  summonKey = 'Alt + Space',
  userName = '',
  userContext = '',
}) => {
  const [surface, dispatch] = useReducer(surfaceReducer, 'hidden');
  const [everOpened, setEverOpened] = useState(false);
  const [focusRequest, setFocusRequest] = useState(0);
  const [conversation, setConversation] = useState<ConversationMode>('idle');
  /** Which cards are open, by index (the lesson's cards, or the notes card at index 0). */
  const [openCards, setOpenCards] = useState<boolean[]>([]);
  const setCardOpen = useCallback((index: number, open: boolean) => setOpenCards((prev) => { const next = [...prev]; next[index] = open; return next; }), []);
  const [scannedContext, setScannedContext] = useState<ScreenScanResult | null>(null);
  const [mascotCenter, setMascotCenter] = useState({ x: window.innerWidth - 88, y: window.innerHeight - 128 });
  const screenSnapshotRef = useRef<string | null>(null);
  const slipPadRef = useRef<HTMLDivElement | null>(null);

  const panel = useDraggable({
    storageKey: 'laava.panel.position',
    size: PANEL_SIZE,
    // Drops down from the top edge of the screen, centred.
    defaultPosition: { x: (window.innerWidth - PANEL_SIZE.w) / 2, y: 0 },
    margin: 0,
  });

  /** A user asked for the panel: open it and put the cursor in the composer. */
  const openPanel = useCallback(() => {
    setEverOpened(true);
    dispatch({ type: 'open' });
    setFocusRequest((n) => n + 1);
  }, []);

  // Desktop shell: the page is a transparent overlay on the real screen. Tell the shell where
  // our surfaces are (clicks pass through everywhere else), and open on the global shortcut.
  useEffect(() => {
    if (!isDesktopShell) return;
    document.documentElement.classList.add('laava-desktop');
    const stopTracking = trackHitRegions();
    return () => {
      stopTracking();
      document.documentElement.classList.remove('laava-desktop');
    };
  }, []);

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
  const handleCaptureScreen = useCallback(async () => (isDesktopShell ? captureScreen() : screenSnapshotRef.current), []);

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
  // Background agents. When one shows its result in another app, the panel steps down to the capsule.
  const [agents] = useState(() => new AgentHub());
  const agentJobs = useAgentJobs(agents);
  useEffect(() => agents.on('shownElsewhere', () => dispatch({ type: 'collapse' })), [agents]);

  // A follow-up chip on a card: bring the chat forward and ask about that topic there.
  const [askRequest, setAskRequest] = useState<{ id: number; text: string } | undefined>();
  const askInChat = useCallback(
    (text: string) => {
      openPanel();
      setAskRequest((prev) => ({ id: (prev?.id ?? 0) + 1, text }));
    },
    [openPanel]
  );
  const startLesson = useCallback((history: Parameters<LessonController['start']>[0]) => lesson.start(history), [lesson]);

  const handleToggleSlipPad = useCallback(() => {
    setOpenCards((prev) => {
      if (!prev[0] && screenSnapshotRef.current && !scannedContext) {
        scanScreenContext(screenSnapshotRef.current).then(setScannedContext);
      }
      const next = [...prev];
      next[0] = !prev[0];
      return next;
    });
  }, [scannedContext]);

  // Shortcut toggles the panel; Escape closes the card if focus is in it,
  // otherwise steps the surface down (panel -> capsule -> hidden).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && (e.code === 'Space' || e.key === ' ')) {
        e.preventDefault();
        if (surface === 'expanded') dispatch({ type: 'toggle' });
        else openPanel();
      } else if (e.key === 'Escape') {
        const card = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-card-index]');
        if (card && slipPadRef.current?.contains(card)) setCardOpen(Number(card.dataset.cardIndex), false);
        else if (surface !== 'hidden') dispatch({ type: 'escape' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    // From outside the page (system-wide shortcut, tray): put the panel away only if the user was
    // already in it; if they were working in another app, bring it to them (open, or just focus it).
    const stopSummon = onSummon((hadFocus) => (surface === 'expanded' && hadFocus ? dispatch({ type: 'toggle' }) : openPanel()));
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      stopSummon();
    };
  }, [surface, openPanel, setCardOpen]);

  const cardCount = Math.max(1, lessonState.cards.length);
  const capsule = capsuleStatus(conversation, agentJobs, lessonState.status, lessonState.title, companionName);
  const panelVisible = surface === 'expanded';

  return (
    <div className="relative h-screen w-screen select-none overflow-hidden bg-transparent">
      {/* Simulated user desktop (browser preview only; on the desktop the real screen shows through) */}
      {!isDesktopShell && (
        <div
          className="pointer-events-none absolute inset-0 select-none bg-cover bg-center brightness-95"
          style={{ backgroundImage: `url('/desktop-wallpaper.jpg')` }}
        />
      )}

      <DesktopFloatingMascot
        companionName={companionName}
        visible={surface === 'hidden'}
        onPositionChange={setMascotCenter}
        onInteract={openPanel}
        onOpenNotes={handleToggleSlipPad}
      />

      <div ref={slipPadRef}>
        {Array.from({ length: cardCount }, (_, i) => (
          <div key={i} data-card-index={i}>
            <LaavaSlipPad
              visible={!!openCards[i]}
              dockPosition={mascotCenter}
              lesson={lesson}
              cardIndex={i}
              cardCount={cardCount}
              onAsk={askInChat}
              onClose={() => setCardOpen(i, false)}
            />
          </div>
        ))}
      </div>

      {everOpened && (
        <div
          ref={panel.elementRef}
          data-hit-region
          className={`fixed z-40 transition-[opacity,transform] duration-200 ease-[var(--laava-ease-out)] ${
            panelVisible ? 'visible scale-100 opacity-100' : 'invisible scale-[0.98] opacity-0'
          }`}
          style={{ left: panel.position.x, top: panel.position.y, width: PANEL_SIZE.w, height: PANEL_SIZE.h }}
          aria-hidden={!panelVisible}
        >
          <LaavaCompanionChat
            companionName={companionName}
            summonKey={summonKey}
            userProfile={{ name: userName || 'GC', context: userContext }}
            onCaptureScreen={handleCaptureScreen}
            onUserMessage={startLesson}
            onCollapse={() => dispatch({ type: 'collapse' })}
            onClose={() => dispatch({ type: 'close' })}
            onConversationModeChange={setConversation}
            focusRequest={focusRequest}
            askRequest={askRequest}
            agents={agents}
            dockedTop={panel.position.y <= 0.5}
            jobCard={<LessonJobCard lesson={lesson} onShowCard={() => setOpenCards(Array.from({ length: cardCount }, () => true))} />}
            headerHandleProps={{
              ...panel.handleProps,
              tabIndex: 0,
              'aria-label': `${companionName} title bar. Drag, or use arrow keys, to move the panel.`,
              className: `touch-none ${panel.dragging ? 'cursor-grabbing' : 'cursor-grab'}`,
            }}
          />
        </div>
      )}

      {surface === 'capsule' && (
        <AssistantCapsule
          label={capsule.label}
          tone={capsule.tone}
          onExpand={openPanel}
          onHide={() => dispatch({ type: 'close' })}
          style={{ left: panel.position.x + (PANEL_SIZE.w - CAPSULE_WIDTH) / 2, top: panel.position.y, width: CAPSULE_WIDTH }}
        />
      )}

      {/* Where the panel would be, just under the capsule when that is showing; kept on screen if the panel sits low. */}
      <AgentToasts
        hub={agents}
        quiet={panelVisible}
        onOpen={openPanel}
        style={{
          left: panel.position.x + (PANEL_SIZE.w - TOAST_WIDTH) / 2,
          top: Math.min(panel.position.y + (surface === 'capsule' ? CAPSULE_HEIGHT + 8 : 12), window.innerHeight - 260),
        }}
      />
    </div>
  );
};

/** What the capsule says: the conversation first, then agents at work, then the sketch job, then an invitation. */
function capsuleStatus(
  conversation: ConversationMode,
  agentJobs: readonly AgentJob[],
  lessonStatus: ReturnType<LessonController['getSnapshot']>['status'],
  lessonTitle: string | null,
  name: string
): { label: string; tone: CapsuleTone } {
  if (conversation === 'listening') return { label: 'Listening…', tone: 'working' };
  if (conversation === 'thinking') return { label: 'Thinking…', tone: 'working' };
  if (conversation === 'streaming') return { label: 'Replying…', tone: 'working' };
  const working = agentJobs.filter((job) => job.status === 'running');
  if (working.length > 1) return { label: `${working.length} agents working…`, tone: 'working' };
  if (working.length === 1) return { label: agentLine(working[0]).text, tone: 'working' };
  if (lessonStatus === 'running') return { label: 'Starting a sketch…', tone: 'working' };
  if (lessonStatus === 'drawing') return { label: `Sketching${lessonTitle ? `: ${lessonTitle}` : '…'}`, tone: 'working' };
  if (conversation === 'error') return { label: 'Reply failed. Open to see why.', tone: 'error' };
  if (lessonStatus === 'failed') return { label: "Couldn't sketch that", tone: 'error' };
  // The newest agent's outcome stays on the capsule until something newer replaces it.
  const lastAgent = agentJobs[agentJobs.length - 1];
  if (lastAgent?.status === 'failed') return { label: "An agent couldn't finish", tone: 'error' };
  if (lastAgent?.status === 'done') return { label: lastAgent.result ?? 'Agent finished', tone: 'done' };
  if (lessonStatus === 'done') return { label: `Sketch ready${lessonTitle ? `: ${lessonTitle}` : ''}`, tone: 'done' };
  return { label: `Ask ${name}`, tone: 'idle' };
}

export default DesktopCompanion;
