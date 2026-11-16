/**
 * Publishes a release: builds the signed installer and puts it where both new
 * and installed copies find it, in the public Supabase bucket "downloads":
 *
 *   AskLaava-Setup.exe               what the website's download button gets (always the newest)
 *   AskLaava_<version>_x64-setup.exe this version, kept (latest.json points at it)
 *   latest.json                      what installed copies ask: the newest version, where it is, its signature
 *
 * The version is the one in src-tauri/tauri.conf.json: raise it there (and in
 * package.json and src-tauri/Cargo.toml) before publishing, or installed
 * copies will not see anything new.
 *
 * Signing uses the private update key on this PC (~/.tauri/asklaava-updater.key)
 * and its password from .env.server.local. Without them no update can ever be
 * published again for copies already installed: keep both backed up.
 *
 *   node scripts/publish-release.mjs ["what is new, one line"]
 *   node scripts/publish-release.mjs --skip-build ["..."]   (publish what was last built)
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { targetDir } from './target-dir.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const env = Object.fromEntries(
  readFileSync(path.join(ROOT, '.env.server.local'), 'utf8')
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()])
);
const args = process.argv.slice(2);
const skipBuild = args.includes('--skip-build');
const notes = args.filter((a) => a !== '--skip-build').join(' ') || 'Improvements and fixes.';
const version = JSON.parse(readFileSync(path.join(ROOT, 'src-tauri/tauri.conf.json'), 'utf8')).version;
const keyFile = path.join(homedir(), '.tauri', 'asklaava-updater.key');
if (!existsSync(keyFile)) throw new Error(`The update key is missing (${keyFile}). Without it installed copies cannot be updated.`);

if (!skipBuild) {
  console.log(`Building AskLaava ${version}…`);
  execSync('pnpm tauri build', {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, TAURI_SIGNING_PRIVATE_KEY: readFileSync(keyFile, 'utf8'), TAURI_SIGNING_PRIVATE_KEY_PASSWORD: env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD },
  });
}

const bundle = path.join(targetDir(ROOT), 'release/bundle/nsis');
const installerName = `AskLaava_${version}_x64-setup.exe`;
const installer = readFileSync(path.join(bundle, installerName));
const signature = readFileSync(path.join(bundle, `${installerName}.sig`), 'utf8').trim();

const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const bucket = admin.storage.from('downloads');
const put = async (name, body, contentType, cacheControl) => {
  const { error } = await bucket.upload(name, body, { contentType, upsert: true, cacheControl });
  if (error) throw new Error(`${name}: ${error.message}`);
  console.log('uploaded', name);
};
const EXE = 'application/vnd.microsoft.portable-executable';
await put(installerName, installer, EXE, '31536000');
await put('AskLaava-Setup.exe', installer, EXE, '300');
const latest = {
  version,
  notes,
  pub_date: new Date().toISOString(),
  platforms: { 'windows-x86_64': { signature, url: bucket.getPublicUrl(installerName).data.publicUrl } },
};
// Uploaded last: an installed copy only hears of the version once its installer is there.
await put('latest.json', JSON.stringify(latest, null, 2), 'application/json', '60');
console.log(`\nAskLaava ${version} is published. Installed copies will update within a few hours of their next start.`);
