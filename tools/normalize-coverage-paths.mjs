import { readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative } from 'node:path';

for (const report of process.argv.slice(2)) {
    const coverage = readFileSync(report, 'utf8');
    const normalized = coverage.replace(/^SF:([^\r\n]+)$/gm, (_, source) => {
        const path = isAbsolute(source) ? relative(process.cwd(), source) : source;
        return 'SF:' + path.replaceAll('\\', '/');
    });
    writeFileSync(report, normalized);
}
