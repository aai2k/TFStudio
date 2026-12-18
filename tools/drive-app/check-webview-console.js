// Run through cdp.mjs or check-webkit-console.mjs in an isolated TFStudio profile.
(async () => {
    const api = window.electronAPI;
    function check(ok, message) {
        if (!ok) throw new Error(message);
    }

    async function run(text, { design = null, expected = 'done' } = {}) {
        const runId = crypto.randomUUID();
        const lines = [];
        let stopTimer;
        const off = await api.onScriptOutput(output => {
            if (output.runId !== runId) return;
            lines.push(...output.lines);
            // Give the worker time to return from print and enter the blocking call or loop.
            if (output.lines.includes('stop here')) stopTimer = setTimeout(() => api.stopScript(runId), 150);
        });
        let timer;
        try {
            const timeout = new Promise((_, reject) => {
                timer = setTimeout(() => {
                    void api.stopScript(runId);
                    reject(new Error('Script did not finish: ' + text.slice(0, 100)));
                }, 30000);
            });
            const request = { text, design, language: 'javascript', fileName: 'check.js', filePath: null };
            const result = await Promise.race([api.runScript(runId, request), timeout]);
            check(result.state === expected && !result.invalid, JSON.stringify(result));
            return { result, lines };
        } finally {
            clearTimeout(timer);
            clearTimeout(stopTimer);
            off();
        }
    }

    const missing = await run("console.log(require('path').join(process.cwd(), crypto.randomUUID()))");
    const folder = missing.lines[0];
    const refusal = await api.runScript(crypto.randomUUID(), {
        language: 'javascript', text: "throw Error('Missing folder ignored')", design: null,
        fileName: 'missing.js', filePath: folder + '/missing.js',
    });
    check(refusal.state === 'noFolder' && refusal.folder === folder, 'Missing script folder');

    // Match builtin-bare-ids-qw-mirror in crates/tf-optics/tests/data/spectra.json.
    const mirror = await run(`
        if (!(self instanceof WorkerGlobalScope) || typeof document !== 'undefined' || process.versions?.node)
            throw new Error('Expected a Web Worker');
        tf.design = tf.newDesign('Mirror', { substrate: 'BK7', reference: 550 });
        for (let i = 0; i < 5; i++) {
            tf.design.layers.append('TiO2', 57.3);
            tf.design.layers.append('SiO2', 94.2);
        }
        tf.design.layers.append('TiO2', 57.3);
        const spectrum = tf.design.spectrum(400, 800, { angles: [0, 45] });
        console.log(JSON.stringify([spectrum.R[0], spectrum.angle(45).R[400]]));
    `);
    const [normal, oblique] = JSON.parse(mirror.lines[0]);
    check(Math.abs(normal - 0.12684874193383724) < 1e-13, '400 nm, normal incidence');
    check(Math.abs(oblique - 0.04488771689125783) < 1e-13, '800 nm, 45 degrees');
    const { design } = mirror.result;
    check(design?.frontLayers.length === 11, 'Expected 11 mirror layers');

    const appearance = await run(`
        const coatings = tf.listAppearanceCoatings();
        const image = tf.design.renderAppearance({ width: 64, height: 48, quality: 'draft' });
        if (!coatings[0].id || image.backend !== 'cpu' || image.width !== 64 || image.height !== 48 ||
            !image.pngBase64.startsWith('iVBORw0KGgo')) throw new Error('Invalid Appearance response');
        console.log(coatings.length);
    `, { design });
    check(Number(appearance.lines[0]) > 0, 'No built-in coatings');

    const edit = await run(`
        tf.design.reference = 600;
        const fs = require('fs');
        const file = require('path').join('.', 'worker-${crypto.randomUUID()}.txt');
        const text = 'λ 光'.repeat(20000);
        fs.writeFileSync(file, text, { flag: 'wx', encoding: 'utf8' });
        if (fs.readFileSync(file, 'utf8') !== text) throw new Error('UTF-8 round trip');
    `, { design });
    check(edit.result.design?.referenceWavelength === 600, 'Edited design not returned');

    // Both workers start at request ID 1. Each reply and output must reach its own run.
    await Promise.all(['λ', '光'].map(async label => {
        const { lines } = await run(`
            for (let i = 0; i < 6; i++) {
                console.log(tf.newDesign('${label}' + i).name);
                await new Promise(resolve => setTimeout(resolve, 20));
            }
        `);
        check(lines.length === 6 && lines.every((line, i) => line === label + i), 'Concurrent runs mixed replies');
    }));

    const refinement = await run(`
        const ar = tf.newDesign('AR');
        ar.stack('(HL)^2');
        ar.merit.add('RAV', 450, 650, { target: 0 });
        const before = ar.merit.value;
        const job = await ar.refine({ method: 'dls', maxIter: 20, progress: p => console.log(p.iteration) });
        if (!Number.isFinite(job.merit) || job.merit >= before) throw new Error('Refinement did not improve the merit');
    `);
    check(refinement.lines.length > 0, 'No refinement progress');
    const failure = await run("const n = 2;\nthrow new Error('line ' + n);", { expected: 'error' });
    check(failure.result.line === 2 && failure.result.text.includes('line 2'), 'Wrong script error location');
    for (const work of [
        'while (true) {}',
        "tf.design.renderAppearance({ width: 1024, height: 1024, quality: 'high' });",
    ]) {
        const stopped = await run(`tf.design.reference = 610; console.log('stop here'); ${work}`,
            { design, expected: 'stopped' });
        check(!stopped.result.design, 'Stopped script returned its edits');
        const next = await run("console.log(tf.newDesign('Fresh').name, tf.design.reference);", { design });
        check(next.lines[0] === 'Fresh 550', 'Console did not recover after Stop');
    }
    return { passed: true, normal, oblique, coatings: Number(appearance.lines[0]), progressUpdates: refinement.lines.length };
})()
