import React, { useState, useRef, useEffect } from 'react';
import { PromptInput } from '../ui/ai-chat-input';
import { brainService } from '../../lib/freellmapi';
// Quota managed automatically via brainService
import { Minus, X, AlertCircle, CornerDownLeft, Square } from 'lucide-react';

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
}

export const LaavaCompanionChat: React.FC<LaavaCompanionChatProps> = ({
  companionName = 'Laava',
  summonKey = 'Alt + Space',
  userProfile,
  onClose,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingDelta, setStreamingDelta] = useState('');
  const [activeEffort, setActiveEffort] = useState<'Low' | 'Medium' | 'Max Effort'>('Medium');
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  const chatContainerRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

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
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, isStreaming]);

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
            content: streamingDelta + ' [Interrupted]',
            timestamp: Date.now(),
          },
        ]);
        setStreamingDelta('');
      }
    }
  };

  const hasMessages = messages.length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 pointer-events-auto">
      {/* Subtle Backdrop Tint */}
      <div
        onClick={onClose}
        className="absolute inset-0 bg-black/40 backdrop-blur-[6px] transition-opacity duration-300"
      />

      {/* Main Classy Desktop Window (Matching Image 2 Specs) */}
      <div
        className="relative z-10 w-full max-w-[700px] h-[640px] max-h-[90vh] bg-[#121215]/95 backdrop-blur-2xl border border-white/10 rounded-2xl shadow-[0_24px_70px_rgba(0,0,0,0.7)] flex flex-col overflow-hidden text-white font-sans animate-in fade-in zoom-in-95 duration-300"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Titlebar / Chrome Header */}
        <div className="h-12 border-b border-white/10 px-4 flex items-center justify-between bg-white/[0.02] select-none">
          {/* Left: Brand Mark & Title */}
          <div className="flex items-center gap-2.5">
            <div className="w-5 h-5 rounded-full bg-white flex items-center justify-center p-0.5 shadow-sm">
              <img src="/logo.png" alt="Laava" className="w-full h-full object-contain" />
            </div>
            <span
              className="text-xs font-bold tracking-tight text-white/90"
              style={{ fontFamily: "'Clash Display', sans-serif" }}
            >
              {companionName}
            </span>
            <span className="text-white/20">/</span>
            <span className="text-[11px] font-mono text-white/40">Thinking Partner</span>
          </div>

          {/* Right: Keybind Badge & Controls */}
          <div className="flex items-center gap-2">
            <div className="hidden sm:flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/5 border border-white/5 text-[10px] font-mono text-white/40">
              <span>{summonKey}</span>
            </div>

            <button
              onClick={onClose}
              title="Minimize to Mascot (Esc)"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10 transition-colors"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={onClose}
              title="Close"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-white/50 hover:text-red-400 hover:bg-red-500/10 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Content Body Area */}
        <div
          ref={chatContainerRef}
          className="flex-1 overflow-y-auto p-4 sm:p-6 flex flex-col gap-5 scroll-smooth"
        >
          {/* Empty State: Sleek Warm Welcome */}
          {!hasMessages && (
            <div className="my-auto flex flex-col items-center justify-center text-center px-4 max-w-md mx-auto">
              <div className="w-12 h-12 rounded-full bg-white flex items-center justify-center p-2 mb-4 shadow-xl border border-black/10">
                <img src="/logo.png" alt="Laava" className="w-full h-full object-contain" />
              </div>

              <h2
                className="text-xl sm:text-2xl font-bold text-white tracking-tight mb-2"
                style={{ fontFamily: "'Clash Display', sans-serif" }}
              >
                What are we thinking through?
              </h2>

              <p className="text-xs sm:text-sm text-white/50 leading-relaxed mb-6 font-normal">
                I'm your screen companion. Ask for an architectural critique, unpick a messy bug, or brainstorm your next craft.
              </p>

              {/* Quick Prompt Starters */}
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
                    className="p-2.5 rounded-xl border border-white/5 bg-white/[0.03] hover:bg-white/[0.08] hover:border-white/10 transition-all text-left text-xs text-white/70 hover:text-white flex items-center justify-between group"
                  >
                    <span>{starter}</span>
                    <CornerDownLeft className="w-3 h-3 opacity-0 group-hover:opacity-60 transition-opacity" />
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
                    <div className="w-3.5 h-3.5 rounded-full bg-white flex items-center justify-center p-0.5">
                      <img src="/logo.png" alt="Laava" className="w-full h-full object-contain" />
                    </div>
                    <span className="text-[11px] font-bold text-white/70">{companionName}</span>
                  </>
                ) : (
                  <span className="text-[11px] font-mono text-white/40">You</span>
                )}
                {msg.effort && (
                  <span className="text-[9px] font-mono uppercase tracking-wider text-white/30 px-1.5 py-0.2 rounded-full bg-white/5">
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
                      className="w-20 h-20 object-cover rounded-xl border border-white/10 shadow-sm"
                    />
                  ))}
                </div>
              )}

              {/* Message Content Bubble */}
              <div
                className={`p-3.5 sm:p-4 rounded-2xl text-sm leading-relaxed max-w-[88%] ${
                  msg.role === 'user'
                    ? 'bg-white/10 border border-white/15 text-white shadow-sm'
                    : 'bg-white/[0.04] border border-white/5 text-white/90 shadow-sm'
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
                <div className="w-3.5 h-3.5 rounded-full bg-white flex items-center justify-center p-0.5 animate-pulse">
                  <img src="/logo.png" alt="Laava" className="w-full h-full object-contain" />
                </div>
                <span className="text-[11px] font-bold text-white/80">{companionName}</span>
                <span className="text-[10px] font-mono text-white/40 animate-pulse">
                  thinking with {activeEffort.toLowerCase()} effort...
                </span>
                <button
                  onClick={handleStopStream}
                  className="ml-auto flex items-center gap-1 text-[10px] font-mono text-white/40 hover:text-white px-2 py-0.5 rounded-full bg-white/5 hover:bg-white/10 transition-colors"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  <span>Stop</span>
                </button>
              </div>

              <div className="p-3.5 sm:p-4 rounded-2xl text-sm leading-relaxed max-w-[88%] bg-white/[0.04] border border-white/5 text-white/90 shadow-sm">
                <div className="whitespace-pre-wrap font-sans">
                  {streamingDelta || <span className="inline-block w-2 h-4 bg-white/60 animate-pulse" />}
                </div>
              </div>
            </div>
          )}

          {/* Error / Quota Notice */}
          {errorNotice && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
              <span>{errorNotice}</span>
            </div>
          )}
        </div>

        {/* Bottom Docked AI Chat Input */}
        <div className="p-3 sm:p-4 border-t border-white/10 bg-white/[0.02] flex justify-center items-center">
          <PromptInput
            onSubmit={handleSendMessage}
            placeholder={`Ask ${companionName}... (Enter to send)`}
            className="w-full"
          />
        </div>
      </div>
    </div>
  );
};

export default LaavaCompanionChat;
