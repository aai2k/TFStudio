/**
 * Shares one update check between the title-bar badge and the notification
 * card. Mounted inside DesignProvider so it can suppress cards while an
 * optimization is running.
 */
import { useDesign } from '../../state/DesignContext.js';
import { useUpdateCheck } from './useUpdateCheck.js';
import { UpdateNotification } from './UpdateNotification.js';
import type en from '../../constants/locales/en.js';
import type { Palette } from '../../constants/colorPalettes.js';

declare const React: typeof import('react');
const { createElement: h, createContext, useContext } = React;

const UpdateContext = createContext<ReturnType<typeof useUpdateCheck> | null>(null);

export const UpdateProvider = ({ enabled, ready, skippedVersion, onSkipVersion, appVersion, c, t, children }: Omit<Parameters<typeof useUpdateCheck>[0], 'isOptimizing'> & { c: Palette; t: typeof en; children?: import('react').ReactNode }) => {
  const { isOptimizing } = useDesign();
  const update = useUpdateCheck({
    enabled, ready, skippedVersion, onSkipVersion, isOptimizing, appVersion,
  });

  return h(UpdateContext.Provider, { value: update },
    children,
    h(UpdateNotification, {
      decision: update.card,
      onOpen: update.openReleases,
      onSkip: update.skip,
      onRetry: update.checkNow,
      onClose: update.dismiss,
      c,
      t,
    }));
};

/** Null outside the provider, so the title bar still renders in isolation. */
export function useUpdate() {
  return useContext(UpdateContext);
}
