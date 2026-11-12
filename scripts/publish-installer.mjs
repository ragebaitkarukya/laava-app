// Puts the installer where anyone can download it: a public bucket in the project's Supabase storage. Prints no key.
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
const env = Object.fromEntries(readFileSync(new URL('../.env.server.local', import.meta.url), 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const made = await admin.storage.createBucket('downloads', { public: true });
console.log('bucket:', made.error ? made.error.message : 'created');
const file = readFileSync(new URL('../src-tauri/target/release/bundle/nsis/AskLaava_0.1.0_x64-setup.exe', import.meta.url));
for (const name of ['AskLaava_0.1.0_x64-setup.exe', 'AskLaava-Setup.exe']) {
  const up = await admin.storage.from('downloads').upload(name, file, { contentType: 'application/vnd.microsoft.portable-executable', upsert: true, cacheControl: '300' });
  console.log(name, up.error ? 'FAILED: ' + up.error.message : 'uploaded');
}
console.log(admin.storage.from('downloads').getPublicUrl('AskLaava-Setup.exe').data.publicUrl);
