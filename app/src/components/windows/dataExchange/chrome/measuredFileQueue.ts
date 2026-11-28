import type { electronApi } from '../../../../backend/electronApi.js';
import { createWindowSession, useWindowSession } from '../../windowSession.js';

type Host = Window & { electronAPI?: Pick<typeof electronApi, 'spectrumPickFile'> };
type FileResult = { success: boolean; canceled?: boolean; error?: string; text: string; fileName: string };
const spectrum = createWindowSession({ pending: [] as FileResult[] }, { scope: 'design' });
const ellipsometry = createWindowSession({ pending: [] as FileResult[] }, { scope: 'design' });

export function useMeasuredFileQueue(kind: 'spectrum' | 'ellipsometry', design: { id?: string | null }) {
    const [{ pending }, setField] = useWindowSession(kind === 'spectrum' ? spectrum : ellipsometry, design);
    async function pick(): Promise<FileResult> {
        if (pending.length) {
            setField('pending', pending.slice(1));
            return pending[0]!;
        }
        const response = await (window as Host).electronAPI!.spectrumPickFile(true);
        if (!Array.isArray(response.files) || response.files.length === 0) return response as FileResult;
        const [first, ...rest] = response.files as FileResult[];
        setField('pending', rest);
        return first!;
    }
    return { pick, remaining: pending.length, clear: () => setField('pending', []) };
}
