/**
 * Catches an error anywhere in the companion's interface. Without it one
 * broken component removes the whole interface with no way back; with it the
 * user gets a small pill saying so and a button that starts the interface
 * again. (The page stays see-through on the desktop either way: that is set in
 * index.html, not here.)
 */

import React from 'react';
import { RotateCcw } from 'lucide-react';

export class CrashGuard extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    console.error('[AskLaava] the interface stopped:', error);
  }

  render(): React.ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div
        role="alert"
        className="laava-surface fixed left-1/2 top-3 z-50 flex h-11 -translate-x-1/2 items-center gap-3 rounded-full border border-[var(--laava-border)] bg-[var(--laava-panel)] pl-4 pr-1.5 text-[13px] font-medium shadow-[var(--laava-shadow-panel)]"
      >
        AskLaava hit a problem
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--laava-accent)] px-3 text-[12px] font-semibold text-[var(--laava-accent-ink)] transition-transform duration-150 ease-[var(--laava-ease-out)] active:scale-[0.97]"
        >
          <RotateCcw className="size-3.5" /> Restart
        </button>
      </div>
    );
  }
}
