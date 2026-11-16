/**
 * The account: sign-in with Google through Supabase. Nothing else is offered.
 *
 * In a browser the page goes to Google and comes back. On the desktop the
 * app's window is an overlay with no address bar, so Google is opened in the
 * user's own browser, which is then sent to AskLaava's own page
 * (auth.asklaava.com/auth/callback, in the website's repository). That page
 * hands the one-time code it was given to this app through an asklaava://
 * link. A development build has no such link registered, so there the browser
 * comes back to a door the shell holds open on this computer for that one
 * visit (`await_sign_in`, 127.0.0.1); the page also offers that door when the
 * link did not open the app. Either way the code is exchanged here for the
 * session (PKCE: the code is useless to anyone who did not start the sign-in,
 * and no token is ever in an address).
 */

import { createClient } from '@supabase/supabase-js';
import { invoke } from '@tauri-apps/api/core';
import { onOpenUrl } from '@tauri-apps/plugin-deep-link';
import { isDesktopShell, openInBrowser } from './desktop-shell';

export const SUPABASE_URL = 'https://gdawgslubzadzlnaywhw.supabase.co';
/** The publishable key: made to be shipped in the app. It can do only what the database's rules allow a signed-in user. */
export const SUPABASE_ANON_KEY = 'sb_publishable_pjnIVEJPwCOF8eaKfWsnFA_EWubXDH_';

/**
 * Where the browser is sent back to after Google, from an installed AskLaava and from a development build.
 * Both must be listed, exactly, under Redirect URLs in the Supabase project.
 */
export const WEB_CALLBACK = 'https://auth.asklaava.com/auth/callback';
export const DESKTOP_CALLBACK = 'http://127.0.0.1:47813/callback';
/** A sign-in the browser has not come back from by now is given up (as long as the shell holds its door open). */
const SIGN_IN_WAIT_MS = 300_000;

/**
 * The query our sign-in page handed over in an asklaava:// link ("code=..."), or null when the link is anything
 * but that page's hand-off: only asklaava://auth/callback is listened to.
 */
export function handoffQuery(links: readonly string[]): string | null {
  for (const link of links) {
    try {
      const url = new URL(link);
      if (url.protocol === 'asklaava:' && url.host === 'auth' && /^\/callback\/?$/.test(url.pathname)) return url.search.slice(1);
    } catch {
      // not an address at all
    }
  }
  return null;
}

/** The query the browser came back with, through the asklaava:// link or the door on this computer, whichever comes first. */
async function browserComesBack(): Promise<string> {
  let stopListening = () => {};
  const byLink = new Promise<string>((resolve) => {
    void onOpenUrl((links) => {
      const query = handoffQuery(links);
      if (query !== null) resolve(query);
    }).then((stop) => (stopListening = stop));
  });
  const door = invoke<string>('await_sign_in');
  // An installed copy does not depend on the door (it may still be held from a sign-in given up a minute ago).
  const byDoor = import.meta.env.DEV ? door : door.catch(() => new Promise<string>(() => {}));
  const tooLate = new Promise<string>((_, reject) => setTimeout(() => reject(new Error('the sign-in was not finished in time')), SIGN_IN_WAIT_MS));
  try {
    return await Promise.race([byLink, byDoor, tooLate]);
  } finally {
    stopListening();
  }
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
});

/**
 * The signed-in user's token, kept current: what every request to the model route is made with
 * (see FREELLMAPI_CONFIG). Empty when nobody is signed in; the route then refuses.
 */
let token = '';
void supabase.auth.getSession().then(({ data }) => (token = data.session?.access_token ?? token));
supabase.auth.onAuthStateChange((_event, session) => (token = session?.access_token ?? ''));
export const accessToken = () => token;

/** "Manas" from "Manas J", for a greeting. */
export const firstName = (full: string) => full.trim().split(/\s+/)[0] ?? '';

/** The signed-in user's name as Google gave it, or null when nobody is signed in. */
export async function signedInName(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  if (!user) return null;
  const meta = user.user_metadata as { full_name?: string; name?: string };
  return meta.full_name ?? meta.name ?? user.email?.split('@')[0] ?? '';
}

/**
 * Signs in with Google and gives the user's name. In a browser this leaves the page (the name is read with
 * `signedInName` when it comes back) and never resolves. Throws with a sentence a person can read.
 */
export async function signInWithGoogle(): Promise<string> {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: !isDesktopShell ? window.location.href : import.meta.env.DEV ? DESKTOP_CALLBACK : WEB_CALLBACK, skipBrowserRedirect: isDesktopShell },
  });
  if (error || !data.url) throw new Error("Couldn't reach the sign-in service. Check your connection and try again.");
  if (!isDesktopShell) return new Promise<string>(() => {}); // the page is on its way to Google

  // Listening starts before the browser is opened: someone already signed in to Google is sent back within a second
  // (found 2026-11-13: the browser arrived at a door nobody was holding yet).
  const comesBack = browserComesBack();
  comesBack.catch(() => {}); // handled below; this only keeps an early failure from being reported as unhandled
  await new Promise((ready) => setTimeout(ready, 250));
  await openInBrowser(data.url);
  const query = await comesBack.catch(() => {
    throw new Error("The sign-in didn't come back. Try again.");
  });
  // The code is one of Supabase's own (letters, digits, dashes); anything else did not come from a sign-in.
  const code = new URLSearchParams(query).get('code');
  if (!code || !/^[\w-]{8,128}$/.test(code)) throw new Error('Google sign-in was cancelled.');
  const exchanged = await supabase.auth.exchangeCodeForSession(code);
  if (exchanged.error) throw new Error("Couldn't finish signing in. Try again.");
  return (await signedInName()) ?? '';
}

/** A new account's first sign-in comes this soon after the account is made (both times are the server's). */
const FIRST_SIGN_IN_WITHIN_MS = 60_000;

/**
 * Whether the signed-in account has just been made: this is its first sign-in ever. The introduction plays
 * then and never again (owner, 2026-11-17), so signing out and in does not bring it back.
 */
export async function isFirstSignIn(): Promise<boolean> {
  const user = (await supabase.auth.getSession()).data.session?.user;
  if (!user?.last_sign_in_at) return false;
  return Date.parse(user.last_sign_in_at) - Date.parse(user.created_at) < FIRST_SIGN_IN_WITHIN_MS;
}

export const signOut = () => supabase.auth.signOut();
