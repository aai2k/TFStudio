import { copyDesignWithFreshIds } from '../../utils/io/designFiles.js';
import type { LiveAnswer, LiveRequest } from '../../backend/liveLink.js';
import type { useDesign } from '../../state/DesignContext.js';
import type { SavedDesign } from '../../utils/io/newDesign.js';
import type { Folder, Item } from '../../hooks/projectTreeLoad.js';

type Context = ReturnType<typeof useDesign>;
export type Notice = 'agentChanged' | 'agentAdded' | 'agentDeleted';
type ActiveDesign = Pick<Context, 'activeDesignId' | 'isOptimizing'>;
export type Desktop = ActiveDesign & Pick<Context, 'designs' | 'applyRunDesign'> & {
    folders: Folder[]; selectedFolder: Folder | null; dirtyDesigns: Record<string, boolean>;
    select: (folder: Folder, item: Item) => Desktop;
    add: (folder: Folder, design?: SavedDesign) => Promise<string | null> | undefined;
    remove: (folder: Folder, item: Item) => Promise<string>;
    rendered: (test: (app: Desktop) => boolean, deadline: number) => Promise<Desktop | null>;
    notify: (kind: Notice, name: string) => void;
};

const revisions = new WeakMap<SavedDesign, string>();

function revisionOf(design: SavedDesign) {
    let revision = revisions.get(design);
    if (revision === undefined) {
        revision = crypto.randomUUID();
        revisions.set(design, revision);
    }
    return revision;
}

function refusal(code: string, message?: string): LiveAnswer {
    return { error: { code, ...(message === undefined ? {} : { message }) } };
}

function stored(app: Desktop, id: string) {
    return Object.hasOwn(app.designs, id) ? app.designs[id] : undefined;
}

function copyOf(app: ActiveDesign, id: string, design: SavedDesign) {
    const active = id === app.activeDesignId;
    return { appDesignId: id, revision: revisionOf(design), active, appRunning: active && app.isOptimizing, design };
}

function row(app: Desktop, id: string, folder: string | null) {
    const design = stored(app, id);
    return { appDesignId: id, name: design?.name ?? null, folder, active: id === app.activeDesignId,
        unsaved: !!app.dirtyDesigns[id], frontLayers: design?.frontLayers?.length ?? 0, backLayers: design?.backLayers?.length ?? 0 };
}

function designs(app: Desktop) {
    const folderOf = new Map(app.folders.flatMap(folder => folder.items.map(item => [item.id, folder.id])));
    return { activeDesignId: app.activeDesignId, folders: app.folders.map(folder => folder.id),
        designs: Object.keys(app.designs).map(id => row(app, id, folderOf.get(id) ?? null)) };
}

function read(app: Desktop, id: string | undefined): LiveAnswer {
    const target = id ?? app.activeDesignId;
    if (target === null) return refusal('noDesign');
    const design = stored(app, target);
    return design ? { result: copyOf(app, target, design) } : refusal('unknown');
}

function apply(app: Desktop, id: string, revision: string, design: SavedDesign): LiveAnswer {
    const result = app.applyRunDesign({ id, matches: current => revisionOf(current) === revision }, design);
    if ('reason' in result) return refusal(result.reason);
    const written = result.design;
    app.notify('agentChanged', written.name ?? id);
    return { result: copyOf({ activeDesignId: id, isOptimizing: false }, id, written) };
}

async function add(app: Desktop, request: LiveRequest): Promise<LiveAnswer> {
    const target = request.params.folder ?? app.selectedFolder?.id ?? app.folders[0]?.id;
    const folder = app.folders.find(entry => entry.id === target);
    if (!folder) return refusal('noFolder');
    const design = request.params.design;
    const id = await app.add(folder, design && copyDesignWithFreshIds(design, design.name!));
    if (!id) return refusal('failed');
    const after = await app.rendered(current => !!stored(current, id), request.deadline);
    if (!after) return refusal('timeout');
    const added = stored(after, id)!;
    app.notify('agentAdded', added.name ?? id);
    return { result: { ...copyOf(after, id, added), folder: folder.id } };
}

async function remove(app: Desktop, folder: Folder, item: Item, deadline: number): Promise<LiveAnswer> {
    if (app.dirtyDesigns[item.id]) return refusal('unsaved');
    const outcome = await app.remove(folder, item);
    if (outcome !== 'deleted') return refusal(outcome);
    const after = await app.rendered(current => !current.folders.find(entry => entry.id === folder.id)
        ?.items.some(entry => entry.id === item.id), deadline);
    if (!after) return refusal('timeout');
    app.notify('agentDeleted', item.name);
    return { result: { appDesignId: item.id, name: item.name, folder: folder.id } };
}

function actOnRow(app: Desktop, id: string, request: LiveRequest): LiveAnswer | Promise<LiveAnswer> {
    const folder = app.folders.find(entry => entry.items.some(item => item.id === id));
    const item = folder?.items.find(entry => entry.id === id);
    if (!folder || !item) return refusal('unknown');
    return request.method === 'select'
        ? { result: row(app.select(folder, item), item.id, folder.id) }
        : remove(app, folder, item, request.deadline);
}

const methods: Record<string, (app: Desktop, request: LiveRequest) => LiveAnswer | Promise<LiveAnswer>> = {
    designs: app => ({ result: designs(app) }),
    read: (app, { params }) => read(app, params.appDesignId),
    apply: (app, { params }) => apply(app, params.appDesignId!, params.revision!, params.design!),
    add,
    select: (app, request) => actOnRow(app, request.params.appDesignId!, request),
    delete: (app, request) => actOnRow(app, request.params.appDesignId!, request),
};

export async function answerLiveRequest(request: LiveRequest, app: Desktop): Promise<LiveAnswer> {
    if (Date.now() >= request.deadline) return refusal('timeout');
    if (!Object.hasOwn(methods, request.method)) return refusal('invalid');
    return methods[request.method]!(app, request);
}
