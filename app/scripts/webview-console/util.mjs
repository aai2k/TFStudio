// The generated TFStudio classes define their own display strings on this symbol.
export function inspect(value) {
    if (typeof value?.[inspect.custom] === 'function') return value[inspect.custom]();
    if (typeof value === 'string') return `'${value}'`;
    if (value === null || typeof value !== 'object' || value instanceof Error) return String(value);
    try { return JSON.stringify(value); }
    catch { return String(value); }
}

inspect.custom = Symbol.for('nodejs.util.inspect.custom');
