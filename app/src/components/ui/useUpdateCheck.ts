/**
 * Update-check state machine.
 *
 * Runs one check shortly after startup (unless turned off in Settings), and on
 * demand from the title-bar badge. Notify only — nothing here downloads or
 * installs.
 *
 * Two behaviours exist to keep this from becoming a nag:
 *   • The startup failure card auto-dismisses, and appears at most once per app
 *     version. A permanently offline machine — a realistic case for an
 *     air-gapped deposition-lab PC — would otherwise see it on every launch,
 *     which is how users learn to ignore notifications. The badge keeps the
 *     state, with the reason on hover.
 *   • A card is never raised while an optimization is running; it waits until
 *     the run finishes.
 * A manual check always reports in full, including "up to date", so the badge
 * never looks broken, and it ignores the skip list.
 */
import { decideUpdateState, shouldNotify } from '../../utils/updateCheck.js';

declare const React: typeof import('react');
export type UpdateDecision = { state: 'available'; current: string; latest: string; notes: string; url: string; manual: boolean }
  | { state: 'up-to-date' | 'skipped'; current: string; latest: string; manual: boolean }
  | { state: 'failed'; reason: string; manual: boolean };
type CheckResult = { ok: boolean; current?: string; reason?: string; tag?: string; notes?: string; url?: string };
type Bridge = { checkForUpdates?: () => Promise<CheckResult>; openExternal?: (url: string) => void };
type Host = Window & { electronAPI?: Bridge };
type Props = { enabled: boolean; ready: boolean; skippedVersion?: string | null; onSkipVersion?: (version: string) => void; isOptimizing: boolean; appVersion: string };
const { useState, useEffect, useCallback, useRef } = React;

const STARTUP_DELAY_MS = 4000;
const FAILURE_CARD_MS = 6000;
const RELEASES_URL = 'https://github.com/aai2k/TFStudio/releases/latest';

async function requestCheck() {
  if (!(window as Host).electronAPI?.checkForUpdates) return null;
  try {
    return await (window as Host).electronAPI!.checkForUpdates!();
  } catch (_) {
    return { ok: false, reason: 'offline' };
  }
}

// Status the badge renders: 'idle' | 'checking' | 'available' | 'failed'.
function statusFor(decision: UpdateDecision | null, checking: boolean) {
  if (checking) return 'checking';
  if (decision?.state === 'available') return 'available';
  if (decision?.state === 'failed') return 'failed';
  return 'idle';
}

// A startup failure is reported at most once per app version.
function failureAlreadyReported(appVersion: string) {
  const key = `tfstudio.updateFailureSeen.${appVersion}`;
  try {
    if (localStorage.getItem(key) === '1') return true;
    localStorage.setItem(key, '1');
  } catch (_) { /* no localStorage → report it */ }
  return false;
}

function worthRaising(decision: UpdateDecision | null, appVersion: string) {
  if (!decision || !shouldNotify(decision)) return false;
  if (decision.state === 'failed' && !decision.manual) return !failureAlreadyReported(appVersion);
  return true;
}

// Hold a card back while an optimization is running, then release it.
function useDeferredCard(isOptimizing: boolean) {
  const [card, setCard] = useState<UpdateDecision | null>(null);
  const pending = useRef<UpdateDecision | null>(null);

  useEffect(() => {
    if (isOptimizing || !pending.current) return;
    setCard(pending.current);
    pending.current = null;
  }, [isOptimizing]);

  const show = useCallback((next: UpdateDecision) => {
    if (isOptimizing) { pending.current = next; return; }
    setCard(next);
  }, [isOptimizing]);

  return [card, show, () => setCard(null)] as const;
}

// The startup failure card gets out of the way on its own; the badge keeps it.
function useAutoDismiss(card: UpdateDecision | null, dismiss: () => void) {
  useEffect(() => {
    if (!card || card.state !== 'failed' || card.manual) return;
    const timer = setTimeout(dismiss, FAILURE_CARD_MS);
    return () => clearTimeout(timer);
  }, [card]);   // eslint-disable-line react-hooks/exhaustive-deps
}

export function useUpdateCheck({ enabled, ready, skippedVersion, onSkipVersion, isOptimizing, appVersion }: Props) {
  const [decision, setDecision] = useState<UpdateDecision | null>(null);
  const [checking, setChecking] = useState(false);
  const [card, showCard, hideCard] = useDeferredCard(isOptimizing);
  const started = useRef(false);

  const run = useCallback(async (manual: boolean) => {
    setChecking(true);
    const result = await requestCheck();
    setChecking(false);
    if (result === null) return null;
    const next = decideUpdateState({
      current: result.current || appVersion,
      result,
      skipped: skippedVersion,
      manual,
    }) as UpdateDecision;
    setDecision(next);
    return next;
  }, [skippedVersion, appVersion]);

  // Keep the delayed startup callback on current state without restarting it
  // for unrelated renders (for example, an optimization beginning).
  const runRef = useRef(run);
  const showCardRef = useRef(showCard);
  const enabledRef = useRef(enabled);
  const appVersionRef = useRef(appVersion);
  runRef.current = run;
  showCardRef.current = showCard;
  enabledRef.current = enabled;
  appVersionRef.current = appVersion;

  useEffect(() => {
    if (started.current || !ready || !enabled) return;
    const timer = setTimeout(async () => {
      if (started.current) return;
      started.current = true;
      const next = await runRef.current(false);
      if (enabledRef.current && worthRaising(next, appVersionRef.current)) {
        showCardRef.current(next!);
      }
    }, STARTUP_DELAY_MS);
    return () => clearTimeout(timer);
  }, [enabled, ready]);

  useAutoDismiss(card, hideCard);

  const checkNow = useCallback(async () => {
    const next = await run(true);
    if (next) showCard(next);
  }, [run, showCard]);

  // Clicking the badge reopens a known result rather than re-checking when an
  // update is already waiting.
  const onBadgeClick = useCallback(() => {
    if (decision?.state === 'available') showCard(decision);
    else checkNow();
  }, [decision, checkNow, showCard]);

  const skip = useCallback((version: string) => {
    onSkipVersion?.(version);
    setDecision(current => (current ? { ...current, state: 'skipped' } as UpdateDecision : current));
  }, [onSkipVersion]);

  const openReleases = useCallback(() => {
    (window as Host).electronAPI?.openExternal?.((decision as { url?: string } | null)?.url || RELEASES_URL);
  }, [decision]);

  // Runs a check without raising a card, for callers that report the result in
  // their own surface — Settings sits above the card's stacking context, so a
  // card raised from there would be hidden behind the dialog.
  const checkQuiet = useCallback(() => run(true), [run]);

  return {
    card,
    decision,
    status: statusFor(decision, checking),
    latest: (decision as { latest?: string } | null)?.latest || null,
    dismiss: hideCard,
    checkNow,
    checkQuiet,
    onBadgeClick,
    skip,
    openReleases,
  };
}
