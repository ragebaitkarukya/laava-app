/**
 * Deleting an account, for good. Asked by the signed-in user for themselves only:
 *
 *   DELETE /account
 *
 * removes, in this order, everything AskLaava holds about them:
 *   1. their connected apps at Composio (the apps' tokens kept there),
 *   2. their account (the sign-in), which takes their row of public.usage with it
 *      (the table's foreign key deletes it).
 * What the email has used of this month's free plan is kept first, under a one-way
 * fingerprint of the email (public.remember_usage): signing in again with it continues
 * from what was left, it does not start a new free plan.
 * Conversations and settings live only on the user's PC; the app clears those itself.
 */

import { createClient } from 'jsr:@supabase/supabase-js@2';

const COMPOSIO = 'https://backend.composio.dev/api/v3.1';
const KEY = Deno.env.get('COMPOSIO_API_KEY') ?? '';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'DELETE, OPTIONS',
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

/** Removes every connection the user has at Composio (all of them, whatever their state). */
async function forgetConnections(user: string): Promise<number> {
  if (!KEY) return 0;
  let removed = 0;
  for (let page = 0; page < 10; page++) {
    const res = await fetch(`${COMPOSIO}/connected_accounts?user_ids=${encodeURIComponent(user)}&limit=100`, { headers: { 'x-api-key': KEY } });
    const items: { id: string }[] = res.ok ? ((await res.json())?.items ?? []) : [];
    if (!items.length) break;
    for (const item of items) {
      const gone = await fetch(`${COMPOSIO}/connected_accounts/${encodeURIComponent(item.id)}`, { method: 'DELETE', headers: { 'x-api-key': KEY } });
      if (gone.ok) removed++;
      await gone.body?.cancel();
    }
  }
  return removed;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'DELETE') return json(405, { error: { message: 'Only DELETE.' } });

  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: who } = await admin.auth.getUser(token);
  const user = who?.user?.id;
  if (!user) return json(401, { error: { message: 'Sign in to delete your account.' } });

  try {
    const connections = await forgetConnections(user);
    const kept = await admin.rpc('remember_usage', { p_user: user });
    if (kept.error) throw new Error(kept.error.message); // never delete the account and lose what was used
    const { error } = await admin.auth.admin.deleteUser(user);
    if (error) throw new Error(error.message);
    return json(200, { deleted: true, connections });
  } catch (err) {
    console.error(err instanceof Error ? err.message : 'failed');
    return json(500, { error: { message: 'The account could not be deleted just now. Try again in a moment.' } });
  }
});
