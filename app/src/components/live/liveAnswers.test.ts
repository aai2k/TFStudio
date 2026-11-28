import { describe, expect, it, vi } from 'vitest';
import { decideDesignApply } from '../../state/runDesignApply.js';
import { makeDefaultDesign } from '../../utils/io/newDesign.js';
import { answerLiveRequest, type Desktop } from './liveAnswers.js';

function setup() {
    const design = makeDefaultDesign('AR');
    const id = design.id;
    const undo = vi.fn();
    const app: Desktop = {
        activeDesignId: id, designs: { [id]: design }, isOptimizing: false, folders: [],
        selectedFolder: null, dirtyDesigns: {},
        applyRunDesign(start, incoming) {
            const decision = decideDesignApply(start, this, incoming);
            if (decision.reason) return { reason: decision.reason };
            undo(decision.stored);
            const design = { ...decision.stored, ...decision.patch };
            this.designs[decision.id] = design;
            return { design };
        },
        select: vi.fn(), add: vi.fn(), remove: vi.fn(), rendered: vi.fn(), notify: vi.fn(),
    };
    const deadline = Date.now() + 1000;
    return { app, design, id, undo, deadline };
}

async function revision(app: Desktop, deadline: number) {
    const answer = await answerLiveRequest({ id: 1, session: 1, method: 'read', deadline, params: {} }, app);
    if (!('result' in answer)) throw new Error(answer.error.code);
    return (answer.result as { revision: string }).revision;
}

describe('desktop live revisions', () => {
    it('writes one undoable edit, keeps file identity, and refuses a repeat of the revision', async () => {
        const { app, design, id, undo, deadline } = setup();
        const at = await revision(app, deadline);
        const request = { id: 2, session: 1, method: 'apply', deadline, params: { appDesignId: id, revision: at,
            design: { ...design, id: 'remote', name: 'Other', substrate: { ...design.substrate, thickness: 2 } } } };
        const result = await answerLiveRequest(request, app);
        expect(result).toMatchObject({ result: { design: { id, name: 'AR', substrate: { thickness: 2 } } } });
        expect(await revision(app, deadline)).not.toBe(at);
        expect(await answerLiveRequest(request, app)).toEqual({ error: { code: 'edited' } });
        expect(undo).toHaveBeenCalledExactlyOnceWith(design);
    });

    it('refuses a write when the design switched, optimization began, or the request expired', async () => {
        const { app, design, id, undo, deadline } = setup();
        const at = await revision(app, deadline);
        const request = { id: 2, session: 1, method: 'apply', deadline, params: { appDesignId: id, revision: at, design } };
        expect(await answerLiveRequest(request, { ...app, activeDesignId: null })).toEqual({ error: { code: 'switched' } });
        expect(await answerLiveRequest(request, { ...app, isOptimizing: true })).toEqual({ error: { code: 'optimizing' } });
        expect(await answerLiveRequest({ ...request, deadline: 0 }, app)).toEqual({ error: { code: 'timeout' } });
        expect(undo).not.toHaveBeenCalled();
    });
});
