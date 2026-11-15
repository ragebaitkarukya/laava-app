/**
 * Settings > Integrations: the apps an agent can work in directly. Built after the owner's recording of
 * HeyClicky's page (2026-11-13): what works on this PC already, a search, the connected apps with their
 * accounts (Disconnect, add another), then every app on offer with its Connect button. Connecting opens the
 * app's own sign-in in the user's browser; the connection appears here by itself once it is made.
 *
 * Chrome has a card of its own under "On this PC": research runs in the user's own Chrome once they add the
 * AskLaava extension (extension/chrome) and type the code shown here into it.
 */

import { useEffect, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { INTEGRATIONS } from '../../lib/agents/integrations';
import { chromeStatus, showChromeExtensionFolder, type ChromeStatus } from '../../lib/chrome';
import { ACCESS_ABOUT, ACCESS_LABEL, type Access } from '../../lib/app-access';
import { settingsStore, useSettings } from '../../lib/settings';
import { cancelConnecting, connectApp, disconnectApp, refreshApps, useConnectedApps, whoIsSignedIn, type AppInfo, type ConnectedAccount } from '../../lib/connected-apps';

const since = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `since ${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
};

/** An app's logo on a small white tile (logos are drawn for light backgrounds); its first letter if it will not load. */
export function AppLogo({ app, size = 30 }: { app: Pick<AppInfo, 'logo' | 'name'>; size?: number }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="laava-app-logo" style={{ width: size, height: size }} aria-hidden>
      {failed ? <b>{app.name.charAt(0)}</b> : <img src={app.logo} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />}
    </span>
  );
}

/**
 * A connected account's face: the picture the app gives; the user's own Google picture when it is the account
 * they signed in to AskLaava with; otherwise the app's own icon.
 */
function AccountPicture({ account, app, me }: { account: ConnectedAccount; app: AppInfo; me: { email: string; picture: string } | null }) {
  const [failed, setFailed] = useState(false);
  const own = !!me?.picture && !!account.label && account.label.toLowerCase() === me.email.toLowerCase();
  const src = account.picture || (own ? me!.picture : '');
  if (src && !failed) return <img className="laava-app-avatar" src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
  return (
    <span className="laava-app-avatar laava-app-avatar-icon" aria-hidden>
      <img src={app.logo} alt="" />
    </span>
  );
}

function AccountRow({ account, app, me, onRemoved }: { account: ConnectedAccount; app: AppInfo; me: { email: string; picture: string } | null; onRemoved: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="laava-app-account">
      <AccountPicture account={account} app={app} me={me} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium">{account.label || 'Connected account'}</p>
        <p className="text-[11.5px] text-[var(--laava-muted)]">
          <span className="text-[#7fd6a4]">● Connected</span> {since(account.since)}
        </p>
      </div>
      <button
        type="button"
        className="laava-app-quiet"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void disconnectApp(account.id)
            .then(onRemoved)
            .catch(() => setBusy(false));
        }}
      >
        {busy ? 'Removing…' : 'Disconnect'}
      </button>
    </div>
  );
}

/** What AskLaava may do in one connected app: three choices, with a line saying what the chosen one means. */
function AccessChoice({ app }: { app: AppInfo }) {
  const chosen: Access = useSettings().appAccess[app.slug] ?? 'all';
  const choose = (access: Access) => settingsStore.set({ appAccess: { ...settingsStore.get().appAccess, [app.slug]: access } });
  return (
    <div className="laava-app-access">
      <div role="radiogroup" aria-label={`What AskLaava may do in ${app.name}`} className="laava-app-segments">
        {(['read', 'write', 'all'] as const).map((access) => (
          <button key={access} type="button" role="radio" aria-checked={chosen === access} onClick={() => choose(access)}>
            {ACCESS_LABEL[access]}
          </button>
        ))}
      </div>
      <p className="mt-1.5 text-[11.5px] leading-[1.45] text-[var(--laava-muted)]">{ACCESS_ABOUT[chosen]}</p>
    </div>
  );
}

function ConnectButton({ app }: { app: AppInfo }) {
  const { connecting } = useConnectedApps();
  if (connecting === app.slug)
    return (
      <span className="flex shrink-0 items-center gap-2">
        <span className="text-[11.5px] text-[var(--laava-muted)]">Finish in your browser…</span>
        <button type="button" className="laava-app-quiet" onClick={cancelConnecting}>
          Cancel
        </button>
      </span>
    );
  return (
    <button type="button" className="laava-app-connect" disabled={!!connecting} onClick={() => void connectApp(app.slug)}>
      Connect
    </button>
  );
}

/** Chrome: connected, or how to connect it (add the extension, type the code). Nothing in a browser. */
function ChromeCard() {
  const [status, setStatus] = useState<ChromeStatus | null>(null);
  const [folderError, setFolderError] = useState('');
  useEffect(() => {
    let live = true;
    const look = () => void chromeStatus().then((s) => live && setStatus(s));
    look();
    const timer = window.setInterval(look, 2000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, []);
  if (!status) return null;
  return (
    <div className="laava-app-card mb-5">
      <div className="flex items-start gap-3">
        <AppLogo app={{ name: 'Chrome', logo: '/integrations/chrome.svg' }} />
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-semibold">Chrome</p>
          <p className="text-[12px] leading-[1.45] text-[var(--laava-muted)]">Research runs in your own Chrome: searches and pages open in a minimized window and close once read.</p>
        </div>
        <span className={`shrink-0 text-[11.5px] ${status.connected ? 'text-[#7fd6a4]' : 'text-[var(--laava-muted)]'}`}>{status.connected ? '● Connected' : 'Not connected'}</span>
      </div>
      {!status.connected && (
        <div className="mt-3 text-[12.5px] leading-[1.5]">
          <p className="mb-1.5 text-[var(--laava-muted)]">{status.paired ? 'Set up before: it connects by itself while Chrome is open. To set it up again:' : 'To connect it (once):'}</p>
          <ol className="flex list-decimal flex-col gap-1.5 pl-5">
            <li>In Chrome, go to chrome://extensions and turn on Developer mode (top right).</li>
            <li>
              Click Load unpacked and choose AskLaava's extension folder.
              {status.folder && (
                <span className="mt-1 flex items-center gap-2">
                  <button
                    type="button"
                    className="laava-app-quiet"
                    onClick={() => {
                      setFolderError('');
                      void showChromeExtensionFolder().catch((e: unknown) => setFolderError(e instanceof Error ? e.message : String(e)));
                    }}
                  >
                    Show folder
                  </button>
                  <span className="min-w-0 truncate select-text text-[11px] text-[var(--laava-muted)]" title={status.folder}>
                    {status.folder}
                  </span>
                </span>
              )}
              {folderError && <span className="mt-1 block text-[11.5px] text-[var(--laava-status-error)]">{folderError}</span>}
            </li>
            <li>
              Click AskLaava in Chrome's extensions menu (the puzzle piece) and type this code: <b className="select-text font-semibold tracking-[0.08em]">{status.code}</b>
            </li>
          </ol>
          <p className="mt-2 text-[11.5px] text-[var(--laava-muted)]">Until then, research reads the web without it.</p>
        </div>
      )}
    </div>
  );
}

export function IntegrationsPage() {
  const { apps, accounts, loaded, error, connecting } = useConnectedApps();
  const [query, setQuery] = useState('');
  const [me, setMe] = useState<{ email: string; picture: string } | null>(null);
  useEffect(() => {
    void refreshApps();
    void whoIsSignedIn().then(setMe);
  }, []);

  const q = query.trim().toLowerCase();
  const matches = (app: AppInfo) => !q || `${app.name} ${app.about}`.toLowerCase().includes(q);
  const connectedApps = apps.filter((app) => accounts.some((a) => a.app === app.slug) && matches(app));
  const available = apps.filter((app) => !accounts.some((a) => a.app === app.slug) && matches(app));
  const builtIn = INTEGRATIONS.filter((i) => i.id !== 'connected');

  return (
    <>
      <header className="mb-4">
        <h2 className="text-[20px] font-semibold tracking-tight">Integrations</h2>
        <p className="mt-0.5 text-[13px] text-[var(--laava-muted)]">Apps your agents can reach into.</p>
      </header>

      <h3 className="laava-app-label">On this PC</h3>
      <div className="laava-app-card mb-5">
        <p className="text-[12.5px] leading-[1.5] text-[var(--laava-muted)]">
          Always ready, no sign-in: {builtIn.map((i) => i.name).join(', ')}. Agents use any app open on your PC through its window, and Chrome for the web.
        </p>
      </div>
      <ChromeCard />

      <label className="laava-app-search mb-5">
        <Search className="size-3.5 shrink-0 text-[var(--laava-muted)]" aria-hidden />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search integrations" aria-label="Search integrations" />
      </label>

      {error && (
        <p role="alert" className="mb-4 rounded-[12px] bg-[color-mix(in_srgb,var(--laava-status-error)_14%,transparent)] px-3 py-2 text-[12.5px] text-[var(--laava-status-error)]">
          {error}
        </p>
      )}

      {connectedApps.length > 0 && (
        <>
          <h3 className="laava-app-label">Connected</h3>
          <div className="mb-5 flex flex-col gap-2">
            {connectedApps.map((app) => (
              <div key={app.slug} className="laava-app-card">
                <div className="flex items-start gap-3">
                  <AppLogo app={app} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-semibold">{app.name}</p>
                    <p className="text-[12px] leading-[1.45] text-[var(--laava-muted)]">{app.about}</p>
                  </div>
                </div>
                <AccessChoice app={app} />
                <div className="laava-app-accounts">
                  {accounts
                    .filter((a) => a.app === app.slug)
                    .map((account) => (
                      <AccountRow key={account.id} account={account} app={app} me={me} onRemoved={() => void refreshApps()} />
                    ))}
                  <button type="button" className="laava-app-add" disabled={!!connecting} onClick={() => void connectApp(app.slug)}>
                    <span className="laava-app-avatar" aria-hidden>
                      <Plus className="size-3" />
                    </span>
                    {connecting === app.slug ? 'Finish signing in in your browser…' : `Add another ${app.name} account`}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <h3 className="laava-app-label">Available integrations</h3>
      {!loaded ? (
        <p className="px-1 py-4 text-[12.5px] text-[var(--laava-muted)]">Loading…</p>
      ) : available.length === 0 ? (
        <p className="px-1 py-4 text-[12.5px] text-[var(--laava-muted)]">{q ? 'No app matches that.' : 'Every app on offer is connected.'}</p>
      ) : (
        <div className="laava-app-list">
          {available.map((app) => (
            <div key={app.slug} className="laava-app-row">
              <AppLogo app={app} />
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-semibold">{app.name}</p>
                <p className="line-clamp-2 text-[12px] leading-[1.45] text-[var(--laava-muted)]">{app.about}</p>
              </div>
              <ConnectButton app={app} />
            </div>
          ))}
        </div>
      )}
      <p className="mt-3 px-1 text-[11.5px] leading-[1.5] text-[var(--laava-muted)]">
        Connecting opens the app's own sign-in in your browser. Agents then work in it for you; before anything that sends, posts or deletes what you did not ask for, they ask you first.
      </p>
    </>
  );
}
