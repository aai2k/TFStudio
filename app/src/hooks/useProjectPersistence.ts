/**
 * One path for every project change that has to reach the disk before it is
 * shown: run the write, commit the state change only if it succeeded, and tell
 * the user when it did not.
 */

import { persistThenCommit } from '../utils/io/projectPersistence.js';

declare const React: typeof import('react');
type Result = { success: boolean; error?: string; mtime?: number; filesLeft?: number };
type Operation = (() => Promise<Result>) | null;
type Commit = (result?: Result) => void;
type FailureMessage = string | ((error: string) => string | false | null | undefined);
const { useCallback } = React;

// `failureMessage` may be a function of the error the main process returned, for
// the cases where one operation can fail in more than one way worth telling
// apart, such as a folder path too long for the file system. A function that
// returns false has dealt with the failure itself (a save that asks before it
// overwrites a file changed on disk), and nothing more is shown.
export function useProjectPersistence(setMessageNotification: (notice: { type: string; message: string }) => void, t: { dialogs: { persistenceFailed: string } }) {
    return useCallback(async (operation: Operation, commit: Commit, failureMessage?: FailureMessage) => {
        const result = await persistThenCommit(operation, commit);
        if (!result.success) {
            const message = typeof failureMessage === 'function'
                ? failureMessage(result.error as string)
                : failureMessage;
            if (message === false) return result.success;
            setMessageNotification({
                type: 'error',
                message: message || t.dialogs.persistenceFailed,
            });
        }
        return result.success;
    }, [setMessageNotification, t]);
}
