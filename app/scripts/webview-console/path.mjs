import paths from 'path-browserify-win32';

// Keep drive-like names relative when removing a leading dot or parent.
// The browser port predates this behavior in Node's Windows path handling.
function keepRelative(input, normalized) {
    const drive = /^[a-z]:/i;
    if (paths.win32.isAbsolute(input) || drive.test(input)) return normalized;
    return drive.test(normalized) || /:(?:[\\/]|$)/.test(input) ? '.\\' + normalized : normalized;
}

function forFolder(path, cwd) {
    const resolve = (...args) => path.resolve(cwd, ...args);
    return {
        ...path,
        resolve,
        relative: (from, to) => path.relative(resolve(from), resolve(to)),
    };
}

export function createPath(platform, cwd) {
    // Node's POSIX view of a Windows working directory drops the drive.
    const windows = platform === 'win32';
    const posix = forFolder(paths.posix, windows ? cwd.replace(/^[a-z]:/i, '').replaceAll('\\', '/') : cwd);
    const win32 = forFolder(paths.win32, cwd);
    win32.normalize = input => keepRelative(input, paths.win32.normalize(input));
    win32.join = (...parts) => {
        const joined = paths.win32.join(...parts);
        return keepRelative(parts.filter(Boolean).join('\\'), joined);
    };
    win32.toNamespacedPath = input => typeof input === 'string' && input
        ? paths.win32.toNamespacedPath(win32.resolve(input))
        : input;
    win32._makeLong = win32.toNamespacedPath;
    posix.win32 = win32.win32 = win32;
    win32.posix = posix.posix = posix;
    return windows ? win32 : posix;
}
