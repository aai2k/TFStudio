import { closeCompletion, completeFromList, ifNotIn } from '@codemirror/autocomplete';
import { completionPath, javascript, javascriptLanguage, scopeCompletionSource } from '@codemirror/lang-javascript';
import { globalCompletion, localCompletionSource, pythonLanguage } from '@codemirror/lang-python';
import { styleTags, tags } from '@lezer/highlight';
import { Prec, StateEffect, StateField } from '@codemirror/state';
import { keymap, showTooltip, type Tooltip } from '@codemirror/view';
import { callAt, type Call } from './scriptContext.js';
import { membersAt } from './scriptTypes.js';
import type { Completion, CompletionContext, CompletionSource } from '@codemirror/autocomplete';
import type { Member, Parameter } from 'virtual:script-api';
import type { ScriptLanguage } from '../../../../backend/scriptConsole.js';

const words = (names: string, type: string) => names.split(' ').map(label => ({ label, type }));
const globals = {
    python: words('and as assert async await break case continue del elif else except finally from global in is lambda match nonlocal not or pass raise return with yield', 'keyword'),
    javascript: [
        ...words('async await null undefined', 'keyword'),
        ...words('Buffer process __dirname __filename', 'variable'),
        ...words('require parseFloat parseInt isNaN isFinite setTimeout clearTimeout', 'function'),
    ],
};

// Restrict lookups to standard globals and the console methods the worker supplies.
const builtins = scopeCompletionSource(Object.assign(Object.create(null), {
    Math, JSON, Number, String, Array, Object, Boolean, Date, Map, Set, Promise, Error, RegExp, BigInt, Float64Array,
    console: Object.assign(Object.create(null), { log: console.log, info: console.info, warn: console.warn,
        error: console.error, debug: console.debug }),
}));

function javascriptBuiltins(context: CompletionContext) {
    const path = completionPath(context);
    return path && path.path.length <= 1 ? builtins(context) : null;
}

function param(arg: Parameter) {
    return arg.value === undefined ? arg.name : arg.name + '=' + arg.value;
}

function signature(language: ScriptLanguage, item: Member) {
    if (!item.args) return item.result;
    const args = item.args.filter(arg => !arg.option).map(param);
    const options = item.args.filter(arg => arg.option);
    if (!options.length) return '(' + args.join(', ') + ')';
    if (language === 'javascript') {
        args.push('{ ' + options.map(arg => arg.value === undefined ? arg.name : arg.name + ': ' + arg.value).join(', ') + ' }');
    } else {
        if (!args.includes('*')) args.push('*');
        args.push(...options.map(arg => arg.value === undefined ? arg.name + '=…' : param(arg)));
    }
    return '(' + args.join(', ') + ')';
}

function suggestion(language: ScriptLanguage, label: string, item: Member): Completion {
    const detail = signature(language, item);
    const title = item.args ? (item.async ? 'await ' : '') + label + detail : '';
    return {
        label, detail, type: item.args ? 'method' : 'property',
        info: [title, item.summary].filter(Boolean).join('\n'),
    };
}

function keywords(language: ScriptLanguage, call: Call) {
    const prefix = language === 'python' ? '=' : ': ';
    return call.item.args!.filter((arg, index) => {
        if (arg.name.startsWith('*') || call.used.has(arg.name)) return false;
        return arg.option || (language === 'python' && index >= call.index);
    }).map(arg => ({
        label: arg.name, apply: arg.name + prefix, info: arg.info, detail: arg.value, type: 'property', boost: 5,
    }));
}

function apiSource(language: ScriptLanguage) {
    return (context: CompletionContext) => {
        const { state, pos, explicit } = context;
        const word = context.matchBefore(/[\w$]*/)!;
        const members = membersAt(state, language, pos);
        if (members) {
            const options = Object.entries(members).map(([name, item]) => suggestion(language, name, item));
            return { from: word.from, options, validFor: /^[\w$]*$/ };
        }
        if (!explicit && !word.text) return null;
        const call = callAt(state, language, pos);
        if (!call?.completing) return null;
        return { from: word.from, options: keywords(language, call), validFor: /^\w*$/ };
    };
}

function signatureTip(language: ScriptLanguage, pos: number, call: Call): Tooltip {
    const { name, item, index, keyword } = call;
    const args = item.args!;
    const active = keyword ? args.find(arg => arg.name === keyword) : args[index];
    return {
        pos, above: true,
        create() {
            const dom = document.createElement('div');
            dom.className = 'cm-script-signature';
            const title = document.createElement('strong');
            title.textContent = (item.async ? 'await ' : '') + name + signature(language, item);
            dom.appendChild(title);
            if (item.summary) dom.appendChild(document.createElement('div')).textContent = item.summary;
            if (active?.info) {
                const help = dom.appendChild(document.createElement('div'));
                help.appendChild(document.createElement('b')).textContent = active.name;
                help.append('  ' + active.info);
            }
            return { dom };
        },
    };
}

const dismiss = StateEffect.define<null>();

function signatureHelp(language: ScriptLanguage) {
    const hint = StateField.define<Tooltip | null>({
        create: () => null,
        update(value, tr) {
            if (tr.effects.some(effect => effect.is(dismiss))) return null;
            if (!tr.docChanged && !tr.selection) return value;
            const { head, empty } = tr.state.selection.main;
            const call = empty && callAt(tr.state, language, head);
            return call ? signatureTip(language, head, call) : null;
        },
        provide: field => showTooltip.from(field),
    });
    return [hint, Prec.highest(keymap.of([{
        key: 'Escape', run(view) {
            const shown = view.state.field(hint);
            const closed = closeCompletion(view);
            if (shown) view.dispatch({ effects: dismiss.of(null) });
            return !!shown || closed;
        },
    }]))];
}

const literals = ['String', 'FormatString', 'TemplateString', 'RegExp', 'Comment', 'LineComment', 'BlockComment'];
const memberNames = [...literals, '.', '?.', 'PropertyName', 'PropertyDefinition', 'VariableDefinition'];

const pythonMode = pythonLanguage.configure({
    props: [styleTags({
        'FormatReplacement/{ FormatReplacement/}': tags.special(tags.brace),
        // The colon is a child token. Tag it separately so nested expressions keep their own styles.
        'FormatSpec FormatSpec/: FormatConversion FormatSelfDoc': tags.special(tags.modifier),
    })],
});

export function scriptMode(language: ScriptLanguage) {
    const support = language === 'javascript' ? javascript() : pythonMode;
    const mode = language === 'javascript' ? javascriptLanguage : pythonMode;
    const source = (autocomplete: CompletionSource) => mode.data.of({ autocomplete });
    return [
        support, signatureHelp(language),
        language === 'python' ? [source(ifNotIn(memberNames, globalCompletion)), source(ifNotIn(memberNames, localCompletionSource))]
            : source(ifNotIn(literals, javascriptBuiltins)),
        source(ifNotIn(memberNames, completeFromList([{ label: 'tf', type: 'variable', boost: 10 }, ...globals[language]]))),
        source(ifNotIn(literals, apiSource(language))),
    ];
}
