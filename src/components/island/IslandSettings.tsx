/**
 * Settings, inside the island. Every control here changes something real,
 * straight away (see lib/settings.ts); where AskLaava cannot do something yet
 * the page says so instead of showing a switch that does nothing.
 */

import React, { useEffect, useState } from 'react';
import { Bot, Plug, Settings as GearIcon } from 'lucide-react';
import pkg from '../../../package.json';
import { callShell, isDesktopShell } from '../../lib/desktop-shell';
import { settingsStore, useSettings, type Settings } from '../../lib/settings';
import { deleteAccount, logOut, whoIsSignedIn } from '../../lib/connected-apps';
import { settingsSection, useSettingsSection, type SettingsSection } from '../../lib/settings-section';
import { IntegrationsPage } from './IntegrationsPage';
import { untilReset, useUsage } from './UsageRing';
import { FREE_PLAN } from '../../lib/freellmapi';
import { upgradePanel } from '../../lib/upgrade-panel';
import { installUpdate, lookForUpdate, useUpdateState } from '../../lib/updates';

/**
 * The sidebar, as in HeyClicky's settings (owner, 2026-11-15): the account (with the person's own picture), General
 * (everything else about AskLaava, shortcuts included), then work.
 */
const SECTIONS: { id: SettingsSection; label: string; group: string; icon?: React.ReactNode }[] = [
  { id: 'account', label: 'Account', group: '' },
  { id: 'general', label: 'General', group: '', icon: <GearIcon className="size-[15px]" /> },
  { id: 'integrations', label: 'Integrations', group: 'Work', icon: <Plug className="size-[15px]" /> },
  { id: 'agents', label: 'Agents', group: 'Work', icon: <Bot className="size-[15px]" /> },
];

type Who = { name: string; email: string; picture: string } | null;
function useWho(): Who {
  const [who, setWho] = useState<Who>(null);
  useEffect(() => {
    void whoIsSignedIn().then(setWho);
  }, []);
  return who;
}

/** The person's Google picture, or the first letter of their name on a disc when there is none (or it fails to load). */
function Avatar({ who, size = 20 }: { who: Who; size?: number }) {
  const [broken, setBroken] = useState(false);
  const letter = (who?.name || who?.email || '?').trim().charAt(0).toUpperCase();
  return who?.picture && !broken ? (
    <img src={who.picture} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
  ) : (
    <span className="grid shrink-0 place-items-center rounded-full bg-[var(--laava-border-strong)] text-[10px] font-semibold" style={{ width: size, height: size }} aria-hidden>
      {letter}
    </span>
  );
}

const set = (change: Partial<Settings>) => settingsStore.set(change);

function Heading({ title, about }: { title: string; about: string }) {
  return (
    <header className="mb-4">
      {/* Bold and large, so it reads as the page's heading and not as one more thing to click (owner, 2026-11-16). */}
      <h2 className="text-[23px] font-bold tracking-tight">{title}</h2>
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
        {microphones.length === 0 ? 'No microphone found. Hard to hear you like this.' : missing ? "Your pick isn't plugged in, so Windows' default is standing in." : 'The mic AskLaava listens with. Windows keeps its own setting; we leave it alone.'}
      </p>
    </div>
  );
}

const smallButton = 'h-8 shrink-0 rounded-full border border-[var(--laava-border-strong)] px-3.5 text-[12px] font-medium transition-transform duration-150 active:scale-[0.97] disabled:opacity-50';

/**
 * Updating from Settings (owner, 2026-11-17: the chat says when a newer version is ready, but someone who never
 * chats must be able to update from here too). The same button as in the chat and on Home.
 */
function UpdateRow() {
  const update = useUpdateState();
  const waiting = update.status === 'ready' || update.status === 'installing';
  const about = waiting
    ? `AskLaava ${update.version} is ready. It takes a few seconds, then I'm right back.`
    : update.status === 'checking'
      ? 'Looking for a newer version…'
      : update.status === 'failed'
        ? "Couldn't check just now. Are you online?"
        : `You're on ${pkg.version}${update.status === 'none' ? ', the newest.' : '.'}`;
  return (
    <Group label="AskLaava">
      <Row title="Updates" about={about}>
        {waiting ? (
          <button type="button" className="laava-update-chip" disabled={update.status === 'installing'} onClick={() => void installUpdate()}>
            {update.status === 'installing' ? 'Updating…' : `Update to ${update.version}`}
          </button>
        ) : (
          <button type="button" className={smallButton} disabled={update.status === 'checking'} onClick={() => void lookForUpdate()}>
            Check now
          </button>
        )}
      </Row>
    </Group>
  );
}

function General({ s }: { s: Settings }) {
  return (
    <>
      <Heading title="General" about="How the little island at the top behaves." />
      <Group label="Voice">
        <MicrophonePicker chosen={s.microphoneId} />
      </Group>
      <Group label="The island">
        <Row title="Open when the pointer rests on it" about="Off, it waits for a click or Alt + Space.">
          <Switch on={s.openOnHover} onChange={(openOnHover) => set({ openOnHover })} label="Open when the pointer rests on it" />
        </Row>
      </Group>
      {isDesktopShell && (
        <Group label="On this PC">
          <Row title="Start with Windows" about="Up and ready the moment you log in.">
            <Switch on={s.startWithWindows} onChange={(startWithWindows) => set({ startWithWindows })} label="Start with Windows" />
          </Row>
          <Row title="Show in screenshots, recordings and screen sharing" about="Off, AskLaava stays out of your screenshots, recordings and calls. Only you see it.">
            <Switch on={s.showInCaptures} onChange={(showInCaptures) => set({ showInCaptures })} label="Show in screenshots, recordings and screen sharing" />
          </Row>
        </Group>
      )}
      <UpdateRow />
      <Shortcuts />
    </>
  );
}

/** What agents may and may not touch. These are the limits the app itself enforces (src-tauri/src/computer.rs), not preferences. */
const REACH: { what: string; rule: string; allowed: boolean }[] = [
  { what: 'Your folders', rule: 'Desktop, Documents, Downloads, Pictures, Music, Videos and the rest of your user folder.', allowed: true },
  { what: 'Your apps', rule: 'Anything in the Start menu, opened by name.', allowed: true },
  { what: 'Websites', rule: 'Opened in your browser.', allowed: true },
  { what: 'Deleting', rule: 'Goes to the Recycle Bin, so nothing is really gone.', allowed: true },
  { what: 'Saved logins, keys, app data', rule: 'Hands off. Always.', allowed: false },
  { what: 'Programs and scripts found in folders', rule: 'Never run. Not even the harmless-looking ones.', allowed: false },
  { what: 'Commands', rule: 'No command line. Not even a little one.', allowed: false },
];

function Agents({ s }: { s: Settings }) {
  return (
    <>
      <Heading title="Agents" about="The jobs AskLaava gets done while you get on with yours." />
      <Group label="Doing things">
        <Row title="Let AskLaava do things on this PC" about="Off, it's all talk: ask it to open Spotify and it only tells you how.">
          <Switch on={s.agentsEnabled} onChange={(agentsEnabled) => set({ agentsEnabled })} label="Let AskLaava do things on this PC" />
        </Row>
      </Group>
      <Group label="Telling you">
        <Row title="Show me when a job is done" about="The island peeks out with the result, then tucks itself away.">
          <Switch on={s.notifyWhenDone} onChange={(notifyWhenDone) => set({ notifyWhenDone })} label="Show me when a job is done" />
        </Row>
        <Row title="Get out of the way" about="When a job opens something, the island ducks out of the way.">
          <Switch on={s.stepAside} onChange={(stepAside) => set({ stepAside })} label="Get out of the way" />
        </Row>
        <Row title="Sounds" about="Little taps and chimes. Nothing that will startle the cat.">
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
      <p className="px-1 text-[12px] leading-[1.5] text-[var(--laava-muted)]">These rules are built in. No prompt, web page or sweet talk changes them.</p>
    </>
  );
}

/** One count of the plan: how much is used of how many, as a number and a bar. */
function PlanMeter({ label, used, limit }: { label: string; used: number; limit: number }) {
  return (
    <div className="min-w-0 flex-1">
      <p className="text-[12px] text-[var(--laava-muted)]">{label}</p>
      <p className="mt-0.5 text-[13px] font-semibold tabular-nums">
        {used} / {limit}
      </p>
      <div className="laava-usage-bar" data-spent={used >= limit} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={used}>
        <span style={{ transform: `scaleX(${Math.min(1, used / Math.max(limit, 1))})` }} />
      </div>
    </div>
  );
}

/** A row of the account card that is itself the button (HeyClicky's: "Log out" over the email, red for the ones that end things). */
function ActionRow({ title, about, danger = false, onClick }: { title: string; about?: string; danger?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="block w-full px-3.5 py-3 text-left transition-[background-color] duration-150 hover:bg-white/[0.03]">
      <p className={`text-[13px] font-medium ${danger ? 'text-[var(--laava-status-error)]' : ''}`}>{title}</p>
      {about && <p className="mt-0.5 text-[12px] text-[var(--laava-muted)]">{about}</p>}
    </button>
  );
}

/** The account (owner, 2026-11-15, after HeyClicky's): the plan and what is used of it, then logging out, deleting the account, quitting. */
function Account() {
  const who = useWho();
  const { usage } = useUsage();
  const [step, setStep] = useState<'idle' | 'confirm' | 'deleting'>('idle');
  const [trouble, setTrouble] = useState<string | null>(null);
  const tasks = usage?.tasks ?? { used: 0, limit: FREE_PLAN.tasks };
  const voice = usage?.voice ?? { used: 0, limit: FREE_PLAN.voice };
  return (
    <>
      <Heading title="Account" about="Your plan, what you've used, and the exits." />
      <Group label="Plan">
        <div className="px-4 py-4">
          <p className="text-[14px] font-semibold">You&rsquo;re on Free.</p>
          <p className="mt-1 text-[12.5px] leading-[1.45] text-[var(--laava-muted)]">
            Each month you get {tasks.limit} Asks (anything AskLaava writes, draws, builds or does for you) and {voice.limit} Talk-backs (when it answers out loud).{usage ? ` Fresh ones in ${untilReset(usage.resetsAt)}.` : ''}
          </p>
          <div className="mt-4 flex gap-6">
            <PlanMeter label="Asks" used={tasks.used} limit={tasks.limit} />
            <PlanMeter label="Talk-backs" used={voice.used} limit={voice.limit} />
          </div>
          <button type="button" onClick={() => upgradePanel.set(true)} className="laava-upgrade-pill mt-5 !h-10 !px-6 !text-[13.5px]">
            Upgrade AskLaava
          </button>
        </div>
      </Group>
      <Group label="Account">
        <ActionRow title="Log out" about={who?.email || undefined} onClick={() => void logOut()} />
        {step === 'idle' ? (
          <ActionRow title="Delete account" about="Gone for good. No undo, no take-backs." danger onClick={() => setStep('confirm')} />
        ) : (
          <div className="flex flex-col gap-3 px-3.5 py-3">
            <p className="text-[12.5px] leading-[1.5] text-[var(--laava-muted)]">
              This wipes your AskLaava account for good: your connected apps (and the access AskLaava had to them), your sign-in, and every chat and setting on this PC. There&rsquo;s no undo. One thing stays: what you&rsquo;ve used this month, kept as a one-way fingerprint of your email, so signing up again doesn&rsquo;t mean a fresh plan.
            </p>
            {trouble && (
              <p role="alert" className="text-[12.5px] text-[var(--laava-status-error)]">
                {trouble}
              </p>
            )}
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
                {step === 'deleting' ? 'Deleting…' : 'Yes, delete it all'}
              </button>
              <button type="button" disabled={step === 'deleting'} onClick={() => setStep('idle')} className="h-8 rounded-full px-3.5 text-[12px] font-medium text-[var(--laava-muted)] hover:text-[var(--laava-text)]">
                Actually, keep it
              </button>
            </div>
          </div>
        )}
        {isDesktopShell && <ActionRow title="Quit AskLaava" about="Closes AskLaava. Jobs in the middle of something stop too." danger onClick={() => void callShell('quit_app')} />}
      </Group>
    </>
  );
}

function Shortcuts() {
  return (
    <>
      <Group label="Shortcuts">
        <Row title="Talk to AskLaava" about="Hold, say it, let go. It answers out loud.">
          <Keys keys={['Alt', 'Space']} />
        </Row>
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
      <p className="-mt-3 mb-5 px-1 text-[12px] leading-[1.5] text-[var(--laava-muted)]">You can&rsquo;t change these yet. Soon.</p>
    </>
  );
}

export const IslandSettings: React.FC = () => {
  const s = useSettings();
  const section = useSettingsSection();
  const who = useWho();
  return (
    <div className="flex h-full">
      <nav aria-label="Settings sections" className="flex w-[168px] shrink-0 flex-col gap-0.5 px-2.5 pb-3 pt-1">
        {SECTIONS.map(({ id, label, group, icon }, i) => (
          <React.Fragment key={id}>
            {group && group !== SECTIONS[i - 1]?.group && <p className="mb-0.5 mt-3 px-3 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--laava-muted)]">{group}</p>}
            <button
              type="button"
              aria-current={section === id ? 'page' : undefined}
              onClick={() => settingsSection.set(id)}
              className="flex h-9 shrink-0 items-center gap-2.5 rounded-[10px] px-3 text-left text-[13px] text-[var(--laava-muted)] transition-[background-color,color,transform] duration-150 ease-[var(--laava-ease-out)] hover:text-[var(--laava-text)] active:scale-[0.98] aria-[current=page]:bg-[var(--laava-panel-raised)] aria-[current=page]:font-medium aria-[current=page]:text-[var(--laava-text)]"
            >
              {id === 'account' ? <Avatar who={who} /> : icon}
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
      </div>
    </div>
  );
};
