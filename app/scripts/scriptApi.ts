import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { javascriptLanguage } from '@codemirror/lang-javascript';
import { pythonLanguage } from '@codemirror/lang-python';
import type { SyntaxNode } from '@lezer/common';
import type { Plugin } from 'vite';
import { parameters, pythonArgs, jsMember, member, text } from './scriptApiDocs.ts';
import type { Api, Member } from 'virtual:script-api';

const root = fileURLToPath(new URL('../src-tauri/script-runtime/source/', import.meta.url));
const read = (file: string) => readFileSync(join(root, file), 'utf8').replaceAll('\r\n', '\n');
type Members = Record<string, Member>;

function pythonMembers(src: string, body: SyntaxNode, members: Members) {
    // The result classes expose values through descriptors such as _reading and _curve.
    for (const field of body.getChildren('AssignStatement')) {
        const key = text(src, field.getChild('VariableName'));
        if (key && !key.startsWith('_')) members[key] = member(text(src, field).split('"""')[1] ?? '', '');
    }
    for (let node = body.firstChild; node; node = node.nextSibling) {
        const fn = node.name === 'FunctionDefinition' ? node : node.getChild('FunctionDefinition');
        if (!fn) continue;
        const key = text(src, fn.getChild('VariableName'));
        if (key.startsWith('_') || key in members) continue;
        const block = fn.getChild('Body')!;
        const doc = text(src, block.getChild('ExpressionStatement')?.getChild('String')).slice(3, -3);
        const property = text(src, node.getChild('Decorator')).trim() === '@property';
        const args = property ? undefined : pythonArgs(text(src, fn.getChild('ParamList')), doc);
        members[key] = member(doc, text(src, block), args);
    }
}

function addPython(api: Api, src: string) {
    for (const cls of pythonLanguage.parser.parse(src).topNode.getChildren('ClassDefinition')) {
        const name = text(src, cls.getChild('VariableName'));
        pythonMembers(src, cls.getChild('Body')!, api[name] ??= {});
    }
}

function javascriptMembers(src: string, body: SyntaxNode, members: Members) {
    for (let fn = body.firstChild; fn; fn = fn.nextSibling) {
        const key = text(src, fn.getChild('PropertyDefinition'));
        if (!key || key.startsWith('_') || fn.getChild('set')) continue;
        if (key !== 'constructor' && key !== 'async') members[key] = jsMember(src, fn);
    }
}

function addJavascript(api: Api, src: string) {
    const tree = javascriptLanguage.parser.parse(src);
    for (let node = tree.topNode.firstChild; node; node = node.nextSibling) {
        const cls = node.name === 'ClassDeclaration' ? node : node.getChild('ClassExpression');
        if (!cls) continue;
        const name = text(src, node.getChild('VariableDefinition'));
        javascriptMembers(src, cls.getChild('ClassBody')!, api[name] ??= {});
    }
}

// Follow only public objects reachable from the console's tf. The external
// Python connection, its lifetime and its live editing calls are separate.
function reachable(api: Api) {
    const types = new Set(['TFStudio', 'Design', 'Layer', 'Environment', 'Material']);
    for (const name of types) {
        for (const item of Object.values(api[name]!)) {
            if (item.result && Object.hasOwn(api, item.result)) types.add(item.result);
            else delete item.result;
        }
    }
    return Object.fromEntries([...types].map(name => [name, api[name]]));
}

export function consoleApi() {
    const python: Api = {}, javascript: Api = {};
    for (const file of readdirSync(join(root, 'python/tfstudio')).filter(file => file.endsWith('.py'))) {
        addPython(python, read('python/tfstudio/' + file));
    }
    Object.assign(python.TFStudio!, python.StandaloneOptics);
    Object.assign(python.Design!, python.Appearance);
    delete python.TFStudio!.app;
    delete python.TFStudio!.close;
    delete python.Design!.push;

    addJavascript(javascript, read('javascript/objects.mjs'));
    const session = read('javascript/console-session.mjs');
    addJavascript(javascript, session);
    for (const [, name, args] of session.matchAll(/Object.defineProperty\(Design.prototype, '(\w+)', \{[^]*?value(\(.*?\)) \{/g)) {
        javascript.Design![name!] = { summary: '', args: parameters(args!) };
    }
    return { python: reachable(python), javascript: reachable(javascript) };
}

// Build the index from the bundled clients without importing their runtime
// dependencies, starting an interpreter or shipping the client sources to the editor.
export function scriptApi(): Plugin {
    const id = 'virtual:script-api';
    return {
        name: 'script-api',
        resolveId: name => name === id ? '\0' + id : null,
        load(name) {
            if (name !== '\0' + id) return null;
            const { python, javascript } = consoleApi();
            return 'export const python = ' + JSON.stringify(python) + ';\nexport const javascript = ' + JSON.stringify(javascript);
        },
    };
}
