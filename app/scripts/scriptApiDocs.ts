import type { SyntaxNode } from '@lezer/common';
import type { Member, Parameter } from 'virtual:script-api';

export const text = (src: string, node?: SyntaxNode | null) => node ? src.slice(node.from, node.to) : '';
const compact = (s: string) => s.replace(/\s+/g, ' ').trim();
const sentence = (s: string) => compact(s).split(/(?<=\.)\s/)[0]!;

export function parameters(list: string): Parameter[] {
    const args = compact(list.slice(1, -1)).split(/,\s*/).filter(Boolean);
    return args.map(arg => {
        const [name, value] = arg.split(/\s*=\s*/);
        return { name: name!, value };
    });
}

// The clients document options accepted through **kwargs and trailing objects
// individually. Keep these names even when the runtime signature is variadic.
export function pythonArgs(list: string, doc: string) {
    const args = parameters(list).slice(1);
    const rest = args.find(arg => arg.name.startsWith('**'));
    const docs = doc.split('\n        Args:\n')[1]?.split('\n\n')[0] ?? '';
    for (const [, name, description] of docs.matchAll(/^ {12}(\w+): (.*(?:\n {16}.+)*)/gm)) {
        const info = compact(description!);
        let arg = args.find(item => item.name === name);
        if (!arg && rest) {
            arg = { name: name!, option: true };
            args.push(arg);
        }
        if (!arg) continue;
        arg.info = sentence(info);
        const value = /\bDefault ("[^"]*"|\[.*?\]|[\d.]+|True|False|None)\.(?: |$)/.exec(info)?.[1];
        if (value) arg.value = value;
    }
    return args.filter(arg => arg !== rest || !args.some(item => item.option));
}

function jsArgs(list: string, doc: string) {
    const args: Parameter[] = [];
    for (const [, token, description] of doc.matchAll(/^@param (\[.*?\](?= |$)|\S+) *(.*)$/gm)) {
        const [key, value] = token!.replace(/^\[|\]$/g, '').split('=');
        if (key === 'options' && /^@param \[?options\./m.test(doc)) continue;
        const name = key!.replace(/^options\./, '');
        args.push({ name, value, option: name !== key || undefined, info: sentence(description!) });
    }
    return args.length ? args : parameters(list);
}

export function member(doc: string, body: string, args?: Parameter[]): Member {
    const summary = sentence(doc.split(/\n(?:\n|@)/)[0]!);
    const returned = args ? doc.match(/(?:@returns |Returns:\s+)(.*)/)?.[1] : summary;
    const result = body.match(/^\s*return (?:new )?_?([A-Z]\w*)\(/m)?.[1]
        ?? returned?.match(/(?:^|, |: |promise of )(?:[Aa]n?|The new) ([A-Z]\w+)\b/)?.[1];
    return { summary, args, result };
}

export function jsMember(src: string, fn: SyntaxNode) {
    // Lezer can parse async as a separate field on long class bodies.
    const async = fn.prevSibling?.name === 'PropertyDeclaration' && text(src, fn.prevSibling).trim() === 'async';
    const prev = async ? fn.prevSibling?.prevSibling : fn.prevSibling;
    const comment = prev?.name === 'BlockComment' ? text(src, prev) : '';
    const doc = comment.slice(3, -2).replace(/^ *\* ?/gm, '').trim();
    const list = fn.getChild('ParamList');
    const args = !list || fn.getChild('get') ? undefined : jsArgs(text(src, list), doc);
    const item = member(doc, text(src, fn.getChild('Block')), args);
    if (async || fn.getChild('async')) item.async = true;
    return item;
}
