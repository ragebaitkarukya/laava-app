/** Whether the upgrade panel is open: kept outside it, so the island's Upgrade button and Settings > Account both open it. */

import { useSyncExternalStore } from 'react';

let open = false;
const listeners = new Set<() => void>();

export const upgradePanel = {
  get: () => open,
  set(next: boolean) {
    open = next;
    listeners.forEach((l) => l());
  },
  subscribe: (l: () => void) => (listeners.add(l), () => listeners.delete(l)),
};

export const useUpgradePanel = () => useSyncExternalStore(upgradePanel.subscribe, upgradePanel.get);
