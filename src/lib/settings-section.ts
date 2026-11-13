/** Which page of Settings is open: kept outside the page, so Home's "+" can open Settings at Integrations. */

import { useSyncExternalStore } from 'react';

export type SettingsSection = 'account' | 'general' | 'agents' | 'integrations' | 'keys';

let section: SettingsSection = 'general';
const listeners = new Set<() => void>();

export const settingsSection = {
  get: () => section,
  set(next: SettingsSection) {
    section = next;
    listeners.forEach((l) => l());
  },
  subscribe: (l: () => void) => (listeners.add(l), () => listeners.delete(l)),
};

export const useSettingsSection = () => useSyncExternalStore(settingsSection.subscribe, settingsSection.get);
