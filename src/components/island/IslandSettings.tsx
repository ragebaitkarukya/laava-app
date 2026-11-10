/**
 * Settings, inside the island. Every control here changes something real,
 * straight away (see lib/settings.ts); where AskLaava cannot do something yet
 * the page says so instead of showing a switch that does nothing.
 */

import React, { useState } from 'react';
import { Bot, Check, Keyboard, Palette, Plug, Power, SlidersHorizontal } from 'lucide-react';
import pkg from '../../../package.json';
import { INTEGRATIONS } from '../../lib/agents/integrations';
import { callShell, isDesktopShell } from '../../lib/desktop-shell';
import { ACCENTS, settingsStore, useSettings, type Accent, type Settings } from '../../lib/settings';

type SectionId = 'general' | 'agents' | 'apps' | 'look' | 'keys';

const SECTIONS: { id: SectionId; label: string; icon: React.ReactNode }[] = [
  { id: 'general', label: 'General', icon: <SlidersHorizontal className="size-4" /> },
  { id: 'agents', label: 'Agents', icon: <Bot className="size-4" /> },
  { id: 'apps', label: 'Apps', icon: <Plug className="size-4" /> },
  { id: 'look', label: 'Appearance', icon: <Palette className="size-4" /> },
  { id: 'keys', label: 'Shortcuts', icon: <Keyboard className="size-4" /> },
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
      <div className="divide-y divide-[var(--laava-border)] rounded-[var(--laava-radius-card)] border border-[var(--laava-border)] bg-[var(--laava-panel-raised)]">{children}</div>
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
      <span className={`absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-[var(--laava-ease-out)] ${on ? 'translate-x-4' : ''}`} />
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
  'w-full rounded-[10px] border border-[var(--laava-border-strong)] bg-[var(--laava-panel)] px-3 py-2 text-[13px] text-[var(--laava-text)] outline-none transition-[border-color] duration-150 placeholder:text-[var(--laava-muted)] focus:border-[var(--laava-accent)]';

function General({ s }: { s: Settings }) {
  return (
    <>
      <Heading title="General" about="Who you are to AskLaava, and how the island behaves." />
      <Group label="You">
        <div className="px-3.5 py-3">
          <label className="text-[13px] font-medium" htmlFor="laava-name">
            What should AskLaava call you?
          </label>
          <input id="laava-name" className={`${field} mt-1.5`} value={s.userName} onChange={(e) => set({ userName: e.target.value })} placeholder="Your name" />
        </div>
        <div className="px-3.5 py-3">
          <label className="text-[13px] font-medium" htmlFor="laava-context">
            Anything it should keep in mind
          </label>
          <textarea id="laava-context" rows={3} className={`${field} mt-1.5 resize-none`} value={s.userContext} onChange={(e) => set({ userContext: e.target.value })} placeholder="What you do, how you like answers…" />
        </div>
      </Group>
      <Group label="The island">
        <Row title="Peek when the pointer rests on it" about="Off: it opens only on a click or Alt + Space.">
          <Switch on={s.openOnHover} onChange={(openOnHover) => set({ openOnHover })} label="Peek when the pointer rests on it" />
        </Row>
      </Group>
      {isDesktopShell && (
        <Group label="AskLaava">
          <Row title="Quit AskLaava" about="Closes it completely. Agents that are running stop.">
            <button
              type="button"
              onClick={() => void callShell('quit_app')}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--laava-status-error)]/50 px-3 text-[12px] font-medium text-[var(--laava-status-error)] transition-transform duration-150 active:scale-[0.97]"
            >
              <Power className="size-3.5" /> Quit
            </button>
          </Row>
        </Group>
      )}
      <p className="px-1 text-[11px] text-[var(--laava-muted)]">AskLaava {pkg.version}</p>
    </>
  );
}

/** What agents may and may not touch. These are the limits the app itself enforces (src-tauri/src/computer.rs), not preferences. */
const REACH: { what: string; rule: string; allowed: boolean }[] = [
  { what: 'Your own folders', rule: 'Desktop, Documents, Downloads, Pictures, Music, Videos and the rest of your user folder', allowed: true },
  { what: 'Installed apps', rule: 'Started by name, from the Start menu’s list', allowed: true },
  { what: 'Websites', rule: 'Opened in your browser at an exact address', allowed: true },
  { what: 'Deleting', rule: 'Always to the Recycle Bin, where you can restore it', allowed: true },
  { what: 'App data, saved logins, keys', rule: 'Never opened, read or changed', allowed: false },
  { what: 'Programs and scripts in folders', rule: 'Never run', allowed: false },
  { what: 'Any command line', rule: 'Not available to agents', allowed: false },
];

function Agents({ s }: { s: Settings }) {
  return (
    <>
      <Heading title="Agents" about="What AskLaava does for you in the background, and how it tells you." />
      <Group label="Acting for you">
        <Row title="Let AskLaava act on this PC" about="Off: it only talks. A request like “open Spotify” gets an answer, not an action.">
          <Switch on={s.agentsEnabled} onChange={(agentsEnabled) => set({ agentsEnabled })} label="Let AskLaava act on this PC" />
        </Row>
      </Group>
      <Group label="Telling you">
        <Row title="Show the result when a job finishes" about="The island opens a little with what was done, for a few seconds.">
          <Switch on={s.notifyWhenDone} onChange={(notifyWhenDone) => set({ notifyWhenDone })} label="Show the result when a job finishes" />
        </Row>
        <Row title="Step aside when an agent opens something" about="The island closes to its small form so it is not in front of the app or page you asked for.">
          <Switch on={s.stepAside} onChange={(stepAside) => set({ stepAside })} label="Step aside when an agent opens something" />
        </Row>
      </Group>
      <Group label="What agents can reach">
        {REACH.map((item) => (
          <Row key={item.what} title={item.what} about={item.rule}>
            <span
              className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                item.allowed ? 'bg-[color-mix(in_srgb,var(--laava-status-working)_16%,transparent)] text-[var(--laava-status-working)]' : 'bg-[color-mix(in_srgb,var(--laava-status-error)_14%,transparent)] text-[var(--laava-status-error)]'
              }`}
            >
              {item.allowed ? 'Allowed' : 'Never'}
            </span>
          </Row>
        ))}
      </Group>
      <p className="px-1 text-[12px] leading-[1.5] text-[var(--laava-muted)]">These limits are built into AskLaava itself. Nothing an agent is told, by you or by a web page, can change them.</p>
    </>
  );
}

function Apps() {
  return (
    <>
      <Heading title="Apps" about="What agents can work with today." />
      <Group label="Ready">
        {INTEGRATIONS.map((integration) => (
          <Row key={integration.id} title={integration.name} about={integration.summary}>
            <span className="flex shrink-0 items-center gap-1 text-[12px] font-medium text-[var(--laava-status-working)]">
              <span className="size-1.5 rounded-full bg-current" aria-hidden /> Ready
            </span>
          </Row>
        ))}
      </Group>
      <p className="px-1 text-[12px] leading-[1.5] text-[var(--laava-muted)]">
        Not connected yet: Gmail, Notion and other accounts. Each needs you to sign in with that service once; they will appear here with a Connect button when they are built.
      </p>
    </>
  );
}

function Look({ s }: { s: Settings }) {
  return (
    <>
      <Heading title="Appearance" about="How AskLaava looks on your screen." />
      <Group label="Theme">
        <div className="flex gap-2 p-3">
          {(['dark', 'light'] as const).map((theme) => (
            <button
              key={theme}
              type="button"
              aria-pressed={s.theme === theme}
              onClick={() => set({ theme })}
              className={`flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[10px] border text-[13px] font-medium capitalize transition-[border-color,background-color,transform] duration-150 active:scale-[0.97] ${
                s.theme === theme ? 'border-[var(--laava-accent)] bg-[var(--laava-panel)]' : 'border-[var(--laava-border)] text-[var(--laava-muted)]'
              }`}
            >
              {s.theme === theme && <Check className="size-3.5" />} {theme}
            </button>
          ))}
        </div>
      </Group>
      <Group label="Accent">
        <div className="flex gap-2 p-3">
          {(Object.keys(ACCENTS) as Accent[]).map((accent) => (
            <button
              key={accent}
              type="button"
              aria-pressed={s.accent === accent}
              aria-label={ACCENTS[accent].name}
              title={ACCENTS[accent].name}
              onClick={() => set({ accent })}
              className={`flex h-12 flex-1 items-center justify-center rounded-[12px] border transition-[border-color,transform] duration-150 active:scale-[0.96] ${s.accent === accent ? 'border-[var(--laava-text)]' : 'border-[var(--laava-border)]'}`}
            >
              <span className="size-5 rounded-full" style={{ background: s.theme === 'light' ? ACCENTS[accent].light : ACCENTS[accent].dark }} />
            </button>
          ))}
        </div>
      </Group>
    </>
  );
}

function Shortcuts() {
  return (
    <>
      <Heading title="Shortcuts" about="The keys AskLaava answers to." />
      <Group label="Anywhere on your PC">
        <Row title="Summon AskLaava" about="Opens the island with the cursor ready to type. Again puts it away.">
          <Keys keys={['Alt', 'Space']} />
        </Row>
      </Group>
      <Group label="In the island">
        <Row title="Step down" about="Open island to status line, status line to bead.">
          <Keys keys={['Esc']} />
        </Row>
        <Row title="Send">
          <Keys keys={['Enter']} />
        </Row>
        <Row title="New line">
          <Keys keys={['Shift', 'Enter']} />
        </Row>
        <Row title="Dictate" about="The round microphone button beside the message field. Press it again to stop." />
      </Group>
      <p className="px-1 text-[12px] leading-[1.5] text-[var(--laava-muted)]">These keys cannot be changed yet, and there is no hold-to-talk key or “hey laava” wake word yet.</p>
    </>
  );
}

export const IslandSettings: React.FC = () => {
  const s = useSettings();
  const [section, setSection] = useState<SectionId>('general');
  return (
    <div className="flex h-full">
      <nav aria-label="Settings sections" className="flex w-[176px] shrink-0 flex-col gap-0.5 border-r border-[var(--laava-border)] px-2 pb-3 pt-1">
        {SECTIONS.map(({ id, label, icon }) => (
          <button
            key={id}
            type="button"
            aria-current={section === id ? 'page' : undefined}
            onClick={() => setSection(id)}
            className="flex h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[13px] text-[var(--laava-muted)] transition-[background-color,color,transform] duration-150 ease-[var(--laava-ease-out)] hover:text-[var(--laava-text)] active:scale-[0.98] aria-[current=page]:bg-[var(--laava-panel-raised)] aria-[current=page]:font-medium aria-[current=page]:text-[var(--laava-text)]"
          >
            {icon}
            {label}
          </button>
        ))}
      </nav>
      {/* A section change fades in afresh (the key), with no movement of the island itself. */}
      <div key={section} className="laava-enter min-w-0 flex-1 overflow-y-auto px-5 pb-5 pt-1" role="region" aria-label="Settings">
        {section === 'general' && <General s={s} />}
        {section === 'agents' && <Agents s={s} />}
        {section === 'apps' && <Apps />}
        {section === 'look' && <Look s={s} />}
        {section === 'keys' && <Shortcuts />}
      </div>
    </div>
  );
};
