import { CodevParseError } from './parseError.js';
import { commandName, splitCommands } from './tokens.js';
import { MDA_COMMANDS, newStack } from './mdaCommands.js';
import { micCommand } from './micCommands.js';
import { finishStack } from './stackFinish.js';
import { hasDecimalComma } from './seqValues.js';
import type { MdaStack } from './mdaCommands.js';
import type { CodevWarning } from './seqValues.js';
import type { CodevToken } from './tokens.js';

// Sub-options of MUL. Each ends data entry (MDA); MCH alters the stack, which
// this reader does not apply, so it is reported.
const SUB_OPTIONS = new Set(['MAN', 'MAU', 'MTO', 'MPL', 'MPR', 'MLI', 'MCH']);

// MUL commands that do not define the stack: the immediate commands, and the
// settings of plotting, optimization, tolerancing and file listing. They are
// passed over without a warning wherever they appear.
const NOT_STACK = new Set([
    'GO', 'SAV', 'SVE', 'RES', 'CSA', 'OUT',
    'TRN', 'RFL', 'AVE', 'SPL', 'PPL', 'ALL', 'RAN', 'SPA', 'STL',
    'RPT', 'RST', 'TRT', 'WTW', 'WTA', 'MNT', 'MXT', 'MNC', 'MXC', 'IMP',
    'DLT', 'DLN', 'DIR', 'DEL', 'COP', 'REN',
]);

// The first line of the stack where a value has a decimal comma, which
// numberOf reads as a point and CODE V does not read at all; noted once per
// file. TIT is text and is passed over.
function noteDecimalComma(tokens: CodevToken[], line: number, warnings: CodevWarning[]) {
    if (commandName(tokens[0]) === 'TIT' || warnings.some(w => w.kind === 'decimalComma')) return;
    if (tokens.some(token => !token.quoted && hasDecimalComma(token.text))) warnings.push({ kind: 'decimalComma', line });
}

function mdaCommand(stack: MdaStack, tokens: CodevToken[], line: number, warnings: CodevWarning[]) {
    noteDecimalComma(tokens, line, warnings);
    if (stack.micOpen) return micCommand(stack, tokens, line, warnings);
    const name = commandName(tokens[0]);
    const handler = MDA_COMMANDS[name];
    if (handler) return handler(stack, tokens.slice(1), line, warnings);
    if (!NOT_STACK.has(name)) warnings.push({ kind: 'unknownCommand', command: tokens[0]!.text, line });
}

type Mode = 'outside' | 'mul' | 'mda' | 'other';
const MODE_AFTER: Record<string, Mode> = { MEX: 'outside', MDA: 'mda' };

// Where a command leaves the reader: outside MUL, in MUL between sub-options,
// in MDA, or in another sub-option. Returns null for a command that is data.
function nextMode(mode: Mode, name: string): Mode | null {
    if (name === 'MUL') return 'mul';
    if (mode === 'outside') return 'outside';
    return MODE_AFTER[name] ?? (SUB_OPTIONS.has(name) ? 'other' : null);
}

/**
 * Read a CODE V MUL command file (.seq) into a CodevStack.
 *
 * Only the stack entered in MDA is read; commands outside MUL, and the
 * analysis, plot and optimization sub-options, are passed over. A second MDA
 * starts a new stack, as it does in CODE V.
 *
 * @param {string} text
 * @returns {object} CodevStack, see codevCoatingFile.js
 * @throws {CodevParseError}
 */
export function parseCodevSeq(text: string) {
    const warnings: CodevWarning[] = [];
    let mode: Mode = 'outside';
    let stack: MdaStack | null = null;
    for (const { line, tokens } of splitCommands(text)) {
        const name = commandName(tokens[0]);
        const next = nextMode(mode, name);
        if (next === null) {
            if (mode === 'mda') mdaCommand(stack!, tokens, line, warnings);
            continue;
        }
        if (next === 'mda') stack = newStack();
        if (name === 'MCH' && next === 'other') warnings.push({ kind: 'unknownCommand', command: tokens[0]!.text, line });
        mode = next;
    }
    if (!stack) throw new CodevParseError('noStack');
    return finishStack(stack, warnings);
}
