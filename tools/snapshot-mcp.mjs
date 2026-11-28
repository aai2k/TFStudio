// Regenerate the stdio tool catalog from the pinned TFStudio bridge.
// Usage: node tools/snapshot-mcp.mjs <legacy-checkout>
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const pin = '7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9';
const checkout = process.argv[2];
if (!checkout) throw new Error('Pass the legacy TFStudio checkout');

const read = path => execFileSync('git', ['show', `${pin}:${path}`], { cwd: checkout, encoding: 'utf8' });
const mcp = new URL('../app/src-tauri/src/mcp/', import.meta.url);
const scratch = mkdtempSync(join(tmpdir(), 'tfstudio-mcp-'));
const modules = ['method', 'design', 'analysis', 'measured', 'process', 'needle', 'pulse', 'coating', 'tolerance', 'run'];
const constants = (path, ...names) => names.map(name => {
    const definition = read(path).match(new RegExp(`^export const ${name} = [\\s\\S]*?;$`, 'm'));
    if (!definition) throw new Error(`Cannot extract ${name} from ${path}`);
    return definition[0];
}).join('\n');

try {
    writeFileSync(join(scratch, 'package.json'), '{"type":"module"}');
    for (const name of [...modules.filter(name => name !== 'design').map(name => `${name}Tools`), 'designStore', 'schemaParts', 'jobs']) {
        const source = read(`src/mcp/${name}.js`).replace(/^import .* from '\.\.\/.*';\r?\n/gm, '');
        writeFileSync(join(scratch, `${name}.js`), source);
    }
    const opt = constants('src/utils/optimizers/index.js', 'DEFAULT_REFINE_METHOD');
    const cleaner = constants('src/components/windows/optimization/designCleaner/sessionState.js', 'DESIGN_CLEANER_DEFAULTS');
    const layers = constants('src/components/windows/design/designEditor/layerTools.js', 'MAX_DECIMALS', 'PERTURB_DEFAULT_PERCENT', 'QUANTIZE_DEFAULTS');
    const designFile = join(scratch, 'designTools.js');
    writeFileSync(designFile, `${opt}\n${cleaner}\n${layers}\n${read('src/mcp/designTools.js').replace(/^import .* from '\.\.\/.*';\r?\n/gm, '')}`);
    const liveSource = read('src/mcp/liveTools.js');
    writeFileSync(join(scratch, 'liveTools.js'), liveSource.replace(/^import .* from '\.\/liveLink\.js';\r?\n/m, ''));
    const tools = [];
    for (const name of modules) {
        const mod = await import(pathToFileURL(join(scratch, `${name}Tools.js`)));
        for (const { run, ...schema } of mod[`${name}Tools`]({})) tools.push(schema);
    }
    if (tools.length !== 74 || new Set(tools.map(tool => tool.name)).size !== tools.length) {
        throw new Error(`Unexpected tool catalog of length ${tools.length}`);
    }
    const { liveTools, LIVE_INSTRUCTIONS } = await import(pathToFileURL(join(scratch, 'liveTools.js')));
    const live = liveTools({}).tools.map(({ run, ...schema }) => schema);
    const { runTools } = await import(pathToFileURL(join(scratch, 'runTools.js')));
    const applyToApp = Object.fromEntries(runTools({ live: true })
        .filter(tool => 'applyToApp' in tool.inputSchema.properties)
        .map(tool => [tool.name, tool.inputSchema.properties.applyToApp]));
    if (live.length !== 6 || new Set([...tools, ...live].map(tool => tool.name)).size !== 80
        || Object.keys(applyToApp).join(',') !== 'refine,synthesize') {
        throw new Error('Unexpected live MCP tool catalog');
    }
    const server = read('src/mcp/server.js');
    const [, instructions] = server.match(/^const INSTRUCTIONS = (\[[\s\S]*?\]\.join\('\\n'\));$/m);
    const body = read('skills/coating-design/SKILL.md').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim();
    writeFileSync(new URL('legacy.json', mcp), JSON.stringify({
        instructions: Function(`return ${instructions}`)(), method: body, tools,
        liveInstructions: LIVE_INSTRUCTIONS, liveTools: live, applyToApp,
    }, null, 2) + '\n');
} finally {
    for (const file of readdirSync(scratch)) unlinkSync(join(scratch, file));
    rmdirSync(scratch);
}
