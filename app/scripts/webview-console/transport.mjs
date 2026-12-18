import { encode, parse } from '../../src-tauri/script-runtime/source/javascript/wire.mjs';

let receive;
let buffer;
const decoder = new TextDecoder();

export function start(run) {
    self.onmessage = ({ data }) => {
        if (data.run) {
            buffer = data.buffer;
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

export function sync(method, args) {
    postMessage(method === 'api'
        ? { kind: 'call', id: args.id, line: encode(args) }
        : { kind: method, args });
    let length = wait();
    if (length > buffer.byteLength - 4) {
        // A large spectrum or file can exceed the initial buffer. Request the saved reply
        // again without repeating a calculation or writing a file twice.
        buffer = new SharedArrayBuffer(length + 4);
        postMessage({ kind: 'resize', buffer });
        length = wait();
    }
    // WebView2's TextDecoder requires an unshared input view.
    const reply = parse(decoder.decode(new Uint8Array(buffer, 4, length).slice()));
    if (reply.failure) throw new Error(reply.failure);
    return method === 'api' ? reply : reply.result;
}

export function print(text) {
    // Apply backpressure even to an endless loop of console.log calls.
    sync('print', text);
}
