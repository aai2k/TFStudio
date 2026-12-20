import { syntaxTree } from '@codemirror/language';
import type { Member } from 'virtual:script-api';
import { calledMethod } from './scriptTypes.js';
import type { EditorState } from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';
import type { ScriptLanguage } from '../../../../backend/scriptConsole.js';

export type Call = {
    name: string; item: Member; index: number; keyword?: string; used: Set<string>; completing: boolean;
};

function argumentsAt(state: EditorState, list: SyntaxNode, pos: number) {
    let index = 0, keyword: string | undefined;
    const used = new Set<string>();
    for (let arg = list.firstChild; arg && arg.from < pos; arg = arg.nextSibling) {
        if (arg.name === ',') { index++; keyword = undefined; }
        if (arg.name === 'AssignOp' && arg.prevSibling) {
            keyword = state.sliceDoc(arg.prevSibling.from, arg.prevSibling.to);
            used.add(keyword);
        }
    }
    return { index, keyword, used };
}

function objectKeys(state: EditorState, object: SyntaxNode, pos: number) {
    const used = new Set<string>();
    let keyword: string | undefined;
    for (const property of object.getChildren('Property')) {
        const key = property.getChild('PropertyDefinition');
        if (!key || !property.getChild(':')) continue;
        const name = state.sliceDoc(key.from, key.to);
        used.add(name);
        if (property.from < pos && property.to >= pos) keyword = name;
    }
    return { keyword, used };
}

export function callAt(state: EditorState, language: ScriptLanguage, pos: number): Call | undefined {
    const at = syntaxTree(state).resolveInner(pos, -1);
    for (let list: SyntaxNode | null = at; list; list = list.parent) {
        if (list.name !== 'ArgList' || list.parent?.name !== 'CallExpression') continue;
        if (list.lastChild?.name === ')' && list.to <= pos) continue;
        const method = calledMethod(state, language, list.parent.firstChild!);
        if (!method?.item.args) return;
        const args = argumentsAt(state, list, pos);
        const object = list.childBefore(pos);
        if (language === 'javascript' && object?.name === 'ObjectExpression') {
            const completing = ['ObjectExpression', 'PropertyDefinition', '{', ','].includes(at.name)
                && pos <= (object.getChild('}')?.from ?? object.to);
            return { ...method, ...args, ...objectKeys(state, object, pos), completing };
        }
        const completing = language === 'python' && !args.keyword && (at === list || at.parent?.name === 'ArgList')
            && ['ArgList', 'VariableName', '(', ','].includes(at.name);
        return { ...method, ...args, completing };
    }
}
