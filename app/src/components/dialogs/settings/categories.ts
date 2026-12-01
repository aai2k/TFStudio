// The panes of the Preferences dialog, in the order its rail lists them. The
// logo menu lists the same panes, so both read them from here.
//
// Automation holds the live link for AI agents. Where the host has no live link, as in this
// build, the pane is shown with its controls disabled.
const CATEGORY_IDS = ['appearance', 'quickAccess', 'language', 'performance', 'analysis', 'folders', 'automation'];
type SettingsHost = Window & { electronAPI?: { checkForUpdates?: unknown; listUserPaths?: unknown } };

export function settingsCategoryIds() {
  const api = typeof window === 'undefined' ? undefined : (window as SettingsHost).electronAPI;
  return CATEGORY_IDS.filter(id => (
    (id !== 'performance' || typeof api?.checkForUpdates === 'function')
    && (id !== 'folders' || typeof api?.listUserPaths === 'function')
  ));
}
