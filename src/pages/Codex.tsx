import {
    startTransition,
    useCallback,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
} from "react";
import { buildRouteHash, parseRouteHash } from "../app/routeHash";
import { CodexBulkGoalsModal } from "../components/codex/CodexBulkGoalsModal";
import {
    CodexExplicitTriStateRow,
    CodexSearchBox,
    CodexSummaryAndCueStrip,
    CodexTriStateBubble,
    type ActiveFilterChip,
    type CodexSearchBoxHandle,
} from "../components/codex/CodexFilterControls";
import { CodexReleasePicker } from "../components/codex/CodexReleasePicker";
import { CodexResultViews, type CodexResultViewsHandle } from "../components/codex/CodexResultViews";
import { COLLECTION_LEDGER_SHELL_CLASS } from "../components/collection/CollectionLedgerShell";
import {
    WorkspaceCommandBar,
    WorkspaceSegmented,
    WorkspaceSegmentedButton,
} from "../components/workspace/WorkspaceChrome";
import {
    getCachedCodexQueryResult,
    getSharedCodexQueryClient,
    setCachedCodexQueryResult,
} from "../domain/codex/codexClient";
import {
    getCodexReleaseRegistry,
    getLoadedCodexDataset,
    loadCodexDataset,
} from "../domain/codex/codexDataLoader";
import type {
    CodexQueryRequestPayload,
    CodexQueryResult,
    CodexWorkerPlayerOverlay,
} from "../domain/codex/codexEngine";
import {
    buildBulkMissingGoalPreview,
    buildCodexPlayerSignals,
    computeRangeToggledSelection,
    isCodexEntryGoalSelectable,
    isDurableCollectionCategory,
    loadBulkGoalRecipes,
    pruneValidSelectedCids,
    type BulkGoalPreviewItem,
    type BulkGoalPreviewSummary,
    type CodexRecipeTreeMap,
} from "../domain/codex/codexOwnership";
import { computeCodexPrimeResurgenceCidsFromWorldState } from "../domain/codex/codexPrimeResurgence";
import {
    clearCodexReturnRestorePending,
    CODEX_AVAILABILITY_OPTIONS,
    CODEX_AVAILABILITY_ORDER,
    CODEX_CATEGORIES,
    CODEX_CATEGORY_ORDER,
    codexQueryStatesEqual,
    createDefaultCodexQueryState,
    isCodexReturnRestorePending,
    loadPreferredCodexView,
    markCodexReturnRestorePending,
    parseCodexUrlParams,
    readCodexHandoffContext,
    saveCodexHandoffContext,
    savePreferredCodexView,
    serializeCodexUrlParams,
    type CodexAvailabilityKey,
    type CodexCategoryKey,
    type CodexIndexEntry,
    type CodexOwnershipFilter,
    type CodexQueryState,
    type CodexReleaseStatusFilter,
    type CodexSortKey,
    type CodexViewMode,
} from "../domain/codex/codexTypes";
import { resolveCodexReleaseFilter, type CodexReleaseRegistry } from "../domain/codex/releaseVersion";
import {
    cycleTriStateFilterMode,
    getTriStateValueMode,
    setTriStateValueMode,
    toggleDirectExcludeMode,
    toggleExplicitTriStateMode,
    type TriStateFilterMode,
} from "../domain/filters/triStateFilter";
import { deriveCompletedMap } from "../domain/logic/syndicatePrereqs";
import type { PageKey, UserGoalV1 } from "../domain/models/userState";
import { buildSearchDetailHash, parseSearchDetailHash } from "../domain/search/searchDetailHash";
import { useFarmingPlannerPreferences } from "../lib/farmingPlannerPreferences";
import { useWorldStateData } from "../lib/useWorldStateData";
import { useTrackerStore } from "../store/store";
import { hasOpenAccessibleDialogs } from "../ui/hooks/useAccessibleDialog";

const CODEX_SCROLL_FOCUS_STORAGE_KEY = "tnh.codex.scrollFocusState";

function computeOverlayFingerprint(overlay: CodexWorkerPlayerOverlay): string {
    let h = 0x811c9dc5;
    const feed = (str: string) => {
        for (let i = 0; i < str.length; i += 1) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 0x01000193);
        }
        h ^= 0x7c;
        h = Math.imul(h, 0x01000193);
    };
    feed(overlay.spoilerProtection ? "sp1" : "sp0");
    feed(overlay.hasEquipmentOrStockData ? "eq1" : "eq0");
    feed(overlay.hasStockInventorySnapshot ? "st1" : "st0");
    feed(overlay.hasModOrArcaneData ? "ma1" : "ma0");
    for (const k of Object.keys(overlay.ownedCounts).sort()) {
        feed(`${k}=${overlay.ownedCounts[k]}`);
    }
    for (const k of [...(overlay.recordedZeroCids ?? [])].sort()) feed(`z:${k}`);
    for (const k of [...overlay.ownedModPaths].sort()) feed(`m:${k}`);
    for (const k of [...overlay.ownedArcanePaths].sort()) {
        feed(`a:${k}=${overlay.arcaneCopyCounts?.[k] ?? 1}`);
    }
    for (const k of [...overlay.masteredCids].sort()) feed(`mr:${k}`);
    for (const k of [...overlay.activeGoalCids].sort()) feed(`g:${k}`);
    for (const k of [...overlay.completedPrereqIds].sort()) feed(`pr:${k}`);
    for (const k of [...(overlay.resurgenceCids ?? [])].sort()) feed(`rs:${k}`);
    return (h >>> 0).toString(16);
}

interface SavedCodexScrollFocusState {
    hash: string;
    scrollTop: number;
    focusedCid: string | null;
}

function readSavedScrollFocusState(): SavedCodexScrollFocusState | null {
    if (typeof window === "undefined") return null;
    try {
        const raw = window.sessionStorage.getItem(CODEX_SCROLL_FOCUS_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<SavedCodexScrollFocusState>;
        if (typeof parsed.hash !== "string" || !parsed.hash.startsWith("#/codex")) return null;
        return {
            hash: parsed.hash,
            scrollTop: typeof parsed.scrollTop === "number" && Number.isFinite(parsed.scrollTop) ? Math.max(0, parsed.scrollTop) : 0,
            focusedCid: typeof parsed.focusedCid === "string" && parsed.focusedCid.length > 0 ? parsed.focusedCid : null,
        };
    } catch {
        return null;
    }
}

function writeSavedScrollFocusState(state: SavedCodexScrollFocusState): void {
    if (typeof window === "undefined") return;
    try {
        window.sessionStorage.setItem(CODEX_SCROLL_FOCUS_STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
        void err;
    }
}

function getFocusedCodexCidFromDocument(): string | null {
    if (typeof document === "undefined") return null;
    const active = document.activeElement;
    if (active instanceof HTMLElement) {
        const direct = active.getAttribute("data-codex-cid");
        if (direct) return direct;
    }
    return null;
}

function readInitialCodexQueryState(): CodexQueryState {
    if (typeof window === "undefined") return createDefaultCodexQueryState();
    const currentHash = window.location.hash;
    const parsed = parseRouteHash(currentHash);
    const hasPendingReturn = isCodexReturnRestorePending();
    if (parsed && parsed.page === "codex" && (!hasPendingReturn || currentHash.includes("?"))) {
        clearCodexReturnRestorePending();
        return parseCodexUrlParams(parsed.params, loadPreferredCodexView());
    }
    if (parseSearchDetailHash(currentHash) || hasPendingReturn) {
        const savedHandoff = readCodexHandoffContext();
        if (savedHandoff?.codexHash) {
            const parsedSaved = parseRouteHash(savedHandoff.codexHash);
            if (parsedSaved && parsedSaved.page === "codex") {
                return parseCodexUrlParams(parsedSaved.params, loadPreferredCodexView());
            }
        }
    }
    return createDefaultCodexQueryState();
}

function buildHandoffSummaryLabel(state: CodexQueryState, registry: CodexReleaseRegistry): string {
    const parts: string[] = ["Codex"];
    if (state.releaseFilter.mode !== "any") {
        const resolved = resolveCodexReleaseFilter(registry, state.releaseFilter);
        if (resolved.valid) parts.push(resolved.chipLabel);
    }
    const trimmedQ = state.q.trim();
    if (trimmedQ) parts.push(`“${trimmedQ}”`);
    if (state.includeCategories.length === 1) {
        const cat = CODEX_CATEGORIES.find((c) => c.key === state.includeCategories[0]);
        if (cat) parts.push(cat.shortLabel);
    } else if (state.includeCategories.length > 1) {
        parts.push(`${state.includeCategories.length} categories`);
    }
    if (state.excludeCategories.length === 1) {
        const cat = CODEX_CATEGORIES.find((c) => c.key === state.excludeCategories[0]);
        if (cat) parts.push(`Exclude ${cat.shortLabel}`);
    } else if (state.excludeCategories.length > 1) {
        parts.push(`${state.excludeCategories.length} excluded`);
    }
    for (const availKey of state.excludeAvailability) {
        const opt = CODEX_AVAILABILITY_OPTIONS.find((o) => o.key === availKey);
        if (opt) parts.push(`Exclude ${opt.label}`);
    }
    for (const availKey of state.includeAvailability) {
        const opt = CODEX_AVAILABILITY_OPTIONS.find((o) => o.key === availKey);
        if (opt) parts.push(opt.label);
    }
    if (state.mastery === "hide_mastered") parts.push("Hide mastered");
    else if (state.mastery === "unmastered") parts.push("Unmastered gear");
    else if (state.mastery === "mastered") parts.push("Mastered");
    return parts.join(" · ");
}

function FilterChoicePill({
    label,
    active,
    onClick,
}: {
    label: string;
    active: boolean;
    onClick: () => void;
}) {
    return (
        <button
            type="button"
            aria-pressed={active}
            onClick={onClick}
            className={[
                "touch-manipulation min-h-11 sm:min-h-8 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11 rounded-xl border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                active
                    ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)]",
            ].join(" ")}
        >
            {label}
        </button>
    );
}

interface BulkUndoNotice {
    addedCount: number;
    priorSnapshot: UserGoalV1[];
    undone: boolean;
}

export default function Codex() {
    const registry = useMemo(() => getCodexReleaseRegistry(), []);
    const [queryState, setQueryState] = useState<CodexQueryState>(readInitialCodexQueryState);
    const [filtersExpanded, setFiltersExpanded] = useState(false);
    const [mobileWorkspacesOpen, setMobileWorkspacesOpen] = useState(false);
    const [showOwnershipStripManual, setShowOwnershipStripManual] = useState(false);
    const [rawSelectedByCid, setRawSelectedByCid] = useState<ReadonlyMap<string, CodexIndexEntry>>(() => new Map());
    const [visibleMissingCids, setVisibleMissingCids] = useState<string[]>([]);
    const [visibleSelectableCids, setVisibleSelectableCids] = useState<string[]>([]);
    const lastSelectionAnchorCidRef = useRef<string | null>(null);
    const [retryNonce, setRetryNonce] = useState(0);

    const worldState = useWorldStateData();

    const [queryEnvelope, setQueryEnvelope] = useState<{
        result: CodexQueryResult | null;
        error: string | null;
        settledKey: string | null;
    }>({
        result: null,
        error: null,
        settledKey: null,
    });

    const [bulkPreviewState, setBulkPreviewState] = useState<{
        open: boolean;
        loading: boolean;
        error: string | null;
        payload: {
            scope: "selected" | "all_matching_missing";
            candidateEntries: readonly CodexIndexEntry[];
            recipesByOutput: CodexRecipeTreeMap;
        } | null;
    }>({
        open: false,
        loading: false,
        error: null,
        payload: null,
    });

    const [bulkUndoNotice, setBulkUndoNotice] = useState<BulkUndoNotice | null>(null);

    const searchInputRef = useRef<HTMLInputElement | null>(null);
    const searchBoxRef = useRef<CodexSearchBoxHandle | null>(null);
    const resultViewsRef = useRef<CodexResultViewsHandle | null>(null);
    const filtersPanelId = useId();

    const setActivePage = useTrackerStore((s) => s.setActivePage);
    const addGoalCatalog = useTrackerStore((s) => s.addGoalCatalog);
    const addBulkCatalogGoals = useTrackerStore((s) => s.addBulkCatalogGoals);
    const restoreGoalsSnapshot = useTrackerStore((s) => s.restoreGoalsSnapshot);

    const fullUserState = useTrackerStore((s) => s.state);
    const inventory = fullUserState.inventory;
    const mastery = fullUserState.mastery;
    const goals = fullUserState.goals;
    const prereqsCompleted = fullUserState.prereqs.completed;
    const syndicates = fullUserState.syndicates;
    const masteryRank = fullUserState.player.masteryRank;
    const accountId = fullUserState.player.accountId;
    const nodeCompleted = fullUserState.missions.nodeCompleted;
    const steelPathNodeCompleted = fullUserState.missions.steelPathNodeCompleted;
    const railjackIntrinsics = fullUserState.intrinsics?.railjack;
    const duviriIntrinsics = fullUserState.intrinsics?.duviri;
    const accountObservations = fullUserState.accountObservations;
    const alecaFrameProgress = fullUserState.alecaFrameProgress;

    const { spoilerProtection } = useFarmingPlannerPreferences();

    const effectiveCompletedPrereqs = useMemo(
        () =>
            deriveCompletedMap(
                prereqsCompleted,
                syndicates,
                masteryRank,
                nodeCompleted ?? {},
                railjackIntrinsics ?? {},
                inventory.counts ?? {},
                accountObservations,
                steelPathNodeCompleted ?? {},
                duviriIntrinsics ?? {},
                mastery.mastered ?? {},
            ),
        [
            prereqsCompleted,
            syndicates,
            masteryRank,
            nodeCompleted,
            railjackIntrinsics,
            inventory.counts,
            accountObservations,
            steelPathNodeCompleted,
            duviriIntrinsics,
            mastery.mastered,
        ],
    );

    const playerSignals = useMemo(
        () => buildCodexPlayerSignals(fullUserState, effectiveCompletedPrereqs, spoilerProtection),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [
            inventory,
            mastery,
            goals,
            accountObservations,
            alecaFrameProgress,
            accountId,
            effectiveCompletedPrereqs,
            spoilerProtection,
        ],
    );

    const resurgenceCids = useMemo(
        () => computeCodexPrimeResurgenceCidsFromWorldState(worldState?.vaultTrader ?? null),
        [worldState?.vaultTrader],
    );

    const workerOverlay = useMemo<CodexWorkerPlayerOverlay>(() => {
        const sparseOwnedCounts: Record<string, number> = {};
        for (const [cid, count] of Object.entries(playerSignals.canonicalCounts)) {
            if (count > 0) sparseOwnedCounts[cid] = count;
        }
        const completedPrereqIds: string[] = [];
        for (const [id, done] of Object.entries(playerSignals.completedPrereqs)) {
            if (done) completedPrereqIds.push(id);
        }
        return {
            hasEquipmentOrStockData: playerSignals.hasEquipmentOrStockData,
            hasStockInventorySnapshot: playerSignals.hasStockInventorySnapshot,
            hasModOrArcaneData: playerSignals.hasModOrArcaneData,
            ownedCounts: sparseOwnedCounts,
            recordedZeroCids: [...playerSignals.recordedZeroCids],
            ownedModPaths: [...playerSignals.ownedModPaths],
            ownedArcanePaths: [...playerSignals.ownedArcanePaths],
            arcaneCopyCounts: playerSignals.arcaneCopyCounts,
            masteredCids: [...playerSignals.masteredCids],
            activeGoalCids: [...playerSignals.activeGoalCids],
            completedPrereqIds,
            spoilerProtection,
            resurgenceCids,
        };
    }, [playerSignals, resurgenceCids, spoilerProtection]);

    const currentCodexHash = useMemo(
        () => buildRouteHash("codex", serializeCodexUrlParams(queryState)),
        [queryState],
    );
    const currentSummaryLabel = useMemo(
        () => buildHandoffSummaryLabel(queryState, registry),
        [queryState, registry],
    );

    const overlayFingerprint = useMemo(
        () => computeOverlayFingerprint(workerOverlay),
        [workerOverlay],
    );

    const latestQueryStateRef = useRef(queryState);
    const currentCodexHashRef = useRef(currentCodexHash);
    const currentSummaryLabelRef = useRef(currentSummaryLabel);
    const overlayFingerprintRef = useRef(overlayFingerprint);
    const retryNonceRef = useRef(retryNonce);
    const pendingInitialRestoreRef = useRef<SavedCodexScrollFocusState | null>(readSavedScrollFocusState());
    const wasSearchDetailOpenRef = useRef<boolean>(
        typeof window !== "undefined" ? Boolean(parseSearchDetailHash(window.location.hash)) : false,
    );

    useEffect(() => {
        latestQueryStateRef.current = queryState;
        currentCodexHashRef.current = currentCodexHash;
        currentSummaryLabelRef.current = currentSummaryLabel;
        overlayFingerprintRef.current = overlayFingerprint;
        retryNonceRef.current = retryNonce;
        saveCodexHandoffContext({
            codexHash: currentCodexHash,
            summaryLabel: currentSummaryLabel,
            query: queryState.q,
            releaseFilter: queryState.releaseFilter,
        });
        if (typeof window !== "undefined" && !parseSearchDetailHash(window.location.hash)) {
            const parsed = parseRouteHash(window.location.hash);
            if (!parsed || parsed.page === "codex") {
                clearCodexReturnRestorePending();
                if (window.location.hash !== currentCodexHash) {
                    window.history.replaceState(
                        { tennoHubRoute: "codex" },
                        "",
                        `${window.location.pathname}${window.location.search}${currentCodexHash}`,
                    );
                }
            }
        }
    }, [currentCodexHash, currentSummaryLabel, overlayFingerprint, queryState, retryNonce]);

    const applyQueryState = useCallback(
        (
            updater: CodexQueryState | ((prev: CodexQueryState) => CodexQueryState),
            historyMode: "push" | "replace",
            options?: { preserveScroll?: boolean; syncSearchBox?: boolean },
        ) => {
            let basePrev = latestQueryStateRef.current;
            if (options?.syncSearchBox) {
                searchBoxRef.current?.cancelPendingAndSync();
            } else {
                const flushedDraft = searchBoxRef.current?.consumePendingDraft() ?? null;
                if (flushedDraft !== null && flushedDraft !== basePrev.q) {
                    basePrev = { ...basePrev, q: flushedDraft };
                }
            }
            const next = typeof updater === "function" ? updater(basePrev) : updater;
            if (codexQueryStatesEqual(latestQueryStateRef.current, next)) return;

            latestQueryStateRef.current = next;
            const nextHash = buildRouteHash("codex", serializeCodexUrlParams(next));
            const nextSummary = buildHandoffSummaryLabel(next, registry);
            currentCodexHashRef.current = nextHash;
            currentSummaryLabelRef.current = nextSummary;

            saveCodexHandoffContext({
                codexHash: nextHash,
                summaryLabel: nextSummary,
                query: next.q,
                releaseFilter: next.releaseFilter,
            });

            if (typeof window !== "undefined" && !parseSearchDetailHash(window.location.hash)) {
                const nextUrl = `${window.location.pathname}${window.location.search}${nextHash}`;
                if (historyMode === "push") {
                    window.history.pushState({ tennoHubRoute: "codex" }, "", nextUrl);
                } else {
                    window.history.replaceState({ tennoHubRoute: "codex" }, "", nextUrl);
                }
            }

            if (!options?.preserveScroll) {
                pendingInitialRestoreRef.current = null;
                requestAnimationFrame(() => {
                    resultViewsRef.current?.resetScrollTop();
                });
            }

            const warmNext = getCachedCodexQueryResult(
                `${retryNonce}:${nextHash}:${computeOverlayFingerprint(workerOverlay)}`,
            );
            if (warmNext) {
                const allowed = new Set(warmNext.allMatchingGoalSelectableCids);
                setRawSelectedByCid((prev) => {
                    if (prev.size === 0) return prev;
                    let changed = false;
                    const kept = new Map<string, CodexIndexEntry>();
                    for (const [cid, entry] of prev) {
                        if (allowed.has(cid)) kept.set(cid, entry);
                        else changed = true;
                    }
                    return changed ? kept : prev;
                });
            }

            setQueryState(next);
        },
        [registry, retryNonce, workerOverlay],
    );

    const handleCommitSearchQuery = useCallback(
        (nextQ: string, historyMode: "push" | "replace") => {
            applyQueryState((prev) => ({ ...prev, q: nextQ }), historyMode);
        },
        [applyQueryState],
    );

    useEffect(() => {
        function handleHistoryOrHashChange() {
            const hash = window.location.hash;
            const isDetailNow = Boolean(parseSearchDetailHash(hash));
            const wasDetail = wasSearchDetailOpenRef.current;
            wasSearchDetailOpenRef.current = isDetailNow;

            if (isDetailNow) return;

            const parsed = parseRouteHash(hash);
            if (parsed && parsed.page === "codex") {
                searchBoxRef.current?.cancelPendingAndSync();
                const nextFromUrl = parseCodexUrlParams(parsed.params, loadPreferredCodexView());
                const saved = readSavedScrollFocusState();
                const targetHash = buildRouteHash("codex", serializeCodexUrlParams(nextFromUrl));
                const changed = !codexQueryStatesEqual(latestQueryStateRef.current, nextFromUrl);
                if (changed) {
                    latestQueryStateRef.current = nextFromUrl;
                    const warmNext = getCachedCodexQueryResult(
                        `${retryNonceRef.current}:${targetHash}:${overlayFingerprintRef.current}`,
                    );
                    if (warmNext) {
                        const allowed = new Set(warmNext.allMatchingGoalSelectableCids);
                        setRawSelectedByCid((prev) => {
                            if (prev.size === 0) return prev;
                            let prunedAny = false;
                            const kept = new Map<string, CodexIndexEntry>();
                            for (const [cid, entry] of prev) {
                                if (allowed.has(cid)) kept.set(cid, entry);
                                else prunedAny = true;
                            }
                            return prunedAny ? kept : prev;
                        });
                    }
                    setQueryState(nextFromUrl);
                }
                if (wasDetail && saved && saved.hash === targetHash) {
                    requestAnimationFrame(() => {
                        resultViewsRef.current?.restoreScrollAndFocus(saved.scrollTop, saved.focusedCid);
                    });
                } else if (!wasDetail && saved && saved.hash === targetHash) {
                    pendingInitialRestoreRef.current = saved;
                }
            }
        }

        window.addEventListener("popstate", handleHistoryOrHashChange);
        window.addEventListener("hashchange", handleHistoryOrHashChange);
        return () => {
            window.removeEventListener("popstate", handleHistoryOrHashChange);
            window.removeEventListener("hashchange", handleHistoryOrHashChange);
        };
    }, []);

    useEffect(() => {
        function handleSlashShortcut(event: KeyboardEvent) {
            if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
            if (hasOpenAccessibleDialogs()) return;
            const target = event.target;
            if (
                target instanceof HTMLElement &&
                (target.tagName === "INPUT" ||
                    target.tagName === "TEXTAREA" ||
                    target.tagName === "SELECT" ||
                    target.isContentEditable)
            ) {
                return;
            }
            event.preventDefault();
            searchInputRef.current?.focus();
            searchInputRef.current?.select();
        }
        window.addEventListener("keydown", handleSlashShortcut);
        return () => window.removeEventListener("keydown", handleSlashShortcut);
    }, []);

    const queryPayload = useMemo<CodexQueryRequestPayload>(
        () => ({
            q: queryState.q,
            releaseFilter: queryState.releaseFilter,
            includeCategories: queryState.includeCategories,
            excludeCategories: queryState.excludeCategories,
            includeAvailability: queryState.includeAvailability,
            excludeAvailability: queryState.excludeAvailability,
            ownership: queryState.ownership,
            goalsOnly: queryState.goalsOnly,
            mastery: queryState.mastery,
            groupRelated: queryState.groupRelated,
            releaseStatus: queryState.releaseStatus,
            sort: queryState.sort,
            overlay: workerOverlay,
        }),
        [
            queryState.excludeAvailability,
            queryState.excludeCategories,
            queryState.goalsOnly,
            queryState.groupRelated,
            queryState.includeAvailability,
            queryState.includeCategories,
            queryState.mastery,
            queryState.ownership,
            queryState.q,
            queryState.releaseFilter,
            queryState.releaseStatus,
            queryState.sort,
            workerOverlay,
        ],
    );

    const requestSignature = useMemo(
        () => `${retryNonce}:${currentCodexHash}:${overlayFingerprint}`,
        [currentCodexHash, overlayFingerprint, retryNonce],
    );

    const warmCachedResult = useMemo(
        () => getCachedCodexQueryResult(requestSignature),
        [requestSignature],
    );

    useEffect(() => {
        if (warmCachedResult !== null) {
            const pendingRestore = pendingInitialRestoreRef.current;
            if (pendingRestore && pendingRestore.hash === currentCodexHashRef.current) {
                pendingInitialRestoreRef.current = null;
                requestAnimationFrame(() => {
                    resultViewsRef.current?.restoreScrollAndFocus(
                        pendingRestore.scrollTop,
                        pendingRestore.focusedCid,
                    );
                });
            } else {
                pendingInitialRestoreRef.current = null;
            }
            return;
        }

        const client = getSharedCodexQueryClient();
        let cancelled = false;

        client
            .query(queryPayload)
            .then((res) => {
                if (cancelled || res === null) return;
                setCachedCodexQueryResult(requestSignature, res);
                const allowed = new Set(res.allMatchingGoalSelectableCids);
                setRawSelectedByCid((prev) => {
                    if (prev.size === 0) return prev;
                    let changed = false;
                    const kept = new Map<string, CodexIndexEntry>();
                    for (const [cid, entry] of prev) {
                        if (allowed.has(cid)) kept.set(cid, entry);
                        else changed = true;
                    }
                    return changed ? kept : prev;
                });
                setQueryEnvelope({
                    result: res,
                    error: null,
                    settledKey: requestSignature,
                });

                const pendingRestore = pendingInitialRestoreRef.current;
                if (pendingRestore && pendingRestore.hash === currentCodexHashRef.current) {
                    pendingInitialRestoreRef.current = null;
                    requestAnimationFrame(() => {
                        resultViewsRef.current?.restoreScrollAndFocus(
                            pendingRestore.scrollTop,
                            pendingRestore.focusedCid,
                        );
                    });
                } else {
                    pendingInitialRestoreRef.current = null;
                }
            })
            .catch((err: unknown) => {
                if (cancelled) return;
                const message = err instanceof Error ? err.message : "Failed to query Codex collectibles.";
                setQueryEnvelope((prev) => ({
                    result: prev.result,
                    error: message,
                    settledKey: requestSignature,
                }));
            });

        return () => {
            cancelled = true;
        };
    }, [queryPayload, requestSignature, warmCachedResult]);

    const result =
        (queryEnvelope.settledKey === requestSignature ? queryEnvelope.result : null) ??
        warmCachedResult ??
        queryEnvelope.result;
    const queryError = queryEnvelope.settledKey === requestSignature ? queryEnvelope.error : null;
    const isInitialLoading = result === null && queryError === null;
    const isRefreshing = result !== null && warmCachedResult === null && queryEnvelope.settledKey !== requestSignature;

    const resolvedRelease = useMemo(
        () => result?.resolvedRange ?? resolveCodexReleaseFilter(registry, queryState.releaseFilter),
        [queryState.releaseFilter, registry, result?.resolvedRange],
    );

    const currentViewEntryIndex = useMemo(() => {
        const byCid = new Map<string, CodexIndexEntry>();
        const orderedSelectableCids: string[] = [];
        if (!result) return { byCid, orderedSelectableCids };

        for (const r of result.rows) {
            if (!r.isContextOnlyParent) {
                byCid.set(r.entry.cid, r.entry);
                if (r.entry.goalEligible && r.ownership !== "owned" && r.ownership !== "untracked" && !r.inGoals) {
                    orderedSelectableCids.push(r.entry.cid);
                }
            }
            if (r.groupChildren) {
                for (const child of r.groupChildren) {
                    byCid.set(child.entry.cid, child.entry);
                    if (child.entry.goalEligible && child.ownership !== "owned" && child.ownership !== "untracked" && !child.inGoals) {
                        orderedSelectableCids.push(child.entry.cid);
                    }
                }
            }
        }
        return { byCid, orderedSelectableCids };
    }, [result]);

    const eligibleMatchingSet = useMemo<ReadonlySet<string>>(
        () => new Set(result?.allMatchingGoalSelectableCids ?? []),
        [result?.allMatchingGoalSelectableCids],
    );


    const effectiveSelectedCids = useMemo<ReadonlySet<string>>(() => {
        if (rawSelectedByCid.size === 0 || !result) return new Set();
        const rawSet = new Set(rawSelectedByCid.keys());
        const pruned = pruneValidSelectedCids(rawSet, rawSelectedByCid, playerSignals);
        const reconciled = new Set<string>();
        for (const cid of pruned) {
            if (eligibleMatchingSet.has(cid)) {
                reconciled.add(cid);
            }
        }
        return reconciled;
    }, [eligibleMatchingSet, playerSignals, rawSelectedByCid, result]);

    const onToggleSelectCid = useCallback(
        (cid: string, shiftKey = false) => {
            if (!eligibleMatchingSet.has(cid)) return;
            const anchorCid = lastSelectionAnchorCidRef.current;
            lastSelectionAnchorCidRef.current = cid;
            setRawSelectedByCid((prev) => {
                const combinedLookup = new Map<string, CodexIndexEntry>(prev);
                for (const [k, v] of currentViewEntryIndex.byCid) {
                    if (!combinedLookup.has(k)) combinedLookup.set(k, v);
                }
                const currentValid = new Set<string>();
                for (const existingCid of pruneValidSelectedCids(new Set(prev.keys()), combinedLookup, playerSignals)) {
                    if (eligibleMatchingSet.has(existingCid)) {
                        currentValid.add(existingCid);
                    }
                }
                const nextSet = computeRangeToggledSelection({
                    currentSelected: currentValid,
                    targetCid: cid,
                    anchorCid,
                    shiftKey,
                    orderedSelectableCids: currentViewEntryIndex.orderedSelectableCids,
                    isCidSelectable: (candidateCid) => {
                        if (!eligibleMatchingSet.has(candidateCid)) return false;
                        const entry = combinedLookup.get(candidateCid);
                        return Boolean(entry && isCodexEntryGoalSelectable(entry, playerSignals));
                    },
                });

                const nextMap = new Map<string, CodexIndexEntry>();
                for (const selCid of nextSet) {
                    const entry = combinedLookup.get(selCid);
                    if (entry) nextMap.set(selCid, entry);
                }
                return nextMap;
            });
        },
        [currentViewEntryIndex, eligibleMatchingSet, playerSignals],
    );

    const activeVisibleBatchCids = useMemo(() => {
        const rawBatch = visibleMissingCids.length > 0 ? visibleMissingCids : visibleSelectableCids;
        return rawBatch.filter((cid) => eligibleMatchingSet.has(cid));
    }, [eligibleMatchingSet, visibleMissingCids, visibleSelectableCids]);

    const visibleMissingEligibleCount = useMemo(
        () => visibleMissingCids.filter((cid) => eligibleMatchingSet.has(cid)).length,
        [eligibleMatchingSet, visibleMissingCids],
    );

    const allVisibleBatchSelected =
        activeVisibleBatchCids.length > 0 &&
        activeVisibleBatchCids.every((cid) => effectiveSelectedCids.has(cid));

    const toggleSelectVisibleBatch = useCallback(() => {
        if (activeVisibleBatchCids.length === 0) return;
        setRawSelectedByCid((prev) => {
            const combinedLookup = new Map<string, CodexIndexEntry>(prev);
            for (const [k, v] of currentViewEntryIndex.byCid) {
                if (!combinedLookup.has(k)) combinedLookup.set(k, v);
            }
            const nextSet = new Set<string>();
            for (const existingCid of pruneValidSelectedCids(new Set(prev.keys()), combinedLookup, playerSignals)) {
                if (eligibleMatchingSet.has(existingCid)) {
                    nextSet.add(existingCid);
                }
            }
            const everySelected = activeVisibleBatchCids.every((cid) => nextSet.has(cid));

            for (const cid of activeVisibleBatchCids) {
                if (everySelected) {
                    nextSet.delete(cid);
                } else {
                    const entry = combinedLookup.get(cid);
                    if (entry && eligibleMatchingSet.has(cid) && isCodexEntryGoalSelectable(entry, playerSignals)) {
                        nextSet.add(cid);
                    }
                }
            }

            const nextMap = new Map<string, CodexIndexEntry>();
            for (const selCid of nextSet) {
                const entry = combinedLookup.get(selCid);
                if (entry) nextMap.set(selCid, entry);
            }
            return nextMap;
        });
    }, [activeVisibleBatchCids, currentViewEntryIndex.byCid, eligibleMatchingSet, playerSignals]);

    const clearSelection = useCallback(() => {
        lastSelectionAnchorCidRef.current = null;
        setRawSelectedByCid(new Map());
    }, []);

    useEffect(() => {
        if (effectiveSelectedCids.size === 0) return;
        function handleEscapeClearSelection(event: KeyboardEvent) {
            if (event.key !== "Escape" || event.defaultPrevented) return;
            if (hasOpenAccessibleDialogs()) return;
            const target = event.target;
            if (
                target instanceof HTMLElement &&
                (target.tagName === "INPUT" ||
                    target.tagName === "TEXTAREA" ||
                    target.tagName === "SELECT" ||
                    target.isContentEditable) &&
                (target as HTMLInputElement).type !== "checkbox"
            ) {
                return;
            }
            clearSelection();
        }
        window.addEventListener("keydown", handleEscapeClearSelection);
        return () => window.removeEventListener("keydown", handleEscapeClearSelection);
    }, [clearSelection, effectiveSelectedCids.size]);

    const persistCodexSnapshot = useCallback(
        (overrideFocusedCid?: string | null) => {
            const scrollTop = resultViewsRef.current?.getScrollTop() ?? 0;
            const focusedCid =
                overrideFocusedCid !== undefined ? overrideFocusedCid : getFocusedCodexCidFromDocument();
            const hash = currentCodexHashRef.current;
            writeSavedScrollFocusState({
                hash,
                scrollTop,
                focusedCid,
            });
            saveCodexHandoffContext({
                codexHash: hash,
                summaryLabel: currentSummaryLabelRef.current,
                query: latestQueryStateRef.current.q,
                releaseFilter: latestQueryStateRef.current.releaseFilter,
            });
        },
        [],
    );

    const scrollSaveFrameRef = useRef(0);
    const handleScrollPositionChange = useCallback((scrollTop: number) => {
        if (typeof window !== "undefined" && parseSearchDetailHash(window.location.hash)) return;
        cancelAnimationFrame(scrollSaveFrameRef.current);
        scrollSaveFrameRef.current = requestAnimationFrame(() => {
            const existing = readSavedScrollFocusState();
            const hash = currentCodexHashRef.current;
            writeSavedScrollFocusState({
                hash,
                scrollTop,
                focusedCid: existing?.hash === hash ? existing.focusedCid : getFocusedCodexCidFromDocument(),
            });
        });
    }, []);

    useEffect(
        () => () => {
            cancelAnimationFrame(scrollSaveFrameRef.current);
        },
        [],
    );

    const navigateToWorkspace = useCallback(
        (targetPage: PageKey) => {
            persistCodexSnapshot();
            markCodexReturnRestorePending();
            if (targetPage === "inventory" || targetPage === "mods" || targetPage === "arcanes") {
                const st = latestQueryStateRef.current;
                const params: Record<string, string | undefined> = {
                    from: "codex",
                    q: st.q.trim() || undefined,
                };
                if (st.releaseFilter.mode === "family" && st.releaseFilter.from) {
                    params.update = st.releaseFilter.from.value;
                } else if (st.releaseFilter.mode === "exact" && st.releaseFilter.from) {
                    params.op = "exact";
                    params.patch = st.releaseFilter.from.value;
                } else if (
                    (st.releaseFilter.mode === "since" || st.releaseFilter.mode === "before" || st.releaseFilter.mode === "after") &&
                    st.releaseFilter.from
                ) {
                    params.op = st.releaseFilter.mode;
                    params.from = st.releaseFilter.from.value;
                } else if (st.releaseFilter.mode === "between") {
                    params.op = "between";
                    if (st.releaseFilter.from) params.from = st.releaseFilter.from.value;
                    if (st.releaseFilter.to) params.to = st.releaseFilter.to.value;
                }
                const targetHash = buildRouteHash(targetPage, params);
                window.history.pushState(
                    { tennoHubRoute: targetPage },
                    "",
                    `${window.location.pathname}${window.location.search}${targetHash}`,
                );
            }
            startTransition(() => {
                setActivePage(targetPage);
            });
        },
        [persistCodexSnapshot, setActivePage],
    );

    const handleInspectEntry = useCallback(
        (entry: CodexIndexEntry) => {
            persistCodexSnapshot(entry.cid);
            wasSearchDetailOpenRef.current = true;
            const currentHistoryState =
                window.history.state && typeof window.history.state === "object"
                    ? (window.history.state as Record<string, unknown>)
                    : {};
            const nextState = { ...currentHistoryState, tennoHubSearchDetail: true };
            const detailHash = buildSearchDetailHash({
                kind: entry.detailKind,
                id: entry.path,
            });
            const nextUrl = `${window.location.pathname}${window.location.search}${detailHash}`;
            window.history.pushState(nextState, "", nextUrl);
            window.dispatchEvent(new PopStateEvent("popstate", { state: nextState }));
        },
        [persistCodexSnapshot],
    );

    const handleAddSingleGoal = useCallback(
        (entry: CodexIndexEntry) => {
            addGoalCatalog(entry.cid, 1, entry.detailKind);
        },
        [addGoalCatalog],
    );

    const openBulkGoalsPreview = useCallback(
        async (scope: "selected" | "all_matching_missing") => {
            const targetCids =
                scope === "selected"
                    ? [...effectiveSelectedCids]
                    : (result?.allMatchingMissingGoalEligibleCids ?? []);
            if (targetCids.length === 0) return;

            setBulkPreviewState({
                open: false,
                loading: true,
                error: null,
                payload: null,
            });

            try {
                const [dataset, recipesByOutput] = await Promise.all([
                    getLoadedCodexDataset() ?? loadCodexDataset(),
                    loadBulkGoalRecipes(),
                ]);
                const candidateEntries: CodexIndexEntry[] = [];
                for (const cid of targetCids) {
                    if (!eligibleMatchingSet.has(cid)) continue;
                    const found =
                        dataset.byCid.get(cid) ??
                        rawSelectedByCid.get(cid) ??
                        currentViewEntryIndex.byCid.get(cid);
                    if (found && isCodexEntryGoalSelectable(found, playerSignals)) {
                        candidateEntries.push(found);
                    }
                }
                setBulkPreviewState({
                    open: true,
                    loading: false,
                    error: null,
                    payload: { scope, candidateEntries, recipesByOutput },
                });
            } catch (err: unknown) {
                const msg = err instanceof Error ? err.message : "Unable to prepare bulk goal preview.";
                setBulkPreviewState({
                    open: false,
                    loading: false,
                    error: msg,
                    payload: null,
                });
            }
        },
        [
            currentViewEntryIndex.byCid,
            effectiveSelectedCids,
            eligibleMatchingSet,
            playerSignals,
            rawSelectedByCid,
            result?.allMatchingMissingGoalEligibleCids,
        ],
    );

    const liveBulkPreview = useMemo<BulkGoalPreviewSummary | null>(() => {
        if (!bulkPreviewState.open || !bulkPreviewState.payload) return null;
        const reconciledCandidates = bulkPreviewState.payload.candidateEntries.filter((entry) =>
            eligibleMatchingSet.has(entry.cid),
        );
        return buildBulkMissingGoalPreview({
            scope: bulkPreviewState.payload.scope,
            candidateEntries: reconciledCandidates,
            signals: playerSignals,
            existingGoals: goals ?? [],
            recipesByOutput: bulkPreviewState.payload.recipesByOutput,
        });
    }, [bulkPreviewState.open, bulkPreviewState.payload, eligibleMatchingSet, goals, playerSignals]);

    const handleConfirmBulkGoals = useCallback(
        (items: readonly BulkGoalPreviewItem[]) => {
            const ds = getLoadedCodexDataset();
            const verifiedItems = items.filter((item) => {
                if (item.disposition !== "will_add") return false;
                if (!eligibleMatchingSet.has(item.cid)) return false;
                const entry =
                    ds?.byCid.get(item.cid) ??
                    rawSelectedByCid.get(item.cid) ??
                    currentViewEntryIndex.byCid.get(item.cid);
                return entry ? isCodexEntryGoalSelectable(entry, playerSignals) : false;
            });

            if (verifiedItems.length === 0) {
                setBulkPreviewState({ open: false, loading: false, error: null, payload: null });
                return;
            }
            const priorSnapshot = addBulkCatalogGoals(
                verifiedItems.map((item) => ({
                    catalogId: item.cid,
                    qty: item.qty,
                    goalType: item.goalType,
                })),
            );
            const confirmedSet = new Set(verifiedItems.map((i) => i.cid));
            setRawSelectedByCid((prev) => {
                if (prev.size === 0) return prev;
                const remaining = new Map(prev);
                for (const cid of confirmedSet) {
                    remaining.delete(cid);
                }
                return remaining;
            });
            setBulkPreviewState({ open: false, loading: false, error: null, payload: null });
            setBulkUndoNotice({
                addedCount: verifiedItems.length,
                priorSnapshot,
                undone: false,
            });
        },
        [addBulkCatalogGoals, currentViewEntryIndex.byCid, eligibleMatchingSet, playerSignals, rawSelectedByCid],
    );

    const handleUndoBulkGoals = useCallback(() => {
        if (!bulkUndoNotice || bulkUndoNotice.undone) return;
        restoreGoalsSnapshot(bulkUndoNotice.priorSnapshot);
        setBulkUndoNotice((prev) => (prev ? { ...prev, undone: true } : null));
    }, [bulkUndoNotice, restoreGoalsSnapshot]);

    const updateCategoryMode = useCallback(
        (catKey: CodexCategoryKey, computeNext: (cur: TriStateFilterMode) => TriStateFilterMode) => {
            applyQueryState((prev) => {
                const cur = getTriStateValueMode(
                    { include: prev.includeCategories, exclude: prev.excludeCategories },
                    catKey,
                );
                const nextMode = computeNext(cur);
                const updated = setTriStateValueMode(
                    { include: prev.includeCategories, exclude: prev.excludeCategories },
                    catKey,
                    nextMode,
                    CODEX_CATEGORY_ORDER,
                );
                return {
                    ...prev,
                    includeCategories: updated.include,
                    excludeCategories: updated.exclude,
                };
            }, "push");
        },
        [applyQueryState],
    );

    const updateAvailabilityMode = useCallback(
        (availKey: CodexAvailabilityKey, computeNext: (cur: TriStateFilterMode) => TriStateFilterMode) => {
            applyQueryState((prev) => {
                const cur = getTriStateValueMode(
                    { include: prev.includeAvailability, exclude: prev.excludeAvailability },
                    availKey,
                );
                const nextMode = computeNext(cur);
                const updated = setTriStateValueMode(
                    { include: prev.includeAvailability, exclude: prev.excludeAvailability },
                    availKey,
                    nextMode,
                    CODEX_AVAILABILITY_ORDER,
                );
                return {
                    ...prev,
                    includeAvailability: updated.include,
                    excludeAvailability: updated.exclude,
                };
            }, "push");
        },
        [applyQueryState],
    );

    const activeFilterChips = useMemo<ActiveFilterChip[]>(() => {
        const chips: ActiveFilterChip[] = [];
        // Surface exclusions & Hide mastered first so active exclusions are immediately visible on narrow phones
        for (const catKey of queryState.excludeCategories) {
            const cat = CODEX_CATEGORIES.find((c) => c.key === catKey);
            chips.push({
                id: `xcat:${catKey}`,
                label: `Exclude ${cat?.shortLabel ?? catKey}`,
                tone: "exclude",
            });
        }
        for (const catKey of queryState.includeCategories) {
            const cat = CODEX_CATEGORIES.find((c) => c.key === catKey);
            chips.push({
                id: `cat:${catKey}`,
                label: `Include ${cat?.shortLabel ?? catKey}`,
            });
        }
        for (const availKey of queryState.excludeAvailability) {
            const opt = CODEX_AVAILABILITY_OPTIONS.find((o) => o.key === availKey);
            chips.push({
                id: `xavail:${availKey}`,
                label: `Exclude ${opt?.label ?? availKey}`,
                tone: "exclude",
            });
        }
        for (const availKey of queryState.includeAvailability) {
            const opt = CODEX_AVAILABILITY_OPTIONS.find((o) => o.key === availKey);
            chips.push({
                id: `avail:${availKey}`,
                label: `Include ${opt?.label ?? availKey}`,
            });
        }
        if (queryState.mastery === "mastered") {
            chips.push({
                id: "mastery",
                label: "Mastered",
            });
        } else if (queryState.mastery === "hide_mastered" || queryState.mastery === "unmastered") {
            chips.push({
                id: "mastery",
                label: "Hide mastered",
            });
            if (queryState.mastery === "unmastered") {
                chips.push({
                    id: "mastery_equip_only",
                    label: "Mastery-eligible equipment only",
                });
            }
        }
        if (queryState.ownership !== "all") {
            const ownLabel =
                queryState.ownership === "owned"
                    ? "Owned"
                    : queryState.ownership === "missing"
                        ? "Confirmed Missing"
                        : "Unknown Ownership";
            chips.push({
                id: "ownership",
                label: `Ownership: ${ownLabel}`,
            });
        }
        if (queryState.goalsOnly) {
            chips.push({
                id: "goals",
                label: "In Goals",
            });
        }
        if (queryState.releaseStatus !== "all") {
            const relStatusLabel =
                queryState.releaseStatus === "verified"
                    ? "Verified release"
                    : queryState.releaseStatus === "interval"
                        ? "Bounded interval"
                        : "Release unverified";
            chips.push({
                id: "releaseStatus",
                label: `Release: ${relStatusLabel}`,
            });
        }
        const trimmedQ = queryState.q.trim();
        if (trimmedQ) {
            chips.push({
                id: "q",
                label: `Search: “${trimmedQ}”`,
            });
        }
        if (queryState.releaseFilter.mode !== "any") {
            chips.push({
                id: "release",
                label: `Added in: ${resolvedRelease.chipLabel}`,
                tone: "release",
            });
        }
        return chips;
    }, [queryState, resolvedRelease.chipLabel]);

    const handleRemoveFilterChip = useCallback(
        (chipId: string) => {
            if (chipId === "q") {
                applyQueryState((prev) => ({ ...prev, q: "" }), "push", { syncSearchBox: true });
                return;
            }
            if (chipId === "release") {
                applyQueryState((prev) => ({ ...prev, releaseFilter: { mode: "any" } }), "push");
                return;
            }
            if (chipId.startsWith("xcat:")) {
                updateCategoryMode(chipId.slice(5) as CodexCategoryKey, () => "neutral");
                return;
            }
            if (chipId.startsWith("cat:")) {
                updateCategoryMode(chipId.slice(4) as CodexCategoryKey, () => "neutral");
                return;
            }
            if (chipId.startsWith("xavail:")) {
                updateAvailabilityMode(chipId.slice(7) as CodexAvailabilityKey, () => "neutral");
                return;
            }
            if (chipId.startsWith("avail:")) {
                updateAvailabilityMode(chipId.slice(6) as CodexAvailabilityKey, () => "neutral");
                return;
            }
            if (chipId === "mastery") {
                applyQueryState((prev) => ({ ...prev, mastery: "all" }), "push");
                return;
            }
            if (chipId === "mastery_equip_only") {
                applyQueryState((prev) => ({ ...prev, mastery: "hide_mastered" }), "push");
                return;
            }
            if (chipId === "ownership") {
                applyQueryState((prev) => ({ ...prev, ownership: "all" }), "push");
                return;
            }
            if (chipId === "goals") {
                applyQueryState((prev) => ({ ...prev, goalsOnly: false }), "push");
                return;
            }
            if (chipId === "releaseStatus") {
                applyQueryState((prev) => ({ ...prev, releaseStatus: "all" }), "push");
            }
        },
        [applyQueryState, updateAvailabilityMode, updateCategoryMode],
    );

    /**
     * Exact count of active filter rules managed inside Filters (counted once across surfaces;
     * excludes search query, separate update picker, and layout preferences such as groupRelated/view/sort).
     */
    const advancedFilterBadgeCount = useMemo(() => {
        let count = 0;
        count += queryState.includeCategories.length;
        count += queryState.excludeCategories.length;
        count += queryState.includeAvailability.length;
        count += queryState.excludeAvailability.length;
        if (queryState.ownership !== "all") count += 1;
        if (queryState.goalsOnly) count += 1;
        if (queryState.mastery !== "all") count += 1;
        if (queryState.mastery === "unmastered") count += 1;
        if (queryState.releaseStatus !== "all") count += 1;
        return count;
    }, [queryState]);

    const clearAllFilters = useCallback(() => {
        applyQueryState((prev) => createDefaultCodexQueryState(prev.view), "push", {
            syncSearchBox: true,
        });
    }, [applyQueryState]);

    const handleViewChange = useCallback(
        (nextView: CodexViewMode) => {
            savePreferredCodexView(nextView);
            applyQueryState((prev) => ({ ...prev, view: nextView }), "replace", { preserveScroll: true });
        },
        [applyQueryState],
    );

    const hasAnyCollectionImport =
        playerSignals.hasEquipmentOrStockData || playerSignals.hasModOrArcaneData;
    const isReleaseFilterActive = queryState.releaseFilter.mode !== "any";
    const showOwnershipSummary =
        Boolean(result && resolvedRelease.valid) && (isReleaseFilterActive || showOwnershipStripManual);

    const allMatchingMissingCount = result?.allMatchingMissingGoalEligibleCids.length ?? 0;

    const exactZeroAdditionRelease = useMemo(() => {
        if (queryState.releaseFilter.mode !== "exact" || !resolvedRelease.valid || !resolvedRelease.exactReleaseId) {
            return null;
        }
        const rec = registry.byId.get(resolvedRelease.exactReleaseId);
        if (!rec) return null;
        const hasOtherConstraints =
            queryState.q.trim().length > 0 ||
            queryState.includeCategories.length > 0 ||
            queryState.excludeCategories.length > 0 ||
            queryState.includeAvailability.length > 0 ||
            queryState.excludeAvailability.length > 0 ||
            queryState.ownership !== "all" ||
            queryState.goalsOnly ||
            queryState.mastery !== "all" ||
            queryState.releaseStatus !== "all";
        if (!hasOtherConstraints && (rec.additionCount ?? 0) === 0) {
            return rec;
        }
        return null;
    }, [queryState, registry.byId, resolvedRelease]);

    const emptyOrStatusContent = useMemo(() => {
        if (queryError && !result) {
            return (
                <div
                    role="alert"
                    className="rounded-2xl border border-[color:var(--wf-danger)]/45 bg-[color:var(--wf-danger-soft)] p-5 text-center"
                >
                    <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                        Unable to load the Warframe Codex index
                    </div>
                    <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">{queryError}</p>
                    <button
                        type="button"
                        onClick={() => setRetryNonce((n) => n + 1)}
                        className="mt-3 min-h-11 sm:min-h-9 rounded-xl border border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-surface-dialog)] px-4 py-2 text-xs font-semibold text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    >
                        Retry loading Codex
                    </button>
                </div>
            );
        }

        if (isInitialLoading) {
            return (
                <div
                    role="status"
                    aria-live="polite"
                    className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-5 py-10 text-center"
                >
                    <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                        Loading Unified Codex…
                    </div>
                    <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                        Preparing collectibles, verified Warframe update history, and your collection state.
                    </p>
                </div>
            );
        }

        if (!resolvedRelease.valid) {
            return (
                <div
                    role="alert"
                    className="rounded-2xl border border-[color:var(--wf-danger)]/45 bg-[color:var(--wf-danger-soft)] p-5 text-center"
                >
                    <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                        Invalid update filter range
                    </div>
                    <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                        {resolvedRelease.errorMessage ?? "Select a valid Warframe update or patch boundary."}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                        {resolvedRelease.swappedFilter ? (
                            <button
                                type="button"
                                onClick={() =>
                                    applyQueryState(
                                        (prev) => ({ ...prev, releaseFilter: resolvedRelease.swappedFilter! }),
                                        "push",
                                    )
                                }
                                className="min-h-11 sm:min-h-9 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] px-4 py-2 text-xs font-semibold text-[color:var(--wf-selection-text)] hover:border-[color:var(--wf-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                Swap endpoints
                            </button>
                        ) : null}
                        <button
                            type="button"
                            onClick={() =>
                                applyQueryState((prev) => ({ ...prev, releaseFilter: { mode: "any" } }), "push")
                            }
                            className="min-h-11 sm:min-h-9 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-4 py-2 text-xs font-semibold text-[color:var(--wf-text-strong)] hover:border-[color:var(--wf-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            Reset to Any update
                        </button>
                    </div>
                </div>
            );
        }

        if (result && result.rows.length === 0) {
            if (exactZeroAdditionRelease) {
                return (
                    <div className="rounded-2xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-5 py-9 text-center">
                        <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                            {exactZeroAdditionRelease.officialName} introduced 0 new collectibles
                        </div>
                        <p className="mx-auto mt-1 max-w-lg text-xs leading-5 text-[color:var(--wf-text-muted)]">
                            Released {exactZeroAdditionRelease.date}. This patch contained fixes, balance adjustments, or engine changes without introducing a new collectible identity. Existing items mentioned in fixes keep their original release version.
                        </p>
                        <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
                            <button
                                type="button"
                                onClick={() =>
                                    applyQueryState(
                                        (prev) => ({
                                            ...prev,
                                            releaseFilter: {
                                                mode: "family",
                                                from: {
                                                    kind: "family",
                                                    value: String(exactZeroAdditionRelease.majorFamily),
                                                },
                                            },
                                        }),
                                        "push",
                                    )
                                }
                                className="min-h-11 sm:min-h-9 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] px-3.5 py-1.5 text-xs font-semibold text-[color:var(--wf-selection-text)] hover:border-[color:var(--wf-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                Browse full Update {exactZeroAdditionRelease.majorFamily} cycle
                            </button>
                            {exactZeroAdditionRelease.patchNotesUrl ? (
                                <a
                                    href={exactZeroAdditionRelease.patchNotesUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex min-h-11 sm:min-h-9 items-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3.5 py-1.5 text-xs font-medium text-[color:var(--wf-accent-text)] hover:border-[color:var(--wf-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    Official patch notes ↗
                                </a>
                            ) : null}
                            <button
                                type="button"
                                onClick={() =>
                                    applyQueryState((prev) => ({ ...prev, releaseFilter: { mode: "any" } }), "push")
                                }
                                className="min-h-11 sm:min-h-9 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3.5 py-1.5 text-xs font-medium text-[color:var(--wf-text)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                Show Any update
                            </button>
                        </div>
                    </div>
                );
            }

            // Only suggest importing a profile when entries ACTUALLY exist before ownership=missing filtering;
            // never suggest an account import for an impossible combination (e.g. Include Mods + Mastery-eligible equipment only).
            const nonOwnershipPoolTotal =
                result.ownershipCounts.owned +
                result.ownershipCounts.missing +
                result.ownershipCounts.unknown +
                result.ownershipCounts.untracked;

            if (queryState.ownership === "missing" && !hasAnyCollectionImport && nonOwnershipPoolTotal > 0) {
                return (
                    <div className="rounded-2xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-5 py-9 text-center">
                        <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                            No confirmed-missing items without imported collection data
                        </div>
                        <p className="mx-auto mt-1 max-w-lg text-xs leading-5 text-[color:var(--wf-text-muted)]">
                            Tenno-Hub never marks the entire Warframe catalog missing when no account or inventory snapshot is loaded. Import your profile or AlecaFrame inventory, or switch Ownership to All or Unknown.
                        </p>
                        <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
                            <button
                                type="button"
                                onClick={() => applyQueryState((prev) => ({ ...prev, ownership: "all" }), "push")}
                                className="min-h-11 sm:min-h-9 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] px-3.5 py-1.5 text-xs font-semibold text-[color:var(--wf-selection-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                Show All ownership
                            </button>
                            <button
                                type="button"
                                onClick={() => navigateToWorkspace("imports")}
                                className="min-h-11 sm:min-h-9 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3.5 py-1.5 text-xs font-semibold text-[color:var(--wf-text-strong)] hover:border-[color:var(--wf-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                Open Imports
                            </button>
                        </div>
                    </div>
                );
            }

            return (
                <div className="rounded-2xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-5 py-9 text-center">
                    <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                        No collectibles match your current Codex filters
                    </div>
                    <p className="mx-auto mt-1 max-w-lg text-xs leading-5 text-[color:var(--wf-text-muted)]">
                        {activeFilterChips.length > 0
                            ? `Active constraints (${activeFilterChips.map((c) => c.label).join(" · ")}) returned 0 collectibles. Remove any single rule below or clear all filters.`
                            : "Try widening your search or filter selections."}
                    </p>
                    <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
                        {activeFilterChips.slice(0, 4).map((chip) => (
                            <button
                                key={chip.id}
                                type="button"
                                onClick={() => handleRemoveFilterChip(chip.id)}
                                className="min-h-11 sm:min-h-9 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3.5 py-1.5 text-xs font-semibold text-[color:var(--wf-text-strong)] hover:border-[color:var(--wf-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                Remove {chip.label}
                            </button>
                        ))}
                        <button
                            type="button"
                            onClick={clearAllFilters}
                            className="min-h-11 sm:min-h-9 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] px-3.5 py-1.5 text-xs font-semibold text-[color:var(--wf-selection-text)] hover:border-[color:var(--wf-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            Clear all filters
                        </button>
                    </div>
                </div>
            );
        }

        return null;
    }, [
        activeFilterChips,
        applyQueryState,
        clearAllFilters,
        exactZeroAdditionRelease,
        handleRemoveFilterChip,
        hasAnyCollectionImport,
        isInitialLoading,
        navigateToWorkspace,
        queryError,
        queryState.ownership,
        resolvedRelease,
        result,
    ]);

    const isNotMasteredSelected =
        queryState.mastery === "hide_mastered" || queryState.mastery === "unmastered";

    const scrollSurfaceTopContent = (
        <>
            {queryError && result ? (
                <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-2 border-b border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] px-3.5 py-2 text-xs text-[color:var(--wf-danger)]"
                >
                    <span>Update query failed: {queryError}</span>
                    <button
                        type="button"
                        onClick={() => setRetryNonce((n) => n + 1)}
                        className="min-h-11 sm:min-h-8 rounded-lg border border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-surface-dialog)] px-2.5 py-1 font-semibold text-[color:var(--wf-text-strong)]"
                    >
                        Retry
                    </button>
                </div>
            ) : null}

            {bulkPreviewState.error ? (
                <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-2 border-b border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] px-3.5 py-2 text-xs text-[color:var(--wf-danger)]"
                >
                    <span>{bulkPreviewState.error}</span>
                    <button
                        type="button"
                        onClick={() => setBulkPreviewState((prev) => ({ ...prev, error: null }))}
                        className="min-h-11 sm:min-h-8 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-dialog)] px-2.5 py-1 font-semibold text-[color:var(--wf-text-strong)]"
                    >
                        Dismiss
                    </button>
                </div>
            ) : null}

            {bulkUndoNotice ? (
                <div
                    role="status"
                    aria-live="polite"
                    className="flex flex-wrap items-center justify-between gap-2 border-b border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3.5 py-2 text-xs"
                >
                    <span className="font-medium text-[color:var(--wf-text-strong)]">
                        {bulkUndoNotice.undone
                            ? "Restored your previous Goals snapshot."
                            : `Added ${bulkUndoNotice.addedCount.toLocaleString()} ${bulkUndoNotice.addedCount === 1 ? "goal" : "goals"} to your tracker.`}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                        {!bulkUndoNotice.undone ? (
                            <button
                                type="button"
                                onClick={handleUndoBulkGoals}
                                className="min-h-11 sm:min-h-8 rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-dialog)] px-2.5 py-1 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:border-[color:var(--wf-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                Undo
                            </button>
                        ) : null}
                        <button
                            type="button"
                            onClick={() => navigateToWorkspace("goals")}
                            className="min-h-11 sm:min-h-8 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-dialog)] px-2.5 py-1 text-xs font-semibold text-[color:var(--wf-text-strong)] hover:border-[color:var(--wf-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            Open Goals
                        </button>
                        <button
                            type="button"
                            onClick={() => navigateToWorkspace("requirements")}
                            className="min-h-11 sm:min-h-8 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-dialog)] px-2.5 py-1 text-xs font-semibold text-[color:var(--wf-text-strong)] hover:border-[color:var(--wf-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            Open Farming
                        </button>
                        <button
                            type="button"
                            aria-label="Dismiss Goals notification"
                            onClick={() => setBulkUndoNotice(null)}
                            className="inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 items-center justify-center rounded-lg text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            ✕
                        </button>
                    </div>
                </div>
            ) : null}

            <section
                id={filtersPanelId}
                aria-label="Advanced Codex filters"
                hidden={!filtersExpanded}
                className="border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 sm:p-4"
            >
                <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
                    <div className="space-y-2 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-muted)]">
                                Ownership &amp; Goals
                            </span>
                            <FilterChoicePill
                                label="In Goals"
                                active={queryState.goalsOnly}
                                onClick={() =>
                                    applyQueryState((prev) => ({ ...prev, goalsOnly: !prev.goalsOnly }), "push")
                                }
                            />
                        </div>
                        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Ownership filter">
                            {(
                                [
                                    { value: "all", label: "All" },
                                    { value: "owned", label: "Owned" },
                                    { value: "missing", label: "Missing" },
                                    { value: "unknown", label: "Unknown" },
                                ] as ReadonlyArray<{ value: CodexOwnershipFilter; label: string }>
                            ).map((opt) => (
                                <FilterChoicePill
                                    key={opt.value}
                                    label={opt.label}
                                    active={queryState.ownership === opt.value}
                                    onClick={() =>
                                        applyQueryState((prev) => ({ ...prev, ownership: opt.value }), "push")
                                    }
                                />
                            ))}
                        </div>
                        <p className="text-[11px] leading-relaxed text-[color:var(--wf-text-muted)]">
                            {!hasAnyCollectionImport
                                ? "No profile or inventory snapshot imported yet — items remain Unknown rather than falsely marked Missing."
                                : !playerSignals.hasStockInventorySnapshot
                                    ? "Account profile loaded (equipment mastery/XP known). Import AlecaFrame or record counts to confirm stock balances for blueprints, parts, and resources."
                                    : "Matches your imported stock counts, ranked Mods/Arcanes, and manual overrides."}
                        </p>
                    </div>

                    <div className="space-y-3 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3">
                        <div className="space-y-1.5">
                            <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-muted)]">
                                Mastery
                            </div>
                            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Mastery filter">
                                <FilterChoicePill
                                    label="All"
                                    active={queryState.mastery === "all"}
                                    onClick={() =>
                                        applyQueryState((prev) => ({ ...prev, mastery: "all" }), "push")
                                    }
                                />
                                <FilterChoicePill
                                    label="Mastered"
                                    active={queryState.mastery === "mastered"}
                                    onClick={() =>
                                        applyQueryState((prev) => ({ ...prev, mastery: "mastered" }), "push")
                                    }
                                />
                                <FilterChoicePill
                                    label="Not mastered"
                                    active={isNotMasteredSelected}
                                    onClick={() =>
                                        applyQueryState(
                                            (prev) => ({
                                                ...prev,
                                                mastery:
                                                    prev.mastery === "hide_mastered" || prev.mastery === "unmastered"
                                                        ? prev.mastery
                                                        : "hide_mastered",
                                            }),
                                            "push",
                                        )
                                    }
                                />
                            </div>
                            <p className="text-[11px] leading-relaxed text-[color:var(--wf-text-muted)]">
                                Hides mastered gear. Keeps Mods, Arcanes and other items without mastery.
                            </p>
                            {isNotMasteredSelected ? (
                                <label className="touch-manipulation relative mt-1 inline-flex min-h-11 sm:min-h-8 [@media(pointer:coarse)]:min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-text-strong)] hover:border-[color:var(--wf-border-strong)]">
                                    <input
                                        type="checkbox"
                                        checked={queryState.mastery === "unmastered"}
                                        onChange={(e) =>
                                            applyQueryState(
                                                (prev) => ({
                                                    ...prev,
                                                    mastery: e.target.checked ? "unmastered" : "hide_mastered",
                                                }),
                                                "push",
                                            )
                                        }
                                        className="peer absolute inset-0 z-10 m-0 h-full w-full cursor-pointer opacity-0"
                                    />
                                    <span
                                        aria-hidden="true"
                                        className={[
                                            "pointer-events-none inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-[color:var(--wf-focus-ring)]",
                                            queryState.mastery === "unmastered"
                                                ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] text-transparent",
                                        ].join(" ")}
                                    >
                                        <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4">
                                            <path d="M3.5 8.5 6.5 11.5 12.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
                                        </svg>
                                    </span>
                                    <span>Mastery-eligible equipment only</span>
                                </label>
                            ) : null}
                        </div>

                        <div className="space-y-1.5 border-t border-[color:var(--wf-border-subtle)] pt-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-muted)]">
                                    Prime &amp; Availability
                                </span>
                                <button
                                    type="button"
                                    aria-pressed={
                                        queryState.includeAvailability.length === 0 &&
                                        queryState.excludeAvailability.length === 0
                                    }
                                    onClick={() =>
                                        applyQueryState(
                                            (prev) => ({
                                                ...prev,
                                                includeAvailability: [],
                                                excludeAvailability: [],
                                            }),
                                            "push",
                                        )
                                    }
                                    className={[
                                        "touch-manipulation min-h-11 sm:min-h-7 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11 rounded-xl border px-2.5 py-0.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                        queryState.includeAvailability.length === 0 &&
                                        queryState.excludeAvailability.length === 0
                                            ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)]",
                                    ].join(" ")}
                                >
                                    All
                                </button>
                            </div>
                            <div className="space-y-1.5" role="group" aria-label="Prime availability filter">
                                {CODEX_AVAILABILITY_OPTIONS.map((opt) => {
                                    const mode = getTriStateValueMode(
                                        {
                                            include: queryState.includeAvailability,
                                            exclude: queryState.excludeAvailability,
                                        },
                                        opt.key,
                                    );
                                    const count = result?.availabilityCounts[opt.key]?.availableCount ?? 0;
                                    return (
                                        <CodexExplicitTriStateRow
                                            key={opt.key}
                                            label={opt.shortLabel}
                                            fullLabel={opt.label}
                                            groupName="Prime availability filter"
                                            mode={mode}
                                            count={count}
                                            countLoaded={result !== null}
                                            onCycle={(shiftKey) =>
                                                updateAvailabilityMode(opt.key, (cur) =>
                                                    shiftKey ? toggleDirectExcludeMode(cur) : cycleTriStateFilterMode(cur),
                                                )
                                            }
                                            onShortcutExclude={() =>
                                                updateAvailabilityMode(opt.key, toggleDirectExcludeMode)
                                            }
                                            onToggleExplicit={(target) =>
                                                updateAvailabilityMode(opt.key, (cur) =>
                                                    toggleExplicitTriStateMode(cur, target),
                                                )
                                            }
                                        />
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                    <div className="space-y-3 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3 lg:col-span-2 xl:col-span-1">
                        <div className="space-y-1.5">
                            <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-muted)]">
                                Release Verification
                            </div>
                            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Release verification filter">
                                {(
                                    [
                                        { value: "all", label: "All" },
                                        { value: "verified", label: "Verified release" },
                                        { value: "interval", label: "Bounded interval" },
                                        { value: "unverified", label: "Release unverified" },
                                    ] as ReadonlyArray<{ value: CodexReleaseStatusFilter; label: string }>
                                ).map((opt) => (
                                    <FilterChoicePill
                                        key={opt.value}
                                        label={opt.label}
                                        active={queryState.releaseStatus === opt.value}
                                        onClick={() =>
                                            applyQueryState((prev) => ({ ...prev, releaseStatus: opt.value }), "push")
                                        }
                                    />
                                ))}
                            </div>
                        </div>

                        <div className="space-y-1.5 border-t border-[color:var(--wf-border-subtle)] pt-2.5">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-muted)]">
                                    Family Grouping
                                </span>
                                <FilterChoicePill
                                    label="Group related items"
                                    active={queryState.groupRelated}
                                    onClick={() =>
                                        applyQueryState(
                                            (prev) => ({ ...prev, groupRelated: !prev.groupRelated }),
                                            "push",
                                        )
                                    }
                                />
                            </div>
                            <p className="text-[11px] text-[color:var(--wf-text-muted)]">
                                Groups variants, blueprints, and parts under their parent family. Context-only parents never inflate result counts or expose actions.
                            </p>
                        </div>
                    </div>
                </div>

                <div className="mt-3 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-muted)]">
                            Category Include / Exclude Controls
                        </span>
                        <span className="text-[11px] text-[color:var(--wf-text-dim)]">
                            Included categories combine with OR; excluded categories are subtracted.
                        </span>
                    </div>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                        {CODEX_CATEGORIES.map((cat) => {
                            const mode = getTriStateValueMode(
                                {
                                    include: queryState.includeCategories,
                                    exclude: queryState.excludeCategories,
                                },
                                cat.key,
                            );
                            const avail = result?.categoryCounts[cat.key]?.availableCount ?? 0;
                            return (
                                <CodexExplicitTriStateRow
                                    key={cat.key}
                                    label={cat.shortLabel}
                                    fullLabel={cat.label}
                                    groupName="category filter"
                                    mode={mode}
                                    count={avail}
                                    countLoaded={result !== null}
                                    onCycle={(shiftKey) =>
                                        updateCategoryMode(cat.key, (cur) =>
                                            shiftKey ? toggleDirectExcludeMode(cur) : cycleTriStateFilterMode(cur),
                                        )
                                    }
                                    onShortcutExclude={() =>
                                        updateCategoryMode(cat.key, toggleDirectExcludeMode)
                                    }
                                    onToggleExplicit={(target) =>
                                        updateCategoryMode(cat.key, (cur) =>
                                            toggleExplicitTriStateMode(cur, target),
                                        )
                                    }
                                />
                            );
                        })}
                    </div>
                </div>
            </section>

            {showOwnershipSummary && result ? (
                <section
                    aria-label="Collection ownership summary"
                    className="border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3.5 py-2.5"
                >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-muted)]">
                                {isReleaseFilterActive ? `${resolvedRelease.chipLabel} Progress` : "Filtered Collection Breakdown"}
                            </span>
                            <span className="rounded-lg border border-[color:var(--wf-success)]/35 bg-[color:var(--wf-success-soft)] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[color:var(--wf-success)]">
                                {result.ownershipCounts.owned.toLocaleString()} Owned
                            </span>
                            <span className="rounded-lg border border-[color:var(--wf-warning)]/35 bg-[color:var(--wf-warning-soft)] px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[color:var(--wf-warning)]">
                                {result.ownershipCounts.missing.toLocaleString()} Confirmed Missing
                            </span>
                            {result.ownershipCounts.unknown > 0 ? (
                                <span className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                                    {result.ownershipCounts.unknown.toLocaleString()} Unknown Ownership
                                </span>
                            ) : null}
                            {result.ownershipCounts.untracked > 0 ? (
                                <span className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[color:var(--wf-text-dim)]">
                                    {result.ownershipCounts.untracked.toLocaleString()} Untracked Cosmetics
                                </span>
                            ) : null}
                        </div>

                        <div className="text-xs text-[color:var(--wf-text-muted)]">
                            {result.ownershipCounts.durableCompletionPercent !== null ? (
                                <span>
                                    <strong className="font-semibold text-[color:var(--wf-text-strong)]">
                                        Equipment, Mods &amp; Arcanes:
                                    </strong>{" "}
                                    <span className="font-mono tabular-nums text-[color:var(--wf-accent-text)]">
                                        {result.ownershipCounts.durableOwned.toLocaleString()}/
                                        {result.ownershipCounts.durableDenominator.toLocaleString()} (
                                        {result.ownershipCounts.durableCompletionPercent}%)
                                    </span>{" "}
                                    <span className="text-[11px] text-[color:var(--wf-text-dim)]">
                                        (excludes resources, blueprints &amp; cosmetics)
                                    </span>
                                </span>
                            ) : (
                                <span className="text-[11px] text-[color:var(--wf-text-dim)]">
                                    Equipment, Mods &amp; Arcanes completion % requires confirmed ownership data in view
                                </span>
                            )}
                        </div>
                    </div>

                    <div
                        role="group"
                        aria-label="Collection progress category shortcuts"
                        className="mt-1.5 flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:mt-2 sm:flex-wrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                    >
                        {CODEX_CATEGORIES.map((cat) => {
                            const bucket = result.categoryCounts[cat.key]!;
                            const durable = isDurableCollectionCategory(cat.key);
                            const knownDenom = bucket.owned + bucket.missing;
                            const mode = getTriStateValueMode(
                                {
                                    include: queryState.includeCategories,
                                    exclude: queryState.excludeCategories,
                                },
                                cat.key,
                            );
                            const countText =
                                durable && knownDenom > 0
                                    ? `${bucket.owned}/${knownDenom}`
                                    : bucket.matchedCount.toLocaleString();
                            return (
                                <CodexTriStateBubble
                                    key={cat.key}
                                    label={cat.shortLabel}
                                    fullLabel={cat.label}
                                    groupName="progress category shortcut"
                                    mode={mode}
                                    countText={countText}
                                    rawCount={bucket.availableCount}
                                    isZeroDimmed={bucket.availableCount === 0}
                                    compact
                                    onActivate={(shiftKey) =>
                                        updateCategoryMode(cat.key, (cur) =>
                                            shiftKey ? toggleDirectExcludeMode(cur) : cycleTriStateFilterMode(cur),
                                        )
                                    }
                                    onShortcutExclude={() =>
                                        updateCategoryMode(cat.key, toggleDirectExcludeMode)
                                    }
                                />
                            );
                        })}
                    </div>
                </section>
            ) : null}
        </>
    );

    return (
        <section aria-labelledby="codex-page-title" className="flex min-h-0 flex-1 flex-col gap-2 lg:h-full">
            <WorkspaceCommandBar className="shrink-0 space-y-2 p-2 sm:p-2.5">
                <div className="space-y-1.5 px-1">
                    <div className="flex min-h-11 sm:min-h-8 items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                            <h1
                                id="codex-page-title"
                                className="shrink-0 text-lg font-semibold tracking-tight text-[color:var(--wf-text-strong)] sm:text-xl"
                            >
                                Codex
                            </h1>
                            <span
                                role="status"
                                aria-live="polite"
                                aria-atomic="true"
                                className="min-w-0 truncate rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-0.5 text-xs tabular-nums text-[color:var(--wf-text-muted)]"
                            >
                                {result ? (
                                    <>
                                        {result.totalMatchingCount.toLocaleString()}{" "}
                                        {result.totalMatchingCount === 1 ? "collectible" : "collectibles"}
                                        {(result.effectiveSort === "newest" || result.effectiveSort === "oldest") &&
                                        result.unverifiedChronologyCount > 0
                                            ? ` · ${result.verifiedChronologyCount.toLocaleString()} exact · ${result.unverifiedChronologyCount.toLocaleString()} ${result.precisionCounts.interval > 0 ? "bounded/unverified" : "release-unverified"} at end`
                                            : ""}
                                    </>
                                ) : (
                                    "Loading…"
                                )}
                                {isRefreshing ? " · updating…" : ""}
                            </span>
                        </div>

                        <button
                            type="button"
                            aria-expanded={mobileWorkspacesOpen}
                            onClick={() => setMobileWorkspacesOpen((v) => !v)}
                            className="touch-manipulation inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-text)] sm:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            <span>Workspaces</span>
                            <span aria-hidden="true" className="text-[10px] text-[color:var(--wf-text-dim)]">
                                {mobileWorkspacesOpen ? "▴" : "▾"}
                            </span>
                        </button>

                        <nav
                            aria-label="Specialist catalog workspaces"
                            className="hidden shrink-0 items-center gap-1.5 sm:flex"
                        >
                        <span className="shrink-0 text-[11px] font-medium text-[color:var(--wf-text-dim)]">
                            Open workspace:
                        </span>
                        {(
                            [
                                { page: "inventory" as PageKey, label: "Inventory" },
                                { page: "mods" as PageKey, label: "Mods" },
                                { page: "arcanes" as PageKey, label: "Arcanes" },
                            ] as const
                        ).map((ws) => (
                            <button
                                key={ws.page}
                                type="button"
                                onClick={() => navigateToWorkspace(ws.page)}
                                className="inline-flex min-h-11 sm:min-h-8 shrink-0 items-center gap-1 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-accent-border)] hover:text-[color:var(--wf-accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                <span>{ws.label}</span>
                                <span aria-hidden="true" className="text-[10px] text-[color:var(--wf-text-dim)]">
                                    →
                                </span>
                            </button>
                        ))}
                        <button
                            type="button"
                            onClick={() => navigateToWorkspace("starchart")}
                            title="Open Star Chart mission map & nodes"
                            className="inline-flex min-h-11 sm:min-h-8 shrink-0 items-center gap-1 rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] bg-transparent px-2.5 py-1 text-xs font-medium text-[color:var(--wf-text-muted)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            <span>Star Chart</span>
                            <span aria-hidden="true" className="text-[10px] text-[color:var(--wf-text-dim)]">
                                ↗
                            </span>
                        </button>
                        </nav>
                    </div>

                    {mobileWorkspacesOpen ? (
                        <nav
                            aria-label="Specialist catalog workspaces"
                            className="flex max-w-full items-center gap-1.5 overflow-x-auto pt-0.5 sm:hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                        >
                            <span className="shrink-0 text-[11px] font-medium text-[color:var(--wf-text-dim)]">
                                Open workspace:
                            </span>
                            {(
                                [
                                    { page: "inventory" as PageKey, label: "Inventory" },
                                    { page: "mods" as PageKey, label: "Mods" },
                                    { page: "arcanes" as PageKey, label: "Arcanes" },
                                ] as const
                            ).map((ws) => (
                                <button
                                    key={ws.page}
                                    type="button"
                                    onClick={() => navigateToWorkspace(ws.page)}
                                    className="touch-manipulation inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-accent-border)] hover:text-[color:var(--wf-accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    <span>{ws.label}</span>
                                    <span aria-hidden="true" className="text-[10px] text-[color:var(--wf-text-dim)]">
                                        →
                                    </span>
                                </button>
                            ))}
                            <button
                                type="button"
                                onClick={() => navigateToWorkspace("starchart")}
                                title="Open Star Chart mission map & nodes"
                                className="touch-manipulation inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] bg-transparent px-2.5 py-1 text-xs font-medium text-[color:var(--wf-text-muted)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                <span>Star Chart</span>
                                <span aria-hidden="true" className="text-[10px] text-[color:var(--wf-text-dim)]">
                                    ↗
                                </span>
                            </button>
                        </nav>
                    ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <CodexSearchBox
                        ref={searchBoxRef}
                        committedQuery={queryState.q}
                        inputRef={searchInputRef}
                        onCommitQuery={handleCommitSearchQuery}
                    />

                    <CodexReleasePicker
                        value={queryState.releaseFilter}
                        onChange={(nextFilter) =>
                            applyQueryState((prev) => ({ ...prev, releaseFilter: nextFilter }), "push")
                        }
                    />

                    <button
                        type="button"
                        aria-expanded={filtersExpanded}
                        aria-controls={filtersPanelId}
                        onClick={() => setFiltersExpanded((open) => !open)}
                        className={[
                            "touch-manipulation inline-flex min-h-11 sm:min-h-9 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                            filtersExpanded || advancedFilterBadgeCount > 0
                                ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)]",
                        ].join(" ")}
                    >
                        <span>Filters</span>
                        <span className="rounded-full bg-[color:var(--wf-surface-1)] px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                            {advancedFilterBadgeCount}
                        </span>
                    </button>

                    {!isReleaseFilterActive ? (
                        <button
                            type="button"
                            aria-pressed={showOwnershipStripManual}
                            onClick={() => setShowOwnershipStripManual((v) => !v)}
                            className={[
                                "touch-manipulation inline-flex min-h-11 sm:min-h-9 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11 items-center rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                showOwnershipStripManual
                                    ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]",
                            ].join(" ")}
                        >
                            Progress
                        </button>
                    ) : null}

                    <label className="inline-flex items-center gap-1.5 text-xs text-[color:var(--wf-text-muted)]">
                        <span className="sr-only">Sort Codex collectibles</span>
                        <select
                            aria-label="Sort Codex collectibles"
                            value={queryState.sort}
                            onChange={(e) =>
                                applyQueryState(
                                    (prev) => ({ ...prev, sort: e.target.value as CodexSortKey }),
                                    "push",
                                )
                            }
                            className="min-h-11 sm:min-h-9 [@media(pointer:coarse)]:min-h-11 max-w-[8.5rem] sm:max-w-none truncate rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 sm:px-2.5 text-xs font-medium text-[color:var(--wf-text-strong)] focus:border-[color:var(--wf-accent-border)] focus:outline-none focus:ring-2 focus:ring-[color:var(--wf-focus-ring)]"
                        >
                            <option value="auto">
                                Auto ({queryState.q.trim() ? "Best match" : "Newest added"})
                            </option>
                            <option value="newest">Newest added</option>
                            <option value="oldest">Oldest added</option>
                            <option value="az">Name A–Z</option>
                            <option value="za">Name Z–A</option>
                            <option value="relevance">Relevance</option>
                        </select>
                    </label>

                    <WorkspaceSegmented className="!p-0.5">
                        <WorkspaceSegmentedButton
                            active={queryState.view === "grid"}
                            onClick={() => handleViewChange("grid")}
                            className="min-h-11 sm:min-h-8 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11 !px-2.5"
                        >
                            Grid
                        </WorkspaceSegmentedButton>
                        <WorkspaceSegmentedButton
                            active={queryState.view === "list"}
                            onClick={() => handleViewChange("list")}
                            className="min-h-11 sm:min-h-8 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11 !px-2.5"
                        >
                            List
                        </WorkspaceSegmentedButton>
                    </WorkspaceSegmented>
                </div>

                <div className="flex items-center justify-between gap-2 px-0.5 text-[11px] text-[color:var(--wf-text-dim)]">
                    <span className="min-w-0 truncate">
                        Tap or press once to include (+), again to exclude (−), once more to clear · Shift+Click excludes directly
                    </span>
                </div>

                <div
                    role="group"
                    aria-label="Filter current Codex results by collectible category"
                    className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                >
                    <button
                        type="button"
                        aria-pressed={
                            queryState.includeCategories.length === 0 &&
                            queryState.excludeCategories.length === 0
                        }
                        onClick={() =>
                            applyQueryState(
                                (prev) => ({ ...prev, includeCategories: [], excludeCategories: [] }),
                                "push",
                            )
                        }
                        className={[
                            "touch-manipulation inline-flex min-h-11 sm:min-h-8 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11 shrink-0 items-center rounded-xl border px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                            queryState.includeCategories.length === 0 &&
                            queryState.excludeCategories.length === 0
                                ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)]",
                        ].join(" ")}
                    >
                        All types
                    </button>

                    {CODEX_CATEGORIES.map((cat) => {
                        const mode = getTriStateValueMode(
                            {
                                include: queryState.includeCategories,
                                exclude: queryState.excludeCategories,
                            },
                            cat.key,
                        );
                        const availCount = result?.categoryCounts[cat.key]?.availableCount ?? 0;

                        return (
                            <CodexTriStateBubble
                                key={cat.key}
                                label={cat.shortLabel}
                                fullLabel={cat.label}
                                groupName="category filter"
                                mode={mode}
                                countText={result ? availCount.toLocaleString() : "·"}
                                rawCount={result ? availCount : null}
                                isZeroDimmed={result !== null && availCount === 0}
                                onActivate={(shiftKey) =>
                                    updateCategoryMode(cat.key, (cur) =>
                                        shiftKey ? toggleDirectExcludeMode(cur) : cycleTriStateFilterMode(cur),
                                    )
                                }
                                onShortcutExclude={() =>
                                    updateCategoryMode(cat.key, toggleDirectExcludeMode)
                                }
                            />
                        );
                    })}
                </div>

                <CodexSummaryAndCueStrip
                    chips={activeFilterChips}
                    onRemoveChip={handleRemoveFilterChip}
                    onClearAllFilters={clearAllFilters}
                    activeVisibleBatchCount={activeVisibleBatchCids.length}
                    visibleMissingCount={visibleMissingEligibleCount}
                    allVisibleBatchSelected={allVisibleBatchSelected}
                    onToggleSelectVisibleBatch={toggleSelectVisibleBatch}
                    allMatchingMissingCount={allMatchingMissingCount}
                    bulkLoading={bulkPreviewState.loading}
                    onOpenAllMatchingMissingPreview={() => void openBulkGoalsPreview("all_matching_missing")}
                />
            </WorkspaceCommandBar>

            <div className={[COLLECTION_LEDGER_SHELL_CLASS, "relative"].join(" ")}>
                <CodexResultViews
                    ref={resultViewsRef}
                    rows={result?.rows ?? []}
                    viewMode={queryState.view}
                    verifiedChronologyCount={result?.verifiedChronologyCount ?? 0}
                    unverifiedChronologyCount={result?.unverifiedChronologyCount ?? 0}
                    selectedCids={effectiveSelectedCids}
                    hasFloatingSelectionBar={effectiveSelectedCids.size > 0}
                    onToggleSelectCid={onToggleSelectCid}
                    onInspectEntry={handleInspectEntry}
                    onAddGoal={handleAddSingleGoal}
                    onScrollPositionChange={handleScrollPositionChange}
                    onVisibleMissingCidsChange={setVisibleMissingCids}
                    onVisibleSelectableCidsChange={setVisibleSelectableCids}
                    topContent={scrollSurfaceTopContent}
                    emptyOrStatusContent={emptyOrStatusContent}
                />

                {effectiveSelectedCids.size > 0 ? (
                    <div
                        role="region"
                        aria-label="Selected collectibles actions"
                        className="pointer-events-none fixed inset-x-3 bottom-[4.5rem] z-30 flex justify-center lg:absolute lg:inset-x-0 lg:bottom-3 lg:px-3"
                    >
                        <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2 rounded-2xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-dialog)]/95 px-3.5 py-2 shadow-[var(--wf-shadow-overlay)] backdrop-blur-md">
                            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-1 font-mono text-xs font-semibold tabular-nums text-[color:var(--wf-accent-text)]">
                                <span>{effectiveSelectedCids.size.toLocaleString()} selected</span>
                            </span>

                            {activeVisibleBatchCids.length > 0 ? (
                                <button
                                    type="button"
                                    onClick={toggleSelectVisibleBatch}
                                    className="min-h-11 sm:min-h-8 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    {allVisibleBatchSelected
                                        ? `Deselect visible (${activeVisibleBatchCids.length})`
                                        : `Select visible (${activeVisibleBatchCids.length})`}
                                </button>
                            ) : null}

                            <button
                                type="button"
                                onClick={clearSelection}
                                className="min-h-11 sm:min-h-8 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-text-muted)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                Clear selection
                            </button>

                            <button
                                type="button"
                                disabled={bulkPreviewState.loading}
                                onClick={() => void openBulkGoalsPreview("selected")}
                                className="min-h-11 sm:min-h-8 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] px-3.5 py-1 text-xs font-semibold text-[color:var(--wf-selection-text)] transition-colors hover:border-[color:var(--wf-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                {bulkPreviewState.loading
                                    ? "Preparing preview…"
                                    : `Preview Goals for Selected (${effectiveSelectedCids.size.toLocaleString()})`}
                            </button>
                        </div>
                    </div>
                ) : null}
            </div>

            <CodexBulkGoalsModal
                open={bulkPreviewState.open}
                preview={liveBulkPreview}
                contextLabel={isReleaseFilterActive ? resolvedRelease.chipLabel : "Filtered Codex"}
                onCancel={() =>
                    setBulkPreviewState((prev) => ({
                        ...prev,
                        open: false,
                    }))
                }
                onConfirm={handleConfirmBulkGoals}
            />
        </section>
    );
}
