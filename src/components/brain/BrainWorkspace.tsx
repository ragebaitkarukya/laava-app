import React, { useState, useRef, useEffect } from 'react';
import { brainService } from '../../lib/freellmapi';
import {
  Send,
  Eye,
  Monitor,
  Zap,
  Activity,
  LogOut,
  Sliders,
} from 'lucide-react';

interface BrainWorkspaceProps {
  onSignOut: () => void;
}

interface MessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  screenContext?: string;
}

export function BrainWorkspace({ onSignOut }: BrainWorkspaceProps) {
  const [messages, setMessages] = useState<MessageItem[]>([
    {
      id: 'init-1',
      role: 'assistant',
      content: "I'm on your screen. Keep working — if things get chaotic or code breaks, I'm right here.",
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [activeWindow, setActiveWindow] = useState('Visual Studio Code');
  const [screenContextEnabled, setScreenContextEnabled] = useState(true);
  const [selectedModel, setSelectedModel] = useState('auto');
  const [latencyMs, setLatencyMs] = useState(14);
  const [teaseLevel, setTeaseLevel] = useState<0 | 1 | 2>(1);

  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto scroll to bottom of conversation
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isStreaming]);

  // Periodic health ping
  useEffect(() => {
    const checkPing = () => {
      brainService.ping().then((res) => {
        if (res.ok) setLatencyMs(res.latencyMs);
      });
    };
    checkPing();
    const interval = setInterval(checkPing, 15000);
    return () => clearInterval(interval);
  }, []);

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!input.trim() || isStreaming) return;

    const userText = input.trim();
    setInput('');

    const userMessage: MessageItem = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: userText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      screenContext: screenContextEnabled ? `Watching: ${activeWindow}` : undefined,
    };

    const assistantId = `assistant-${Date.now()}`;
    const assistantMessage: MessageItem = {
      id: assistantId,
      role: 'assistant',
      content: '',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMessage, assistantMessage]);
    setIsStreaming(true);

    const historyForApi = [...messages, userMessage].map((m) => ({
      role: m.role,
      content: m.content,
    }));

    await brainService.streamChat(historyForApi, {
      model: selectedModel,
      activeWindow: screenContextEnabled ? activeWindow : undefined,
      screenContext: screenContextEnabled
        ? `User is working in ${activeWindow}. Tease Ladder Level: ${teaseLevel}. Gottman 5:1 ratio active.`
        : undefined,
      callbacks: {
        onToken: (token) => {
          setMessages((prev) =>
            prev.map((msg) => (msg.id === assistantId ? { ...msg, content: msg.content + token } : msg))
          );
        },
        onComplete: (full) => {
          setMessages((prev) =>
            prev.map((msg) => (msg.id === assistantId ? { ...msg, content: full } : msg))
          );
          setIsStreaming(false);
        },
        onError: (err) => {
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === assistantId
                ? {
                    ...msg,
                    content: `[Brain Gateway connection hiccup: ${err.message}. Retrying via fallback...]`,
                  }
                : msg
            )
          );
          setIsStreaming(false);
        },
      },
    });
  };

  const quickPrompts = [
    'Look at my code, why is this failing?',
    "I've undone 12 times in Blender, help.",
    'What should I tackle next?',
  ];

  return (
    <div className="w-full h-screen bg-[#F2F2F1] paper-grain flex flex-col select-none overflow-hidden text-[#1D1D1D]">
      {/* Top Application Bar */}
      <header className="h-14 border-b border-[#1D1D1D]/8 bg-white/70 backdrop-blur-md px-6 flex items-center justify-between z-20">
        <div className="flex items-center gap-3">
          <div className="w-7 h-7 rounded-full bg-[#1D1D1D] flex items-center justify-center text-white font-mono text-xs font-bold shadow-tactile">
            L
          </div>
          <span className="font-display font-extrabold text-sm tracking-tight">Ask Laava</span>
          <div className="h-4 w-[1px] bg-[#1D1D1D]/15 mx-1" />

          {/* Active Canvas Badge */}
          <div className="flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#1D1D1D]/5 border border-[#1D1D1D]/8 text-xs font-mono">
            <Monitor className="w-3.5 h-3.5 text-[#1D1D1D]/60" />
            <span className="text-[#1D1D1D]/60">Active Canvas:</span>
            <span className="font-semibold text-[#1D1D1D]">{activeWindow}</span>
          </div>
        </div>

        {/* Right Status Controls */}
        <div className="flex items-center gap-3">
          {/* Model Switcher */}
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#1D1D1D]/5 border border-[#1D1D1D]/8 text-xs font-mono">
            <Zap className="w-3 h-3 text-[#EA580C]" />
            <select
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="bg-transparent border-none outline-none font-mono text-xs cursor-pointer text-[#1D1D1D]"
            >
              <option value="auto">auto (smart router)</option>
              <option value="claude-sonnet-4-5">claude-sonnet-4-5</option>
              <option value="llama-3.3-70b-versatile">llama-3.3-70b</option>
            </select>
          </div>

          {/* Latency Meter */}
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200/60 text-emerald-700 text-xs font-mono font-medium">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>{latencyMs}ms</span>
          </div>

          <button
            onClick={onSignOut}
            title="Sign Out / Reset"
            className="p-1.5 rounded-md hover:bg-[#1D1D1D]/5 text-[#1D1D1D]/50 hover:text-[#1D1D1D] transition-colors"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Workspace Layout */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Side: Thought & Interaction Stream */}
        <div className="flex-1 flex flex-col h-full overflow-hidden">
          {/* Messages Scroll Area */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-6 space-y-4">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'} max-w-2xl ${
                  m.role === 'user' ? 'ml-auto' : 'mr-auto'
                }`}
              >
                {/* Role Pill Header */}
                <div className="flex items-center gap-2 mb-1 px-1">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-[#1D1D1D]/40 font-semibold">
                    {m.role === 'user' ? 'You' : 'Laava'}
                  </span>
                  <span className="text-[10px] font-mono text-[#1D1D1D]/30">{m.timestamp}</span>
                  {m.screenContext && (
                    <span className="text-[10px] font-mono text-emerald-600 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200/50">
                      {m.screenContext}
                    </span>
                  )}
                </div>

                {/* Message Bubble Card */}
                <div
                  className={`p-4 rounded-xl text-sm leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-[#1D1D1D] text-white shadow-tactile'
                      : 'paper-card text-[#1D1D1D]'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{m.content || (isStreaming ? '...' : '')}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Bottom Interaction Bar */}
          <div className="p-6 pt-0 bg-transparent">
            {/* Quick Prompts */}
            <div className="flex items-center gap-2 mb-3 overflow-x-auto pb-1">
              <span className="text-[11px] font-mono text-[#1D1D1D]/40 uppercase tracking-wider whitespace-nowrap">
                Quick Ping:
              </span>
              {quickPrompts.map((q, idx) => (
                <button
                  key={idx}
                  onClick={() => {
                    setInput(q);
                  }}
                  className="px-3 py-1 rounded-full bg-white border border-[#1D1D1D]/10 text-xs font-mono hover:bg-[#F8F8F7] hover:border-[#1D1D1D]/25 transition-all text-[#1D1D1D] whitespace-nowrap shadow-sm"
                >
                  {q}
                </button>
              ))}
            </div>

            {/* Input Form */}
            <form
              onSubmit={handleSend}
              className="paper-card p-2 flex items-center gap-3 shadow-paper focus-within:border-[#1D1D1D] transition-colors"
            >
              <button
                type="button"
                onClick={() => setScreenContextEnabled(!screenContextEnabled)}
                title={screenContextEnabled ? 'Screen Perception Enabled' : 'Screen Perception Paused'}
                className={`p-2 rounded-lg transition-colors ${
                  screenContextEnabled
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-[#1D1D1D]/5 text-[#1D1D1D]/40'
                }`}
              >
                <Eye className="w-4 h-4" />
              </button>

              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask Laava about your canvas, code, or workflow..."
                className="flex-1 bg-transparent border-none outline-none text-sm text-[#1D1D1D] placeholder-[#1D1D1D]/40"
              />

              <button
                type="submit"
                disabled={!input.trim() || isStreaming}
                className={`tactile-btn !p-2 !rounded-lg ${
                  !input.trim() || isStreaming ? 'opacity-40 cursor-not-allowed' : ''
                }`}
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>

        {/* Right Side: Behavioral DNA & Calibration HUD */}
        <aside className="w-80 border-l border-[#1D1D1D]/8 bg-white/40 p-6 flex flex-col gap-6 overflow-y-auto">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <Sliders className="w-4 h-4 text-[#1D1D1D]" />
              <h3 className="font-mono text-xs uppercase tracking-wider font-bold text-[#1D1D1D]">
                Companion DNA
              </h3>
            </div>
            <p className="text-[12px] text-[#1D1D1D]/60 leading-normal">
              Live psychological filters governing Laava's responses.
            </p>
          </div>

          {/* Gottman Ratio Meter */}
          <div className="p-3.5 rounded-lg paper-card flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="font-semibold text-[#1D1D1D]">Gottman Ratio</span>
              <span className="text-[#EA580C] font-bold">5.0 : 1.0</span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-[#1D1D1D]/10 overflow-hidden flex">
              <div className="h-full bg-[#1D1D1D] w-[83%]" title="Warmth & Encouragement (5 parts)" />
              <div className="h-full bg-[#EA580C] w-[17%]" title="Gentle Friction / Critique (1 part)" />
            </div>
            <span className="text-[11px] text-[#1D1D1D]/50 font-mono">
              5 positive reinforcements for every 1 critique.
            </span>
          </div>

          {/* Tease Ladder Selector */}
          <div className="p-3.5 rounded-lg paper-card flex flex-col gap-2.5">
            <span className="text-xs font-mono font-semibold text-[#1D1D1D]">Tease Ladder Level</span>
            <div className="grid grid-cols-3 gap-1.5 text-center text-xs font-mono">
              {[
                { lvl: 0, label: 'Warm' },
                { lvl: 1, label: 'Poke' },
                { lvl: 2, label: 'Roast' },
              ].map((item) => (
                <button
                  key={item.lvl}
                  onClick={() => setTeaseLevel(item.lvl as 0 | 1 | 2)}
                  className={`py-1.5 rounded-md transition-all ${
                    teaseLevel === item.lvl
                      ? 'bg-[#1D1D1D] text-white font-bold'
                      : 'bg-[#1D1D1D]/5 text-[#1D1D1D]/70 hover:bg-[#1D1D1D]/10'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-[#1D1D1D]/50 font-mono">
              {teaseLevel === 0 && 'Level 0: Pure warmth, zero jokes.'}
              {teaseLevel === 1 && 'Level 1: Gentle poke at on-screen quirks.'}
              {teaseLevel === 2 && 'Level 2: High banter, calls out messy habits.'}
            </span>
          </div>

          {/* Active Canvas Switcher (for simulation/testing) */}
          <div className="p-3.5 rounded-lg paper-card flex flex-col gap-2">
            <span className="text-xs font-mono font-semibold text-[#1D1D1D]">Simulate Active Window</span>
            <select
              value={activeWindow}
              onChange={(e) => setActiveWindow(e.target.value)}
              className="bg-[#1D1D1D]/5 border border-[#1D1D1D]/10 rounded-md p-1.5 font-mono text-xs text-[#1D1D1D] outline-none"
            >
              <option value="Visual Studio Code">Visual Studio Code</option>
              <option value="Blender 4.2 (3D Viewport)">Blender 4.2 (3D Viewport)</option>
              <option value="Figma (Design Canvas)">Figma (Design Canvas)</option>
              <option value="Ableton Live 12">Ableton Live 12</option>
            </select>
            <span className="text-[11px] text-[#1D1D1D]/50 font-mono">
              Laava grounds hints directly against this context.
            </span>
          </div>

          {/* Gateway Status Badge */}
          <div className="mt-auto p-3 rounded-lg bg-[#1D1D1D]/5 border border-[#1D1D1D]/10 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="w-3.5 h-3.5 text-emerald-600" />
              <span className="text-[11px] font-mono text-[#1D1D1D]/70">Gateway Health:</span>
            </div>
            <span className="text-[11px] font-mono font-bold text-emerald-700">100% Operational</span>
          </div>
        </aside>
      </div>
    </div>
  );
}
export default BrainWorkspace;
