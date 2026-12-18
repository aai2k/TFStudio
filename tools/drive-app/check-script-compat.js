// Use cdp.mjs or check-webkit-console.mjs with either runner in an isolated profile.
(async () => {
    async function exercise() {
        const fs = require('node:fs');
        const path = require('path');
        const crypto = require('node:crypto');
        function check(ok, message) {
            if (!ok) throw new Error(message);
        }
        function expectError(code, action) {
            try { action(); } catch (error) {
                if (error.code === code) return;
                throw error;
            }
            throw new Error('Expected ' + code);
        }

        async function files(root) {
            const file = path.join(root, 'scan.csv');
            fs.writeFileSync(file, 'λ,R\n', { flag: 'wx' });
            expectError('EEXIST', () => fs.writeFileSync(file, 'bad', { flag: 'wx' }));
            fs.appendFileSync(file, '550,0.2\n');
            check(await fs.promises.readFile(file, 'utf8') === 'λ,R\n550,0.2\n', 'CSV append');
            const readText = require('util').promisify(fs.readFile);
            const reads = [readText(file, 'utf8'), fs.promises.readFile(file, 'hex')];
            // A synchronous call must not take a pending asynchronous reply.
            const bytesOnDisk = fs.statSync(file).size;
            const [text, hex] = await Promise.all(reads);
            check(Buffer.byteLength(text) === bytesOnDisk && Buffer.from(hex, 'hex').toString() === text, 'Concurrent reads');
            const copy = path.join(root, 'copy');
            const backup = path.join(root, 'backup');
            fs.copyFileSync(file, copy);
            expectError('EEXIST', () => fs.copyFileSync(file, copy, fs.constants.COPYFILE_EXCL));
            fs.renameSync(copy, backup);
            check(!fs.existsSync(copy) && fs.readFileSync(backup, 'utf8') === 'λ,R\n550,0.2\n', 'Copy and rename');
            fs.unlinkSync(backup);
            expectError('ENOENT', () => fs.readFileSync(backup));

            // Cross the initial worker buffer size. Neither end of the backing array belongs in the file.
            const bytes = new Uint8Array(100009).fill(255).subarray(3, 100003);
            for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
            const binary = path.join(root, 'scan.bin');
            await require('node:fs/promises').writeFile(binary, bytes);
            const read = fs.readFileSync(binary);
            check(Buffer.isBuffer(read) && read.equals(Buffer.from(bytes)), 'Binary slice');
            check(fs.statSync(binary).size === bytes.length, 'File size');
            fs.writeFileSync(binary, '00ff41', 'hex');
            check(fs.readFileSync(binary, 'base64') === 'AP9B', 'Hex and base64');
            const sample = Buffer.alloc(8);
            sample.writeDoubleLE(1.456);
            fs.writeFileSync(binary, sample);
            check(fs.readFileSync(binary).readDoubleLE() === 1.456, 'Binary double');
        }

        function modules(root) {
            const pkg = path.join(root, 'node_modules', 'scan-reader');
            fs.mkdirSync(pkg, { recursive: true });
            fs.writeFileSync(path.join(pkg, 'index.js'), 'module.exports = data => data.wavelength');
            fs.writeFileSync(path.join(root, 'scan.json'), '{"wavelength":550}');
            const helper = path.join(root, 'helper.cjs');
            fs.writeFileSync(helper, "module.exports = { ref: require('scan-reader')(require('./scan.json')) }");
            const loaded = require(helper);
            check(loaded === require(helper) && loaded.ref === 550, 'Local module, JSON, package and cache');
            const entries = fs.readdirSync(root, { withFileTypes: true });
            check(entries.some(e => e.name === 'node_modules' && e.isDirectory()), 'Directory entry');
            check(entries.some(e => e.name === 'helper.cjs' && e.isFile()), 'File entry');
            return loaded.ref;
        }

        check(path.isAbsolute(process.cwd()) && path.resolve('.') === process.cwd(), 'Working directory');
        check(process.platform === require('os').platform() && require('buffer').Buffer === Buffer, 'Worker globals');
        const key = 'TFSTUDIO_SCRIPT_CHECK_' + crypto.randomUUID();
        process.env[key] = 550;
        check(process.env[key] === '550', 'Environment write');
        delete process.env[key];
        check(process.env[key] === undefined, 'Environment delete');
        check(crypto.randomUUID().length === 36 && crypto.randomBytes(7).toString('hex').length === 14, 'Crypto');
        const root = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tfstudio-compat-'));
        try {
            await files(root);
            const reference = modules(root);
            const name = require('util').format('%s %d nm', 'Scan', reference);
            tf.design = tf.newDesign(name, { reference });
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
        check(!fs.existsSync(root), 'Temporary folder cleanup');
    }

    const result = await window.electronAPI.runScript(crypto.randomUUID(), {
        language: 'javascript', design: null, fileName: 'compat.js', filePath: null,
        text: 'await (' + exercise.toString() + ')()',
    });
    if (result.state !== 'done' || result.design?.name !== 'Scan 550 nm' || result.design.referenceWavelength !== 550)
        throw new Error(result.text || result.invalid || 'Unexpected design: ' + JSON.stringify(result));
    return { passed: true, name: result.design.name, reference: result.design.referenceWavelength };
})()
