import { syntaxTree } from '@codemirror/language';
import { javascript, python, type Api } from 'virtual:script-api';
import type { EditorState } from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';
import type { ScriptLanguage } from '../../../../backend/scriptConsole.js';

const indexed: Record<string, string> = { Layers: 'Layer', Environments: 'Environment' };
type Scope = Map<string, string | undefined>;
type Context = { state: EditorState; api: Api; scope: Scope };
const text = (state: EditorState, node: SyntaxNode) => state.sliceDoc(node.from, node.to);

function member(ctx: Context, node: SyntaxNode) {
    const key = node.getChild('PropertyName');
    const type = key && expressionType(ctx, node.firstChild);
    const members = type && ctx.api[type];
    const name = key && text(ctx.state, key);
    if (members && name && Object.hasOwn(members, name)) return { name, item: members[name]! };
}

function expressionType(ctx: Context, node: SyntaxNode | null, awaited = false): string | undefined {
    switch (node?.name) {
        case 'VariableName': return ctx.scope.get(text(ctx.state, node));
        case 'AwaitExpression': return expressionType(ctx, node.lastChild, true);
        case 'ParenthesizedExpression': return expressionType(ctx, node.firstChild!.nextSibling, awaited);
        case 'CallExpression': {
            const method = member(ctx, node.firstChild!)?.item;
            return method?.args && (!method.async || awaited) ? method.result : undefined;
        }
        case 'MemberExpression': return propertyType(ctx, node);
    }
}

function propertyType(ctx: Context, node: SyntaxNode) {
    if (node.getChild('[')) {
        const type = expressionType(ctx, node.firstChild);
        if (type === 'Materials' && ctx.api === python) return 'Material';
        return type && indexed[type];
    }
    const field = member(ctx, node)?.item;
    return field?.args ? undefined : field?.result;
}

function assignment(ctx: Context, node: SyntaxNode) {
    if (node.name === 'ExpressionStatement') node = node.firstChild!;
    if (node.name === 'VariableDeclaration') {
        for (const id of node.getChildren('VariableDefinition')) {
            const op = id.nextSibling;
            ctx.scope.set(text(ctx.state, id), op?.name === 'Equals' ? expressionType(ctx, op.nextSibling) : undefined);
        }
    } else if (node.name === 'AssignStatement' || node.name === 'AssignmentExpression') {
        const id = node.firstChild!;
        if (id.name === 'VariableName') ctx.scope.set(text(ctx.state, id), expressionType(ctx, node.lastChild));
    }
}

function enterScope(ctx: Context, node: SyntaxNode, pos: number) {
    if (['Script', 'Body', 'Block', 'StatementGroup'].includes(node.name)) {
        for (let child = node.firstChild; child && child.to <= pos; child = child.nextSibling) assignment(ctx, child);
        return;
    }
    const ids = ctx.api === python ? 'VariableName' : 'VariableDefinition';
    for (const id of node.getChild('ParamList')?.getChildren(ids) ?? []) ctx.scope.delete(text(ctx.state, id));
}

// Read only preceding statements in the enclosing blocks. A later assignment
// or a binding inside another function cannot change the type at the cursor.
function context(state: EditorState, language: ScriptLanguage, at: SyntaxNode): Context {
    const ctx = { state, api: language === 'python' ? python : javascript, scope: new Map([['tf', 'TFStudio']]) };
    const path: SyntaxNode[] = [];
    for (let node: SyntaxNode | null = at; node; node = node.parent) path.push(node);
    for (const node of path.reverse()) enterScope(ctx, node, at.from);
    return ctx;
}

export function membersAt(state: EditorState, language: ScriptLanguage, pos: number) {
    const at = syntaxTree(state).resolveInner(pos, -1);
    if (at.parent?.name !== 'MemberExpression' || !['.', '?.', 'PropertyName'].includes(at.name)) return;
    const ctx = context(state, language, at);
    const type = expressionType(ctx, at.parent.firstChild);
    return type ? ctx.api[type] : undefined;
}

export function calledMethod(state: EditorState, language: ScriptLanguage, callee: SyntaxNode) {
    if (callee.name === 'MemberExpression') return member(context(state, language, callee), callee);
}
