// wire.mjs uses a per-session random hex prefix for non-finite numbers.
export default {
    randomBytes(length) {
        const bytes = crypto.getRandomValues(new Uint8Array(length));
        return { toString: () => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('') };
    },
};
