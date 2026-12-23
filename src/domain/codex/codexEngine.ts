import { matchesTriStateFilter } from "../filters/triStateFilter";
import {
    CODEX_AVAILABILITY_OPTIONS,
    CODEX_CATEGORIES,
    type CodexAvailabilityKey,
    type CodexCategoryKey,
    type CodexIndexEntry,
    type CodexMasteryFilter,
    type CodexOwnershipFilter,
    type CodexReleaseStatusFilter,
    type CodexSortKey,
} from "./codexTypes";
import {
    buildCodexReleaseRegistry,
    matchesResolvedReleaseRange,
    resolveCodexReleaseFilter,
    type CodexReleaseFilter,
    type CodexReleaseRecord,
    type CodexReleaseRegistry,
    type ResolvedReleaseRange,
} from "./releaseVersion";

export interface PreparedCodexEntry {
    index: number;
    entry: CodexIndexEntry;
    nameNorm: string;
    subNorm: string;
    kwNorm: string;
    nameTokens: string[];
    kwTokens: string[];
}

export interface PreparedCodexDataset {
    registry: CodexReleaseRegistry;
    entries: readonly CodexIndexEntry[];
    prepared: readonly PreparedCodexEntry[];
    byCid: ReadonlyMap<string, CodexIndexEntry>;
    byPath: ReadonlyMap<string, CodexIndexEntry>;
    byGroupKey: ReadonlyMap<string, readonly CodexIndexEntry[]>;
}

export interface CodexWorkerPlayerOverlay {
    hasEquipmentOrStockData: boolean;
    hasStockInventorySnapshot: boolean;
    hasModOrArcaneData: boolean;
    /** Sparse map of canonical/raw cid -> owned count (> 0). */
    ownedCounts: Record<string, number>;
    /** Canonical IDs explicitly recorded at 0 count (manual/profile zero). */
    recordedZeroCids?: string[];
    /** Paths of owned mods. */
    ownedModPaths: string[];
    /** Paths of owned arcanes. */
    ownedArcanePaths: string[];
    /** Sparse map of arcane path -> total owned copies across all ranks. */
    arcaneCopyCounts?: Record<string, number>;
    /** Canonical IDs of mastered equipment. */
    masteredCids: string[];
    /** Canonical IDs of active goals. */
    activeGoalCids: string[];
    /** Completed prerequisite IDs for spoiler protection. */
    completedPrereqIds: string[];
    spoilerProtection: boolean;
    /** Canonical IDs currently obtainable via active Varzia Prime Resurgence rotation. */
    resurgenceCids?: string[];
}

export interface CodexQueryRequestPayload {
    q: string;
    releaseFilter: CodexReleaseFilter;
    includeCategories: CodexCategoryKey[];
    excludeCategories: CodexCategoryKey[];
    includeAvailability: CodexAvailabilityKey[];
    excludeAvailability: CodexAvailabilityKey[];
    ownership: CodexOwnershipFilter;
    goalsOnly: boolean;
    mastery: CodexMasteryFilter;
    groupRelated: boolean;
    releaseStatus: CodexReleaseStatusFilter;
    sort: CodexSortKey;
    overlay: CodexWorkerPlayerOverlay;
}

export interface CodexGroupChildItem {
    entry: CodexIndexEntry;
    ownership: "owned" | "missing" | "unknown" | "untracked";
    quantity: number;
    isMastered: boolean;
    inGoals: boolean;
    isPrimeResurgence: boolean;
}

export interface CodexResultRow {
    entry: CodexIndexEntry;
    ownership: "owned" | "missing" | "unknown" | "untracked";
    quantity: number;
    isMastered: boolean;
    inGoals: boolean;
    isPrimeResurgence: boolean;
    /** True when placed in the trailing "Release date unverified / bounded" section of chronological sorts. */
    inUnverifiedChronologySection: boolean;
    /** Present in groupRelated mode when a parent header is shown for context only without matching the active filter itself. */
    isContextOnlyParent?: boolean;
    /** Matched children when groupRelated === true. */
    groupChildren?: CodexGroupChildItem[];
}

export interface CodexCategoryCountItem {
    category: CodexCategoryKey;
    /** Count of items matching all non-category filters (potential matches shown on category pills). */
    availableCount: number;
    /** Count after category include/exclude is also applied. */
    matchedCount: number;
    owned: number;
    missing: number;
    unknown: number;
    untracked: number;
}

export interface CodexAvailabilityCountItem {
    key: CodexAvailabilityKey;
    /** Count of items matching all non-availability filters (potential matches shown on Prime controls). */
    availableCount: number;
    /** Count after availability include/exclude is also applied. */
    matchedCount: number;
}

export interface CodexQueryResult {
    resolvedRange: ResolvedReleaseRange;
    effectiveSort: Exclude<CodexSortKey, "auto">;
    /** Total distinct matching canonical collectibles (never inflated by context-only group parents). */
    totalMatchingCount: number;
    verifiedChronologyCount: number;
    unverifiedChronologyCount: number;
    categoryCounts: Record<CodexCategoryKey, CodexCategoryCountItem>;
    availabilityCounts: Record<CodexAvailabilityKey, CodexAvailabilityCountItem> & {
        unresolvedAvailableCount: number;
        unresolvedMatchedCount: number;
    };
    ownershipCounts: {
        owned: number;
        missing: number;
        unknown: number;
        untracked: number;
        durableOwned: number;
        durableDenominator: number;
        durableCompletionPercent: number | null;
    };
    precisionCounts: {
        exact: number;
        family: number;
        interval: number;
        date_only: number;
        unverified: number;
    };
    /** Ordered display rows (flat items, or grouped items when groupRelated === true). */
    rows: CodexResultRow[];
    /** All matching goal-eligible canonical IDs that can be selected/added (excludes owned, untracked, and already in goals). */
    allMatchingGoalSelectableCids: string[];
    /** All matching goal-eligible confirmed-missing canonical IDs (for "Preview all matching missing" bulk goal action). */
    allMatchingMissingGoalEligibleCids: string[];
}

const DURABLE_CATS = new Set<CodexCategoryKey>([
    "warframes",
    "weapons",
    "companions",
    "vehicles",
    "mods",
    "arcanes",
]);

function normalizeSearchText(raw: string): string {
    return raw
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

export function prepareCodexDataset(
    timeline: readonly CodexReleaseRecord[],
    entries: readonly CodexIndexEntry[],
    familyOnlyCountsByMajor?: Readonly<Record<number, number>>,
): PreparedCodexDataset {
    const additionCounts: Record<string, number> = {};
    for (const e of entries) {
        if (e.prec === "exact" && e.relId) {
            additionCounts[e.relId] = (additionCounts[e.relId] ?? 0) + 1;
        }
    }
    const registry = buildCodexReleaseRegistry(timeline, additionCounts, familyOnlyCountsByMajor);
    const byCid = new Map<string, CodexIndexEntry>();
    const byPath = new Map<string, CodexIndexEntry>();
    const groupMap = new Map<string, CodexIndexEntry[]>();

    const prepared: PreparedCodexEntry[] = entries.map((entry, index) => {
        byCid.set(entry.cid, entry);
        byPath.set(entry.path, entry);
        const grp = groupMap.get(entry.groupKey);
        if (grp) grp.push(entry);
        else groupMap.set(entry.groupKey, [entry]);

        const nameNorm = normalizeSearchText(entry.name);
        const subNorm = normalizeSearchText(entry.subtitle);
        const kwNorm = normalizeSearchText(entry.kw.join(" "));
        return {
            index,
            entry,
            nameNorm,
            subNorm,
            kwNorm,
            nameTokens: nameNorm.split(" ").filter(Boolean),
            kwTokens: kwNorm.split(" ").filter(Boolean),
        };
    });

    return {
        registry,
        entries,
        prepared,
        byCid,
        byPath,
        byGroupKey: groupMap,
    };
}

function scorePreparedEntry(
    item: PreparedCodexEntry,
    queryNorm: string,
    queryTokens: readonly string[],
): number {
    if (!queryNorm) return 1;
    let score = 0;
    if (item.nameNorm === queryNorm) score += 500;
    else if (item.nameNorm.startsWith(queryNorm)) score += 260;
    else if (item.nameNorm.includes(queryNorm)) score += 150;

    if (item.subNorm === queryNorm) score += 90;
    else if (item.subNorm.startsWith(queryNorm)) score += 60;
    else if (item.subNorm.includes(queryNorm)) score += 30;

    if (item.kwNorm.includes(queryNorm)) score += 40;

    let matchedAllTokens = true;
    for (const tok of queryTokens) {
        const inName = item.nameTokens.some((t) => t.startsWith(tok)) || item.nameNorm.includes(tok);
        const inSubOrKw = item.kwTokens.some((t) => t.startsWith(tok)) || item.subNorm.includes(tok) || item.kwNorm.includes(tok);
        if (inName) score += 32;
        else if (inSubOrKw) score += 16;
        else {
            matchedAllTokens = false;
            break;
        }
    }
    if (!matchedAllTokens) return 0;
    if (score > 0 && item.entry.isGroupRoot) score += 4;
    return score;
}

function evalFastOverlayState(
    entry: CodexIndexEntry,
    ov: CodexWorkerPlayerOverlay,
    ownedModsSet: ReadonlySet<string>,
    ownedArcanesSet: ReadonlySet<string>,
    recordedZeroSet: ReadonlySet<string>,
    masteredSet: ReadonlySet<string>,
    goalsSet: ReadonlySet<string>,
): { ownership: "owned" | "missing" | "unknown" | "untracked"; quantity: number; isMastered: boolean; inGoals: boolean } {
    const rawQty = ov.ownedCounts[entry.cid] ?? 0;
    const isMastered = entry.ownMode === "equipment_mastery" && masteredSet.has(entry.cid);
    const inGoals = goalsSet.has(entry.cid);
    const isExplicitZero =
        recordedZeroSet.has(entry.cid) ||
        (entry.cat === "arcanes" && recordedZeroSet.has(`mods:${entry.path}`));

    if (entry.ownMode === "cosmetic_untracked") {
        return { ownership: rawQty > 0 ? "owned" : "untracked", quantity: rawQty, isMastered: false, inGoals };
    }
    if (entry.ownMode === "rank_collection") {
        const arcaneQty = entry.cat === "arcanes" ? (ov.arcaneCopyCounts?.[entry.path] ?? 0) : 0;
        const isOwned =
            entry.cat === "arcanes"
                ? rawQty > 0 || arcaneQty > 0 || ownedArcanesSet.has(entry.path)
                : rawQty > 0 || ownedModsSet.has(entry.path);
        if (isOwned) return { ownership: "owned", quantity: Math.max(1, rawQty, arcaneQty), isMastered: false, inGoals };
        return { ownership: ov.hasModOrArcaneData || isExplicitZero ? "missing" : "unknown", quantity: 0, isMastered: false, inGoals };
    }
    if (entry.ownMode === "equipment_mastery") {
        if (rawQty > 0) return { ownership: "owned", quantity: rawQty, isMastered, inGoals };
        if (ov.hasStockInventorySnapshot || isExplicitZero) return { ownership: "missing", quantity: 0, isMastered, inGoals };
        if (ov.hasEquipmentOrStockData && !isMastered) return { ownership: "missing", quantity: 0, isMastered: false, inGoals };
        return { ownership: "unknown", quantity: 0, isMastered, inGoals };
    }
    if (rawQty > 0) return { ownership: "owned", quantity: rawQty, isMastered: false, inGoals };
    return { ownership: ov.hasStockInventorySnapshot || isExplicitZero ? "missing" : "unknown", quantity: 0, isMastered: false, inGoals };
}

function resolveEffectiveAvailability(
    entry: CodexIndexEntry,
    resurgenceSet: ReadonlySet<string>,
): { availKey: CodexAvailabilityKey | null; isPrimeResurgence: boolean } {
    if (entry.primeState === 0) {
        return { availKey: "non_prime", isPrimeResurgence: false };
    }
    if (entry.primeState === 1) {
        return { availKey: "prime_available", isPrimeResurgence: resurgenceSet.has(entry.cid) };
    }
    if (entry.primeState === 2) {
        if (resurgenceSet.has(entry.cid)) {
            return { availKey: "prime_available", isPrimeResurgence: true };
        }
        return { availKey: "prime_vaulted", isPrimeResurgence: false };
    }
    // primeState === 3 (unresolved Prime classification)
    return { availKey: null, isPrimeResurgence: false };
}

export function executeCodexQuery(
    dataset: PreparedCodexDataset,
    req: CodexQueryRequestPayload,
): CodexQueryResult {
    const resolvedRange = resolveCodexReleaseFilter(dataset.registry, req.releaseFilter);
    const queryNorm = normalizeSearchText(req.q);
    const queryTokens = queryNorm ? queryNorm.split(" ").filter(Boolean) : [];
    const effectiveSort: Exclude<CodexSortKey, "auto"> =
        req.sort === "auto" ? (queryNorm ? "relevance" : "newest") : req.sort;

    const includeCatSet = new Set<CodexCategoryKey>(req.includeCategories);
    const excludeCatSet = new Set<CodexCategoryKey>(req.excludeCategories);
    const includeAvailSet = new Set<CodexAvailabilityKey>(req.includeAvailability ?? []);
    const excludeAvailSet = new Set<CodexAvailabilityKey>(req.excludeAvailability ?? []);

    const ownedModsSet = new Set(req.overlay.ownedModPaths);
    const ownedArcanesSet = new Set(req.overlay.ownedArcanePaths);
    const recordedZeroSet = new Set(req.overlay.recordedZeroCids ?? []);
    const masteredSet = new Set(req.overlay.masteredCids);
    const goalsSet = new Set(req.overlay.activeGoalCids);
    const completedPrereqSet = new Set(req.overlay.completedPrereqIds);
    const resurgenceSet = new Set(req.overlay.resurgenceCids ?? []);

    const categoryCounts = Object.fromEntries(
        CODEX_CATEGORIES.map((c) => [
            c.key,
            {
                category: c.key,
                availableCount: 0,
                matchedCount: 0,
                owned: 0,
                missing: 0,
                unknown: 0,
                untracked: 0,
            } satisfies CodexCategoryCountItem,
        ]),
    ) as Record<CodexCategoryKey, CodexCategoryCountItem>;

    const availabilityCounts = {
        ...(Object.fromEntries(
            CODEX_AVAILABILITY_OPTIONS.map((o) => [
                o.key,
                {
                    key: o.key,
                    availableCount: 0,
                    matchedCount: 0,
                } satisfies CodexAvailabilityCountItem,
            ]),
        ) as Record<CodexAvailabilityKey, CodexAvailabilityCountItem>),
        unresolvedAvailableCount: 0,
        unresolvedMatchedCount: 0,
    };

    const ownershipCounts = {
        owned: 0,
        missing: 0,
        unknown: 0,
        untracked: 0,
        durableOwned: 0,
        durableDenominator: 0,
        durableCompletionPercent: null as number | null,
    };
    const precisionCounts = {
        exact: 0,
        family: 0,
        interval: 0,
        date_only: 0,
        unverified: 0,
    };

    if (!resolvedRange.valid) {
        return {
            resolvedRange,
            effectiveSort,
            totalMatchingCount: 0,
            verifiedChronologyCount: 0,
            unverifiedChronologyCount: 0,
            categoryCounts,
            availabilityCounts,
            ownershipCounts,
            precisionCounts,
            rows: [],
            allMatchingGoalSelectableCids: [],
            allMatchingMissingGoalEligibleCids: [],
        };
    }

    type ScoredMatch = {
        entry: CodexIndexEntry;
        score: number;
        state: ReturnType<typeof evalFastOverlayState>;
        isPrimeResurgence: boolean;
        hasVerifiedChronology: boolean;
    };

    const matchedItems: ScoredMatch[] = [];
    const allMatchingGoalSelectableCids: string[] = [];
    const allMatchingMissingGoalEligibleCids: string[] = [];

    for (let i = 0; i < dataset.prepared.length; i += 1) {
        const prep = dataset.prepared[i]!;
        const e = prep.entry;

        // 1. Spoiler protection — never leak through counts, facets, or groups
        if (req.overlay.spoilerProtection && e.spoilerPrereq && !completedPrereqSet.has(e.spoilerPrereq)) {
            continue;
        }

        // 2. Release range filter
        if (
            !matchesResolvedReleaseRange(
                {
                    precision: e.prec,
                    releaseId: e.relId,
                    majorFamily: e.major,
                    minOrder: e.minOrd,
                    maxOrder: e.maxOrd,
                    releaseDate: e.relDate,
                },
                resolvedRange,
            )
        ) {
            continue;
        }

        // 3. Release verification status filter
        if (req.releaseStatus !== "all") {
            if (req.releaseStatus === "verified" && e.prec !== "exact" && e.prec !== "family" && e.prec !== "date_only") continue;
            if (req.releaseStatus === "interval" && e.prec !== "interval") continue;
            if (req.releaseStatus === "unverified" && e.prec !== "unverified") continue;
        }

        // 4. Text search
        const score = queryNorm ? scorePreparedEntry(prep, queryNorm, queryTokens) : 1;
        if (score <= 0) continue;

        // 5. Player state filters (goals & mastery)
        const st = evalFastOverlayState(e, req.overlay, ownedModsSet, ownedArcanesSet, recordedZeroSet, masteredSet, goalsSet);
        if (req.goalsOnly && !st.inGoals) continue;
        if (req.mastery !== "all") {
            if (req.mastery === "mastered") {
                if (e.ownMode !== "equipment_mastery" || !st.isMastered) continue;
            } else if (req.mastery === "hide_mastered") {
                if (e.ownMode === "equipment_mastery" && st.isMastered) continue;
            } else if (req.mastery === "unmastered") {
                if (e.ownMode !== "equipment_mastery" || st.isMastered) continue;
            }
        }

        const passesOwnershipFilter =
            req.ownership === "all" ||
            (req.ownership === "owned" && st.ownership === "owned") ||
            (req.ownership === "missing" && st.ownership === "missing") ||
            (req.ownership === "unknown" && st.ownership === "unknown");

        const effAvail = resolveEffectiveAvailability(e, resurgenceSet);
        const passesCategory = matchesTriStateFilter(e.cat, includeCatSet, excludeCatSet);
        const passesAvailability = matchesTriStateFilter(effAvail.availKey, includeAvailSet, excludeAvailSet);

        // Symmetric facet potential-match counts before each group's own selection
        if (passesAvailability && passesOwnershipFilter) {
            categoryCounts[e.cat].availableCount += 1;
        }
        if (passesCategory && passesOwnershipFilter) {
            if (effAvail.availKey) {
                availabilityCounts[effAvail.availKey].availableCount += 1;
            } else {
                availabilityCounts.unresolvedAvailableCount += 1;
            }
        }

        if (!passesCategory || !passesAvailability) continue;

        // Stable update/category ownership breakdown independent of Ownership=Missing toggle
        const catBucket = categoryCounts[e.cat];
        catBucket[st.ownership] += 1;
        ownershipCounts[st.ownership] += 1;
        if (DURABLE_CATS.has(e.cat) && (st.ownership === "owned" || st.ownership === "missing")) {
            ownershipCounts.durableDenominator += 1;
            if (st.ownership === "owned") ownershipCounts.durableOwned += 1;
        }

        if (!passesOwnershipFilter) continue;

        catBucket.matchedCount += 1;
        if (effAvail.availKey) {
            availabilityCounts[effAvail.availKey].matchedCount += 1;
        } else {
            availabilityCounts.unresolvedMatchedCount += 1;
        }
        precisionCounts[e.prec] += 1;

        if (e.goalEligible && e.ownMode !== "cosmetic_untracked" && !st.inGoals && st.ownership !== "owned" && st.ownership !== "untracked") {
            allMatchingGoalSelectableCids.push(e.cid);
            if (st.ownership === "missing") {
                allMatchingMissingGoalEligibleCids.push(e.cid);
            }
        }

        const hasVerifiedChronology = e.prec === "exact" || e.prec === "family" || e.prec === "date_only";
        matchedItems.push({
            entry: e,
            score,
            state: st,
            isPrimeResurgence: effAvail.isPrimeResurgence,
            hasVerifiedChronology,
        });
    }

    if (ownershipCounts.durableDenominator > 0) {
        ownershipCounts.durableCompletionPercent = Math.round(
            (ownershipCounts.durableOwned / ownershipCounts.durableDenominator) * 1000,
        ) / 10;
    }

    const compareMatches = (a: ScoredMatch, b: ScoredMatch): number => {
        if (effectiveSort === "relevance" && queryNorm) {
            if (b.score !== a.score) return b.score - a.score;
            if (a.hasVerifiedChronology !== b.hasVerifiedChronology) return a.hasVerifiedChronology ? -1 : 1;
            if ((b.entry.maxOrd ?? -1) !== (a.entry.maxOrd ?? -1)) return (b.entry.maxOrd ?? -1) - (a.entry.maxOrd ?? -1);
            return a.entry.name.localeCompare(b.entry.name) || a.entry.cid.localeCompare(b.entry.cid);
        }
        if (effectiveSort === "az") {
            return a.entry.name.localeCompare(b.entry.name) || a.entry.cid.localeCompare(b.entry.cid);
        }
        if (effectiveSort === "za") {
            return b.entry.name.localeCompare(a.entry.name) || a.entry.cid.localeCompare(b.entry.cid);
        }
        if (a.hasVerifiedChronology !== b.hasVerifiedChronology) {
            return a.hasVerifiedChronology ? -1 : 1;
        }
        if (a.hasVerifiedChronology && b.hasVerifiedChronology) {
            if (effectiveSort === "newest") {
                const ordDiff = (b.entry.maxOrd ?? 0) - (a.entry.maxOrd ?? 0);
                if (ordDiff !== 0) return ordDiff;
            } else {
                const ordDiff = (a.entry.minOrd ?? 0) - (b.entry.minOrd ?? 0);
                if (ordDiff !== 0) return ordDiff;
            }
        } else {
            const aUnv = a.entry.prec === "unverified" ? 1 : 0;
            const bUnv = b.entry.prec === "unverified" ? 1 : 0;
            if (aUnv !== bUnv) return aUnv - bUnv;
        }
        return a.entry.name.localeCompare(b.entry.name) || a.entry.cid.localeCompare(b.entry.cid);
    };

    matchedItems.sort(compareMatches);

    let verifiedChronologyCount = 0;
    let unverifiedChronologyCount = 0;
    for (const m of matchedItems) {
        if (m.hasVerifiedChronology) verifiedChronologyCount += 1;
        else unverifiedChronologyCount += 1;
    }

    const isChronologicalSort = effectiveSort === "newest" || effectiveSort === "oldest";

    if (!req.groupRelated) {
        const rows: CodexResultRow[] = matchedItems.map((m) => ({
            entry: m.entry,
            ownership: m.state.ownership,
            quantity: m.state.quantity,
            isMastered: m.state.isMastered,
            inGoals: m.state.inGoals,
            isPrimeResurgence: m.isPrimeResurgence,
            inUnverifiedChronologySection: isChronologicalSort && !m.hasVerifiedChronology,
        }));
        return {
            resolvedRange,
            effectiveSort,
            totalMatchingCount: matchedItems.length,
            verifiedChronologyCount,
            unverifiedChronologyCount,
            categoryCounts,
            availabilityCounts,
            ownershipCounts,
            precisionCounts,
            rows,
            allMatchingGoalSelectableCids,
            allMatchingMissingGoalEligibleCids,
        };
    }

    const groupedOrder: string[] = [];
    const matchedByGroup = new Map<string, ScoredMatch[]>();
    for (const m of matchedItems) {
        const gk = m.entry.groupKey;
        const bucket = matchedByGroup.get(gk);
        if (bucket) {
            bucket.push(m);
        } else {
            groupedOrder.push(gk);
            matchedByGroup.set(gk, [m]);
        }
    }

    const groupedRows: CodexResultRow[] = [];
    for (const gk of groupedOrder) {
        const members = matchedByGroup.get(gk)!;
        if (members.length === 1 && members[0]!.entry.isGroupRoot) {
            const single = members[0]!;
            groupedRows.push({
                entry: single.entry,
                ownership: single.state.ownership,
                quantity: single.state.quantity,
                isMastered: single.state.isMastered,
                inGoals: single.state.inGoals,
                isPrimeResurgence: single.isPrimeResurgence,
                inUnverifiedChronologySection: isChronologicalSort && !single.hasVerifiedChronology,
            });
            continue;
        }

        const matchedRootIdx = members.findIndex((m) => m.entry.isGroupRoot);
        if (matchedRootIdx >= 0) {
            const rootMatch = members[matchedRootIdx]!;
            const children = members
                .filter((_, idx) => idx !== matchedRootIdx)
                .map((c) => ({
                    entry: c.entry,
                    ownership: c.state.ownership,
                    quantity: c.state.quantity,
                    isMastered: c.state.isMastered,
                    inGoals: c.state.inGoals,
                    isPrimeResurgence: c.isPrimeResurgence,
                }));
            groupedRows.push({
                entry: rootMatch.entry,
                ownership: rootMatch.state.ownership,
                quantity: rootMatch.state.quantity,
                isMastered: rootMatch.state.isMastered,
                inGoals: rootMatch.state.inGoals,
                isPrimeResurgence: rootMatch.isPrimeResurgence,
                inUnverifiedChronologySection: isChronologicalSort && !rootMatch.hasVerifiedChronology,
                groupChildren: children.length > 0 ? children : undefined,
            });
        } else {
            const allGroupMembers = dataset.byGroupKey.get(gk) ?? [];
            const contextRoot = allGroupMembers.find(
                (cand) =>
                    cand.isGroupRoot &&
                    !(req.overlay.spoilerProtection && cand.spoilerPrereq && !completedPrereqSet.has(cand.spoilerPrereq)),
            );
            if (contextRoot) {
                groupedRows.push({
                    entry: contextRoot,
                    ownership: "unknown",
                    quantity: 0,
                    isMastered: false,
                    inGoals: false,
                    isPrimeResurgence: false,
                    inUnverifiedChronologySection: isChronologicalSort && members.every((m) => !m.hasVerifiedChronology),
                    isContextOnlyParent: true,
                    groupChildren: members.map((c) => ({
                        entry: c.entry,
                        ownership: c.state.ownership,
                        quantity: c.state.quantity,
                        isMastered: c.state.isMastered,
                        inGoals: c.state.inGoals,
                        isPrimeResurgence: c.isPrimeResurgence,
                    })),
                });
            } else {
                const primary = members[0]!;
                groupedRows.push({
                    entry: primary.entry,
                    ownership: primary.state.ownership,
                    quantity: primary.state.quantity,
                    isMastered: primary.state.isMastered,
                    inGoals: primary.state.inGoals,
                    isPrimeResurgence: primary.isPrimeResurgence,
                    inUnverifiedChronologySection: isChronologicalSort && !primary.hasVerifiedChronology,
                    groupChildren:
                        members.length > 1
                            ? members.slice(1).map((c) => ({
                                  entry: c.entry,
                                  ownership: c.state.ownership,
                                  quantity: c.state.quantity,
                                  isMastered: c.state.isMastered,
                                  inGoals: c.state.inGoals,
                                  isPrimeResurgence: c.isPrimeResurgence,
                              }))
                            : undefined,
                });
            }
        }
    }

    return {
        resolvedRange,
        effectiveSort,
        totalMatchingCount: matchedItems.length,
        verifiedChronologyCount,
        unverifiedChronologyCount,
        categoryCounts,
        availabilityCounts,
        ownershipCounts,
        precisionCounts,
        rows: groupedRows,
        allMatchingGoalSelectableCids,
        allMatchingMissingGoalEligibleCids,
    };
}
