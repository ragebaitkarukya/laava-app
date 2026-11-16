/**
 * The upgrade panel (owner, 2026-11-15, after HeyClicky's): AskLaava's mark and "Upgrade AskLaava to keep going.",
 * the free plan beside the bigger one, over a moving sky (Cloudscape). Payments are not set up yet, so the bigger
 * plan's button writes to us instead of taking a card. It stands in the middle of the screen, above everything;
 * Esc, the close button or a click beside it closes it.
 */

import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Check, X } from 'lucide-react';
import Cloudscape from '../forgeui/cloudscape';
import { LAAVA_LOGO_SVG } from '../ui/liquid-glass-logo-reveal';
import { openInBrowser } from '../../lib/desktop-shell';
import { FREE_PLAN } from '../../lib/freellmapi';
import { playSound } from '../../lib/sounds';
import { upgradePanel, useUpgradePanel } from '../../lib/upgrade-panel';

/** Where upgrade requests go: AskLaava's contact address, as the privacy policy and the terms give it. */
const CONTACT = 'manasj9202@gmail.com';
// A Gmail draft, not mailto: many PCs have no mail app set up, and everyone here signed in with Google.
const contactLink = `https://mail.google.com/mail/?view=cm&fs=1&to=${CONTACT}&su=${encodeURIComponent('Upgrading AskLaava')}&body=${encodeURIComponent('Hi, I would like more messages and agent messages on AskLaava.\n\n')}`;

function Feature({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-[12.5px] leading-[1.4] text-slate-700">
      <Check className="mt-[2px] size-3.5 shrink-0 text-sky-600" strokeWidth={3} aria-hidden />
      {children}
    </li>
  );
}

export const UpgradePanel: React.FC = () => {
  const open = useUpgradePanel();
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    playSound('open');
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && upgradePanel.set(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  if (!open) return null;

  return createPortal(
    <div data-hit-region className="laava-upgrade-backdrop fixed inset-0 z-[60] flex items-center justify-center" onClick={() => upgradePanel.set(false)}>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="laava-upgrade-title"
        className="laava-upgrade relative w-[560px] max-w-[calc(100vw-32px)] overflow-hidden rounded-[28px] shadow-[0_24px_80px_rgb(15_23_42/35%)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="absolute inset-0" aria-hidden>
          <Cloudscape colorBottom="#87ceeb" colorMid="#f8f8f8" colorTop="#ffffff" speed={1} height="100%" />
        </div>
        <div className="relative p-6">
          <header className="flex items-center gap-3">
            <span className="size-7 shrink-0 text-slate-900 [&>svg]:size-full" aria-hidden dangerouslySetInnerHTML={{ __html: LAAVA_LOGO_SVG }} />
            <h2 id="laava-upgrade-title" className="flex-1 text-[19px] font-semibold tracking-tight text-slate-900">
              Upgrade AskLaava to keep going.
            </h2>
            <button
              ref={closeRef}
              type="button"
              aria-label="Close"
              onClick={() => upgradePanel.set(false)}
              className="grid size-8 place-items-center rounded-full bg-white/70 text-slate-600 shadow-sm backdrop-blur transition-transform duration-150 hover:text-slate-900 active:scale-[0.94]"
            >
              <X className="size-4" />
            </button>
          </header>

          <div className="mt-5 grid grid-cols-2 gap-3">
            <div className="flex flex-col rounded-[20px] bg-white/60 p-4 shadow-sm ring-1 ring-white/70 backdrop-blur-md">
              <p className="flex items-center gap-2 text-[14px] font-semibold text-slate-900">
                Free <span className="rounded-full bg-slate-900/[0.07] px-2 py-0.5 text-[10.5px] font-semibold text-slate-600">Your plan</span>
              </p>
              <p className="mt-2 text-[12.5px] leading-[1.45] text-slate-600">To try AskLaava and use it now and then.</p>
              <ul className="mt-4 flex flex-1 flex-col gap-2 border-t border-slate-900/[0.07] pt-4">
                <Feature>{FREE_PLAN.tasks} agent messages a month</Feature>
                <Feature>{FREE_PLAN.voice} voice messages a month</Feature>
                <Feature>Replies, drawings, 3D models and jobs are agent messages</Feature>
              </ul>
              <button type="button" disabled className="mt-5 h-10 rounded-full bg-white/70 text-[13px] font-semibold text-slate-500 ring-1 ring-slate-900/10">
                You're on Free
              </button>
            </div>

            <div className="flex flex-col rounded-[20px] bg-white/75 p-4 shadow-md ring-1 ring-sky-300/70 backdrop-blur-md">
              <p className="flex items-center gap-2 text-[14px] font-semibold text-slate-900">
                Pro <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-sky-700">For every day</span>
              </p>
              <p className="mt-2 text-[12.5px] leading-[1.45] text-slate-600">For people who lean on AskLaava and its agents all day.</p>
              <ul className="mt-4 flex flex-1 flex-col gap-2 border-t border-slate-900/[0.07] pt-4">
                <Feature>Many more messages</Feature>
                <Feature>Many more agent messages</Feature>
                <Feature>The fastest models first</Feature>
              </ul>
              <button
                type="button"
                onClick={() => void openInBrowser(contactLink).catch(() => {})}
                className="mt-5 h-10 rounded-full bg-gradient-to-b from-sky-300 to-sky-500 text-[13px] font-semibold text-slate-950 shadow-[0_6px_18px_rgb(14_165_233/35%),inset_0_1px_0_rgb(255_255_255/60%)] transition-transform duration-150 hover:brightness-105 active:scale-[0.97]"
              >
                Contact us to upgrade
              </button>
            </div>
          </div>

          <p className="mt-4 text-center text-[12px] text-slate-600">
            Payments are not open yet. Write to us at <span className="font-medium text-slate-800">{CONTACT}</span> and we will set you up.
          </p>
        </div>
      </section>
    </div>,
    document.body
  );
};
