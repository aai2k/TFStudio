import { Buffer } from 'buffer/index.js';

// Web Crypto limits each getRandomValues call to 65,536 bytes.
export default {
    randomBytes(length) {
        if (!Number.isSafeInteger(length) || length < 0) throw new RangeError('Invalid byte count.');
        const bytes = Buffer.alloc(length);
        for (let i = 0; i < length; i += 65536) crypto.getRandomValues(bytes.subarray(i, i + 65536));
        return bytes;
    },
    randomUUID: () => crypto.randomUUID(),
    webcrypto: crypto,
    subtle: crypto.subtle,
};
