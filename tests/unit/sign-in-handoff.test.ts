import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/plugin-deep-link', () => ({ onOpenUrl: vi.fn() }));
vi.mock('../../src/lib/desktop-shell', () => ({ isDesktopShell: false, openInBrowser: vi.fn() }));

import { handoffQuery } from '../../src/lib/supabase';

describe('the asklaava:// link the sign-in page opens', () => {
  it('gives the query of the sign-in hand-off', () => {
    expect(handoffQuery(['asklaava://auth/callback?code=3f2a9c1e-77aa-4b0e-9a51-0c2d1e5f6a7b'])).toBe('code=3f2a9c1e-77aa-4b0e-9a51-0c2d1e5f6a7b');
    expect(handoffQuery(['asklaava://auth/callback/?error=access_denied'])).toBe('error=access_denied');
    expect(handoffQuery(['asklaava://auth/callback'])).toBe('');
  });

  it('ignores every other link', () => {
    expect(handoffQuery(['asklaava://open'])).toBeNull();
    expect(handoffQuery(['asklaava://auth/other?code=abcdefgh'])).toBeNull();
    expect(handoffQuery(['https://auth.asklaava.com/auth/callback?code=abcdefgh'])).toBeNull();
    expect(handoffQuery(['not a link', ''])).toBeNull();
    expect(handoffQuery([])).toBeNull();
  });
});
