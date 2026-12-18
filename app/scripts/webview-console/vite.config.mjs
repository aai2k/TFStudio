import { fileURLToPath } from 'node:url';
import { builtinModules } from 'node:module';
import { mergeConfig } from 'vite';
import desktop from '../../vite.config.ts';
import prototype from '../../src-tauri/tauri.webview-scripts.conf.json' with { type: 'json' };

const local = name => fileURLToPath(new URL(name, import.meta.url));

// Keep the worker, Node compatibility modules and isolation headers out of regular builds.
export default mergeConfig(desktop, {
    define: { __TFSTUDIO_NODE_BUILTINS__: JSON.stringify(builtinModules) },
    build: {
        outDir: local('../../../target/webview-console/dist'),
        emptyOutDir: true,
        rolldownOptions: { input: [local('../../index.html'), local('appearance.html')] },
    },
    server: { headers: prototype.app.security.headers },
    resolve: {
        alias: {
            './scriptConsole.js': local('host.mjs'),
            './wire-client.mjs': local('client.mjs'),
            'node:fs': local('fs.mjs'),
            'node:util': local('util.mjs'),
            'node:crypto': local('crypto.mjs'),
        },
    },
});
