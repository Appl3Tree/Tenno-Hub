import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildRouteHash, parseRouteHash } from "../../app/routeHash";
import { useTrackerStore } from "../../store/store";
import { parseTriStateParam } from "../filters/triStateFilter";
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

const ANY_RELEASE: CodexReleaseFilter = { mode: "any" };
const HANDOFF_STATE_KEY = "tennoHubSpecialistHandoff";
const RELEASE_KEYS = ["update", "op", "patch", "from", "to"];
export const SPECIALIST_QUERY_LIMIT = 160;

type TagFilters<Key extends string> = Partial<Record<Key, "include" | "exclude">>;
type BrowseField<T> = {
    read: (params: URLSearchParams) => T;
    write: (params: URLSearchParams, value: T) => void;
};
type BrowseSchema<T> = { [K in keyof T]: BrowseField<T[K]> };

function choice<const Value extends string>(key: string, fallback: Value, ...values: Value[]): BrowseField<Value> {
    const allowed = new Set([fallback, ...values]);
    return {
        read: (params) => {
            const value = params.get(key)?.trim() as Value | undefined;
            return value !== undefined && allowed.has(value) ? value : fallback;
        },
        write: (params, value) => {
            if (value !== fallback && allowed.has(value)) params.set(key, value);
        },
    };
}

function tags<const Key extends string>(key: string, ...values: Key[]): BrowseField<TagFilters<Key>> {
    const allowed = new Set(values);
    const excludeKey = `x${key}`;
    return {
        read: (params) => {
            const result: TagFilters<Key> = {};
            for (const value of parseTriStateParam(params, excludeKey, allowed)) result[value] = "exclude";
            for (const value of parseTriStateParam(params, key, allowed)) result[value] = "include";
            return result;
        },
        write: (params, filters) => {
            const include: Key[] = [];
            const exclude: Key[] = [];
            for (const value of values) {
                if (filters[value] === "include") include.push(value);
                else if (filters[value] === "exclude") exclude.push(value);
            }
            if (include.length) params.set(key, include.join(","));
            if (exclude.length) params.set(excludeKey, exclude.join(","));
        },
    };
}

function publicSearchQuery(value: string) {
    return value.replace(/[\n\r\t]/g, " ").slice(0, SPECIALIST_QUERY_LIMIT);
}

const query: BrowseField<string> = {
    read: (params) => publicSearchQuery(params.get("q") ?? ""),
    write: (params, value) => { if (value.trim()) params.set("q", publicSearchQuery(value)); },
};

function writeReleaseParams(params: URLSearchParams, filter: CodexReleaseFilter) {
    for (const key of RELEASE_KEYS) params.delete(key);
    for (const [key, value] of Object.entries(serializeCodexReleaseFilterToParams(filter))) {
        if (value) params.set(key, value);
    }
}

const releaseFilter: BrowseField<CodexReleaseFilter> = {
    read: (params) => {
        const filter = parseCodexReleaseFilterFromParams(params);
        return filter.mode === "any" || resolveCodexReleaseFilter(getCodexReleaseRegistry(), filter).valid ? filter : ANY_RELEASE;
    },
    write: (params, filter) => {
        if (filter.mode !== "any" && resolveCodexReleaseFilter(getCodexReleaseRegistry(), filter).valid) {
            writeReleaseParams(params, filter);
        }
    },
};

const INVENTORY_SUBTABS = {
    warframesVehicles: ["warframes", "archwings", "necramechs"],
    weapons: ["primary", "secondary", "melee", "companion"],
    companions: ["hound", "kavat", "kubrow", "moa", "sentinel", "predasite", "vulpaphyla"],
    special: ["kdrives", "archonShards", "amps", "companionClaws", "forma"],
} as const;
export const SPECIALIST_MOD_SUBTYPES = {
    weapons: ["primary", "rifle", "assault-rifle", "shotgun", "sniper", "bow", "pistol", "tome", "melee"],
    companions: ["companion", "robotic", "sentinel", "moa", "hound", "beast", "beast-claws", "kubrow", "kavat", "predasite", "vulpaphyla"],
    archwing: ["archwing", "archgun", "archmelee"],
    augments: ["warframe-augment", "weapon-augment"],
} as const;

const standardOwnership = choice("own", "all", "owned", "unowned");
const sharedSorts = ["za", "release-newest", "release-oldest"] as const;
const rankSorts = ["rarity-asc", "rarity-desc", "rank-asc", "rank-desc", "owned-rank-asc", "owned-rank-desc"] as const;
const INVENTORY_DUCAT_SORTS: ReadonlySet<string> = new Set([
    "az",
    "za",
    "count-asc",
    "count-desc",
    "ducats-desc",
    "ducats-asc",
]);
const specialistSchemas = {
    inventory: {
        query,
        primaryTab: choice("tab", "all", "warframesVehicles", "weapons", "companions", "safeToSell", "ducats", "components", "resources", "railjack", "special"),
        inventorySubtab: choice("sub", "all", ...Object.values(INVENTORY_SUBTABS).flat()),
        ownershipFilter: choice("own", "all", "owned", "unowned", "mastered", "foundry"),
        sortKey: choice("sort", "az", ...sharedSorts, "type-asc", "type-desc", "mr-asc", "mr-desc", "count-asc", "count-desc", "owned-first", "unowned-first", "mastered-last", "ducats-desc", "ducats-asc"),
        variantFilters: tags("variant", "prime", "vaulted"),
        tableMasteredFilter: choice("mastery", "all", "mastered", "unmastered", "na"),
        tableAccessFilter: choice("access", "all", "available", "partial", "blocked", "vaulted", "limited", "market", "retired", "unknown"),
        safeToSellViewMode: choice("sell", "all", "safe", "protected"),
        ducatViewMode: choice("ducatView", "all", "ducats", "sell", "keep", "review"),
        releaseFilter,
    },
    mods: {
        query,
        modGroup: choice("tab", "all", "warframes", "weapons", "companions", "archwing", "necramechs", "kdrives", "augments", "conclave", "railjack", "parazon", "antique", "rivens"),
        ownershipFilter: standardOwnership,
        sortKey: choice("sort", "az", ...sharedSorts, ...rankSorts, "polarity-asc", "polarity-desc", "count-asc", "count-desc"),
        modSubtypeFilters: tags("sub", ...Object.values(SPECIALIST_MOD_SUBTYPES).flat()),
        modSpecialFlagFilters: tags("flag", "aura", "stance", "exilus"),
        modPolarityFilters: tags("pol", "madurai", "vazarin", "naramon", "zenurik", "umbra", "penjaga", "any"),
        parazonFilters: tags("parazon", "requiem", "antivirus"),
        releaseFilter,
    },
    arcanes: {
        query,
        ownershipFilter: standardOwnership,
        sortKey: choice("sort", "az", ...sharedSorts, ...rankSorts),
        categoryFilters: tags("cat", "warframe", "operator", "amps", "tektolyst", "primary", "secondary", "melee", "kitguns", "zaws"),
        releaseFilter,
    },
};

type SchemaFor<Page extends SpecialistCatalogPageKey> = (typeof specialistSchemas)[Page];
export type SpecialistBrowseState<Page extends SpecialistCatalogPageKey> = {
    [Key in keyof SchemaFor<Page>]: SchemaFor<Page>[Key] extends BrowseField<infer Value> ? Value : never;
};

export type InventoryWeaponTypeFilterScope = {
    weaponClass: "all" | (typeof INVENTORY_SUBTABS.weapons)[number];
    filters: TagFilters<string>;
};

const EMPTY_WEAPON_TYPE_FILTERS: Readonly<TagFilters<string>> = {};

/** Local weapon type chips apply only to the class in which they were selected. */
export function inventoryWeaponTypeFiltersForBrowse(
    browse: Pick<SpecialistBrowseState<"inventory">, "primaryTab" | "inventorySubtab">,
    scope: InventoryWeaponTypeFilterScope | null,
): Readonly<TagFilters<string>> {
    return browse.primaryTab === "weapons" && scope?.weaponClass === browse.inventorySubtab
        ? scope.filters
        : EMPTY_WEAPON_TYPE_FILTERS;
}

export function parseSpecialistBrowseParams<Page extends SpecialistCatalogPageKey>(page: Page, params: URLSearchParams): SpecialistBrowseState<Page> {
    const schema = specialistSchemas[page] as unknown as BrowseSchema<SpecialistBrowseState<Page>>;
    const result = {} as SpecialistBrowseState<Page>;
    for (const key in schema) result[key] = schema[key].read(params);

    if (page === "inventory") {
        const inventory = result as SpecialistBrowseState<"inventory">;
        const tabs: Readonly<Partial<Record<typeof inventory.primaryTab, readonly string[]>>> = INVENTORY_SUBTABS;
        if (!tabs[inventory.primaryTab]?.includes(inventory.inventorySubtab)) inventory.inventorySubtab = "all";
        if (inventory.primaryTab !== "safeToSell") inventory.safeToSellViewMode = "all";
        else if (inventory.ownershipFilter !== "owned") inventory.ownershipFilter = "all";
        if (inventory.primaryTab === "ducats") {
            inventory.ownershipFilter = "all";
            const rawSort = params.get("sort");
            if (!rawSort || !INVENTORY_DUCAT_SORTS.has(rawSort)) {
                inventory.sortKey = "ducats-desc";
            }
        } else {
            inventory.ducatViewMode = "all";
            if (inventory.sortKey === "ducats-desc" || inventory.sortKey === "ducats-asc") {
                inventory.sortKey = "az";
            }
        }
    } else if (page === "mods") {
        const mods = result as SpecialistBrowseState<"mods">;
        if (mods.modGroup === "rivens") mods.query = "";
        if (mods.modGroup !== "parazon") mods.parazonFilters = {};
        if (mods.modGroup === "all" || mods.modGroup === "antique" || mods.modGroup === "parazon") mods.modPolarityFilters = {};
        if (mods.modGroup === "rivens" || mods.modGroup === "parazon") mods.modSpecialFlagFilters = {};
        const types: readonly string[] | undefined = SPECIALIST_MOD_SUBTYPES[mods.modGroup as keyof typeof SPECIALIST_MOD_SUBTYPES];
        for (const tag of Object.keys(mods.modSubtypeFilters) as Array<keyof typeof mods.modSubtypeFilters>) {
            if (!types?.includes(tag)) delete mods.modSubtypeFilters[tag];
        }
    }
    return result;
}

export function serializeSpecialistBrowseParams<Page extends SpecialistCatalogPageKey>(page: Page, state: SpecialistBrowseState<Page>): URLSearchParams {
    const schema = specialistSchemas[page] as unknown as BrowseSchema<SpecialistBrowseState<Page>>;
    const params = new URLSearchParams();
    for (const key in schema) schema[key].write(params, state[key]);
    if (page === "inventory") {
        const inventory = state as SpecialistBrowseState<"inventory">;
        const tabs: Readonly<Partial<Record<typeof inventory.primaryTab, readonly string[]>>> = INVENTORY_SUBTABS;
        if (!tabs[inventory.primaryTab]?.includes(inventory.inventorySubtab)) params.delete("sub");
        if (inventory.primaryTab !== "safeToSell") params.delete("sell");
        else if (inventory.ownershipFilter !== "owned") params.delete("own");
        if (inventory.primaryTab === "ducats") {
            params.delete("own");
            if (!INVENTORY_DUCAT_SORTS.has(inventory.sortKey) || inventory.sortKey === "ducats-desc") {
                params.delete("sort");
            } else if (inventory.sortKey === "az") {
                params.set("sort", "az");
            }
        } else {
            params.delete("ducatView");
            if (inventory.sortKey === "ducats-desc" || inventory.sortKey === "ducats-asc") params.delete("sort");
        }
    } else if (page === "mods") {
        const mods = state as SpecialistBrowseState<"mods">;
        if (mods.modGroup === "rivens") params.delete("q");
        if (mods.modGroup !== "parazon") {
            params.delete("parazon");
            params.delete("xparazon");
        }
        if (mods.modGroup === "all" || mods.modGroup === "antique" || mods.modGroup === "parazon") {
            params.delete("pol");
            params.delete("xpol");
        }
        if (mods.modGroup === "rivens" || mods.modGroup === "parazon") {
            params.delete("flag");
            params.delete("xflag");
        }
        const types: readonly string[] | undefined = SPECIALIST_MOD_SUBTYPES[mods.modGroup as keyof typeof SPECIALIST_MOD_SUBTYPES];
        for (const key of ["sub", "xsub"]) {
            const values = params.get(key);
            if (!values) continue;
            const scoped = types ? values.split(",").filter((value) => types.includes(value)) : [];
            if (scoped.length) params.set(key, scoped.join(","));
            else params.delete(key);
        }
    }
    return params;
}

type BrowseUpdate<Page extends SpecialistCatalogPageKey> =
    | Partial<SpecialistBrowseState<Page>>
    | ((current: SpecialistBrowseState<Page>) => Partial<SpecialistBrowseState<Page>>);

export interface SpecialistCodexReleaseSyncResult<Page extends SpecialistCatalogPageKey> {
    browse: SpecialistBrowseState<Page>;
    updateBrowse: (update: BrowseUpdate<Page>, historyMode?: "push" | "replace") => void;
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

interface SpecialistLocation<Page extends SpecialistCatalogPageKey> {
    hash: string;
    browse: SpecialistBrowseState<Page>;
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

function readSpecialistLocation<Page extends SpecialistCatalogPageKey>(page: Page): SpecialistLocation<Page> {
    const hash = typeof window === "undefined" ? "" : window.location.hash;
    const parsed = parseRouteHash(hash);
    const params = parsed?.page === page ? parsed.params : new URLSearchParams();
    const fromCodex = typeof window !== "undefined" && parsed?.page === page && (
        params.get("from") === "codex" || window.history.state?.[HANDOFF_STATE_KEY] === page
    );
    return {
        hash,
        browse: parseSpecialistBrowseParams(page, params),
        handoff: fromCodex ? readCodexHandoffContext() : null,
    };
}

function writeSpecialistHistory(page: SpecialistCatalogPageKey, hash: string, handoff: CodexHandoffContext | null, mode: "push" | "replace") {
    const state = { ...window.history.state, tennoHubRoute: page, [HANDOFF_STATE_KEY]: handoff ? page : null };
    const url = `${window.location.pathname}${window.location.search}${hash}`;
    if (mode === "replace") window.history.replaceState(state, "", url);
    else window.history.pushState(state, "", url);
}

export function useSpecialistCodexReleaseFilter<Page extends SpecialistCatalogPageKey>(
    pageKey: Page,
): SpecialistCodexReleaseSyncResult<Page> {
    const setActivePage = useTrackerStore((s) => s.setActivePage);
    const [location, setLocation] = useState(() => readSpecialistLocation(pageKey));
    const locationRef = useRef(location);
    const { browse, handoff: handoffContext } = location;
    const releaseFilter = browse.releaseFilter as CodexReleaseFilter;
    const [dataset, setDataset] = useState<PreparedCodexDataset | null>(() => getLoadedCodexDataset());
    const [datasetError, setDatasetError] = useState<string | null>(null);
    const [retryTick, setRetryTick] = useState(0);

    useEffect(() => {
        if (typeof window === "undefined") return;
        function restoreLocation() {
            const hash = window.location.hash;
            if (parseRouteHash(hash)?.page !== pageKey) return;
            const current = locationRef.current;
            const next = hash === current.hash ? current : readSpecialistLocation(pageKey);
            const canonicalHash = buildRouteHash(pageKey, serializeSpecialistBrowseParams(pageKey, next.browse));
            if (canonicalHash !== hash) writeSpecialistHistory(pageKey, canonicalHash, next.handoff, "replace");
            if (next !== current || canonicalHash !== current.hash) {
                locationRef.current = { ...next, hash: canonicalHash };
                setLocation(locationRef.current);
                setDatasetError(null);
            }
        }
        restoreLocation();
        window.addEventListener("hashchange", restoreLocation);
        window.addEventListener("popstate", restoreLocation);
        return () => {
            window.removeEventListener("hashchange", restoreLocation);
            window.removeEventListener("popstate", restoreLocation);
        };
    }, [pageKey]);

    const updateBrowse = useCallback((update: BrowseUpdate<Page>, mode: "push" | "replace" = "push") => {
        const current = locationRef.current;
        const patch = typeof update === "function" ? update(current.browse) : update;
        if ((Object.keys(patch) as Array<keyof SpecialistBrowseState<Page>>).every((key) => patch[key] === current.browse[key])) return;
        const nextBrowse = { ...current.browse, ...patch };
        const hash = buildRouteHash(pageKey, serializeSpecialistBrowseParams(pageKey, nextBrowse));
        if (typeof window !== "undefined" && parseRouteHash(window.location.hash)?.page === pageKey && hash !== window.location.hash) {
            writeSpecialistHistory(pageKey, hash, current.handoff, mode);
        }
        const next = { ...current, hash, browse: nextBrowse };
        locationRef.current = next;
        setLocation(next);
        if (nextBrowse.releaseFilter !== current.browse.releaseFilter && (nextBrowse.releaseFilter as CodexReleaseFilter).mode === "any") {
            setDatasetError(null);
        }
    }, [pageKey]);

    const setReleaseFilter = useCallback((next: CodexReleaseFilter) => {
        updateBrowse({ releaseFilter: next } as Partial<SpecialistBrowseState<Page>>);
    }, [updateBrowse]);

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
                writeReleaseParams(params, releaseFilter);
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
            browse,
            updateBrowse,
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
            browse,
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
            updateBrowse,
        ],
    );
}
