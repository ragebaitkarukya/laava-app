import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Minus, X, CornerDownLeft, AlertCircle } from 'lucide-react';
import { brainService } from '../../lib/freellmapi';
import { CHAT_ROUTES } from '../../lib/model-routes';
import { isDesktopShell } from '../../lib/desktop-shell';
import { getTimePeriodInfo, fetchAutonomousGreeting } from '../../lib/greetings';
import type { ConversationMode } from '../../lib/assistant-surface';
import type { AgentHub } from '../../lib/agents/agent-hub';
import { mayBeTask } from '../../lib/agents/integrations';
import { AgentJobCard } from '../agents/AgentJobCard';
import { useAgentJobs } from '../agents/useAgents';
import { LaavaComposer } from './LaavaComposer';
import { SafeMarkdown } from './SafeMarkdown';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

/** What the conversation holds: messages, and the places where a background agent was started (shown as its card). */
type ConversationEntry = ChatMessage | { id: string; agentJobId: number };

interface LaavaCompanionChatProps {
  companionName?: string;
  summonKey?: string;
  userProfile?: { name?: string; context?: string };
  onCaptureScreen?: () => Promise<string | null>;
  /** Called with the conversation (ending in the new user message) each time the user sends. */
  onUserMessage?: (history: { role: 'user' | 'assistant'; content: string }[]) => void;
  onCollapse: () => void;
  onClose: () => void;
  onConversationModeChange?: (mode: ConversationMode) => void;
  /** Spread onto the header so the host can make it a drag handle. */
  headerHandleProps?: React.HTMLAttributes<HTMLDivElement>;
  /** Rendered after the conversation: status of a background job (the sketch). */
  jobCard?: React.ReactNode;
  /** Runs background agents. A message that is a task for one gets an agent (and its card) instead of a chat reply. */
  agents: AgentHub;
  /** Changes when the user explicitly opens the panel; the composer takes focus then (and only then). */
  focusRequest?: number;
  /** A message to send on the user's behalf (a follow-up chip on a card); a new id sends it once. */
  askRequest?: { id: number; text: string };
  /** The panel sits against the top edge of the screen (drops down from it): square top corners, no top border. */
  dockedTop?: boolean;
}

const STARTERS = [
  'Critique this visual craft & spacing',
  'Scaffold a state machine for this flow',
  'Audit rate limits and denial-of-wallet risk',
  "Simplify this logic: teach, don't do",
];

/** Replies are meant to be short (see the persona); this caps a runaway answer and stays inside free-tier output limits. */
const CHAT_MAX_TOKENS = 500;

/** Within this many px of the bottom counts as "following the conversation". */
const STICK_THRESHOLD = 48;

const headerButton =
  'flex size-8 items-center justify-center rounded-full text-[var(--laava-muted)] transition-colors duration-150 hover:bg-[var(--laava-panel-raised)] hover:text-[var(--laava-text)]';

function Mark() {
  return (
    <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-white p-0.5">
      <img src="/logo.png" alt="" className="size-full object-contain" />
    </span>
  );
}

/** "2 agents working" beside the panel title; subscribes on its own so agent progress does not re-render the conversation. */
function AgentCount({ hub }: { hub: AgentHub }) {
  const working = useAgentJobs(hub).filter((job) => job.status === 'running').length;
  if (working === 0) return null;
  return <span className="truncate text-[12px] text-[var(--laava-status-working)]">· {working === 1 ? '1 agent working' : `${working} agents working`}</span>;
}

function TypingDots() {
  return (
    <span className="inline-flex items-center gap-1" aria-hidden>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="size-1.5 rounded-full bg-[var(--laava-muted)] animate-pulse"
          style={{ animationDelay: `${i * 160}ms` }}
        />
      ))}
    </span>
  );
}

export const LaavaCompanionChat: React.FC<LaavaCompanionChatProps> = ({
  companionName = 'AskLaava',
  summonKey = 'Alt + Space',
  userProfile,
  onCaptureScreen,
  onUserMessage,
  onCollapse,
  onClose,
  onConversationModeChange,
  headerHandleProps,
  jobCard,
  agents,
  focusRequest,
  askRequest,
  dockedTop = false,
}) => {
  const [messages, setMessages] = useState<ConversationEntry[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingDelta, setStreamingDelta] = useState('');
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  /** Agents could not be asked about the last message (their model was busy), so it was answered as chat. */
  const [agentsBusy, setAgentsBusy] = useState(false);
  const [draft, setDraft] = useState('');
  const [listening, setListening] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const streamedTextRef = useRef('');

  // Greeting for the empty state, generated once per conversation.
  const resolvedUserName = userProfile?.name?.trim() || 'GC';
  const timeInfo = useMemo(() => getTimePeriodInfo(resolvedUserName), [resolvedUserName]);
  const [greetingSubtitle, setGreetingSubtitle] = useState(timeInfo.defaultThought);
  useEffect(() => {
    let cancelled = false;
    fetchAutonomousGreeting(resolvedUserName).then((thought) => {
      if (!cancelled && thought) setGreetingSubtitle(thought);
    });
    return () => {
      cancelled = true;
    };
  }, [resolvedUserName]);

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
  useEffect(() => {
    const el = scrollRef.current;
    const content = contentRef.current;
    if (!el || !content) return;
    const follow = () => {
      if (stickToBottomRef.current) el.scrollTop = el.scrollHeight;
    };
    const ro = new ResizeObserver(follow);
    ro.observe(content);
    return () => ro.disconnect();
  }, []);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (el) stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_THRESHOLD;
  };

  const sendMessage = async (text: string, base: ConversationEntry[] = messages) => {
    if (!text.trim()) return;
    setErrorNotice(null);
    setAgentsBusy(false);
    stickToBottomRef.current = true;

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
    const historyPayload = newHistory.map((m) => ('agentJobId' in m ? { role: 'assistant' as const, content: agents.describe(m.agentJobId) } : { role: m.role, content: m.content }));

    // A task goes to a background agent, which answers with its card; the chat is free again at once.
    if (mayBeTask(text)) {
      const check = await agents.tryStart(text, { history: historyPayload.slice(0, -1), signal: abortController.signal });
      if (abortController.signal.aborted) return;
      if (check.job !== null) {
        const jobId = check.job;
        abortControllerRef.current = null;
        setIsStreaming(false);
        setMessages((prev) => [...prev, { id: `agent-${jobId}`, agentJobId: jobId }]);
        return;
      }
      setAgentsBusy(check.because === 'unavailable');
    }

    // Only send the screen when the user is asking about something on it.
    const isVisualQuery = /look|screen|wallpaper|code|design|ui|error|bug|wrong|see|review|critique|check|help|inspect|diagram|fix|page/i.test(text);

    // The sketch request runs alongside this reply.
    onUserMessage?.(historyPayload);

    let ambientScreen: string | undefined;
    if (onCaptureScreen && isVisualQuery) {
      try {
        ambientScreen = (await onCaptureScreen()) ?? undefined;
      } catch (err) {
        console.warn('Ambient screen capture skipped:', err);
      }
    }

    await brainService.streamChat(historyPayload, {
      routes: CHAT_ROUTES,
      maxTokens: CHAT_MAX_TOKENS,
      userProfile,
      // Stand-in screen description for the browser preview only; on the desktop the real screenshot speaks for itself.
      activeWindow: isVisualQuery && !isDesktopShell ? 'Visual Studio Code / Active Workspace' : undefined,
      screenContext: isVisualQuery && !isDesktopShell ? 'User requested visual feedback on active workspace.' : undefined,
      screenSnapshot: ambientScreen,
      signal: abortController.signal,
      callbacks: {
        onToken: (delta) => {
          streamedTextRef.current += delta;
          setStreamingDelta(streamedTextRef.current);
        },
        onComplete: (fullText) => {
          setIsStreaming(false);
          setStreamingDelta('');
          setMessages((prev) => [...prev, { id: `assistant-${Date.now()}`, role: 'assistant', content: fullText, timestamp: Date.now() }]);
        },
        onError: (err) => {
          setIsStreaming(false);
          setStreamingDelta('');
          setErrorNotice(err.message || 'Connection interrupted.');
        },
      },
    });
  };

  const handleSubmit = () => {
    const text = draft;
    setDraft('');
    void sendMessage(text);
  };

  const handleStopStream = useCallback(() => {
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
    void sendMessage(askRequest.text, base);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fires once per request id, with the conversation as it is then
  }, [askRequest]);

  const hasMessages = messages.length > 0 || isStreaming;
  const statusText = {
    idle: null,
    thinking: 'Thinking…',
    streaming: 'Replying…',
    listening: 'Listening…',
    error: 'Something went wrong',
  }[mode];

  return (
    <section
      aria-label={companionName}
      className={`laava-surface flex h-full w-full flex-col overflow-hidden rounded-[var(--laava-radius-panel)] border border-[var(--laava-border)] bg-[var(--laava-panel)] shadow-[var(--laava-shadow-panel)] ${dockedTop ? 'rounded-t-none border-t-0' : ''}`}
    >
      {/* Header: drag handle + status + collapse / close */}
      <div
        {...headerHandleProps}
        className={`flex h-12 shrink-0 items-center gap-2 border-b border-[var(--laava-border)] pl-4 pr-2 ${headerHandleProps?.className ?? ''}`}
      >
        <Mark />
        <span className="text-[13px] font-semibold tracking-tight">{companionName}</span>
        {statusText && <span className="truncate text-[12px] text-[var(--laava-muted)]">· {statusText}</span>}
        {!statusText && <AgentCount hub={agents} />}
        <span className="ml-auto hidden rounded-md border border-[var(--laava-border)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--laava-muted)] sm:inline">
          {summonKey}
        </span>
        <button type="button" onClick={onCollapse} className={headerButton} aria-label="Collapse to capsule (Esc)" title="Collapse (Esc)">
          <Minus className="size-4" />
        </button>
        <button type="button" onClick={onClose} className={headerButton} aria-label={`Hide ${companionName}`} title="Hide">
          <X className="size-4" />
        </button>
      </div>

      {/* Conversation */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        aria-label="Conversation"
        role="region"
        className="laava-dots flex flex-1 flex-col overflow-y-auto px-4 py-4"
      >
        <div ref={contentRef} className="flex min-h-full shrink-0 flex-col gap-3">
        {!hasMessages && (
          <div className="my-auto flex flex-col items-center px-2 text-center">
            <h2 className="mb-1 text-[22px] font-semibold tracking-tight">{timeInfo.timeGreeting}</h2>
            <p className="mb-5 text-[14px] leading-relaxed text-[var(--laava-muted)]">{greetingSubtitle}</p>
            <div className="grid w-full grid-cols-1 gap-2 text-left">
              {STARTERS.map((starter) => (
                <button
                  key={starter}
                  type="button"
                  onClick={() => void sendMessage(starter)}
                  className="group flex items-center justify-between rounded-[var(--laava-radius-card)] border border-[var(--laava-border)] bg-[var(--laava-panel-raised)] px-3 py-2.5 text-[13px] text-[var(--laava-text)] transition-colors duration-150 hover:border-[var(--laava-border-strong)]"
                >
                  <span>{starter}</span>
                  <CornerDownLeft className="size-3.5 text-[var(--laava-muted)] opacity-0 transition-opacity duration-150 group-hover:opacity-100" />
                </button>
              ))}
            </div>
          </div>
        )}

        {hasMessages && <div className="mt-auto" />}

        {messages.map((msg) =>
          'agentJobId' in msg ? (
            <AgentJobCard key={msg.id} hub={agents} jobId={msg.agentJobId} />
          ) : (
            <div key={msg.id} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
              <div
                className={`max-w-[88%] rounded-[var(--laava-radius-card)] px-3.5 py-2.5 text-[14px] leading-[1.5] ${
                  msg.role === 'user' ? 'laava-bubble laava-bubble-out whitespace-pre-wrap' : 'laava-bubble laava-bubble-in'
                }`}
              >
                {msg.role === 'assistant' ? <SafeMarkdown text={msg.content} /> : msg.content}
              </div>
            </div>
          )
        )}

        {isStreaming && (
          <div className="flex flex-col items-start">
            <div className={`laava-bubble laava-bubble-in max-w-[88%] rounded-[var(--laava-radius-card)] text-[14px] leading-[1.5] ${streamingDelta ? 'px-3.5 py-2.5' : 'px-3 py-2'}`}>
              {streamingDelta ? <SafeMarkdown text={streamingDelta} /> : <TypingDots />}
            </div>
          </div>
        )}

        {jobCard}

        {agentsBusy && (
          <p role="status" className="rounded-[var(--laava-radius-card)] border border-[var(--laava-border)] px-3 py-2 text-[12px] leading-[1.45] text-[var(--laava-status-warning)]">
            Agents are busy right now (the free model service hit its limit), so this was answered as a normal message. If you wanted something done, ask again in a minute.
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
