import { encode, parse } from '../../src-tauri/script-runtime/source/javascript/wire.mjs';

let receive;
let buffer;
let token;
let sequence = 0;
const decoder = new TextDecoder();

export function start(run) {
    self.onmessage = ({ data }) => {
        if (data.run) {
            buffer = data.buffer;
            token = data.token;
            run({ run: data.run, info: data.info });
        } else {
            receive(parse(data.line));
        }
    };
}

export function listen(handler) {
    receive = handler;
}

export function send(request) {
    postMessage({ kind: 'send', line: encode(request) });
}

export function finish(end) {
    postMessage({ kind: 'finish', end });
}

// Only this worker blocks. The host writes the reply before publishing its length.
function wait() {
    const header = new Int32Array(buffer, 0, 1);
    Atomics.wait(header, 0, 0);
    return Atomics.exchange(header, 0, 0);
}

function sharedReply() {
    let length = wait();
    if (length > buffer.byteLength - 4) {
        // A large spectrum or file can exceed the initial buffer. Request the saved reply
        // again without repeating a calculation or writing a file twice.
        buffer = new SharedArrayBuffer(length + 4);
        postMessage({ kind: 'resize', buffer });
        length = wait();
    }
    // WebView2's TextDecoder requires an unshared input view.
    return decoder.decode(new Uint8Array(buffer, 4, length).slice());
}

// WebKit can load a bundled resource synchronously in a worker even without shared memory.
// The app intercepts this exact query. No script data is sent in the URL.
function localReply() {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', `tauri://localhost/index.html?tf-reply=${token}/${++sequence}`, false);
    xhr.send();
    if (xhr.status !== 200) throw new Error('The script session closed before its reply arrived.');
    return xhr.responseText;
}

export function sync(method, args) {
    postMessage(method === 'api'
        ? { kind: 'call', id: args.id, line: encode(args) }
        : { kind: method, args });
    const reply = parse(token ? localReply() : sharedReply());
    return method === 'api' ? reply : unpack(reply, args);
}

function unpack({ result, failure }, args) {
    if (failure) {
        const { code, message } = failure;
        const detail = code ? `${code}: ${message}, ${args.op} '${args.path}'` : message;
        throw Object.assign(new Error(detail), { code, path: args.path, syscall: args.op });
    }
    return result;
}

// Each asynchronous file call has its own reply port. It can finish while the
// worker is waiting on a synchronous calculation without taking its reply.
export function asyncFile(args) {
    return new Promise((resolve, reject) => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = ({ data }) => {
            port1.close();
            try { resolve(unpack(data, args)); }
            catch (error) { reject(error); }
        };
        postMessage({ kind: 'file', args, port: port2 }, [port2]);
    });
}

export function print(text) {
    // Apply backpressure even to an endless loop of console.log calls.
    sync('print', text);
}
