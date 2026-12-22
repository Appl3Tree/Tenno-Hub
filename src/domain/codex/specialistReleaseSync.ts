import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildRouteHash, parseRouteHash } from "../../app/routeHash";
import { useTrackerStore } from "../../store/store";
import {
    getCodexReleaseRegistry,
    getLoadedCodexDataset,
    loadCodexDataset,
} from "./codexDataLoader";
import type { PreparedCodexDataset } from "./codexEngine";
import {
    clearCodexReturnRestorePending,
    parseCodexReleaseFilterFromParams,
    readCodexHandoffContext,
    saveCodexHandoffContext,
    serializeCodexReleaseFilterToParams,
    type CodexCategoryKey,
    type CodexHandoffContext,
    type CodexIndexEntry,
} from "./codexTypes";
import {
    matchesResolvedReleaseRange,
    resolveCodexReleaseFilter,
    type CodexReleaseFilter,
    type ResolvedReleaseRange,
} from "./releaseVersion";

export type SpecialistCatalogPageKey = "inventory" | "mods" | "arcanes";

export interface UseSpecialistCodexReleaseFilterOptions {
    onInitialQuery?: (query: string) => void;
}

export interface SpecialistCodexReleaseSyncResult {
    releaseFilter: CodexReleaseFilter;
    setReleaseFilter: (next: CodexReleaseFilter) => void;
    resolvedRange: ResolvedReleaseRange;
    isLoadingDataset: boolean;
    datasetError: string | null;
    retryLoadDataset: () => void;
    matchesCid: (cid: string) => boolean;
    matchesPath: (path: string) => boolean;
    handoffContext: CodexHandoffContext | null;
    returnToCodex: (currentQuery?: string) => void;
    browseInCodex: (currentQuery?: string) => void;
}

interface InitialSpecialistContext {
    initialFilter: CodexReleaseFilter;
    initialQuery: string | null;
    handoff: CodexHandoffContext | null;
}

const PLEXUS_PATH = "/Lotus/Types/Game/CrewShip/RailJack/DefaultHarness";
const PLEXUS_RELEASE_ID = "u29.10";

function defaultCategoriesForSpecialist(pageKey: SpecialistCatalogPageKey): CodexCategoryKey[] {
    if (pageKey === "mods") return ["mods"];
    if (pageKey === "arcanes") return ["arcanes"];
    return [];
}

function entryMatchesRange(entry: CodexIndexEntry | undefined, range: ResolvedReleaseRange): boolean {
    if (!entry) return false;
    return matchesResolvedReleaseRange(
        {
            precision: entry.prec,
            releaseId: entry.relId,
            majorFamily: entry.major,
            minOrder: entry.minOrd,
            maxOrder: entry.maxOrd,
            releaseDate: entry.relDate,
        },
        range,
    );
}

function matchesSyntheticSpecialistPath(
    path: string,
    dataset: PreparedCodexDataset,
    range: ResolvedReleaseRange,
): boolean | null {
    if (path !== PLEXUS_PATH) return null;
    const plexusRel = dataset.registry.byId.get(PLEXUS_RELEASE_ID);
    if (!plexusRel) return false;
    return matchesResolvedReleaseRange(
        {
            precision: "exact",
            releaseId: plexusRel.id,
            majorFamily: plexusRel.majorFamily,
            minOrder: plexusRel.chronologicalOrder,
            maxOrder: plexusRel.chronologicalOrder,
            releaseDate: plexusRel.date,
        },
        range,
    );
}

function releaseFiltersEqual(a: CodexReleaseFilter, b: CodexReleaseFilter): boolean {
    return (
        a.mode === b.mode &&
        a.from?.kind === b.from?.kind &&
        a.from?.value === b.from?.value &&
        a.to?.kind === b.to?.kind &&
        a.to?.value === b.to?.value
    );
}

function readInitialSpecialistContext(pageKey: SpecialistCatalogPageKey): InitialSpecialistContext {
    if (typeof window === "undefined") {
        return { initialFilter: { mode: "any" }, initialQuery: null, handoff: null };
    }

    const parsedHash = parseRouteHash(window.location.hash);
    const hashMatchesPage = parsedHash?.page === pageKey;
    const fromCodexParam = hashMatchesPage && parsedHash.params.get("from") === "codex";
    const handoff = fromCodexParam ? readCodexHandoffContext() : null;
    const hashFilter = hashMatchesPage
        ? parseCodexReleaseFilterFromParams(parsedHash.params)
        : ({ mode: "any" } satisfies CodexReleaseFilter);
    const hashQuery = hashMatchesPage ? parsedHash.params.get("q") : null;

    return {
        initialFilter: hashFilter,
        initialQuery: hashQuery && hashQuery.trim() ? hashQuery : null,
        handoff,
    };
}

export function useSpecialistCodexReleaseFilter(
    pageKey: SpecialistCatalogPageKey,
    options?: UseSpecialistCodexReleaseFilterOptions,
): SpecialistCodexReleaseSyncResult {
    const setActivePage = useTrackerStore((s) => s.setActivePage);

    const [initialContext] = useState<InitialSpecialistContext>(() =>
        readInitialSpecialistContext(pageKey),
    );
    const [releaseFilter, setReleaseFilterState] = useState<CodexReleaseFilter>(
        () => initialContext.initialFilter,
    );
    const [handoffContext, setHandoffContext] = useState<CodexHandoffContext | null>(
        () => initialContext.handoff,
    );
    const [dataset, setDataset] = useState<PreparedCodexDataset | null>(() => getLoadedCodexDataset());
    const [datasetError, setDatasetError] = useState<string | null>(null);
    const [retryTick, setRetryTick] = useState(0);

    const consumedInitialQueryRef = useRef(false);
    const onInitialQueryRef = useRef(options?.onInitialQuery);
    useEffect(() => {
        onInitialQueryRef.current = options?.onInitialQuery;
    }, [options?.onInitialQuery]);

    useEffect(() => {
        if (consumedInitialQueryRef.current) return;
        consumedInitialQueryRef.current = true;
        if (initialContext.initialQuery && onInitialQueryRef.current) {
            onInitialQueryRef.current(initialContext.initialQuery);
        }
    }, [initialContext.initialQuery]);

    useEffect(() => {
        if (typeof window === "undefined") return;
        const onHashOrPop = () => {
            const parsed = parseRouteHash(window.location.hash);
            if (!parsed || parsed.page !== pageKey) return;
            const fromHash = parseCodexReleaseFilterFromParams(parsed.params);
            setReleaseFilterState((current) => (releaseFiltersEqual(current, fromHash) ? current : fromHash));
        };
        window.addEventListener("hashchange", onHashOrPop);
        window.addEventListener("popstate", onHashOrPop);
        return () => {
            window.removeEventListener("hashchange", onHashOrPop);
            window.removeEventListener("popstate", onHashOrPop);
        };
    }, [pageKey]);

    const setReleaseFilter = useCallback(
        (next: CodexReleaseFilter) => {
            setReleaseFilterState(next);
            if (next.mode === "any") {
                setDatasetError(null);
            }
            setHandoffContext((prev) => {
                if (!prev) return null;
                const parsedPrev = parseRouteHash(prev.codexHash);
                const prevParams = new URLSearchParams(parsedPrev?.params ?? "");
                for (const key of ["update", "op", "patch", "from", "to"]) {
                    prevParams.delete(key);
                }
                const nextRelParams = serializeCodexReleaseFilterToParams(next);
                for (const [key, val] of Object.entries(nextRelParams)) {
                    if (val) prevParams.set(key, val);
                }
                const updated: CodexHandoffContext = {
                    ...prev,
                    codexHash: buildRouteHash("codex", prevParams),
                    releaseFilter: next,
                };
                saveCodexHandoffContext(updated);
                return updated;
            });
            if (typeof window === "undefined") return;
            const parsed = parseRouteHash(window.location.hash);
            if (parsed && parsed.page !== pageKey) return;
            const params = new URLSearchParams(parsed?.params ?? "");
            for (const key of ["update", "op", "patch", "from", "to"]) {
                params.delete(key);
            }
            const serialized = serializeCodexReleaseFilterToParams(next);
            for (const [key, val] of Object.entries(serialized)) {
                if (val) params.set(key, val);
            }
            const nextHash = buildRouteHash(pageKey, params);
            const nextUrl = `${window.location.pathname}${window.location.search}${nextHash}`;
            window.history.replaceState(window.history.state, "", nextUrl);
        },
        [pageKey],
    );

    const activeDataset = dataset ?? getLoadedCodexDataset();

    // Lazy-load the Codex index ONLY when a specific release filter is active.
    // Cold load with mode === "any" emits zero Codex network requests.
    useEffect(() => {
        if (releaseFilter.mode === "any" || activeDataset) return;

        let cancelled = false;
        void loadCodexDataset()
            .then((prepared) => {
                if (cancelled) return;
                setDatasetError(null);
                setDataset(prepared);
            })
            .catch((error: unknown) => {
                if (cancelled) return;
                setDatasetError(
                    error instanceof Error && error.message
                        ? error.message
                        : "Failed to load Warframe update release index.",
                );
            });

        return () => {
            cancelled = true;
        };
    }, [activeDataset, releaseFilter.mode, retryTick]);

    const retryLoadDataset = useCallback(() => {
        setDatasetError(null);
        setRetryTick((tick) => tick + 1);
    }, []);

    const isLoadingDataset = releaseFilter.mode !== "any" && !activeDataset && datasetError === null;
    const activeDatasetError = releaseFilter.mode !== "any" && !activeDataset ? datasetError : null;

    const registry = useMemo(
        () => activeDataset?.registry ?? getCodexReleaseRegistry(),
        [activeDataset],
    );

    const resolvedRange = useMemo(
        () => resolveCodexReleaseFilter(registry, releaseFilter),
        [registry, releaseFilter],
    );

    const matchesCid = useCallback(
        (cid: string): boolean => {
            if (releaseFilter.mode === "any") return true;
            if (!resolvedRange.valid || !activeDataset) return false;
            const direct = activeDataset.byCid.get(cid);
            if (direct) return entryMatchesRange(direct, resolvedRange);
            const colonIdx = cid.indexOf(":");
            if (colonIdx >= 0) {
                const pathPart = cid.slice(colonIdx + 1);
                const byPath = activeDataset.byPath.get(pathPart);
                if (byPath) return entryMatchesRange(byPath, resolvedRange);
                const synthetic = matchesSyntheticSpecialistPath(pathPart, activeDataset, resolvedRange);
                if (synthetic !== null) return synthetic;
            }
            return false;
        },
        [activeDataset, releaseFilter.mode, resolvedRange],
    );

    const matchesPath = useCallback(
        (path: string): boolean => {
            if (releaseFilter.mode === "any") return true;
            if (!resolvedRange.valid || !activeDataset) return false;
            const byPath = activeDataset.byPath.get(path);
            if (byPath) return entryMatchesRange(byPath, resolvedRange);
            const byModCid = activeDataset.byCid.get(`mods:${path}`);
            if (byModCid) return entryMatchesRange(byModCid, resolvedRange);
            const byItemCid = activeDataset.byCid.get(`items:${path}`);
            if (byItemCid) return entryMatchesRange(byItemCid, resolvedRange);
            const synthetic = matchesSyntheticSpecialistPath(path, activeDataset, resolvedRange);
            if (synthetic !== null) return synthetic;
            return false;
        },
        [activeDataset, releaseFilter.mode, resolvedRange],
    );

    const navigateToCodexHash = useCallback(
        (codexHash: string) => {
            clearCodexReturnRestorePending();
            const parsedTarget = parseRouteHash(codexHash);
            const targetParams = new URLSearchParams(parsedTarget?.params ?? "");
            saveCodexHandoffContext({
                codexHash,
                summaryLabel: "Codex",
                query: targetParams.get("q") ?? "",
                releaseFilter: parseCodexReleaseFilterFromParams(targetParams),
            });
            if (typeof window !== "undefined") {
                const nextUrl = `${window.location.pathname}${window.location.search}${codexHash}`;
                window.history.pushState({ tennoHubRoute: "codex" }, "", nextUrl);
            }
            startTransition(() => {
                setActivePage("codex");
            });
        },
        [setActivePage],
    );

    const returnToCodex = useCallback(
        (currentQuery?: string) => {
            if (handoffContext?.codexHash) {
                const parsed = parseRouteHash(handoffContext.codexHash);
                const params = new URLSearchParams(parsed?.params ?? "");
                for (const key of ["update", "op", "patch", "from", "to"]) {
                    params.delete(key);
                }
                const serialized = serializeCodexReleaseFilterToParams(releaseFilter);
                for (const [key, val] of Object.entries(serialized)) {
                    if (val) params.set(key, val);
                }
                if (typeof currentQuery === "string" && currentQuery.trim() !== handoffContext.query.trim()) {
                    const trimmed = currentQuery.trim();
                    if (trimmed) params.set("q", trimmed);
                    else params.delete("q");
                }
                navigateToCodexHash(buildRouteHash("codex", params));
                return;
            }
            const params: Record<string, string | undefined> = {
                ...serializeCodexReleaseFilterToParams(releaseFilter),
                q: currentQuery?.trim() || undefined,
            };
            const cats = defaultCategoriesForSpecialist(pageKey);
            if (cats.length > 0) params.cat = cats.join(",");
            navigateToCodexHash(buildRouteHash("codex", params));
        },
        [handoffContext, navigateToCodexHash, pageKey, releaseFilter],
    );

    const browseInCodex = useCallback(
        (currentQuery?: string) => {
            const params: Record<string, string | undefined> = {
                ...serializeCodexReleaseFilterToParams(releaseFilter),
                q: currentQuery?.trim() || undefined,
            };
            const cats = defaultCategoriesForSpecialist(pageKey);
            if (cats.length > 0) params.cat = cats.join(",");
            navigateToCodexHash(buildRouteHash("codex", params));
        },
        [navigateToCodexHash, pageKey, releaseFilter],
    );

    return useMemo(
        () => ({
            releaseFilter,
            setReleaseFilter,
            resolvedRange,
            isLoadingDataset,
            datasetError: activeDatasetError,
            retryLoadDataset,
            matchesCid,
            matchesPath,
            handoffContext,
            returnToCodex,
            browseInCodex,
        }),
        [
            activeDatasetError,
            browseInCodex,
            handoffContext,
            isLoadingDataset,
            matchesCid,
            matchesPath,
            releaseFilter,
            resolvedRange,
            retryLoadDataset,
            returnToCodex,
            setReleaseFilter,
        ],
    );
}
