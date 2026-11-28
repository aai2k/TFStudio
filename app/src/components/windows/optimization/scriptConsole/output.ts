import type { OutputLine } from '../../../../backend/scriptConsole.js';
import type en from '../../../../constants/locales/en.js';

const OUTPUT_LINES = 5000;
const OUTPUT_CHARS = 100000;

export function keepNewest(lines: OutputLine[]) {
    let start = lines.length;
    let chars = 0;
    while (start > 0 && lines.length - start < OUTPUT_LINES) {
        const line = lines[start - 1]!;
        chars += typeof line === 'string' ? line.length : line.text.length;
        if (chars > OUTPUT_CHARS && start < lines.length) break;
        start -= 1;
    }
    const kept = lines.slice(start).map(line => typeof line === 'string' && line.length > OUTPUT_CHARS
        ? { text: line.slice(0, OUTPUT_CHARS), cut: line.length - OUTPUT_CHARS } : line);
    return { lines: kept, dropped: start };
}

export function outputText(z: typeof en.scriptConsole, lines: OutputLine[], hidden: number) {
    const shown = lines.map(line => typeof line === 'string' ? line : line.text + z.lineCut(line.cut));
    return (hidden ? [z.outputHidden(hidden), ...shown] : shown).join('\n');
}
