/**
 * Settings, inside the island. Every control here changes something real,
 * straight away (see lib/settings.ts); where AskLaava cannot do something yet
 * the page says so instead of showing a switch that does nothing.
 */

import React, { useEffect, useState } from 'react';
import pkg from '../../../package.json';
import { callShell, isDesktopShell } from '../../lib/desktop-shell';
import { settingsStore, useSettings, type Settings } from '../../lib/settings';
import { checkForUpdate, installUpdate, useUpdateState } from '../../lib/updates';
import { deleteAccount, logOut, whoIsSignedIn } from '../../lib/connected-apps';
import { settingsSection, useSettingsSection, type SettingsSection } from '../../lib/settings-section';
import { IntegrationsPage } from './IntegrationsPage';

/** The sidebar, in groups as in HeyClicky's settings: the account, AskLaava itself, then work. */
const SECTIONS: { id: SettingsSection; label: string; group: string }[] = [
  { id: 'account', label: 'Account', group: '' },
  { id: 'general', label: 'General', group: '' },
  { id: 'keys', label: 'Shortcuts', group: 'AskLaava' },
  { id: 'integrations', label: 'Integrations', group: 'Work' },
  { id: 'agents', label: 'Agents', group: 'Work' },
];

const set = (change: Partial<Settings>) => settingsStore.set(change);

function Heading({ title, about }: { title: string; about: string }) {
  return (
    <header className="mb-4">
      <h2 className="text-[20px] font-semibold tracking-tight">{title}</h2>
      <p className="mt-0.5 text-[13px] text-[var(--laava-muted)]">{about}</p>
    </header>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="mb-5">
      <h3 className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--laava-muted)]">{label}</h3>
      <div className="divide-y divide-[var(--laava-border)] rounded-[var(--laava-radius-card)] bg-[var(--laava-panel-raised)]">{children}</div>
    </section>
  );
}

function Row({ title, about, children }: { title: string; about?: string; children?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-4 px-3.5 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium">{title}</p>
        {about && <p className="mt-0.5 text-[12px] leading-[1.45] text-[var(--laava-muted)]">{about}</p>}
      </div>
      {children}
    </div>
  );
}

/** A switch: the knob slides (transform only), and the whole thing gives slightly under the press. */
function Switch({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative h-6 w-10 shrink-0 rounded-full transition-[background-color,transform] duration-200 ease-[var(--laava-ease-out)] active:scale-[0.96] ${on ? 'bg-[var(--laava-accent)]' : 'bg-[var(--laava-border-strong)]'}`}
    >
      <span className={`absolute left-0.5 top-0.5 size-5 rounded-full shadow-sm transition-transform duration-200 ease-[var(--laava-ease-out)] ${on ? 'translate-x-4 bg-[var(--laava-accent-ink)]' : 'bg-[var(--laava-text)]'}`} />
    </button>
  );
}

function Keys({ keys }: { keys: string[] }) {
  return (
    <span className="flex shrink-0 gap-1">
      {keys.map((key) => (
        <kbd key={key} className="rounded-md border border-[var(--laava-border-strong)] bg-[var(--laava-panel)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--laava-text)]">
          {key}
        </kbd>
      ))}
    </span>
  );
}

const field =
  'w-full rounded-[10px] border border-[var(--laava-border-strong)] bg-[var(--laava-panel)] px-3 py-2 text-[13px] text-[var(--laava-text)] outline-none transition-[border-color] duration-150 placeholder:text-[var(--laava-muted)] focus:border-[var(--laava-muted)]';

/**
 * Which microphone dictation listens to: every one Windows has, found when Settings opens and again whenever one is
 * plugged in or removed. Windows gives their names only once the microphone has been allowed, which the shell does.
 */
function MicrophonePicker({ chosen }: { chosen: string }) {
  const [microphones, setMicrophones] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    const devices = navigator.mediaDevices;
    if (!devices?.enumerateDevices) return;
    let alive = true;
    const look = () => void devices.enumerateDevices().then((all) => alive && setMicrophones(all.filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications')));
    look();
    devices.addEventListener('devicechange', look);
    return () => {
      alive = false;
      devices.removeEventListener('devicechange', look);
    };
  }, []);
  const missing = chosen !== '' && !microphones.some((m) => m.deviceId === chosen);
  return (
    <div className="px-3.5 py-3">
      <label className="text-[13px] font-medium" htmlFor="laava-microphone">
        Microphone
      </label>
      <select id="laava-microphone" className={`${field} mt-1.5`} value={missing ? '' : chosen} onChange={(e) => set({ microphoneId: e.target.value })}>
        <option value="">Windows' default</option>
        {microphones.map((m, i) => (
          <option key={m.deviceId} value={m.deviceId}>
            {m.label || `Microphone ${i + 1}`}
          </option>
        ))}
      </select>
      <p className="mt-1 text-[12px] text-[var(--laava-muted)]">
        {microphones.length === 0 ? 'No microphone found.' : missing ? 'The one you chose is not connected, so the default is used.' : 'What dictation listens to. Only AskLaava uses this choice; Windows keeps its own.'}
      </p>
    </div>
  );
}

function General({ s }: { s: Settings }) {
  return (
    <>
      <Heading title="General" about="You, and how the island behaves." />
      <Group label="You">
        <div className="px-3.5 py-3">
          <label className="text-[13px] font-medium" htmlFor="laava-name">
            Your name
          </label>
          <input id="laava-name" className={`${field} mt-1.5`} value={s.userName} onChange={(e) => set({ userName: e.target.value })} />
        </div>
        <div className="px-3.5 py-3">
          <label className="text-[13px] font-medium" htmlFor="laava-context">
            Worth knowing about you
          </label>
          <textarea id="laava-context" rows={3} className={`${field} mt-1.5 resize-none`} value={s.userContext} onChange={(e) => set({ userContext: e.target.value })} />
          <p className="mt-1 text-[12px] text-[var(--laava-muted)]">Your work, how you like answers. AskLaava reads this with every message.</p>
        </div>
      </Group>
      <Group label="Voice">
        <MicrophonePicker chosen={s.microphoneId} />
      </Group>
      <Group label="The island">
        <Row title="Open when the pointer rests on it" about="Off, it opens only on a click or Alt + Space.">
          <Switch on={s.openOnHover} onChange={(openOnHover) => set({ openOnHover })} label="Open when the pointer rests on it" />
        </Row>
      </Group>
      {isDesktopShell && (
        <Group label="On this PC">
          <Row title="Start with Windows" about="The island is at the top of the screen from the moment you log in.">
            <Switch on={s.startWithWindows} onChange={(startWithWindows) => set({ startWithWindows })} label="Start with Windows" />
          </Row>
          <Row title="Show in screenshots, recordings and screen sharing" about="Off: AskLaava is left out of them, so only you see it. AskLaava's own look at your screen never includes itself.">
            <Switch on={s.showInCaptures} onChange={(showInCaptures) => set({ showInCaptures })} label="Show in screenshots, recordings and screen sharing" />
          </Row>
        </Group>
      )}
      {isDesktopShell && (
        <Group label="AskLaava">
          <UpdateRow />
          <Row title="The introduction" about="AskLaava shows you around again, with its own cursor.">
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event('laava:tour'))}
              className="h-8 shrink-0 rounded-full border border-[var(--laava-border-strong)] px-3.5 text-[12px] font-medium transition-transform duration-150 active:scale-[0.97]"
            >
              Play it again
            </button>
          </Row>
          <Row title="Quit" about="Closes AskLaava. Any job still running stops.">
            <button
              type="button"
              onClick={() => void callShell('quit_app')}
              className="h-8 rounded-full border border-[var(--laava-status-error)]/50 px-3.5 text-[12px] font-medium text-[var(--laava-status-error)] transition-transform duration-150 active:scale-[0.97]"
            >
              Quit AskLaava
            </button>
          </Row>
        </Group>
      )}
    </>
  );
}

/** Updates: a newer version, once downloaded, is one press away; or ask now whether there is one. */
function UpdateRow() {
  const update = useUpdateState();
  const ready = update.status === 'ready' || update.status === 'installing';
  const about = {
    idle: `You have ${pkg.version}. AskLaava also looks by itself every few hours.`,
    checking: 'Looking for a newer version…',
    none: `${pkg.version} is the newest version.`,
    failed: "Couldn't reach the update server. Try again in a moment.",
    ready: `${'version' in update ? update.version : ''} is ready. AskLaava closes for a few seconds and comes back.`,
    installing: 'Updating. AskLaava closes for a few seconds and comes back.',
  }[update.status];
  return (
    <Row title={ready ? 'An update is ready' : 'Updates'} about={about}>
      <button
        type="button"
        disabled={update.status === 'checking' || update.status === 'installing'}
        onClick={() => void (ready ? installUpdate() : checkForUpdate())}
        className={`h-8 shrink-0 rounded-full px-3.5 text-[12px] font-medium transition-transform duration-150 active:scale-[0.97] disabled:opacity-50 ${ready ? 'bg-[var(--laava-accent)] text-[var(--laava-accent-ink)]' : 'border border-[var(--laava-border-strong)]'}`}
      >
        {ready && 'version' in update ? `Update to ${update.version}` : 'Check for updates'}
      </button>
    </Row>
  );
}

/** What agents may and may not touch. These are the limits the app itself enforces (src-tauri/src/computer.rs), not preferences. */
const REACH: { what: string; rule: string; allowed: boolean }[] = [
  { what: 'Your folders', rule: 'Desktop, Documents, Downloads, Pictures, Music, Videos and the rest of your user folder.', allowed: true },
  { what: 'Your apps', rule: 'Anything in the Start menu, opened by name.', allowed: true },
  { what: 'Websites', rule: 'Opened in your browser.', allowed: true },
  { what: 'Deleting', rule: 'Goes to the Recycle Bin, so you can get it back.', allowed: true },
  { what: 'Saved logins, keys, app data', rule: 'Never opened or changed.', allowed: false },
  { what: 'Programs and scripts found in folders', rule: 'Never run.', allowed: false },
  { what: 'Commands', rule: 'Agents cannot run a command line.', allowed: false },
];

function Agents({ s }: { s: Settings }) {
  return (
    <>
      <Heading title="Agents" about="The work AskLaava does for you in the background." />
      <Group label="Doing things">
        <Row title="Let AskLaava do things on this PC" about="Off, it only talks: “open Spotify” gets a reply, nothing opens.">
          <Switch on={s.agentsEnabled} onChange={(agentsEnabled) => set({ agentsEnabled })} label="Let AskLaava do things on this PC" />
        </Row>
      </Group>
      <Group label="Telling you">
        <Row title="Show me when a job is done" about="The island opens a little with the result, then goes back.">
          <Switch on={s.notifyWhenDone} onChange={(notifyWhenDone) => set({ notifyWhenDone })} label="Show me when a job is done" />
        </Row>
        <Row title="Get out of the way" about="When a job opens an app or a page, the island closes so you can see it.">
          <Switch on={s.stepAside} onChange={(stepAside) => set({ stepAside })} label="Get out of the way" />
        </Row>
        <Row title="Sounds" about="A soft tap when you press something, and a few notes when a job starts and when it ends.">
          <Switch on={s.sounds} onChange={(sounds) => set({ sounds })} label="Sounds" />
        </Row>
      </Group>
      <Group label="What agents can touch">
        {REACH.map((item) => (
          <Row key={item.what} title={item.what} about={item.rule}>
            <span className={`shrink-0 text-[11px] font-semibold ${item.allowed ? 'text-[var(--laava-status-working)]' : 'text-[var(--laava-status-error)]'}`}>{item.allowed ? 'Yes' : 'Never'}</span>
          </Row>
        ))}
      </Group>
      <p className="px-1 text-[12px] leading-[1.5] text-[var(--laava-muted)]">These limits are part of AskLaava. Nothing you or a web page tells an agent can change them.</p>
    </>
  );
}

/** The account: who is signed in, logging out, and deleting the account with everything AskLaava holds. */
function Account() {
  const [who, setWho] = useState<{ name: string; email: string } | null>(null);
  const [step, setStep] = useState<'idle' | 'confirm' | 'deleting'>('idle');
  const [trouble, setTrouble] = useState<string | null>(null);
  useEffect(() => {
    void whoIsSignedIn().then(setWho);
  }, []);
  return (
    <>
      <Heading title="Account" about="Who is signed in to AskLaava on this PC." />
      <Group label="Signed in">
        <Row title={who?.name || 'Signed in'} about={who?.email || undefined}>
          <button type="button" onClick={() => void logOut()} className="h-8 shrink-0 rounded-full border border-[var(--laava-border-strong)] px-3.5 text-[12px] font-medium transition-transform duration-150 active:scale-[0.97]">
            Log out
          </button>
        </Row>
      </Group>
      <Group label="Delete account">
        <div className="flex flex-col gap-3 px-3.5 py-3">
          <p className="text-[12.5px] leading-[1.5] text-[var(--laava-muted)]">
            Deletes your AskLaava account for good: your connected apps (and the access AskLaava had to them) and your sign-in, from our side; and every chat and setting on this PC. It cannot be undone. Only what this month's free plan has used is kept, under a one-way fingerprint of your email, so signing in again continues from what was left.
          </p>
          {trouble && (
            <p role="alert" className="text-[12.5px] text-[var(--laava-status-error)]">
              {trouble}
            </p>
          )}
          {step === 'idle' ? (
            <button
              type="button"
              onClick={() => setStep('confirm')}
              className="h-8 self-start rounded-full border border-[var(--laava-status-error)]/50 px-3.5 text-[12px] font-medium text-[var(--laava-status-error)] transition-transform duration-150 active:scale-[0.97]"
            >
              Delete account…
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={step === 'deleting'}
                onClick={() => {
                  setStep('deleting');
                  setTrouble(null);
                  void deleteAccount().catch((err: Error) => {
                    setTrouble(err.message);
                    setStep('confirm');
                  });
                }}
                className="h-8 rounded-full bg-[var(--laava-status-error)] px-3.5 text-[12px] font-semibold text-white transition-transform duration-150 active:scale-[0.97] disabled:opacity-60"
              >
                {step === 'deleting' ? 'Deleting…' : 'Yes, delete everything'}
              </button>
              <button type="button" disabled={step === 'deleting'} onClick={() => setStep('idle')} className="h-8 rounded-full px-3.5 text-[12px] font-medium text-[var(--laava-muted)] hover:text-[var(--laava-text)]">
                Keep my account
              </button>
            </div>
          )}
        </div>
      </Group>
    </>
  );
}

function Shortcuts() {
  return (
    <>
      <Heading title="Shortcuts" about="The keys AskLaava answers to." />
      <Group label="Anywhere">
        <Row title="Open AskLaava" about="Opens the island ready to type. Press again to put it away.">
          <Keys keys={['Alt', 'Space']} />
        </Row>
      </Group>
      <Group label="In the island">
        <Row title="Close">
          <Keys keys={['Esc']} />
        </Row>
        <Row title="Send">
          <Keys keys={['Enter']} />
        </Row>
        <Row title="New line">
          <Keys keys={['Shift', 'Enter']} />
        </Row>
      </Group>
      <p className="px-1 text-[12px] leading-[1.5] text-[var(--laava-muted)]">You cannot change these yet. To talk instead of type, use the round button next to the message field.</p>
    </>
  );
}

export const IslandSettings: React.FC = () => {
  const s = useSettings();
  const section = useSettingsSection();
  return (
    <div className="flex h-full">
      <nav aria-label="Settings sections" className="flex w-[168px] shrink-0 flex-col gap-0.5 px-2.5 pb-3 pt-1">
        {SECTIONS.map(({ id, label, group }, i) => (
          <React.Fragment key={id}>
            {group && group !== SECTIONS[i - 1]?.group && <p className="mb-0.5 mt-3 px-3 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--laava-muted)]">{group}</p>}
            <button
              type="button"
              aria-current={section === id ? 'page' : undefined}
              onClick={() => settingsSection.set(id)}
              className="flex h-9 shrink-0 items-center rounded-[10px] px-3 text-left text-[13px] text-[var(--laava-muted)] transition-[background-color,color,transform] duration-150 ease-[var(--laava-ease-out)] hover:text-[var(--laava-text)] active:scale-[0.98] aria-[current=page]:bg-[var(--laava-panel-raised)] aria-[current=page]:font-medium aria-[current=page]:text-[var(--laava-text)]"
            >
              {label}
            </button>
          </React.Fragment>
        ))}
        {/* What this is, and which version: at the foot of the sidebar. */}
        <div className="mt-auto px-3 pt-3">
          <p className="text-[12px] font-semibold">AskLaava</p>
          <p className="text-[11px] tabular-nums text-[var(--laava-muted)]">Version {pkg.version}</p>
        </div>
      </nav>
      {/* A section change fades in afresh (the key), with no movement of the island itself. */}
      <div key={section} className="laava-enter min-w-0 flex-1 overflow-y-auto px-5 pb-5 pt-1" role="region" aria-label="Settings">
        {section === 'account' && <Account />}
        {section === 'general' && <General s={s} />}
        {section === 'agents' && <Agents s={s} />}
        {section === 'integrations' && <IntegrationsPage />}
        {section === 'keys' && <Shortcuts />}
      </div>
    </div>
  );
};
