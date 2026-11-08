import React, { useState, useRef, useEffect, useMemo } from 'react';
import { BobbingDots } from '../ui/bobbing-dots';
import { brainService } from '../../lib/freellmapi';
import { getTimePeriodInfo, fetchAutonomousGreeting } from '../../lib/greetings';
import { AlertCircle, CornerDownLeft, Minus, Plus, Mic, X } from 'lucide-react';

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
  onCaptureScreen?: () => Promise<string | null>;
  domRef?: React.Ref<HTMLDivElement>;
  style?: React.CSSProperties;
  className?: string;
}

export const LaavaCompanionChat: React.FC<LaavaCompanionChatProps> = ({
  companionName = 'AskLaava',
  summonKey = 'Alt + Space',
  userProfile,
  onClose,
  onMinimize,
  onCaptureScreen,
  domRef,
  style,
  className = '',
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingDelta, setStreamingDelta] = useState('');
  const [activeEffort, setActiveEffort] = useState<'Low' | 'Medium' | 'Max Effort'>('Medium');
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  // Input & Toolbar State (Matching Image 1)
  const [inputText, setInputText] = useState('');
  const [attachments, setAttachments] = useState<File[]>([]);
  const [isRecording, setIsRecording] = useState(false);
  const [manualMode, setManualMode] = useState(true);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const inputContainerRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const cycleEffort = () => {
    setActiveEffort((prev) => {
      if (prev === 'Low') return 'Medium';
      if (prev === 'Medium') return 'Max Effort';
      return 'Low';
    });
  };

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInputText(e.target.value);
    const target = e.target;
    target.style.height = 'auto';
    target.style.height = `${Math.min(target.scrollHeight, 120)}px`;
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const files = Array.from(e.target.files);
      setAttachments((prev) => [...prev, ...files]);
    }
  };

  const removeAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  };

  const toggleRecording = () => {
    setIsRecording((prev) => !prev);
  };

  // Smoothly move the entire chat upward as the input capsule expands or resizes
  useEffect(() => {
    const el = inputContainerRef.current;
    if (!el) return;

    const ro = new ResizeObserver(() => {
      if (chatContainerRef.current) {
        chatContainerRef.current.scrollTo({
          top: chatContainerRef.current.scrollHeight,
          behavior: 'smooth',
        });
      }
    });

    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Dynamic Time Sense & Autonomous Greeting (No pre-scripted)
  const resolvedUserName = userProfile?.name?.trim() || 'GC';
  const timeInfo = useMemo(() => getTimePeriodInfo(resolvedUserName), [resolvedUserName]);
  const [greetingTitle, setGreetingTitle] = useState(timeInfo.timeGreeting);
  const [greetingSubtitle, setGreetingSubtitle] = useState(timeInfo.defaultThought);

  // When opening in empty state, let Laava spontaneously generate an unscripted greeting on its own
  useEffect(() => {
    let cancelled = false;
    if (messages.length === 0) {
      const current = getTimePeriodInfo(resolvedUserName);
      setGreetingTitle(current.timeGreeting);

      fetchAutonomousGreeting(resolvedUserName).then((spontaneousThought) => {
        if (!cancelled && spontaneousThought) {
          setGreetingSubtitle(spontaneousThought);
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [resolvedUserName, messages.length]);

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

    const historyPayload = newHistory.map((m) => ({
      role: m.role,
      content: m.content,
      attachments: m.attachments,
    }));

    // Screen Perception Etiquette:
    // Only capture or send ambient screen if the user explicitly asks about what's on screen,
    // requests visual review, or has attached images.
    // Casual greetings ("hello", "hi") should NEVER trigger unprompted wallpaper/screen commentary!
    const isVisualQuery = /look|screen|wallpaper|code|design|ui|error|bug|wrong|see|review|critique|check|help|inspect|diagram|fix|page/i.test(text);

    let ambientScreen: string | undefined;
    if (onCaptureScreen && (isVisualQuery || (attachmentPreviews && attachmentPreviews.length > 0))) {
      try {
        const captured = await onCaptureScreen();
        if (captured) ambientScreen = captured;
      } catch (err) {
        console.warn('Ambient screen capture skipped:', err);
      }
    }

    await brainService.streamChat(historyPayload, {
      model: 'auto',
      userProfile,
      activeWindow: isVisualQuery ? 'Visual Studio Code / Active Workspace' : undefined,
      screenContext: isVisualQuery ? 'User requested visual feedback on active workspace.' : undefined,
      screenSnapshot: ambientScreen,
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

  const handleSubmitInput = () => {
    if (!inputText.trim() && attachments.length === 0) return;
    const textToSend = inputText;
    const filesToSend = [...attachments];
    setInputText('');
    setAttachments([]);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    handleSendMessage(textToSend, {
      effort: activeEffort,
      attachments: filesToSend,
      tokenLimit: activeEffort === 'Low' ? 1024 : activeEffort === 'Medium' ? 2048 : 4096,
    });
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmitInput();
    }
  };

  const hasMessages = messages.length > 0 || isStreaming;
  const borderRadius = '32px';

  return (
    <>
      {/* Hidden SVG Filter for Liquid Glass Refraction & Optical Distortion */}
      <svg className="hidden">
        <defs>
          <filter
            id="liquid-glass-blur"
            x="0"
            y="0"
            width="100%"
            height="100%"
            filterUnits="objectBoundingBox"
          >
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.003 0.007"
              numOctaves="1"
              result="turbulence"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="turbulence"
              scale="20"
              xChannelSelector="R"
              yChannelSelector="G"
            />
          </filter>
        </defs>
      </svg>

      {/* Main Transparent Liquid Glass Companion Window */}
      <div
        ref={domRef}
        style={{
          borderRadius,
          ...style,
        }}
        className={`relative z-40 w-full max-w-[680px] h-[580px] max-h-[88vh] text-neutral-900 select-none ${className}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Layer 1: Bend Layer (Backdrop blur with subtle liquid glass distortion) */}
        <div
          className="absolute inset-0 backdrop-blur-2xl z-0"
          style={{
            borderRadius,
            filter: 'url(#liquid-glass-blur)',
          }}
        />

        {/* Layer 2: Face Layer (Ambient soft glow and outer shadow) */}
        <div
          className="absolute inset-0 z-10 pointer-events-none"
          style={{
            borderRadius,
            boxShadow:
              '0 8px 32px 0 rgba(0, 0, 0, 0.10), 0 0 20px 0 rgba(255, 255, 255, 0.25)',
          }}
        />

        {/* Layer 3: Edge Layer (Specular inner bevel highlights & dual edge refraction) */}
        <div
          className="absolute inset-0 z-20 pointer-events-none border border-white/40"
          style={{
            borderRadius,
            boxShadow:
              'inset 2px 2px 3px 0 rgba(255, 255, 255, 0.65), inset -2px -2px 3px 0 rgba(255, 255, 255, 0.35)',
          }}
        />

        {/* Layer 4: Content Shell (Ultra-transparent liquid tint bg-white/[0.12]) */}
        <div
          className="relative z-30 flex flex-col h-full bg-white/[0.12] overflow-hidden"
          style={{ borderRadius }}
        >
          {/* Windows-Style Minimalist Header (AskLaava text on left, balanced controls on right) */}
          <div className="h-12 px-6 flex items-center justify-between border-b border-white/20 bg-white/[0.08] shrink-0">
            {/* Left: Brand Identity (Just write AskLaava, NO logo) */}
            <div className="flex items-center">
              <span
                className="text-xs font-bold tracking-tight text-neutral-900 select-none"
                style={{ fontFamily: "'Clash Display', sans-serif" }}
              >
                AskLaava
              </span>
            </div>

            {/* Right: Keybind Pill & Clean Windows Window Controls */}
            <div className="flex items-center gap-2">
              <div className="hidden sm:flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-white/[0.20] border border-white/30 text-[10px] font-mono text-neutral-600 shadow-2xs mr-0.5">
                <span>{summonKey}</span>
              </div>

              {/* Minimize Button (Minus icon - triggers Genie suction back to mascot) */}
              <button
                onClick={handleMinimize}
                title="Minimize to Mascot (Esc)"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-neutral-600 hover:text-neutral-900 hover:bg-white/[0.30] transition-colors cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Content Body Area */}
          <div
            ref={chatContainerRef}
            className="flex-1 overflow-y-auto p-4 sm:p-5 flex flex-col gap-3.5 scroll-smooth"
          >
            {/* Empty State: Sleek Warm Welcome in Liquid Glass with Time Sense */}
            {!hasMessages && (
              <div className="my-auto flex flex-col items-center justify-center text-center px-4 max-w-md mx-auto">
                <h2
                  className="text-xl sm:text-2xl font-bold text-neutral-900 tracking-tight mb-1.5"
                  style={{ fontFamily: "'Clash Display', sans-serif" }}
                >
                  {greetingTitle}
                </h2>

                <p className="text-xs sm:text-sm text-neutral-800 font-medium leading-relaxed mb-6 min-h-[1.75rem] flex items-center justify-center transition-all duration-300">
                  {greetingSubtitle}
                </p>

                {/* Quick Prompt Starters in Liquid Glass Cards */}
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
                      className="p-2.5 rounded-xl border border-white/50 bg-white/[0.22] hover:bg-white/[0.38] hover:border-white/70 shadow-[inset_1px_1px_2px_rgba(255,255,255,0.5)] transition-all text-left text-xs text-neutral-800 hover:text-neutral-950 flex items-center justify-between group cursor-pointer backdrop-blur-md"
                    >
                      <span>{starter}</span>
                      <CornerDownLeft className="w-3 h-3 text-neutral-500 opacity-0 group-hover:opacity-100 transition-opacity" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* When conversation exists, anchor items directly above the separation line so there is no giant gap */}
            {hasMessages && <div className="mt-auto" />}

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
                      <div className="w-3.5 h-3.5 rounded-full bg-white flex items-center justify-center p-0.5 shadow-2xs border border-black/10">
                        <img src="/logo.png" alt="Laava" className="w-full h-full object-contain" />
                      </div>
                      <span className="text-[11px] font-bold text-neutral-800">{companionName}</span>
                    </>
                  ) : (
                    <span className="text-[11px] font-mono text-neutral-500">You</span>
                  )}
                  {msg.effort && (
                    <span className="text-[9px] font-mono uppercase tracking-wider text-neutral-500 px-1.5 py-0.2 rounded-full bg-white/[0.30] border border-white/40">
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
                        className="w-20 h-20 object-cover rounded-xl border border-white/40 shadow-sm"
                      />
                    ))}
                  </div>
                )}

                {/* Message Content Bubble */}
                <div
                  className={`p-3.5 sm:p-4 rounded-2xl text-sm leading-relaxed max-w-[88%] backdrop-blur-md ${
                    msg.role === 'user'
                      ? 'bg-neutral-900/90 text-white shadow-md rounded-tr-xs border border-white/10'
                      : 'bg-white/[0.30] border border-white/50 text-neutral-900 shadow-[inset_1px_1px_2px_rgba(255,255,255,0.45)] rounded-tl-xs'
                  }`}
                >
                  <div className="whitespace-pre-wrap font-sans">{msg.content}</div>
                </div>
              </div>
            ))}

            {/* Streaming Live Bubble & Thinking Dots Indicator */}
            {isStreaming && (
              !streamingDelta ? (
                /* Pure subtle dots, small in size, NO box or card outline */
                <div className="flex items-center gap-2 px-1 py-1 animate-in fade-in duration-150">
                  <div className="w-3.5 h-3.5 rounded-full bg-white flex items-center justify-center p-0.5 shadow-2xs border border-black/10">
                    <img src="/logo.png" alt="Laava" className="w-full h-full object-contain" />
                  </div>
                  <span className="text-[11px] font-bold text-neutral-800">{companionName}</span>
                  <BobbingDots className="w-4 text-black ml-0.5" dots={3} duration={0.8} />
                </div>
              ) : (
                /* Streaming text response bubble once tokens start flowing */
                <div className="flex flex-col items-start max-w-full animate-in fade-in duration-200">
                  <div className="flex items-center gap-1.5 mb-1 px-1">
                    <div className="w-3.5 h-3.5 rounded-full bg-white flex items-center justify-center p-0.5 shadow-2xs border border-black/10">
                      <img src="/logo.png" alt="Laava" className="w-full h-full object-contain" />
                    </div>
                    <span className="text-[11px] font-bold text-neutral-800">{companionName}</span>
                    <span className="text-[10px] font-mono text-neutral-500">
                      {activeEffort.toLowerCase()} effort
                    </span>
                  </div>

                  <div className="p-3.5 sm:p-4 rounded-2xl rounded-tl-xs text-sm leading-relaxed max-w-[88%] bg-white/[0.30] backdrop-blur-md border border-white/50 text-neutral-900 shadow-[inset_1px_1px_2px_rgba(255,255,255,0.45)]">
                    <div className="whitespace-pre-wrap font-sans">{streamingDelta}</div>
                  </div>
                </div>
              )
            )}

            {/* Error / Quota Notice */}
            {errorNotice && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
                <span>{errorNotice}</span>
              </div>
            )}
          </div>

          {/* Bottom Chat Input Bar Matching Image 1 Exactly */}
          <div
            ref={inputContainerRef}
            className="p-3 sm:p-4 pt-1 flex flex-col justify-center items-center shrink-0 w-full"
          >
            <div className="w-full bg-[#1e1e22]/95 backdrop-blur-xl border border-white/10 rounded-2xl p-2.5 shadow-2xl transition-all">
              {/* Attachment Previews */}
              {attachments.length > 0 && (
                <div className="flex items-center gap-2 mb-2 px-1 overflow-x-auto pb-1">
                  {attachments.map((file, idx) => (
                    <div key={idx} className="relative group w-12 h-12 rounded-lg overflow-hidden border border-white/20 shrink-0">
                      <img
                        src={URL.createObjectURL(file)}
                        alt={file.name}
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => removeAttachment(idx)}
                        className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Input Row: Reply Box with Enter Icon */}
              <div className="relative flex items-center w-full bg-[#26262a] border border-white/10 hover:border-white/20 focus-within:border-white/30 rounded-xl px-3.5 py-2 transition-colors">
                <textarea
                  ref={textareaRef}
                  value={inputText}
                  onChange={handleTextareaChange}
                  onKeyDown={handleTextareaKeyDown}
                  placeholder="Reply"
                  rows={1}
                  disabled={isStreaming}
                  className="w-full bg-transparent text-sm text-neutral-100 placeholder:text-neutral-500 font-sans outline-none resize-none leading-5 max-h-28 pr-8"
                  style={{ minHeight: '22px' }}
                />
                {isStreaming ? (
                  <button
                    type="button"
                    onClick={handleStopStream}
                    aria-label="Stop response"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-red-500 hover:bg-red-600 text-white transition-colors cursor-pointer"
                  >
                    <div className="w-2.5 h-2.5 bg-white rounded-xs" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleSubmitInput}
                    disabled={!inputText.trim() && attachments.length === 0}
                    aria-label="Send message"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-neutral-400 hover:text-white disabled:opacity-30 disabled:hover:text-neutral-400 transition-colors cursor-pointer"
                  >
                    <CornerDownLeft className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Toolbar Line Directly Below Input: Image 1 Precision */}
              <div className="flex items-center justify-between w-full pt-2.5 px-1 select-none">
                {/* Left Controls: +, Mic, Soundwave with Dropdown */}
                <div className="flex items-center gap-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/*"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="Add attachment"
                    className="text-neutral-400 hover:text-white transition-colors cursor-pointer p-0.5"
                    title="Add image attachment"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={toggleRecording}
                    aria-label="Voice input"
                    className={`transition-colors cursor-pointer p-0.5 ${
                      isRecording ? 'text-red-400 animate-pulse' : 'text-neutral-400 hover:text-white'
                    }`}
                    title="Voice input"
                  >
                    <Mic className="w-4 h-4" />
                  </button>
                  <div
                    className="flex items-center gap-1 text-neutral-400 hover:text-white transition-colors cursor-pointer p-0.5"
                    title="Voice output & sound settings"
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 16 16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                    >
                      <path d="M2 8v0.01M5 5v6M8 2v12M11 5v6M14 8v0.01" />
                    </svg>
                    <svg width="7" height="7" viewBox="0 0 10 6" fill="currentColor">
                      <path d="M0 0l5 5 5-5z" />
                    </svg>
                  </div>
                </div>

                {/* Center Disclaimer: AskLaava is AI and can make mistakes */}
                <div className="text-center px-2">
                  <span className="text-[11px] sm:text-[12px] text-neutral-400 font-normal tracking-tight">
                    AskLaava is AI and can make mistakes.
                  </span>
                </div>

                {/* Right Controls: Model Pill & Mode Badge */}
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={cycleEffort}
                    className="flex items-center gap-1.5 text-xs text-neutral-300 hover:text-white transition-colors cursor-pointer px-1 py-0.5 rounded hover:bg-white/5"
                    title="Toggle reasoning effort"
                  >
                    <span className="font-bold text-white">Sonnet 5.5</span>
                    <span className="text-neutral-400 font-normal">{activeEffort}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setManualMode(!manualMode)}
                    className="text-xs font-medium text-neutral-400 hover:text-white transition-colors cursor-pointer px-1.5 py-0.5 rounded hover:bg-white/5"
                    title="Toggle mode"
                  >
                    {manualMode ? 'Manual' : 'Auto'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};

export default LaavaCompanionChat;
