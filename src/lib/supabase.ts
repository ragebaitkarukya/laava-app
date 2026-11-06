import { createClient, User, Session } from '@supabase/supabase-js';

export const SUPABASE_URL = 'https://qslnvjpzqhhekdvdrjej.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_-SEZjWIP6mO9ZbAe8qUbVw_wZ5-rYRy';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

export interface AuthState {
  user: User | null;
  session: Session | null;
  loading: boolean;
}

/**
 * Initiates Google OAuth flow.
 * In Tauri, opens the default system browser and redirects back via deep link `laava://auth/callback`.
 */
export async function signInWithGoogle(): Promise<{ url?: string; error?: string }> {
  try {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: 'laava://auth/callback',
        skipBrowserRedirect: true, // We open in external browser or handle redirect cleanly
      },
    });

    if (error) {
      return { error: error.message };
    }

    if (data?.url) {
      // In web or Tauri, attempt to open system browser
      if (typeof window !== 'undefined') {
        window.open(data.url, '_blank');
      }
      return { url: data.url };
    }

    return { error: 'No OAuth URL returned' };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

/**
 * Branded Email OTP sign in (passwordless, zero-vendor branding).
 */
export async function signInWithEmailOtp(email: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: 'laava://auth/callback',
      },
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/**
 * Verify Email OTP token.
 */
export async function verifyEmailOtp(email: string, token: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const { data, error } = await supabase.auth.verifyOtp({
      email,
      token,
      type: 'email',
    });
    if (error) return { ok: false, error: error.message };
    return { ok: Boolean(data.session) };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/**
 * Signs the current user out.
 */
export async function signOut(): Promise<void> {
  await supabase.auth.signOut();
}
