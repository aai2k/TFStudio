import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Usage: node app/scripts/vendor-script-clients.mjs <legacy checkout with npm dependencies>
const REVISION = '7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9';
const legacy = process.argv[2] && resolve(process.argv[2]);
if (!legacy) throw new Error('Supply the legacy TFStudio checkout containing the pinned revision');
const require = createRequire(join(legacy, 'package.json'));
const { build } = require('esbuild');
const root = fileURLToPath(new URL('../src-tauri/script-runtime/source/', import.meta.url));
const scratch = await mkdtemp(join(tmpdir(), 'tfstudio-clients-'));
const path = name => join(scratch, name);
const read = async name => (await readFile(path(name), 'utf8')).replaceAll('\r\n', '\n');
const write = (name, text) => writeFile(path(name), text);

try {
    execFileSync('git', ['-C', legacy, 'archive', '--output', path('legacy.tar'), REVISION, 'src', 'python/tfstudio', 'LICENSE']);
    execFileSync('tar', ['-xf', path('legacy.tar'), '-C', scratch]);
    const api = await read('src/api/index.js');
    const calls = [...api.matchAll(/^export \{ (.+?) \} from /gm)].flatMap(([, names]) => names.split(', '));
    const jobs = new Set(['refine', 'synthesize', 'monteCarlo', 'estimateYield']);
    const functions = calls.filter(name => name !== 'init').map(name => jobs.has(name)
        ? `export function ${name}(design, options, hooks) { return job('${name}', [design, options], hooks); }`
        : `export function ${name}(...args) { return call('${name}', args); }`);
    await write('src/api/index.js', [
        "import { call, job } from './wire-client.mjs';",
        ...functions,
    ].join('\n'));

    // The Pulse result uses the legacy window's CSV field names.
    const pulse = await read('src/api/pulse.js');
    const metrics = /^const METRICS = \[[\s\S]+?^\];/m.exec(pulse)?.[0];
    const windowMetrics = /^export function windowMetrics[\s\S]+?^}/m.exec(pulse)?.[0];
    if (!metrics || !windowMetrics) throw new Error('Pulse CSV helpers have moved');
    await write('src/api/pulse.js', `${metrics}\n${windowMetrics}\n`);

    // Keep a spectrum's environmental selector on subsequent curve calls.
    // The server applies the environment, including temperature and cones.
    const design = (await read('src/api/objects/design.js'))
        .replace("import { oneEnvironmentDesign } from '../../utils/environments/environments.js';\n", '')
        .replace("import { environmentMode } from '../../utils/physics/errorAnalysis/mcConfig.js';\n", '')
        .replace("import { resolveEvalMode } from '../../utils/physics/optimizer.js';", "import { resolveEvalMode, environmentMode } from './eval-mode.js';")
        .replace('environment ? oneEnvironmentDesign(computed, environment.id) : computed', 'computed');
    await write('src/api/objects/design.js', design);
    const spectrum = (await read('src/api/objects/spectrum.js'))
        .replace('angle: this._source.angle }', 'angle: this._source.angle, env: this._source.environment }')
        .replace('value: { design, angle: this.angles[i] }', 'value: { design, angle: this.angles[i], environment: this.environment?.id }');
    await write('src/api/objects/spectrum.js', spectrum);

    const evaluator = await read('src/utils/physics/optimizer/evalCore/tmmEval.js');
    const evaluation = ['isFullSystemEval', 'resolveEvalMode'].map(name =>
        new RegExp(`^export function ${name}[^]*?^}`, 'm').exec(evaluator)?.[0]);
    if (evaluation.some(helper => !helper)) throw new Error('Evaluation mode helpers have moved');
    await write('src/api/objects/eval-mode.js', `${evaluation.join('\n\n')}

export function environmentMode(design, id, baseMode) {
    const mode = id === 'base' ? null : design.environments?.find(item => item.id === id)?.mfEvalMode;
    return mode ? resolveEvalMode({ ...design, mfEvalMode: mode }) : baseMode;
}
`);
    await write('src/console-objects.js', [
        "export { Design } from './api/objects/design.js';",
        "export { TFStudio } from './api/objects/studio.js';",
    ].join('\n'));

    const result = await build({
        absWorkingDir: scratch,
        entryPoints: ['src/console-objects.js'],
        outfile: join(root, 'javascript/objects.mjs'),
        bundle: true,
        format: 'esm',
        platform: 'node',
        target: 'node24',
        treeShaking: true,
        legalComments: 'inline',
        metafile: true,
        banner: { js: `// Generated from TFStudio ${REVISION}. See LICENSE.\n// Regenerate with app/scripts/vendor-script-clients.mjs.` },
        plugins: [{
            name: 'script-console',
            setup(plugin) {
                plugin.onResolve({ filter: /wire-client\.mjs$/ }, () => ({ path: './wire-client.mjs', external: true }));
                // CSV and view helpers share modules with legacy computation.
                // Reject the generated bundle if any kernel import remains live.
                plugin.onResolve({ filter: /tmmcore\.js$/ }, () => ({
                    path: 'unused-legacy-kernel', external: true, sideEffects: false,
                }));
                plugin.onResolve({ filter: /^\.{1,2}\/.*\.js$/ }, ({ path, resolveDir }) => ({
                    path: resolve(resolveDir, path), sideEffects: false,
                }));
            },
        }],
    });
    const bundle = Object.values(result.metafile.outputs)[0];
    if (bundle.imports.some(({ path }) => path !== './wire-client.mjs' && !path.startsWith('node:'))) {
        throw new Error('The JS console bundle references a non-bundled module');
    }
    await cp(path('src/apiServer/wire.js'), join(root, 'javascript/wire.mjs'));
    const pythonDesign = await read('python/tfstudio/_design.py');
    await write('python/tfstudio/_design.py', pythonDesign
        .replace('from ._admittance import Admittance', 'from ._admittance import Admittance\nfrom ._appearance import Appearance')
        .replace('class Design:', 'class Design(Appearance):'));
    const studio = await read('python/tfstudio/_studio.py');
    await write('python/tfstudio/_studio.py', studio
        .replace('from ._refusals import Words, refuse_arguments, worded',
            'from ._refusals import Words, refuse_arguments, worded\nfrom ._standalone_optics import StandaloneOptics')
        .replace('class TFStudio:', 'class TFStudio(StandaloneOptics):'));
    await cp(path('python/tfstudio'), join(root, 'python/tfstudio'), { recursive: true });
    await cp(path('LICENSE'), join(root, 'LICENSE'));
    console.log(`Vendored script clients (${bundle.bytes.toLocaleString('en')} bytes of JavaScript objects)`);
} finally {
    // The private temporary directory created above is the only removal target.
    if (dirname(scratch) !== tmpdir()) throw new Error(`Unexpected checkout directory ${scratch}`);
    await rm(scratch, { recursive: true, force: true });
}
