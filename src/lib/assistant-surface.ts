/**
 * AskLaava assistant surface: which form the assistant is in, as a reducer.
 *
 *   hidden   - only the desktop mascot is shown
 *   capsule  - a small status pill; one click expands it
 *   expanded - the chat panel
 *
 * Visibility is separate from what the conversation is doing: a reply or a
 * sketch keeps going while the surface is collapsed or hidden, and nothing
 * here cancels work. Background activity never changes the mode, so a late
 * update cannot reopen a surface the user closed.
 */

export type SurfaceMode = 'hidden' | 'capsule' | 'expanded';

export type SurfaceAction =
  /** A user click or the shortcut asked for the panel. */
  | { type: 'open' }
  /** The collapse control: panel -> capsule. */
  | { type: 'collapse' }
  /** The close control: any -> hidden. */
  | { type: 'close' }
  /** Escape: panel -> capsule, capsule -> hidden. */
  | { type: 'escape' }
  /** The global shortcut: open if not expanded, otherwise hide. */
  | { type: 'toggle' };

export function surfaceReducer(mode: SurfaceMode, action: SurfaceAction): SurfaceMode {
  switch (action.type) {
    case 'open':
      return 'expanded';
    case 'collapse':
      return mode === 'expanded' ? 'capsule' : mode;
    case 'close':
      return 'hidden';
    case 'escape':
      return mode === 'expanded' ? 'capsule' : 'hidden';
    case 'toggle':
      return mode === 'expanded' ? 'hidden' : 'expanded';
  }
}

/** What the conversation is doing, independent of the surface mode. */
export type ConversationMode = 'idle' | 'thinking' | 'streaming' | 'listening' | 'error';
