import React, { useState, useRef, useEffect } from 'react';
import { PromptInput } from '../ui/ai-chat-input';
import { brainService } from '../../lib/freellmapi';
import { AlertCircle, CornerDownLeft, Square } from 'lucide-react';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  effort?: 'Low' | 'Medium' | 'Max Effort';
  attachments?: { name: string; url: string }[];
}

interface LaavaCompanionChatProps {
  companionName?: string;
  summonKey?: string;
  userProfile?: { name?: string; context?: string };
  onClose: () => void;
  onMinimize?: () => void;
  domRef?: React.Ref<HTMLDivElement>;
  style?: React.CSSProperties;
  className?: string;
}

export const LaavaCompanionChat: React.FC<LaavaCompanionChatProps> = ({
  companionName = 'Laava',
  summonKey = 'Alt + Space',
  userProfile,
  onClose,
  onMinimize,
  domRef,
  style,
  className = '',
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingDelta, setStreamingDelta] = useState('');
  const [activeEffort, setActiveEffort] = useState<'Low' | 'Medium' | 'Max Effort'>('Medium');
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  const chatContainerRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const handleMinimize = onMinimize || onClose;

  // Auto-scroll to bottom of conversation as tokens stream
  useEffect(() => {
    if (chatContainerRef.current) {
      chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
    }
  }, [messages, streamingDelta]);

  // Global ESC key listener to minimize back to mascot
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isStreaming) {
        handleMinimize();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleMinimize, isStreaming]);

  const handleSendMessage = async (
    text: string,
    meta: { effort: 'Low' | 'Medium' | 'Max Effort'; attachments: File[]; tokenLimit: number }
  ) => {
    if (!text.trim() && meta.attachments.length === 0) return;
    setErrorNotice(null);
    setActiveEffort(meta.effort);

    const attachmentPreviews = meta.attachments.map((f) => ({
      name: f.name,
      url: URL.createObjectURL(f),
    }));

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: Date.now(),
      effort: meta.effort,
      attachments: attachmentPreviews,
    };

    const newHistory = [...messages, userMsg];
    setMessages(newHistory);
    setIsStreaming(true);
    setStreamingDelta('');

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    // Convert for brain service
    const historyPayload = newHistory.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    await brainService.streamChat(historyPayload, {
      model: 'auto',
      userProfile,
      signal: abortController.signal,
      callbacks: {
        onToken: (delta) => {
          setStreamingDelta((prev) => prev + delta);
        },
        onComplete: (fullText) => {
          setIsStreaming(false);
          setStreamingDelta('');
          setMessages((prev) => [
            ...prev,
            {
              id: `assistant-${Date.now()}`,
              role: 'assistant',
              content: fullText,
              timestamp: Date.now(),
              effort: meta.effort,
            },
          ]);
        },
        onError: (err) => {
          setIsStreaming(false);
          setStreamingDelta('');
          setErrorNotice(err.message || 'Connection interrupted.');
        },
      },
    });
  };

  const handleStopStream = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
      setIsStreaming(false);
      if (streamingDelta) {
        setMessages((prev) => [
          ...prev,
          {
            id: `assistant-${Date.now()}`,
            role: 'assistant',
            content: streamingDelta,
            timestamp: Date.now(),
            effort: activeEffort,
          },
        ]);
      }
      setStreamingDelta('');
    }
  };

  const hasMessages = messages.length > 0 || isStreaming;

  return (
    <div
      ref={domRef}
      style={style}
      className={`relative z-40 w-full max-w-[680px] h-[580px] max-h-[88vh] rounded-[28px] bg-white/80 backdrop-blur-3xl border border-white/90 ring-1 ring-black/[0.08] shadow-[0_24px_70px_rgba(0,0,0,0.14),0_1px_3px_rgba(0,0,0,0.05)] flex flex-col overflow-hidden text-neutral-900 select-none ${className}`}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Sleek Minimal macOS-Style Header */}
      <div className="h-11 px-4 flex items-center justify-between border-b border-black/[0.04] bg-white/40 shrink-0">
        {/* Left: macOS Traffic Light Buttons */}
        <div className="flex items-center gap-2">
          <button
            onClick={onClose}
            title="Close"
            className="w-3 h-3 rounded-full bg-[#ff5f57] border border-[#e0443e]/40 hover:opacity-80 transition-opacity cursor-pointer shadow-2xs"
          />
          <button
            onClick={handleMinimize}
            title="Minimize into Mascot (Genie)"
            className="w-3 h-3 rounded-full bg-[#febc2e] border border-[#d4a017]/40 hover:opacity-80 transition-opacity cursor-pointer shadow-2xs"
          />
          <div
            className="w-3 h-3 rounded-full bg-[#28c840] border border-[#1aab29]/40 opacity-40 cursor-default"
          />
        </div>

        {/* Center: Brand Title */}
        <div className="flex items-center gap-1.5 pointer-events-none">
          <div className="w-3.5 h-3.5 rounded-full bg-black flex items-center justify-center p-0.5">
            <img src="/logo.png" alt="Laava" className="w-full h-full object-contain filter invert" />
          </div>
          <span
            className="text-xs font-bold tracking-tight text-neutral-800"
            style={{ fontFamily: "'Clash Display', sans-serif" }}
          >
            {companionName}
          </span>
        </div>

        {/* Right: Keybind Badge */}
        <div className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/[0.04] border border-black/[0.04] text-[10px] font-mono text-neutral-500">
          <span>{summonKey}</span>
        </div>
      </div>

      {/* Content Body Area */}
      <div
        ref={chatContainerRef}
        className="flex-1 overflow-y-auto p-4 sm:p-6 flex flex-col gap-4 scroll-smooth"
      >
        {/* Empty State: Sleek Warm Welcome in Light Mode */}
        {!hasMessages && (
          <div className="my-auto flex flex-col items-center justify-center text-center px-4 max-w-md mx-auto">
            {/* White Circle Disc with Dark Black Logo (Exact Favicon Geometry) */}
            <div className="w-12 h-12 rounded-full bg-white flex items-center justify-center shadow-[0_8px_24px_rgba(0,0,0,0.08)] border border-black/10 mb-3.5">
              <img src="/logo.png" alt="Laava" className="w-7 h-7 object-contain" />
            </div>

            <h2
              className="text-xl sm:text-2xl font-bold text-neutral-900 tracking-tight mb-1.5"
              style={{ fontFamily: "'Clash Display', sans-serif" }}
            >
              What are we thinking through?
            </h2>

            <p className="text-xs sm:text-sm text-neutral-500 leading-relaxed mb-6 font-normal">
              I'm your screen companion. Ask for an architectural critique, unpick a messy bug, or brainstorm your next craft.
            </p>

            {/* Quick Prompt Starters in Light Glass */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full text-left">
              {[
                'Critique this visual craft & spacing',
                'Scaffold a state machine for this flow',
                'Audit rate limits and denial-of-wallet risk',
                'Simplify this logic: teach, don\'t do',
              ].map((starter) => (
                <button
                  key={starter}
                  onClick={() => handleSendMessage(starter, { effort: 'Medium', attachments: [], tokenLimit: 1000 })}
                  className="p-2.5 rounded-xl border border-black/[0.06] bg-white/70 hover:bg-white hover:border-black/15 shadow-2xs hover:shadow-sm transition-all text-left text-xs text-neutral-700 hover:text-neutral-900 flex items-center justify-between group cursor-pointer"
                >
                  <span>{starter}</span>
                  <CornerDownLeft className="w-3 h-3 text-neutral-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Conversation Thread */}
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'} max-w-full`}
          >
            {/* Message Header */}
            <div className="flex items-center gap-1.5 mb-1 px-1">
              {msg.role === 'assistant' ? (
                <>
                  <div className="w-3.5 h-3.5 rounded-full bg-black flex items-center justify-center p-0.5">
                    <img src="/logo.png" alt="Laava" className="w-full h-full object-contain filter invert" />
                  </div>
                  <span className="text-[11px] font-bold text-neutral-800">{companionName}</span>
                </>
              ) : (
                <span className="text-[11px] font-mono text-neutral-400">You</span>
              )}
              {msg.effort && (
                <span className="text-[9px] font-mono uppercase tracking-wider text-neutral-400 px-1.5 py-0.2 rounded-full bg-black/[0.04]">
                  {msg.effort}
                </span>
              )}
            </div>

            {/* Attachments if any */}
            {msg.attachments && msg.attachments.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-2">
                {msg.attachments.map((att, i) => (
                  <img
                    key={i}
                    src={att.url}
                    alt={att.name}
                    className="w-20 h-20 object-cover rounded-xl border border-black/10 shadow-sm"
                  />
                ))}
              </div>
            )}

            {/* Message Content Bubble */}
            <div
              className={`p-3.5 sm:p-4 rounded-2xl text-sm leading-relaxed max-w-[88%] ${
                msg.role === 'user'
                  ? 'bg-neutral-900 text-white shadow-sm rounded-tr-xs'
                  : 'bg-white/95 border border-black/[0.06] text-neutral-850 shadow-2xs rounded-tl-xs'
              }`}
            >
              <div className="whitespace-pre-wrap font-sans">{msg.content}</div>
            </div>
          </div>
        ))}

        {/* Streaming Live Bubble */}
        {isStreaming && (
          <div className="flex flex-col items-start max-w-full animate-in fade-in duration-200">
            <div className="flex items-center gap-1.5 mb-1 px-1">
              <div className="w-3.5 h-3.5 rounded-full bg-black flex items-center justify-center p-0.5 animate-pulse">
                <img src="/logo.png" alt="Laava" className="w-full h-full object-contain filter invert" />
              </div>
              <span className="text-[11px] font-bold text-neutral-800">{companionName}</span>
              <span className="text-[10px] font-mono text-neutral-400 animate-pulse">
                thinking with {activeEffort.toLowerCase()} effort...
              </span>
              <button
                onClick={handleStopStream}
                className="ml-auto flex items-center gap-1 text-[10px] font-mono text-neutral-500 hover:text-neutral-900 px-2 py-0.5 rounded-full bg-black/[0.04] hover:bg-black/[0.08] transition-colors"
              >
                <Square className="w-2.5 h-2.5 fill-current" />
                <span>Stop</span>
              </button>
            </div>

            <div className="p-3.5 sm:p-4 rounded-2xl rounded-tl-xs text-sm leading-relaxed max-w-[88%] bg-white/95 border border-black/[0.06] text-neutral-850 shadow-2xs">
              <div className="whitespace-pre-wrap font-sans">
                {streamingDelta || <span className="inline-block w-2 h-4 bg-neutral-800 animate-pulse" />}
              </div>
            </div>
          </div>
        )}

        {/* Error / Quota Notice */}
        {errorNotice && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-700 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
            <span>{errorNotice}</span>
          </div>
        )}
      </div>

      {/* Bottom AI Chat Input */}
      <div className="p-3 sm:p-4 pt-1 flex justify-center items-center">
        <PromptInput
          onSubmit={handleSendMessage}
          placeholder={`Ask ${companionName}... (Enter to send)`}
          className="w-full"
        />
      </div>
    </div>
  );
};

export default LaavaCompanionChat;
