import { Design, TFStudio as StudioObjects } from './objects.mjs';
import { call } from './wire-client.mjs';

// The console, openDesign, newDesign and copy all construct the same bundled Design.
Object.defineProperty(Design.prototype, 'renderAppearance', {
    configurable: true, writable: true,
    value(options = {}) {
        return call('renderAppearance', [this._data, options]);
    },
});

function opticalReport(name, options, design) {
    if (design !== null && !(design instanceof Design)) {
        throw new Error(`${name}: design must be a Design`);
    }
    return call(name, design ? [options, design._data] : [options]);
}

class TFStudio extends StudioObjects {
    listAppearanceCoatings() {
        return call('listAppearanceCoatings', []);
    }

    antireflectionLimit(options = {}, design = null) {
        return opticalReport('antireflectionLimit', options, design);
    }

    tiltedAdmittances(options = {}, design = null) {
        return opticalReport('tiltedAdmittances', options, design);
    }
}

const unnamed = design => JSON.stringify({ ...design, name: undefined });

function changedDesign(left, before) {
    if (left instanceof Design) {
        return unnamed(left._data) === before ? {} : { design: left._data };
    }
    if (left === null) return before === null ? {} : { invalid: 'tf.design is null.' };
    if (Array.isArray(left)) return { invalid: 'tf.design is an array.' };
    if (typeof left === 'object') return { invalid: 'tf.design is an object that is not a Design.' };
    return { invalid: `tf.design is a ${typeof left}.` };
}

export async function runWithDesign({ run, info }, execute) {
    const tf = new TFStudio(info);
    tf.design = run.design ? new Design(run.design) : null;
    const before = run.design ? unnamed(run.design) : null;
    await execute(tf);
    return changedDesign(tf.design ?? null, before);
}
