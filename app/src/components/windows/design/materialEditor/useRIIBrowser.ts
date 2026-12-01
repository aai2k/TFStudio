/**
 * RIIBrowser — state and action wiring.
 *
 * Owns catalog/search/selection state and the destination-catalog "add" flow.
 * Effect bodies live in riiEffects.js and user-triggered actions in
 * riiActions.js; this hook holds the state and wires them together through a
 * shared `ctx` bundle. The n/k chart is its own component, in riiChart.js.
 */

import { searchCatalog } from '../../../../utils/materials/riiDatabase.js';
import { getCatalogs } from '../../../../utils/materials/catalogManager.js';
import { updateRiiDatabase, addRiiMaterial, startAddFlow } from './riiActions.js';
import { loadRiiCatalogTree, trackRiiDbStatus, fetchSelectedMaterial, toggleInSet } from './riiEffects.js';
import type { fetchMaterial, getDatabaseStatus } from '../../../../utils/materials/riiDatabase.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';

declare const React: typeof import('react');
export type RiiSelection = { shelf: string; shelfName: string; book: string; bookName: string; page: string; pageName: string; dataPath: string };
export type RiiPage = { page: string; name: string; dataPath: string };
export type RiiBook = { book: string; name: string; pages: RiiPage[] };
export type RiiShelf = { shelf: string; name: string; books: RiiBook[] };
type RiiStatus = Awaited<ReturnType<typeof getDatabaseStatus>>;
type Props = { c: Palette; t: typeof en; onAdded?: (catalogId: string, name: string) => void };

const { useState, useEffect, useCallback } = React;

export function useRIIBrowser({ c, t, onAdded }: Props) {
    const rii = t.riiDatabase;

    const [catalogTree,    setCatalogTree]    = useState<RiiShelf[] | null>(null);
    const [loadErr,        setLoadErr]        = useState<string | null>(null);
    const [catalogLoading, setCatalogLoading] = useState(true);
    const [query,          setQuery]          = useState('');
    const [results,        setResults]        = useState<RiiSelection[]>([]);
    const [expandedShelves, setExpandedShelves] = useState(new Set<string>());
    const [expandedBooks,   setExpandedBooks]   = useState(new Set<string>());
    const [selected,       setSelected]       = useState<RiiSelection | null>(null);
    const [fetched,        setMat]            = useState<Awaited<ReturnType<typeof fetchMaterial>> | null>(null);
    const [matLoading,     setMatLoading]     = useState(false);
    const [matErr,         setMatErr]         = useState<string | null>(null);
    const [phase,          setPhase]          = useState('idle');
    const [addMsg,         setAddMsg]         = useState('');
    const [targetCatId,    setTargetCatId]    = useState('');
    // The catalog an add is waiting on Replace / Keep both for (see addRiiMaterial).
    const [conflict,       setConflict]       = useState<{ catId: string } | null>(null);
    const [dbStatus,       setDbStatus]       = useState<RiiStatus | null>(null);
    const [updating,       setUpdating]       = useState(false);
    const [mirrorRevision, setMirrorRevision] = useState(0);
    const [updateMsg,      setUpdateMsg]      = useState('');
    // Plot or table; kept from page to page while the browser is open.
    const [sampleTab,      setSampleTab]      = useState('plot');

    useEffect(() => loadRiiCatalogTree({ setCatalogTree, setLoadErr, setCatalogLoading }), []);
    useEffect(() => trackRiiDbStatus({ rii, setDbStatus, setUpdateMsg }), [rii]);

    useEffect(() => {
        if (!catalogTree || !query.trim()) { setResults([]); return; }
        setResults(searchCatalog(catalogTree, query));
    }, [catalogTree, query]);

    useEffect(() => updating
        ? undefined
        : fetchSelectedMaterial(selected, { setMat, setMatLoading, setMatErr, setPhase }),
    [selected, updating, mirrorRevision]);
    const mat = !updating && fetched?.dataPath === selected?.dataPath ? fetched : null;

    const toggleShelf = useCallback((shelfId: string) => {
        setExpandedShelves(prev => toggleInSet(prev, shelfId));
    }, []);
    const toggleBook = useCallback((key: string) => {
        setExpandedBooks(prev => toggleInSet(prev, key));
    }, []);

    const handleSelectResult = useCallback((r: RiiSelection) => {
        setSelected(r);
        setPhase('idle');
        setAddMsg('');
    }, []);

    // Context bundle passed to the plain action/effect functions.
    const ctx = { rii, mat, selected, onAdded, setPhase, setAddMsg, setConflict, setUpdating, setUpdateMsg, setDbStatus, setCatalogLoading, setCatalogTree, setTargetCatId };

    const handleUpdate = async () => {
        setMat(null);
        setMatErr(null);
        setPhase('idle');
        await updateRiiDatabase(ctx);
        setMirrorRevision(revision => revision + 1);
    };
    const doAdd = (catId: string, choice?: string) => addRiiMaterial(catId, ctx, choice);
    const handleAddClick = () => startAddFlow({ ...ctx, doAdd });

    const userCatalogs = getCatalogs().filter(cat => cat.source === 'user');
    const browsing = !query.trim();
    const showNoResults = !catalogLoading && !loadErr && !browsing && results.length === 0;

    return {
        c, rii, me: t.materialEditor, units: t.units, sampleTab, setSampleTab,
        catalogTree, loadErr, catalogLoading, query, setQuery, results,
        expandedShelves, expandedBooks, toggleShelf, toggleBook,
        selected, mat, matLoading: matLoading || (updating && !!selected), matErr, phase, addMsg, conflict, targetCatId, setTargetCatId,
        dbStatus, updating, updateMsg, handleUpdate,
        wavelengthLabel: t.spectralAxis.nm, handleSelectResult, handleAddClick, doAdd, setPhase,
        userCatalogs, browsing, showNoResults,
    };
}
