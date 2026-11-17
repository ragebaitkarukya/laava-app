import React, { useState, useRef, useEffect, useCallback } from 'react';
import { AlertCircle } from 'lucide-react';
import { brainService, isVoiceUsedUp, newTurn } from '../../lib/freellmapi';
import { CHAT_ROUTES, MARKING_CHAT_ROUTES } from '../../lib/model-routes';
import { questionOnScreen, type Look } from '../../lib/screen-marks/look';
import { MarkSession, type PointAt } from '../../lib/screen-marks/session';
import { withoutMarks } from '../../lib/screen-marks/marks';
import { isDesktopShell, readScreenFacts } from '../../lib/desktop-shell';
import { asksAboutScreen, describeScreen } from '../../lib/screen-facts';
import { asksForScreenInk } from '../../lib/presentation-policy';
import { asksForAction, claimsAction, NO_ACTION_NOTE, NOTHING_DONE } from '../../lib/agents/action-claims';
import { TypingDots } from './TypingDots';
import { focusArea, FOCUS_NOTE, useFocusArea, type Area } from '../../lib/focus-area';
import type { ConversationMode } from '../../lib/assistant-surface';
import type { AgentHub, AgentJob } from '../../lib/agents/agent-hub';
import { mayBeTask } from '../../lib/agents/integrations';
import { settingsStore } from '../../lib/settings';
import { AgentJobCard } from '../agents/AgentJobCard';
import { JobTrack } from '../agents/JobTrack';
import { loadConversation, recentForModels, saveConversation, type SavedEntry } from '../../lib/chat-history';
import { LaavaComposer } from './LaavaComposer';
import { SafeMarkdown } from './SafeMarkdown';
import { isLongAnswer, LongAnswer } from './LongAnswer';
import { asksFor3D, builds3D, hideOffer, NO_TO_OFFER, takeOffer, YES_TO_OFFER } from '../../lib/scene3d/offer';
import { quietSpeaker, speaker } from '../../lib/voice/app-speaker';
import { shownWhileArriving, textBlocks, typingMs } from '../../lib/chat-blocks';
import { asksForResearch, CHROME_NEEDED, researchNeedsChrome } from '../../lib/chrome';
import { ChromeSetupCard } from './ChromeSetupCard';
import { installUpdate, useUpdateState } from '../../lib/updates';
import { asksToTeach, teach } from '../../lib/teach/teach';
import { askTutor } from '../../lib/teach/ask';
import type { NotesPad } from '../../lib/lesson-controller';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  /** The reply is about a thing worth turning round: "Make it in 3D?" is asked under it, until answered. */
  offer3d?: boolean;
  /** Research needs the AskLaava extension in Chrome first: the steps are shown under the reply; this is what to research once it is added. */
  chromeSetup?: string;
  /** A newer AskLaava is ready (this version): the note says so, with the button to update. */
  updateTo?: string;
}

/**
 * What the conversation holds: messages, the places where a background agent was started (shown as its card),
 * and, in a chat restored from history, those jobs as they had ended.
 */
type ConversationEntry = ChatMessage | { id: string; agentJobId: number } | { id: string; job: AgentJob };

/** A job from a restored chat is over: its card needs no hub (nothing to stop, nothing still running beside it). */
const ENDED: AgentHub = { stop: () => {}, getSnapshot: () => [] } as unknown as AgentHub;

interface LaavaCompanionChatProps {
  companionName?: string;
  userProfile?: { name?: string; context?: string };
  /** A picture of the screen, or of the part of it the user marked. */
  onCaptureScreen?: (area: Area | null) => Promise<string | null>;
  /**
   * A look at the screen that also reads its words (desktop only): with it, the reply may mark the screen.
   * Null when the screen could not be read; the picture from onCaptureScreen is then used as before.
   */
  onLookAtScreen?: (area: Area | null) => Promise<Look | null>;
  /** Finds things without words in the look's picture, for marks that describe them. */
  onPointAt?: (look: Look) => PointAt;
  /** Called with the conversation (ending in the new user message) each time the user sends. */
  /** A sketch may be wanted for the latest message. `seen`: for a question about the screen, the answer given (what was on it). */
  onUserMessage?: (history: { role: 'user' | 'assistant'; content: string }[], seen?: string, turn?: string) => void;
  onConversationModeChange?: (mode: ConversationMode) => void;
  /** Rendered after the conversation: status of a background job (the sketch). */
  jobCard?: React.ReactNode;
  /** Runs background agents. A message that is a task for one gets an agent (and its card) instead of a chat reply. */
  agents: AgentHub;
  /** Changes when the user explicitly opens the panel; the composer takes focus then (and only then). */
  focusRequest?: number;
  /**
   * A message to send on the user's behalf (a follow-up chip on a card, or what the user said with Alt + Space); a
   * new id sends it once. `spoken`: it was said aloud, so the reply is said aloud too (and written, as always).
   */
  askRequest?: { id: number; text: string; spoken?: boolean };
  /** The user said yes to "Make it in 3D?": build what the conversation (ending in their yes) is about. */
  onMake3D?: (history: { role: 'user' | 'assistant'; content: string }[], turn: string) => void;
  /**
   * "Make it in 3D?" was asked under a reply: `answer` answers it (as the buttons under the reply do), so the island
   * can ask it too. Null: it has been answered, or asked anew.
   */
  onOffer3D?: (answer: ((yes: boolean) => void) | null) => void;
  /** Teach mode: the SlipPad that a lesson's notes are written on, a line at a time. */
  onTeachNotes?: (title: string, question: string) => NotesPad;
}

const CHAT_MAX_TOKENS = 500;
/** A question about the screen: once this much of the answer's finished sentences is in, the sketch starts from it. */
const SKETCH_AFTER_CHARS = 90;
/** A reply that may mark the screen has its mark lines to write before it. */
const MARKING_MAX_TOKENS = 1000;

/** The reply as shown in the chat: its mark lines taken out (and the last of them handed to the pen). */
function finishMarks(whole: string, marks: MarkSession): string {
  marks.end();
  return withoutMarks(whole);
}

/** "Make it in 3D?" under a reply: a white yes and a quiet no, as AskLaava asks for any OK. */
function Offer3D({ onAnswer }: { onAnswer: (yes: boolean) => void }) {
  return (
    <div className="laava-enter mt-2 flex items-center gap-2 text-[12.5px] text-[var(--laava-muted)]" data-offer-3d>
      <span>Make it in 3D?</span>
      <button type="button" className="laava-doc-copy" onClick={() => onAnswer(true)}>
        Yes
      </button>
      <button type="button" className="laava-doc-show" onClick={() => onAnswer(false)}>
        No
      </button>
    </div>
  );
}

/** Within this many px of the bottom counts as "following the conversation". */
const STICK_THRESHOLD = 48;

/** Where the last finished sentence of a reply that is still arriving ends (0 when none has finished yet). */
function endOfLastSentence(text: string): number {
  let end = 0;
  for (const match of text.matchAll(/[.!?](?=\s)|\n/g)) end = match.index + 1;
  return end;
}

export const LaavaCompanionChat: React.FC<LaavaCompanionChatProps> = ({
  companionName = 'AskLaava',
  userProfile,
  onCaptureScreen,
  onLookAtScreen,
  onPointAt,
  onUserMessage,
  onConversationModeChange,
  jobCard,
  agents,
  focusRequest,
  askRequest,
  onMake3D,
  onOffer3D,
  onTeachNotes,
}) => {
  // One conversation for good: every message is still there when AskLaava starts again (no History, no New chat).
  const [messages, setMessages] = useState<ConversationEntry[]>(() => loadConversation());
  // The conversation as it is now, for an answer that comes from outside the chat (the island's "Make it in 3D?").
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingDelta, setStreamingDelta] = useState('');
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  /** Agents could not be asked about the last message (their model was busy), so it was answered as chat. */
  const [agentsBusy, setAgentsBusy] = useState(false);
  /** This month's voice messages are used (the route said so): spoken questions are answered in writing, with this note. */
  const voiceUsedUp = useRef(false);
  const voiceNoteText = useRef('');
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [listening, setListening] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const streamedTextRef = useRef('');
  /**
   * A newer AskLaava is ready (owner, 2026-11-16: people miss the update in Settings): after the next reply the chat
   * says so, once per version, with the button to update right there.
   */
  const update = useUpdateState();
  const updateNow = useRef(update);
  updateNow.current = update;
  const updateToldFor = useRef<string | null>(null);
  const updateNote = (): ChatMessage[] => {
    const u = updateNow.current;
    if (u.status !== 'ready' || updateToldFor.current === u.version) return [];
    updateToldFor.current = u.version;
    return [{ id: `assistant-update-${u.version}`, role: 'assistant', content: `Psst: a newer me (AskLaava ${u.version}) is ready. Updating takes a few seconds, and I'll be right back.`, timestamp: Date.now() + 1, updateTo: u.version }];
  };

  /** The newest reply's short messages, shown one by one: how many are showing so far. */
  const [reveal, setReveal] = useState<{ id: string; shown: number } | null>(null);
  useEffect(() => {
    if (!reveal) return;
    const msg = messages.find((m) => m.id === reveal.id);
    const blocks = msg && 'role' in msg ? textBlocks(msg.content) : [];
    if (reveal.shown >= blocks.length) return;
    const timer = window.setTimeout(() => setReveal({ id: reveal.id, shown: reveal.shown + 1 }), typingMs(blocks[reveal.shown]));
    return () => window.clearTimeout(timer);
  }, [reveal, messages]);

  /** Jobs started by a spoken message: what each did is said aloud when it ends, in the job's own words. */
  const spokenJobs = useRef(new Set<number>());
  useEffect(
    () =>
      agents.on('finished', (job) => {
        // A job that stopped because research needs Chrome: the steps to add it, under its card.
        if (job.needs === 'chrome') setMessages((prev) => [...prev, { id: `assistant-chrome-${job.id}`, role: 'assistant', content: CHROME_NEEDED, timestamp: Date.now(), chromeSetup: job.request }]);
        if (!spokenJobs.current.delete(job.id) || job.status === 'stopped' || !job.result) return;
        // Read aloud, the result is a voice message of its own (when there are any left).
        speaker.begin(newTurn());
        speaker.push(job.result.split('\n').slice(0, 3).join(' '));
        speaker.end();
      }),
    [agents]
  );

  const mode: ConversationMode = listening
    ? 'listening'
    : isStreaming
      ? streamingDelta
        ? 'streaming'
        : 'thinking'
      : errorNotice
        ? 'error'
        : 'idle';
  useEffect(() => onConversationModeChange?.(mode), [mode, onConversationModeChange]);

  useEffect(() => {
    if (focusRequest) textareaRef.current?.focus();
  }, [focusRequest]);

  // Follow new content (messages, streamed text, the job card growing) only while the reader is at the bottom.
  const contentRef = useRef<HTMLDivElement>(null);
  /** Where following last put the view (null until it has, and again after each message sent). */
  const followedToRef = useRef<number | null>(null);
  useEffect(() => {
    const el = scrollRef.current;
    const content = contentRef.current;
    if (!el || !content) return;
    const follow = () => {
      if (!stickToBottomRef.current) return;
      // The view has moved up since it was last put at the bottom, and is not at the bottom now: the reader scrolled
      // up, and their scroll event has not arrived yet (it would find the view already pulled back down). Let go.
      const set = followedToRef.current;
      if (set !== null && el.scrollTop < set - 2 && el.scrollHeight - el.scrollTop - el.clientHeight > STICK_THRESHOLD) {
        stickToBottomRef.current = false;
        return;
      }
      el.scrollTop = el.scrollHeight;
      followedToRef.current = el.scrollTop;
    };
    const ro = new ResizeObserver(follow);
    ro.observe(content);
    return () => ro.disconnect();
  }, []);

  // Only the reader moving up lets go of the bottom. Being away from it is not enough: when a job's card grows twice
  // in two frames, the scroll event of the first follow arrives after the second growth and finds the view "not at
  // the bottom", though nobody scrolled (found 2026-11-12: the newest job sat cut off behind the field).
  const lastTopRef = useRef(0);
  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < STICK_THRESHOLD) stickToBottomRef.current = true;
    else if (el.scrollTop < lastTopRef.current) stickToBottomRef.current = false;
    lastTopRef.current = el.scrollTop;
  };

  const sendMessage = async (text: string, base: ConversationEntry[] = messages, spoken = false) => {
    if (!text.trim()) return;
    // One id for what the user said: its reply, its sketch and its 3D model count once together, as one agent message,
    // or as one voice message when the reply is said aloud.
    const turn = newTurn();
    // A spoken question is answered aloud as well as in writing (owner, 2026-11-16); a typed one in writing only, and
    // it quiets whatever was still being said. With this month's voice messages used, a spoken one is written only.
    const voice = spoken && !voiceUsedUp.current;
    if (voice) speaker.begin(turn);
    else speaker.stop();
    setVoiceNote(spoken && !voice ? voiceNoteText.current : null);
    setErrorNotice(null);
    setAgentsBusy(false);
    stickToBottomRef.current = true;
    followedToRef.current = null;

    // A short yes or no to "Make it in 3D?" under the last reply is answered here: no model is asked to reply.
    const last = base[base.length - 1];
    if (last && 'role' in last && last.offer3d && text.trim().split(/\s+/).length <= 5 && (YES_TO_OFFER.test(text) || NO_TO_OFFER.test(text))) {
      answerOffer(last, YES_TO_OFFER.test(text), text, base);
      return;
    }

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: Date.now(),
    };
    const newHistory = [...base, userMsg];
    setMessages(newHistory);
    setIsStreaming(true);
    setStreamingDelta('');
    streamedTextRef.current = '';

    const abortController = new AbortController();
    abortControllerRef.current = abortController;
    // An agent's entry reaches the models as a note of what it was asked and what came of it.
    // The models hear the latest part of the conversation (it is one conversation for good, and grows).
    const historyPayload = recentForModels(newHistory).map((m) =>
      'agentJobId' in m
        ? { role: 'assistant' as const, content: agents.describe(m.agentJobId) }
        : 'job' in m
          ? { role: 'assistant' as const, content: `(Background agent, ${m.job.status}. Task: "${m.job.request}".${m.job.result ? ` Outcome: ${m.job.result}` : ''})` }
          : { role: m.role, content: m.content }
    );

    // "Teach me": a short spoken lesson on what is on the screen (or the part marked), marking it and writing notes on
    // the SlipPad in turn; always said aloud, and written here too, however it was asked (owner, 2026-11-16).
    if (onTeachNotes && asksToTeach(text)) {
      await teachLesson(text, turn, abortController);
      return;
    }

    // A message that sounded like a request to do something, and that no agent took: chat answers it,
    // but chat cannot act, so its reply is checked before it is shown (see action-claims.ts).
    let unhandledAsk: keyof typeof NOTHING_DONE | null = null;

    // Research runs in the user's own Chrome: a plain ask for it, with the extension not added, is answered with how to
    // add it, before any agent starts (so it costs no agent message).
    if (settingsStore.get().agentsEnabled && asksForResearch(text) && (await researchNeedsChrome())) {
      if (abortController.signal.aborted) return;
      abortControllerRef.current = null;
      setIsStreaming(false);
      if (voice) speaker.push(CHROME_NEEDED);
      speaker.end();
      setMessages((prev) => [...prev, { id: `assistant-${Date.now()}`, role: 'assistant', content: CHROME_NEEDED, timestamp: Date.now(), chromeSetup: text }]);
      return;
    }

    // A task goes to a background agent, which answers with its card; the chat is free again at once.
    // Drawing or writing on the screen is the screen pen's work, even when it says "write": never an agent's. So is a 3D model.
    if (settingsStore.get().agentsEnabled && mayBeTask(text) && !asksForScreenInk(text) && !builds3D(text)) {
      const check = await agents.tryStart(text, { history: historyPayload.slice(0, -1), signal: abortController.signal });
      if (abortController.signal.aborted) return;
      if (check.job !== null) {
        const jobIds = check.jobs;
        abortControllerRef.current = null;
        setIsStreaming(false);
        // A message that asked for several separate things has a card for each, all working at once.
        setMessages((prev) => [...prev, ...jobIds.map((jobId) => ({ id: `agent-${jobId}`, agentJobId: jobId }))]);
        if (voice) for (const jobId of jobIds) spokenJobs.current.add(jobId);
        speaker.end();
        return;
      }
      if (check.because === 'used-up') {
        abortControllerRef.current = null;
        setIsStreaming(false);
        setMessages((prev) => [...prev, { id: `assistant-${Date.now()}`, role: 'assistant', content: check.message, timestamp: Date.now() }]);
        if (voice) speaker.push(check.message);
        speaker.end();
        return;
      }
      setAgentsBusy(check.because === 'unavailable');
      // Only a request to act is held and checked; a question that merely looked like a job is simply answered.
      unhandledAsk = asksForAction(text) ? check.because : null;
    }
    const held = unhandledAsk !== null;
    const shown = (reply: string) => (unhandledAsk && claimsAction(reply) ? NOTHING_DONE[unhandledAsk] : reply);
    let heldText = '';
    let claimed = false;

    // The picture of the screen goes only with a question about what is on it; the window titles (below) go always.
    // A part of the screen the user marked is always looked at: that is what marking it is for.
    const marked = focusArea.get();
    let isVisualQuery = marked !== null || asksAboutScreen(text);
    // A question that does not say "this" or "screen" can still be about what is on it ("what are encoder and
    // decoder stacks?" with that paper open). On the desktop the screen's words are read here, on this PC, and the
    // question counts as one about the screen when the words it is about are there; otherwise nothing is sent.
    let peeked: Look | null = null;
    if (!isVisualQuery && onLookAtScreen && isDesktopShell) {
      try {
        const look = await onLookAtScreen(null);
        if (look && questionOnScreen(text, look.words)) {
          peeked = look;
          isVisualQuery = true;
        }
      } catch (err) {
        console.warn('Reading the screen failed:', err);
      }
      if (abortController.signal.aborted) return;
    }

    // The sketch request runs alongside this reply. For a question about the screen it waits for the reply instead:
    // the drawing model never sees the screen, so the answer is what tells it what was there.
    if (!isVisualQuery) onUserMessage?.(historyPayload, undefined, turn);

    let ambientScreen: string | undefined;
    // On the desktop the look also reads every word on the screen with its box, so the reply can mark the screen.
    let marks: MarkSession | null = null;
    if (onLookAtScreen && isVisualQuery) {
      try {
        const look = peeked ?? (await onLookAtScreen(marked));
        if (look) {
          ambientScreen = look.image;
          marks = new MarkSession(look, onPointAt?.(look) ?? null);
        }
      } catch (err) {
        console.warn('Looking at the screen failed:', err);
      }
    }
    if (!ambientScreen && onCaptureScreen && isVisualQuery) {
      try {
        ambientScreen = (await onCaptureScreen(marked)) ?? undefined;
      } catch (err) {
        console.warn('Ambient screen capture skipped:', err);
      }
    }

    // A question about the screen gets its sketch once, from the first of the answer that says what was there.
    let sketchStarted = false;
    const startSketch = (seen: string) => {
      if (sketchStarted) return;
      sketchStarted = true;
      onUserMessage?.(historyPayload, seen, turn);
    };

    // What Windows says is open and playing: how a video's title is known without reading it off a picture.
    const screenFacts = describeScreen(await readScreenFacts(), isVisualQuery);
    if (abortController.signal.aborted) return;

    // The reply, said aloud (one voice message) or written only (one agent message). Asked aloud with this month's
    // voice messages used, it is asked again to be written, and the chat says why.
    const reply = (aloud: boolean): Promise<void> => brainService.streamChat(historyPayload, {
      turn,
      voice: aloud,
      routes: marks ? MARKING_CHAT_ROUTES : CHAT_ROUTES,
      maxTokens: marks ? MARKING_MAX_TOKENS : CHAT_MAX_TOKENS,
      marksListing: marks?.listing,
      userProfile,
      // Stand-in screen description for the browser preview only; on the desktop the real screenshot speaks for itself.
      activeWindow: isVisualQuery && !isDesktopShell ? 'Visual Studio Code / Active Workspace' : undefined,
      screenContext: isVisualQuery && !isDesktopShell ? 'User requested visual feedback on active workspace.' : undefined,
      screenSnapshot: ambientScreen,
      screenFacts: screenFacts || undefined,
      turnNote: [held ? NO_ACTION_NOTE : '', marked && ambientScreen ? FOCUS_NOTE : ''].filter(Boolean).join(' ') || undefined,
      signal: abortController.signal,
      callbacks: {
        onToken: (piece) => {
          // Mark lines are drawn on the screen, never shown in the chat.
          const delta = marks ? marks.push(piece) : piece;
          if (!delta) return;
          if (!held) {
            if (aloud) speaker.push(delta);
            streamedTextRef.current += delta;
            // A question about the screen: the sketch starts as soon as the reply's first sentences say what was there,
            // not when the whole reply is in (owner, 2026-11-16: the SlipPad came 7 to 8 seconds after the voice).
            if (isVisualQuery) {
              const said = streamedTextRef.current.slice(0, endOfLastSentence(streamedTextRef.current));
              if (said.length >= SKETCH_AFTER_CHARS) startSketch(said);
            }
            // The 3D offer's mark is for the app, never shown.
            setStreamingDelta(hideOffer(streamedTextRef.current));
            return;
          }
          // A reply that has to be checked is shown a finished sentence at a time, each one checked first:
          // a false "Closed it" must never be on screen, not even while the reply is arriving.
          heldText += delta;
          if (claimed) return;
          const checked = heldText.slice(0, endOfLastSentence(heldText));
          if (claimsAction(checked)) {
            claimed = true;
            streamedTextRef.current = '';
            setStreamingDelta('');
          } else if (checked.length > streamedTextRef.current.length) {
            streamedTextRef.current = checked;
            setStreamingDelta(checked);
          }
        },
        onComplete: (whole) => {
          // Asked for 3D in so many words, it is being built already: no offer then.
          const { text: fullText, offer } = takeOffer(marks ? finishMarks(whole, marks) : whole);
          setIsStreaming(false);
          setStreamingDelta('');
          streamedTextRef.current = '';
          const offer3d = offer && Boolean(onMake3D) && !asksFor3D(text);
          const reply: ChatMessage = { id: `assistant-${Date.now()}`, role: 'assistant', content: shown(fullText), timestamp: Date.now(), ...(offer3d ? { offer3d } : {}) };
          // Its first message was already showing as it arrived; the rest follow one by one.
          if (textBlocks(reply.content).length > 1) setReveal({ id: reply.id, shown: 1 });
          setMessages((prev) => [...prev, reply, ...updateNote()]);
          // A reply that had to be checked first is said only once it is whole and checked.
          if (aloud && held) speaker.push(reply.content);
          speaker.end();
          // The island asks it too (it shows only while the chat is not in front): answered there, it is answered here.
          onOffer3D?.(offer3d ? (yes) => answerOffer(reply, yes, yes ? 'Yes, make it in 3D' : null, messagesRef.current) : null);
          // The sketch model hears what was said and what was marked on the screen, so it draws only what the marks do not show.
          if (isVisualQuery && fullText.trim()) startSketch([shown(fullText), marks?.summary() ?? ''].filter(Boolean).join('\n\n'));
        },
        onError: (err) => {
          speaker.stop();
          if (aloud && isVoiceUsedUp(err)) {
            voiceUsedUp.current = true;
            voiceNoteText.current = err.message;
            setVoiceNote(err.message);
            void reply(false);
            return;
          }
          setIsStreaming(false);
          setStreamingDelta('');
          setErrorNotice(err.message || 'Connection interrupted.');
        },
      },
    });
    await reply(voice);
  };

  /** Teach mode: looks at the screen, asks the tutor, and plays the lesson (voice, marks, notes); its words end up in the chat. */
  async function teachLesson(text: string, turn: string, abortController: AbortController) {
    const signal = abortController.signal;
    // Said aloud while there are voice messages; after that the same lesson, written and quietly paced (owner,
    // 2026-11-16: "everything can be done ... but only in text").
    let aloud = !voiceUsedUp.current;
    const lessonSpeaker = () => (aloud ? speaker : quietSpeaker);
    if (aloud) speaker.begin(turn);
    else {
      speaker.stop();
      setVoiceNote(voiceNoteText.current);
    }
    const marked = focusArea.get();
    let look: Look | null = null;
    try {
      look = (await onLookAtScreen?.(marked)) ?? null;
    } catch (err) {
      console.warn('Looking at the screen failed:', err);
    }
    const image = look?.image ?? (await onCaptureScreen?.(marked).catch(() => null)) ?? null;
    const screenFacts = describeScreen(await readScreenFacts(), true);
    if (signal.aborted) return;
    const marks = look ? new MarkSession(look, onPointAt?.(look) ?? null) : null;
    let said = '';
    let failed: string | null = null;
    const lesson = () =>
      teach(
        {
          ask: (onDelta, s) => askTutor({ question: text, listing: look?.listing ?? '', image, screenFacts: screenFacts || undefined, turn, aloud }, onDelta, s),
          speaker: lessonSpeaker(),
          marks,
          notes: (title) => onTeachNotes!(title, text),
          onSaid: (line) => {
            said = said ? `${said} ${line}` : line;
            streamedTextRef.current = said;
            setStreamingDelta(said);
          },
          signal,
          turn,
        },
        text
      );
    try {
      try {
        await lesson();
      } catch (err) {
        // The month's voice messages are used: the same lesson, written only.
        if (!aloud || !isVoiceUsedUp(err) || said) throw err;
        voiceUsedUp.current = true;
        voiceNoteText.current = (err as Error).message;
        setVoiceNote(voiceNoteText.current);
        speaker.stop();
        aloud = false;
        await lesson();
      }
    } catch (err) {
      if (!signal.aborted) failed = (err as Error).message || "Couldn't start the lesson just now.";
    }
    if (signal.aborted) return;
    abortControllerRef.current = null;
    setIsStreaming(false);
    setStreamingDelta('');
    streamedTextRef.current = '';
    if (failed && !said) setErrorNotice(failed);
    else setMessages((prev) => [...prev, { id: `assistant-${Date.now()}`, role: 'assistant', content: said || "I couldn't find anything on the screen to teach.", timestamp: Date.now() }]);
  }

  /**
   * The answer to "Make it in 3D?" under `offered`: the question goes, and yes builds what the conversation is about.
   * `said`: the words typed or spoken (both are answered in the chat); the No button says nothing.
   */
  function answerOffer(offered: ChatMessage, yes: boolean, said: string | null = yes ? 'Yes, make it in 3D' : null, base: ConversationEntry[] = messages) {
    onOffer3D?.(null);
    const answered = base.map((m) => (m.id === offered.id && 'role' in m ? { ...m, offer3d: false } : m));
    const now = Date.now();
    setMessages(
      said
        ? [...answered, { id: `user-${now}`, role: 'user', content: said, timestamp: now }, { id: `assistant-${now}`, role: 'assistant', content: yes ? 'Building it in 3D.' : 'Okay, no 3D.', timestamp: now + 1 }]
        : answered
    );
    if (!yes) return;
    const conversation = recentForModels(answered).filter((m): m is ChatMessage => 'role' in m).map(({ role, content }) => ({ role, content }));
    onMake3D?.([...conversation, { role: 'user', content: said ?? 'Yes, make it in 3D' }], newTurn());
  }

  const handleSubmit = () => {
    const text = draft;
    setDraft('');
    void sendMessage(text);
  };

  const handleStopStream = useCallback(() => {
    speaker.stop();
    if (!abortControllerRef.current) return;
    abortControllerRef.current.abort();
    abortControllerRef.current = null;
    setIsStreaming(false);
    setStreamingDelta('');
    const partial = streamedTextRef.current;
    streamedTextRef.current = '';
    if (partial) {
      // Keep what was already said; stopping is not deleting.
      setMessages((prev) => [...prev, { id: `assistant-${Date.now()}`, role: 'assistant', content: partial, timestamp: Date.now() }]);
    }
  }, []);

  // A follow-up chip: send it as the user's next message. A reply still streaming is
  // stopped first and what it had said is kept, exactly as the stop button does.
  const lastAskRef = useRef(0);
  useEffect(() => {
    if (!askRequest || askRequest.id === lastAskRef.current) return;
    lastAskRef.current = askRequest.id;
    let base = messages;
    if (abortControllerRef.current && isStreaming) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
      const partial = streamedTextRef.current;
      if (partial) base = [...messages, { id: `assistant-${Date.now()}`, role: 'assistant', content: partial, timestamp: Date.now() }];
    }
    void sendMessage(askRequest.text, base, askRequest.spoken);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fires once per request id, with the conversation as it is then
  }, [askRequest]);

  // Kept on this computer as it changes, with each job as it stands (a job that ends later is saved again then).
  useEffect(() => {
    const save = () =>
      void saveConversation(
        messages.flatMap((m): SavedEntry[] => {
          if (!('agentJobId' in m)) return [m];
          const job = agents.getJob(m.agentJobId);
          return job ? [{ id: m.id, job }] : [];
        })
      );
    save();
    return agents.on('finished', save);
  }, [messages, agents]);

  const hasMessages = messages.length > 0 || isStreaming;
  const markedArea = useFocusArea();

  return (
    <section
      aria-label={companionName}
      className="relative flex h-full w-full flex-col overflow-hidden"
    >
      {/* Conversation */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        aria-label="Conversation"
        role="region"
        className="laava-dots laava-chat-scroll flex flex-1 flex-col overflow-y-auto px-4 py-4"
      >
        <div ref={contentRef} className="flex min-h-full shrink-0 flex-col gap-3">
        {!hasMessages && (
          <div className="my-auto px-6 text-center">
            <h2 className="text-[17px] font-semibold tracking-tight">Say hi.</h2>
            <p className="mt-1 text-[13px] leading-relaxed text-[var(--laava-muted)]">Type or talk. Everything you ask stays here.</p>
          </div>
        )}

        {hasMessages && <div className="mt-auto" />}

        {messages.map((msg) =>
          'job' in msg ? (
            <JobTrack key={msg.id} hub={ENDED} job={msg.job} />
          ) : 'agentJobId' in msg ? (
            <AgentJobCard key={msg.id} hub={agents} jobId={msg.agentJobId} />
          ) : msg.role === 'assistant' && isLongAnswer(msg.content) ? (
            // A long reply is a card to copy or open, not a long scroll (short replies stay messages).
            <div key={msg.id} className="laava-enter flex max-w-[88%] flex-col items-start">
              <LongAnswer text={msg.content} />
              {msg.offer3d && <Offer3D onAnswer={(yes) => answerOffer(msg, yes)} />}
            </div>
          ) : msg.role === 'assistant' ? (
            // Conversation comes as a few short messages, each after its typing dots; a real answer is one message.
            (() => {
              const blocks = textBlocks(msg.content);
              const showing = reveal?.id === msg.id ? Math.min(reveal.shown, blocks.length) : blocks.length;
              return (
                <div key={msg.id} className="flex flex-col items-start gap-1.5">
                  {blocks.slice(0, showing).map((block, i) => (
                    <div key={i} className="laava-enter laava-bubble laava-bubble-in max-w-[88%] rounded-[var(--laava-radius-card)] px-3.5 py-2.5 text-[14px] leading-[1.5]">
                      <SafeMarkdown text={block} />
                    </div>
                  ))}
                  {showing < blocks.length && (
                    <div className="laava-bubble laava-bubble-in rounded-[var(--laava-radius-card)] px-3 py-2">
                      <TypingDots />
                    </div>
                  )}
                  {msg.offer3d && showing >= blocks.length && <Offer3D onAnswer={(yes) => answerOffer(msg, yes)} />}
                  {msg.chromeSetup !== undefined && <ChromeSetupCard request={msg.chromeSetup} onResearch={(request) => void sendMessage(request)} />}
                  {msg.updateTo && (update.status === 'ready' || update.status === 'installing') && 'version' in update && update.version === msg.updateTo && (
                    <button type="button" className="laava-update-chip laava-enter" disabled={update.status === 'installing'} onClick={() => void installUpdate()}>
                      {update.status === 'installing' ? 'Updating…' : `Update to ${update.version}`}
                    </button>
                  )}
                </div>
              );
            })()
          ) : (
            <div key={msg.id} className="laava-enter flex flex-col items-end">
              <div className="laava-bubble laava-bubble-out max-w-[88%] whitespace-pre-wrap rounded-[var(--laava-radius-card)] px-3.5 py-2.5 text-[14px] leading-[1.5]">{msg.content}</div>
            </div>
          )
        )}

        {isStreaming && (
          <div className="flex flex-col items-start">
            <div className={`laava-bubble laava-bubble-in max-w-[88%] rounded-[var(--laava-radius-card)] text-[14px] leading-[1.5] ${streamingDelta ? 'px-3.5 py-2.5' : 'px-3 py-2'}`}>
              {streamingDelta ? <SafeMarkdown text={shownWhileArriving(streamingDelta)} /> : <TypingDots />}
            </div>
          </div>
        )}

        {jobCard}

        {voiceNote && (
          <p role="status" className="rounded-[var(--laava-radius-card)] border border-[var(--laava-border)] px-3 py-2 text-[12px] leading-[1.45] text-[var(--laava-muted)]">
            {voiceNote}
          </p>
        )}

        {agentsBusy && (
          <p role="status" className="rounded-[var(--laava-radius-card)] border border-[var(--laava-border)] px-3 py-2 text-[12px] leading-[1.45] text-[var(--laava-status-warning)]">
            Too many requests just now, so I only answered. If you wanted something done, ask again in a minute.
          </p>
        )}

        {errorNotice && (
          <div role="alert" className="flex items-start gap-2 rounded-[var(--laava-radius-card)] border border-[var(--laava-status-error)]/40 px-3 py-2 text-[13px] text-[var(--laava-status-error)]">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{errorNotice}</span>
          </div>
        )}
        </div>
      </div>

      {/* Announce state changes once, not every streamed token. */}
      <p className="laava-visually-hidden" aria-live="polite">
        {mode === 'thinking' ? `${companionName} is responding.` : mode === 'idle' && messages.length > 0 ? `${companionName} replied.` : ''}
      </p>

      <div className="shrink-0 px-3 pb-2 pt-1">
        {markedArea && (
          <p role="status" className="laava-enter mb-1.5 ml-[52px] inline-flex items-center gap-1.5 rounded-full bg-[color-mix(in_srgb,var(--laava-accent)_22%,transparent)] py-1 pl-2.5 pr-1 text-[11.5px] font-medium text-[var(--laava-accent)]">
            Looking only at the part you marked
            <button type="button" onClick={() => focusArea.set(null)} aria-label="Look at the whole screen again" title="Look at the whole screen again" className="flex size-4 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--laava-accent)_30%,transparent)] text-[10px] leading-none transition-transform duration-150 active:scale-90">
              ✕
            </button>
          </p>
        )}
        <LaavaComposer
          ref={textareaRef}
          draft={draft}
          onDraftChange={setDraft}
          onSubmit={handleSubmit}
          isStreaming={isStreaming}
          onStop={handleStopStream}
          placeholder={`${companionName}…`}
          onListeningChange={setListening}
        />
        <p className="pt-1.5 text-center text-[11px] text-[var(--laava-muted)]">{companionName} is AI and can make mistakes.</p>
      </div>
    </section>
  );
};

export default LaavaCompanionChat;
