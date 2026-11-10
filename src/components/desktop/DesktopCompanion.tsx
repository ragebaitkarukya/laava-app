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
 */

import React, { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { DesktopFloatingMascot } from '../mascot/DesktopFloatingMascot';
import { LaavaCompanionChat } from '../chat/LaavaCompanionChat';
import { LaavaSlipPad } from '../notepad/LaavaSlipPad';
import { AssistantCapsule, type CapsuleTone } from './AssistantCapsule';
import { LessonJobCard } from '../chat/LessonJobCard';
import { LessonController } from '../../lib/lesson-controller';
import { useLesson } from '../notepad/useLesson';
import { surfaceReducer, type ConversationMode } from '../../lib/assistant-surface';
import { useDraggable } from '../ui/useDraggable';
import { scanScreenContext, ScreenScanResult } from '../../lib/screen-scanner';

interface DesktopCompanionProps {
  companionName?: string;
  summonKey?: string;
  userName?: string;
  userContext?: string;
}

const PANEL_SIZE = { w: 400, h: 540 };
const CAPSULE_WIDTH = 300;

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
  const [slipPadOpen, setSlipPadOpen] = useState(false);
  const [scannedContext, setScannedContext] = useState<ScreenScanResult | null>(null);
  const [mascotCenter, setMascotCenter] = useState({ x: window.innerWidth - 88, y: window.innerHeight - 128 });
  const screenSnapshotRef = useRef<string | null>(null);
  const slipPadRef = useRef<HTMLDivElement | null>(null);

  const panel = useDraggable({
    storageKey: 'laava.panel.position',
    size: PANEL_SIZE,
    defaultPosition: { x: (window.innerWidth - PANEL_SIZE.w) / 2, y: 48 },
  });

  /** A user asked for the panel: open it and put the cursor in the composer. */
  const openPanel = useCallback(() => {
    setEverOpened(true);
    dispatch({ type: 'open' });
    setFocusRequest((n) => n + 1);
  }, []);

  // Pre-cache the (simulated) desktop image for ambient screen context.
  useEffect(() => {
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
  const handleCaptureScreen = useCallback(async () => screenSnapshotRef.current, []);

  // Live lesson: lesson updates re-render only the card and the job status;
  // this host listens just to open the card when a new lesson starts drawing.
  const [lesson] = useState(() => new LessonController());
  const lessonState = useLesson(lesson);
  useEffect(() => {
    let openedFor = 0;
    return lesson.subscribe(() => {
      const { id, status } = lesson.getSnapshot();
      if (status === 'drawing' && id !== openedFor) {
        openedFor = id;
        setSlipPadOpen(true);
      }
    });
  }, [lesson]);
  const startLesson = useCallback((history: Parameters<LessonController['start']>[0]) => lesson.start(history), [lesson]);

  const handleToggleSlipPad = useCallback(() => {
    setSlipPadOpen((prev) => {
      if (!prev && screenSnapshotRef.current && !scannedContext) {
        scanScreenContext(screenSnapshotRef.current).then(setScannedContext);
      }
      return !prev;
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
        if (slipPadRef.current?.contains(document.activeElement)) setSlipPadOpen(false);
        else if (surface !== 'hidden') dispatch({ type: 'escape' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [surface, openPanel]);

  const capsule = capsuleStatus(conversation, lessonState.status, lessonState.title, companionName);
  const panelVisible = surface === 'expanded';

  return (
    <div className="relative h-screen w-screen select-none overflow-hidden bg-transparent">
      {/* Simulated user desktop (preview) */}
      <div
        className="pointer-events-none absolute inset-0 select-none bg-cover bg-center brightness-95"
        style={{ backgroundImage: `url('/desktop-wallpaper.jpg')` }}
      />

      <DesktopFloatingMascot
        companionName={companionName}
        visible={surface === 'hidden'}
        onPositionChange={setMascotCenter}
        onInteract={openPanel}
        onOpenNotes={handleToggleSlipPad}
      />

      <div ref={slipPadRef}>
        <LaavaSlipPad visible={slipPadOpen} dockPosition={mascotCenter} lesson={lesson} onClose={() => setSlipPadOpen(false)} />
      </div>

      {everOpened && (
        <div
          ref={panel.elementRef}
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
            jobCard={<LessonJobCard lesson={lesson} onShowCard={() => setSlipPadOpen(true)} />}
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
    </div>
  );
};

/** What the capsule says: the conversation first, then the sketch job, then an invitation. */
function capsuleStatus(
  conversation: ConversationMode,
  lessonStatus: ReturnType<LessonController['getSnapshot']>['status'],
  lessonTitle: string | null,
  name: string
): { label: string; tone: CapsuleTone } {
  if (conversation === 'listening') return { label: 'Listening…', tone: 'working' };
  if (conversation === 'thinking') return { label: 'Thinking…', tone: 'working' };
  if (conversation === 'streaming') return { label: 'Replying…', tone: 'working' };
  if (lessonStatus === 'running') return { label: 'Starting a sketch…', tone: 'working' };
  if (lessonStatus === 'drawing') return { label: `Sketching${lessonTitle ? `: ${lessonTitle}` : '…'}`, tone: 'working' };
  if (conversation === 'error') return { label: 'Reply failed. Open to see why.', tone: 'error' };
  if (lessonStatus === 'failed') return { label: "Couldn't sketch that", tone: 'error' };
  if (lessonStatus === 'done') return { label: `Sketch ready${lessonTitle ? `: ${lessonTitle}` : ''}`, tone: 'done' };
  return { label: `Ask ${name}`, tone: 'idle' };
}

export default DesktopCompanion;
