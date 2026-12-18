import { format, formatWithOptions, inspect, stripVTControlCharacters } from 'node-inspect-extracted';

export { format, formatWithOptions, inspect, stripVTControlCharacters };
export const { TextEncoder, TextDecoder } = globalThis;

export function promisify(fn) {
    if (typeof fn !== 'function') throw new TypeError('Expected a function.');
    const custom = fn[promisify.custom];
    if (custom !== undefined) {
        if (typeof custom !== 'function') throw new TypeError('Expected a custom promisifier function.');
        return custom;
    }
    function wrapped(...args) {
        return new Promise((resolve, reject) => {
            fn.call(this, ...args, (error, value) => error ? reject(error) : resolve(value));
        });
    }
    Object.defineProperty(wrapped, promisify.custom, { value: wrapped });
    return wrapped;
}

promisify.custom = Symbol.for('nodejs.util.promisify.custom');

export const util = { format, formatWithOptions, inspect, stripVTControlCharacters, TextEncoder, TextDecoder, promisify };
