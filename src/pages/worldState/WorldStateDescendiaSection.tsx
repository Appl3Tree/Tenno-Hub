import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { buildRouteHash, parseRouteHash } from "../../app/routeHash";
import { CatalogThumb } from "../../components/media/CatalogThumb";
import {
    WorkspaceAction,
    WorkspacePanel,
    WorkspacePillButton,
    WorkspaceSegmented,
    WorkspaceSegmentedButton,
} from "../../components/workspace/WorkspaceChrome";
import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import { getLoadedInventoryMeta, loadInventoryMeta } from "../../domain/catalog/inventoryMetaLoader";
import { PR } from "../../domain/ids/prereqIds";
import { deriveCompletedMap } from "../../domain/logic/syndicatePrereqs";
import {
    buildSearchDetailHash,
    parseSearchDetailHash,
    type SearchDetailRef,
} from "../../domain/search/searchDetailHash";
import { getSearchDetailRefForCatalogId } from "../../domain/search/catalogDetailRef";
import { openSearchDetailFromWorkspace } from "../../domain/search/searchDetailNavigation";
import type { SyndicateState } from "../../domain/types";
import {
    DESCENDIA_EVIDENCE_SOURCES,
    DESCENDIA_FLOOR_REWARD_TIERS,
    EXPECTED_DESCENDIA_FLOOR_COUNT,
    type DescendiaFloorRewardTier,
    type NormalizedDescendiaFloor,
    type NormalizedDescendiaRotation,
} from "../../domain/worldState/descendiaData";
import { useFarmingPlannerPreferences } from "../../lib/farmingPlannerPreferences";
import { useWorldStateNow } from "../../lib/useWorldStateData";
import { descendiaCompletionKey, getDescendiaRotationToken } from "../../lib/worldStateCache";
import { useTrackerStore } from "../../store/store";

export interface WorldStateDescendiaSectionProps {
    rotation: NormalizedDescendiaRotation;
    now: number;
    fetchedAt: number | null;
    initialFloor?: number | null;
    /** Star Chart supplies its shared difficulty; World State keeps local controls. */
    steelPathMode?: boolean;
    spoilersRevealed?: boolean;
}

type DescendiaDifficulty = "normal" | "sp";
type ChapterFilter = "all" | 1 | 2 | 3;

interface DescendiaSessionUiState {
    difficulty: DescendiaDifficulty;
    chapterFilter: ChapterFilter;
    expandedFloors: number[];
    spoilerRevealed: boolean;
    activeFloor: number | null;
    scrollTop: number | null;
    rotationId: string | null;
}

const SESSION_STORAGE_KEY = "tenno_descendia_ui_v1";
const EMPTY_BOOL_RECORD: Record<string, boolean> = {};
const EMPTY_NUM_RECORD: Record<string, number> = {};
const EMPTY_SYNDICATES: SyndicateState[] = [];
const EMPTY_ACTIVITY_KEYS: string[] = [];

const CHECKPOINT_DEFINITIONS: ReadonlyArray<{
    floor: 7 | 14 | 21;
    shortLabel: string;
    nextCheckpointLabel: string;
    chapterLabel: string;
}> = [
    {
        floor: 7,
        shortLabel: "Marie · Fl. 7",
        nextCheckpointLabel: "Marie's Sanctuary · Floor 7",
        chapterLabel: "Ch. I (1–7 · Marie)",
    },
    {
        floor: 14,
        shortLabel: "Lyon · Fl. 14",
        nextCheckpointLabel: "Lyon's Sanctuary · Floor 14",
        chapterLabel: "Ch. II (8–14 · Lyon)",
    },
    {
        floor: 21,
        shortLabel: "Roathe · Fl. 21",
        nextCheckpointLabel: "Roathe's Oblivion · Floor 21",
        chapterLabel: "Ch. III (15–21 · Roathe)",
    },
];

const BASE_FLOOR_SPOILS: ReadonlyArray<{ name: string; catalogQuery: string; chanceLabel: string }> = [
    { name: "Ignia", catalogQuery: "Ignia", chanceLabel: "Precipice drop" },
    { name: "Maphica", catalogQuery: "Maphica", chanceLabel: "Precipice drop" },
];

const resolvedRewardRefCache = new Map<string, SearchDetailRef>();

function resolveCatalogDetailRef(query: string): SearchDetailRef | null {
    const trimmed = query.trim();
    if (!trimmed) return null;

    const cached = resolvedRewardRefCache.get(trimmed);
    if (cached) return cached;

    const lower = trimmed.toLowerCase();
    const candidates = FULL_CATALOG.nameIndex[lower] ?? [];
    if (candidates.length > 0) {
        const preferred =
            candidates.find((id) => !id.includes("/Lotus/StoreItems/") && id.startsWith("items:"))
            ?? candidates.find((id) => !id.includes("/Lotus/StoreItems/"))
            ?? candidates[0];
        if (preferred) {
            const ref = getSearchDetailRefForCatalogId(preferred as CatalogId);
            if (ref) {
                resolvedRewardRefCache.set(trimmed, ref);
                return ref;
            }
        }
    }

    if (lower.endsWith(" blueprint")) {
        const baseName = trimmed.slice(0, -" blueprint".length).trim();
        const fallbackRef = resolveCatalogDetailRef(baseName);
        if (fallbackRef) {
            resolvedRewardRefCache.set(trimmed, fallbackRef);
            return fallbackRef;
        }
    }

    for (const [nameKey, ids] of Object.entries(FULL_CATALOG.nameIndex)) {
        if (!nameKey.includes(lower) || ids.length === 0) continue;
        const preferred =
            ids.find((id) => !id.includes("/Lotus/StoreItems/") && id.startsWith("items:"))
            ?? ids.find((id) => !id.includes("/Lotus/StoreItems/"))
            ?? ids[0];
        if (preferred) {
            const ref = getSearchDetailRefForCatalogId(preferred as CatalogId);
            if (ref) {
                resolvedRewardRefCache.set(trimmed, ref);
                return ref;
            }
        }
    }

    return null;
}

function resolveDescendiaRewardCatalogId(
    catalogQuery: string,
    detailRef: SearchDetailRef | null,
): string | undefined {
    const lowerQuery = catalogQuery.trim().toLowerCase();
    if (/\brifle riven/i.test(lowerQuery)) {
        return "rivens:/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare";
    }
    if (/\bmelee riven/i.test(lowerQuery)) {
        return "rivens:/Lotus/Upgrades/Mods/Randomized/PlayerMeleeWeaponRandomModRare";
    }
    if (!detailRef) return undefined;
    const prefix = detailRef.kind === "mod" ? "mods" : "items";
    let path = detailRef.id;
    if (lowerQuery.endsWith(" blueprint") && !/Blueprint$/i.test(path)) {
        path = /Component$/i.test(path)
            ? path.replace(/Component$/i, "Blueprint")
            : `${path}Blueprint`;
    }
    return `${prefix}:${path}`;
}

function readSessionUiState(): DescendiaSessionUiState {
    const defaults: DescendiaSessionUiState = {
        difficulty: "normal",
        chapterFilter: "all",
        expandedFloors: [],
        spoilerRevealed: false,
        activeFloor: null,
        scrollTop: null,
        rotationId: null,
    };
    if (typeof window === "undefined") return defaults;
    try {
        const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
        if (!raw) return defaults;
        const parsed = JSON.parse(raw) as Partial<DescendiaSessionUiState>;
        const difficulty: DescendiaDifficulty = parsed.difficulty === "sp" ? "sp" : "normal";
        const chapterFilter: ChapterFilter =
            parsed.chapterFilter === 1 || parsed.chapterFilter === 2 || parsed.chapterFilter === 3
                ? parsed.chapterFilter
                : "all";
        const expandedFloors = Array.isArray(parsed.expandedFloors)
            ? parsed.expandedFloors.filter(
                (idx): idx is number => typeof idx === "number" && Number.isInteger(idx) && idx >= 1 && idx <= 21,
            )
            : [];
        const activeFloor =
            typeof parsed.activeFloor === "number"
            && Number.isInteger(parsed.activeFloor)
            && parsed.activeFloor >= 1
            && parsed.activeFloor <= 21
                ? parsed.activeFloor
                : null;
        const scrollTop =
            typeof parsed.scrollTop === "number" && Number.isFinite(parsed.scrollTop) && parsed.scrollTop >= 0
                ? parsed.scrollTop
                : null;
        return {
            difficulty,
            chapterFilter,
            expandedFloors,
            spoilerRevealed: parsed.spoilerRevealed === true,
            activeFloor,
            scrollTop,
            rotationId: typeof parsed.rotationId === "string" ? parsed.rotationId : null,
        };
    } catch {
        return defaults;
    }
}

function writeSessionUiState(next: DescendiaSessionUiState): void {
    if (typeof window === "undefined") return;
    try {
        window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(next));
    } catch {
        // Ignore storage quota or restricted sessionStorage environments.
    }
}

function parseDescendiaFloorFromHash(hash: string): number | null {
    if (!hash || hash.startsWith("#search-detail")) return null;
    const queryIdx = hash.indexOf("?");
    if (queryIdx < 0) return null;
    const params = new URLSearchParams(hash.slice(queryIdx + 1));
    const rawFloor = params.get("floor");
    if (!rawFloor) return null;
    const num = Number(rawFloor);
    if (!Number.isInteger(num) || num < 1 || num > EXPECTED_DESCENDIA_FLOOR_COUNT) return null;
    return num;
}

function formatResetCountdown(expiryIso: string, nowMs: number): { label: string; isExpired: boolean } {
    if (!expiryIso) return { label: "Reset schedule unavailable", isExpired: false };
    const expiryMs = Date.parse(expiryIso);
    if (!Number.isFinite(expiryMs)) return { label: "Reset schedule unavailable", isExpired: false };
    const remainingMs = expiryMs - nowMs;
    if (remainingMs <= 0) {
        return { label: "Reset window elapsed — awaiting fresh weekly feed", isExpired: true };
    }
    const totalSec = Math.floor(remainingMs / 1000);
    const days = Math.floor(totalSec / 86_400);
    const hours = Math.floor((totalSec % 86_400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (days > 0) return { label: `${days}d ${String(hours).padStart(2, "0")}h ${String(mins).padStart(2, "0")}m`, isExpired: false };
    if (hours > 0) return { label: `${hours}h ${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`, isExpired: false };
    return { label: `${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`, isExpired: false };
}

const DescendiaResetBadge = React.memo(function DescendiaResetBadge({ expiry, variant }: {
    expiry: string;
    variant: "pulse" | "preview" | "full";
}) {
    const now = useWorldStateNow();
    const { label, isExpired } = formatResetCountdown(expiry, now);
    if (variant === "pulse") {
        return <span className="shrink-0 font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">{label}</span>;
    }
    if (variant === "preview") {
        return (
            <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1 font-mono text-xs tabular-nums text-[color:var(--wf-text-muted)]">
                {isExpired ? label : `Resets in ${label}`}
            </span>
        );
    }
    return (
        <div className={[
            "rounded-xl border px-3 py-1.5 font-mono text-xs font-semibold tabular-nums",
            isExpired
                ? "border-[color:var(--wf-warning)]/50 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]"
                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-strong)]",
        ].join(" ")}>
            {isExpired ? label : `Weekly reset in ${label}`}
        </div>
    );
});

function formatFetchAge(fetchedAt: number | null, nowMs: number): { text: string; isStale: boolean } {
    if (fetchedAt === null || !Number.isFinite(fetchedAt)) {
        return { text: "Snapshot fetch time unavailable", isStale: false };
    }
    const ageMs = Math.max(0, nowMs - fetchedAt);
    const mins = Math.floor(ageMs / 60_000);
    const isStale = ageMs > 15 * 60_000;
    if (mins < 1) return { text: "Fetched just now", isStale };
    if (mins < 60) return { text: `Fetched ${mins}m ago`, isStale };
    const hours = Math.floor(mins / 60);
    const remMins = mins % 60;
    return { text: remMins > 0 ? `Fetched ${hours}h ${remMins}m ago` : `Fetched ${hours}h ago`, isStale };
}

function getNextCadenceRewardFloor(floorIndex: number): { floorIndex: number; tier: DescendiaFloorRewardTier } | null {
    for (let candidate = floorIndex + 1; candidate <= EXPECTED_DESCENDIA_FLOOR_COUNT; candidate += 1) {
        const tier = DESCENDIA_FLOOR_REWARD_TIERS[candidate];
        if (tier) return { floorIndex: candidate, tier };
    }
    return null;
}

function getScrollContainer(el: HTMLElement | null): HTMLElement | null {
    if (typeof document === "undefined") return null;
    return (el?.closest("main.wf-workspace") as HTMLElement | null)
        ?? (document.querySelector("main.wf-workspace") as HTMLElement | null);
}

function readCurrentScrollTop(el: HTMLElement | null): number {
    const container = getScrollContainer(el);
    if (container) return container.scrollTop;
    if (typeof window !== "undefined") return window.scrollY;
    return 0;
}

function restoreScrollTop(el: HTMLElement | null, scrollTop: number): void {
    const container = getScrollContainer(el);
    if (container) {
        container.scrollTop = scrollTop;
        return;
    }
    if (typeof window !== "undefined") {
        window.scrollTo({ top: scrollTop, behavior: "auto" });
    }
}

function scrollFloorRowIntoView(
    rootEl: HTMLElement | null,
    expandButtons: Map<number, HTMLButtonElement>,
    floorNumber: number,
    shouldFocus: boolean,
): void {
    if (typeof window === "undefined") return;
    window.requestAnimationFrame(() => {
        const row = rootEl?.querySelector<HTMLElement>(`[data-descendia-floor="${floorNumber}"]`);
        if (row) {
            const prefersReducedMotion =
                typeof window.matchMedia === "function"
                && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            row.scrollIntoView({
                behavior: prefersReducedMotion ? "auto" : "smooth",
                block: "nearest",
            });
        }
        if (shouldFocus) {
            expandButtons.get(floorNumber)?.focus({ preventScroll: true });
        }
    });
}

function useDescendiaAccessState() {
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const completedBase = useTrackerStore((s) => s.state.prereqs?.completed ?? EMPTY_BOOL_RECORD);
    const syndicates = useTrackerStore((s) => s.state.syndicates ?? EMPTY_SYNDICATES);
    const masteryRank = useTrackerStore((s) => s.state.player?.masteryRank ?? null);
    const nodeCompleted = useTrackerStore((s) => s.state.missions?.nodeCompleted ?? EMPTY_BOOL_RECORD);
    const steelPathNodeCompleted = useTrackerStore((s) => s.state.missions?.steelPathNodeCompleted ?? EMPTY_BOOL_RECORD);
    const railjackIntrinsics = useTrackerStore((s) => s.state.intrinsics?.railjack ?? EMPTY_NUM_RECORD);
    const inventoryCounts = useTrackerStore((s) => s.state.inventory?.counts ?? EMPTY_NUM_RECORD);
    const accountObservations = useTrackerStore((s) => s.state.accountObservations);
    const masteredItems = useTrackerStore((s) => s.state.mastery?.mastered ?? EMPTY_BOOL_RECORD);

    const completedMap = useMemo(
        () =>
            deriveCompletedMap(
                completedBase,
                syndicates,
                masteryRank,
                nodeCompleted,
                railjackIntrinsics,
                inventoryCounts,
                accountObservations,
                steelPathNodeCompleted,
                undefined,
                masteredItems,
            ),
        [
            completedBase,
            syndicates,
            masteryRank,
            nodeCompleted,
            railjackIntrinsics,
            inventoryCounts,
            accountObservations,
            steelPathNodeCompleted,
            masteredItems,
        ],
    );

    const hasOldPeace = Boolean(completedMap[PR.THE_OLD_PEACE]);
    const hasTeacher = Boolean(completedMap[PR.THE_TEACHER]);
    const hasSteelPath = Boolean(completedMap[PR.ACTIVITY_STEEL_PATH]);

    return {
        spoilerProtection,
        hasOldPeace,
        hasTeacher,
        hasSteelPath,
        isSpoilerGated: spoilerProtection && !hasOldPeace,
    };
}

function authorityBadgeLabel(authority: (typeof DESCENDIA_EVIDENCE_SOURCES)[number]["authority"]): string {
    switch (authority) {
        case "digital_extremes":
            return "Digital Extremes";
        case "public_export":
            return "DE Public Export";
        case "warframe_wiki":
            return "Warframe Wiki";
        case "wfcd":
            return "WFCD Parser";
    }
}

export function DescendiaPulseSummaryCard(props: {
    rotation: NormalizedDescendiaRotation;
    onOpenFullDescendia: (floorIndex?: number) => void;
}): React.JSX.Element {
    const { rotation, onOpenFullDescendia } = props;
    const { isSpoilerGated } = useDescendiaAccessState();
    const [spoilerRevealed, setSpoilerRevealed] = useState<boolean>(() => readSessionUiState().spoilerRevealed);

    const doneList = useTrackerStore((s) => s.state.worldState?.doneWorldStateActivityInstances ?? EMPTY_ACTIVITY_KEYS);
    const doneSet = useMemo(() => new Set(doneList), [doneList]);
    const rotationToken = useMemo(() => getDescendiaRotationToken(rotation), [rotation]);

    const countCheckpoints = (diff: DescendiaDifficulty): { count: number; full: boolean } => {
        const full = doneSet.has(descendiaCompletionKey(rotationToken, diff, "full"));
        if (full) return { count: 3, full: true };
        let count = 0;
        for (const cp of [7, 14, 21] as const) {
            if (doneSet.has(descendiaCompletionKey(rotationToken, diff, cp))) count += 1;
        }
        return { count, full: false };
    };

    const normalProg = countCheckpoints("normal");
    const spProg = countCheckpoints("sp");

    if (isSpoilerGated && !spoilerRevealed) {
        return (
            <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                <div className="flex items-start justify-between gap-2">
                    <div>
                        <div className="text-xs font-semibold text-[color:var(--wf-text-strong)]">The Descendia</div>
                        <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                            Weekly {rotation.expectedFloorCount}-Infernum descent · Spoiler-protected
                        </div>
                    </div>
                    <DescendiaResetBadge expiry={rotation.expiry} variant="pulse" />
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-[color:var(--wf-text-dim)]">
                    Complete The Old Peace quest to unlock Dark Refractory, or opt in via Mission Preview after The Teacher.
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => {
                            const current = readSessionUiState();
                            writeSessionUiState({ ...current, spoilerRevealed: true });
                            setSpoilerRevealed(true);
                        }}
                        className="inline-flex min-h-11 items-center rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1.5 text-[11px] font-medium text-[color:var(--wf-text)] transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-8"
                    >
                        Reveal preview
                    </button>
                    <button
                        type="button"
                        onClick={() => onOpenFullDescendia()}
                        className="inline-flex min-h-11 items-center rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-1.5 text-[11px] font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-selection)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-8"
                    >
                        Open Descendia →
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="rounded-xl border border-[color:var(--wf-accent-border)]/60 bg-[color:var(--wf-surface-soft)] p-3">
            <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-[color:var(--wf-text-strong)]">The Descendia</span>
                        <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                            {rotation.isComplete21FloorSet
                                ? "21 Infernums"
                                : `${rotation.observedFloorCount}/${rotation.expectedFloorCount} Infernums`}
                        </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[color:var(--wf-text-muted)]">
                        <span>
                            Normal: {normalProg.full ? "Complete" : `${normalProg.count}/3 checkpoints`}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                            SP: {spProg.full ? "Complete" : `${spProg.count}/3 checkpoints`}
                        </span>
                    </div>
                </div>
                <DescendiaResetBadge expiry={rotation.expiry} variant="pulse" />
            </div>

            {!rotation.isComplete21FloorSet ? (
                <div className="mt-2 rounded-lg border border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] px-2.5 py-1.5 text-[11px] text-[color:var(--wf-warning)]">
                    Upstream feed reported {rotation.observedFloorCount} of 21 floors ({rotation.missingFloorIndices.length} missing).
                </div>
            ) : null}

            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                {CHECKPOINT_DEFINITIONS.map((cp) => (
                    <button
                        key={cp.floor}
                        type="button"
                        onClick={() => onOpenFullDescendia(cp.floor)}
                        className="inline-flex min-h-11 items-center rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1 text-[11px] font-medium text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-8"
                    >
                        {cp.shortLabel}
                    </button>
                ))}
            </div>

            <div className="mt-2.5 flex items-center justify-between gap-2">
                <button
                    type="button"
                    onClick={() => onOpenFullDescendia()}
                    className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-selection)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-9"
                >
                    Open 21-Infernum Planner →
                </button>
            </div>
        </div>
    );
}

export function WorldStateDescendiaSection(props: WorldStateDescendiaSectionProps): React.JSX.Element {
    const { rotation, now, fetchedAt, initialFloor, steelPathMode, spoilersRevealed } = props;
    const sectionTitleId = useId();
    const rootRef = useRef<HTMLDivElement | null>(null);
    const floorExpandButtonRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
    const wasInSearchDetailRef = useRef<boolean>(
        typeof window !== "undefined" && Boolean(parseSearchDetailHash(window.location.hash)),
    );

    const { hasOldPeace, hasTeacher, hasSteelPath, isSpoilerGated } = useDescendiaAccessState();
    const [inventoryMetaVersion, setInventoryMetaVersion] = useState<number>(() => (getLoadedInventoryMeta() ? 1 : 0));
    const [trackedInitialFloor, setTrackedInitialFloor] = useState<number | null>(
        typeof initialFloor === "number" && initialFloor >= 1 && initialFloor <= 21 ? initialFloor : null,
    );

    useEffect(() => {
        if (getLoadedInventoryMeta()) return;
        let cancelled = false;
        void loadInventoryMeta()
            .then(() => {
                if (!cancelled) {
                    resolvedRewardRefCache.clear();
                    setInventoryMetaVersion((v) => v + 1);
                }
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, []);

    const [uiState, setUiState] = useState<DescendiaSessionUiState>(() => {
        const saved = readSessionUiState();
        const urlFloor = typeof window !== "undefined" ? parseDescendiaFloorFromHash(window.location.hash) : null;
        const targetFloor =
            typeof initialFloor === "number" && initialFloor >= 1 && initialFloor <= 21
                ? initialFloor
                : urlFloor;
        const sameRotation = saved.rotationId === null || saved.rotationId === rotation.id;
        const baseExpanded = sameRotation ? saved.expandedFloors : [];
        const expandedFloors =
            targetFloor !== null && !baseExpanded.includes(targetFloor)
                ? [...baseExpanded, targetFloor]
                : baseExpanded;
        return {
            difficulty: saved.difficulty,
            chapterFilter: targetFloor !== null ? "all" : saved.chapterFilter,
            expandedFloors,
            spoilerRevealed: saved.spoilerRevealed,
            activeFloor: targetFloor ?? (sameRotation ? saved.activeFloor : null),
            scrollTop: sameRotation ? saved.scrollTop : null,
            rotationId: rotation.id,
        };
    });

    const normalizedInitialFloor =
        typeof initialFloor === "number" && initialFloor >= 1 && initialFloor <= 21 ? initialFloor : null;
    if (normalizedInitialFloor !== null && normalizedInitialFloor !== trackedInitialFloor) {
        setTrackedInitialFloor(normalizedInitialFloor);
        setUiState((prev) => ({
            ...prev,
            chapterFilter:
                prev.chapterFilter !== "all"
                && Math.ceil(normalizedInitialFloor / 7) !== prev.chapterFilter
                    ? "all"
                    : prev.chapterFilter,
            expandedFloors: prev.expandedFloors.includes(normalizedInitialFloor)
                ? prev.expandedFloors
                : [...prev.expandedFloors, normalizedInitialFloor],
            activeFloor: normalizedInitialFloor,
        }));
    }

    useEffect(() => {
        writeSessionUiState({
            ...uiState,
            rotationId: rotation.id,
        });
    }, [uiState, rotation.id]);

    useEffect(() => {
        if (normalizedInitialFloor === null) return;
        scrollFloorRowIntoView(rootRef.current, floorExpandButtonRefs.current, normalizedInitialFloor, false);
    }, [normalizedInitialFloor]);

    useEffect(() => {
        if (typeof window === "undefined") return;
        const saved = readSessionUiState();
        const urlFloor = parseDescendiaFloorFromHash(window.location.hash);
        if (urlFloor !== null) {
            scrollFloorRowIntoView(rootRef.current, floorExpandButtonRefs.current, urlFloor, false);
            return;
        }
        if (normalizedInitialFloor !== null) return;
        if (saved.scrollTop !== null && saved.scrollTop > 0 && saved.rotationId === rotation.id) {
            window.requestAnimationFrame(() => {
                restoreScrollTop(rootRef.current, saved.scrollTop!);
            });
        }
    }, [normalizedInitialFloor, rotation.id]);

    useEffect(() => {
        if (typeof window === "undefined") return;
        const handleRouteSync = () => {
            const inSearchDetail = Boolean(parseSearchDetailHash(window.location.hash));
            if (wasInSearchDetailRef.current && !inSearchDetail) {
                const saved = readSessionUiState();
                if (saved.scrollTop !== null) {
                    window.requestAnimationFrame(() => {
                        restoreScrollTop(rootRef.current, saved.scrollTop!);
                    });
                }
            }
            wasInSearchDetailRef.current = inSearchDetail;

            if (!inSearchDetail) {
                const hashFloor = parseDescendiaFloorFromHash(window.location.hash);
                if (hashFloor !== null) {
                    setUiState((prev) => ({
                        ...prev,
                        chapterFilter:
                            prev.chapterFilter !== "all"
                            && Math.ceil(hashFloor / 7) !== prev.chapterFilter
                                ? "all"
                                : prev.chapterFilter,
                        expandedFloors: prev.expandedFloors.includes(hashFloor)
                            ? prev.expandedFloors
                            : [...prev.expandedFloors, hashFloor],
                        activeFloor: hashFloor,
                    }));
                    scrollFloorRowIntoView(rootRef.current, floorExpandButtonRefs.current, hashFloor, false);
                }
            }
        };

        window.addEventListener("hashchange", handleRouteSync);
        window.addEventListener("popstate", handleRouteSync);
        return () => {
            window.removeEventListener("hashchange", handleRouteSync);
            window.removeEventListener("popstate", handleRouteSync);
        };
    }, []);

    const doneList = useTrackerStore((s) => s.state.worldState?.doneWorldStateActivityInstances ?? EMPTY_ACTIVITY_KEYS);
    const setWorldStateActivityInstanceDone = useTrackerStore((s) => s.setWorldStateActivityInstanceDone);
    const doneSet = useMemo(() => new Set(doneList), [doneList]);
    const rotationToken = useMemo(() => getDescendiaRotationToken(rotation), [rotation]);

    const { chapterFilter, expandedFloors, spoilerRevealed, activeFloor } = uiState;
    const difficulty = steelPathMode === undefined ? uiState.difficulty : steelPathMode ? "sp" : "normal";
    const expandedSet = useMemo(() => new Set(expandedFloors), [expandedFloors]);

    const fullRunKey = descendiaCompletionKey(rotationToken, difficulty, "full");
    const isFullRunDone = doneSet.has(fullRunKey);

    const checkpointStatus = useMemo(() => {
        return CHECKPOINT_DEFINITIONS.map((def) => {
            const key = descendiaCompletionKey(rotationToken, difficulty, def.floor);
            const done = isFullRunDone || doneSet.has(key);
            return { ...def, key, done };
        });
    }, [doneSet, difficulty, isFullRunDone, rotationToken]);

    const nextCheckpoint = useMemo(
        () => checkpointStatus.find((cp) => !cp.done) ?? null,
        [checkpointStatus],
    );

    const highestCompletedScope = useMemo(() => {
        if (isFullRunDone) return 21;
        let maxFloor = 0;
        for (let idx = 1; idx <= EXPECTED_DESCENDIA_FLOOR_COUNT; idx += 1) {
            if (doneSet.has(descendiaCompletionKey(rotationToken, difficulty, idx))) {
                maxFloor = idx;
            }
        }
        return maxFloor;
    }, [doneSet, difficulty, isFullRunDone, rotationToken]);

    const floorByIndex = useMemo(() => {
        const map = new Map<number, NormalizedDescendiaFloor>();
        for (const floor of rotation.floors) {
            map.set(floor.index, floor);
        }
        return map;
    }, [rotation.floors]);

    const visibleChapters = useMemo(() => {
        if (chapterFilter === "all") return rotation.chapters;
        return rotation.chapters.filter((ch) => ch.chapter === chapterFilter);
    }, [chapterFilter, rotation.chapters]);

    const allObservedIndices = useMemo(() => rotation.floors.map((f) => f.index), [rotation.floors]);
    const areAllExpanded =
        allObservedIndices.length > 0 && allObservedIndices.every((idx) => expandedSet.has(idx));

    const fetchAge = formatFetchAge(fetchedAt, now);

    const handleToggleFloorExpanded = (floorIndex: number) => {
        setUiState((prev) => {
            const exists = prev.expandedFloors.includes(floorIndex);
            const nextExpanded = exists
                ? prev.expandedFloors.filter((id) => id !== floorIndex)
                : [...prev.expandedFloors, floorIndex].sort((a, b) => a - b);
            return {
                ...prev,
                expandedFloors: nextExpanded,
                activeFloor: floorIndex,
            };
        });
    };

    const handleExpandCollapseAll = () => {
        setUiState((prev) => ({
            ...prev,
            expandedFloors: areAllExpanded ? [] : [...allObservedIndices],
        }));
    };

    const handleJumpToFloor = (floorIndex: number) => {
        if (!floorByIndex.has(floorIndex)) return;
        setUiState((prev) => {
            const targetChapter = Math.ceil(floorIndex / 7) as 1 | 2 | 3;
            const nextChapter: ChapterFilter =
                prev.chapterFilter === "all" || prev.chapterFilter === targetChapter ? prev.chapterFilter : "all";
            const nextExpanded = prev.expandedFloors.includes(floorIndex)
                ? prev.expandedFloors
                : [...prev.expandedFloors, floorIndex].sort((a, b) => a - b);
            return {
                ...prev,
                chapterFilter: nextChapter,
                expandedFloors: nextExpanded,
                activeFloor: floorIndex,
            };
        });
        if (typeof window !== "undefined" && !parseSearchDetailHash(window.location.hash)) {
            const route = parseRouteHash(window.location.hash);
            const inStarChart = steelPathMode !== undefined;
            const params = inStarChart && route?.page === "starchart" ? route.params : new URLSearchParams();
            if (inStarChart) params.set("realm", "dark-refractory");
            else params.set("tab", "descendia");
            params.set("floor", String(floorIndex));
            const nextHash = buildRouteHash(inStarChart ? "starchart" : "world_state", params);
            const currentState =
                window.history.state && typeof window.history.state === "object" ? window.history.state : {};
            window.history.replaceState(
                currentState,
                "",
                `${window.location.pathname}${window.location.search}${nextHash}`,
            );
        }
        scrollFloorRowIntoView(rootRef.current, floorExpandButtonRefs.current, floorIndex, true);
    };

    const handleToggleScopeDone = (scope: number | "full") => {
        const key = descendiaCompletionKey(rotationToken, difficulty, scope);
        const currentlyDone = scope === "full" ? isFullRunDone : doneSet.has(key);
        setWorldStateActivityInstanceDone(key, !currentlyDone);
    };

    const handleOpenRewardDetail = (
        event: React.MouseEvent<HTMLAnchorElement>,
        ref: SearchDetailRef,
        floorIndex: number,
    ) => {
        const currentScroll = readCurrentScrollTop(rootRef.current);
        const persisted: DescendiaSessionUiState = {
            ...uiState,
            expandedFloors: uiState.expandedFloors.includes(floorIndex)
                ? uiState.expandedFloors
                : [...uiState.expandedFloors, floorIndex].sort((a, b) => a - b),
            activeFloor: floorIndex,
            scrollTop: currentScroll,
            rotationId: rotation.id,
        };
        setUiState(persisted);
        writeSessionUiState(persisted);

        if (
            event.button === 0
            && !event.metaKey
            && !event.ctrlKey
            && !event.shiftKey
            && !event.altKey
            && typeof window !== "undefined"
        ) {
            event.preventDefault();
            wasInSearchDetailRef.current = true;
            openSearchDetailFromWorkspace(ref);
        }
    };

    const difficultyTitle = difficulty === "sp" ? "Steel Path (Lv 165–186)" : "Normal (Lv 65–86)";
    const spoilerLocked = isSpoilerGated && !spoilersRevealed && !spoilerRevealed;

    if (spoilerLocked) {
        return (
            <div ref={rootRef} className="space-y-4">
                <WorkspacePanel className="p-5 sm:p-6" aria-labelledby={sectionTitleId}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="max-w-2xl">
                            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-accent-primary)]">
                                Dark Refractory · Weekly Descent
                            </div>
                            <h2
                                id={sectionTitleId}
                                className="mt-1 text-lg font-semibold text-[color:var(--wf-text-strong)] sm:text-xl"
                            >
                                The Descendia (Spoiler Protection Active)
                            </h2>
                            <p className="mt-2 text-sm leading-relaxed text-[color:var(--wf-text-muted)]">
                                Complete The Old Peace quest to unlock Dark Refractory, or opt in via Mission Preview after The Teacher.
                            </p>
                            <div className="mt-3 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5 text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                                <div>
                                    <strong className="text-[color:var(--wf-text-strong)]">Story progression path:</strong>{" "}
                                    Whispers in the Walls → The Lotus Eaters → The Old Peace.
                                </div>
                                <div className="mt-1">
                                    <strong className="text-[color:var(--wf-text-strong)]">Early preview option:</strong>{" "}
                                    {hasTeacher
                                        ? "The Teacher is marked complete on your profile — you can launch Descendia via Mission Preview in Navigation."
                                        : "Players who have completed The Teacher can also enter via Mission Preview before finishing the main questline."}
                                </div>
                            </div>
                        </div>

                        <div className="flex flex-col items-start gap-2 sm:items-end">
                            <DescendiaResetBadge expiry={rotation.expiry} variant="preview" />
                            <span className="text-[11px] text-[color:var(--wf-text-dim)]">{fetchAge.text}</span>
                        </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-[color:var(--wf-border-subtle)] pt-4">
                        <WorkspaceAction
                            variant="primary"
                            onClick={() => setUiState((prev) => ({ ...prev, spoilerRevealed: true }))}
                            className="min-h-11 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            Reveal Descendia rotation
                        </WorkspaceAction>
                        <WorkspaceAction
                            onClick={() => {
                                window.location.hash = "#/prereqs";
                            }}
                            className="min-h-11 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            View Quest Prerequisites
                        </WorkspaceAction>
                    </div>
                </WorkspacePanel>
            </div>
        );
    }

    return (
        <div ref={rootRef} className="space-y-4" data-descendia-difficulty={difficulty}>
            <WorkspacePanel className="p-4 sm:p-5" aria-labelledby={sectionTitleId}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 max-w-3xl">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-accent-primary)]">
                                Dark Refractory · The Precipice
                            </span>
                            <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                                {rotation.isComplete21FloorSet
                                    ? "21 Infernums"
                                    : `${rotation.observedFloorCount} of ${rotation.expectedFloorCount} Infernums`}
                            </span>
                            {rotation.seed !== null ? (
                                <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-0.5 font-mono text-[11px] text-[color:var(--wf-text-dim)]">
                                    Seed {rotation.seed}
                                </span>
                            ) : null}
                        </div>

                        <h2
                            id={sectionTitleId}
                            className="mt-1 text-lg font-semibold tracking-tight text-[color:var(--wf-text-strong)] sm:text-xl"
                        >
                            The Descendia — Weekly 21-Infernum Rotation
                        </h2>
                        <p className="mt-1 text-xs leading-relaxed text-[color:var(--wf-text-muted)] sm:text-sm">
                            Descend 21 sequential Infernum floors in The Precipice before Monday 00:00 UTC. Sanctuary checkpoints on Floors 7 and 14 save weekly re-entry and grant run Blessings; Floor 21 unlocks repeatable Roathe boss farming. Normal and Steel Path have independent weekly reward tracks.
                        </p>

                        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-[color:var(--wf-text-dim)]">
                            <span>
                                <strong className="font-medium text-[color:var(--wf-text)]">Access:</strong>{" "}
                                {hasOldPeace
                                    ? "Unlocked via The Old Peace (Navigation → Dark Refractory → SolNode253)."
                                    : hasTeacher
                                        ? "Available via Mission Preview (The Teacher completed) or full unlock after The Old Peace."
                                        : "Complete The Old Peace (or Mission Preview after The Teacher)."}
                            </span>
                            {difficulty === "sp" && !hasSteelPath ? (
                                <span className="rounded-full border border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-warning)]">
                                    Steel Path not yet marked unlocked on profile
                                </span>
                            ) : null}
                        </div>
                    </div>

                    <div className="flex flex-col items-start gap-1.5 sm:items-end">
                        <DescendiaResetBadge expiry={rotation.expiry} variant="full" />
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <span
                                className={
                                    fetchAge.isStale
                                        ? "font-medium text-[color:var(--wf-warning)]"
                                        : "text-[color:var(--wf-text-dim)]"
                                }
                            >
                                {fetchAge.text}
                            </span>
                            {isSpoilerGated && spoilerRevealed ? (
                                <button
                                    type="button"
                                    onClick={() => setUiState((prev) => ({ ...prev, spoilerRevealed: false }))}
                                    className="min-h-11 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-[11px] font-medium text-[color:var(--wf-text-muted)] transition-colors hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-7"
                                >
                                    Hide Descendia spoilers
                                </button>
                            ) : null}
                        </div>
                    </div>
                </div>

                {!rotation.isComplete21FloorSet ? (
                    <div
                        role="status"
                        className="mt-4 rounded-xl border border-[color:var(--wf-warning)]/55 bg-[color:var(--wf-warning-soft)] px-4 py-3 text-xs leading-relaxed text-[color:var(--wf-text-strong)]"
                    >
                        <div className="font-semibold text-[color:var(--wf-warning)]">
                            Incomplete upstream Descendia payload ({rotation.observedFloorCount} of {rotation.expectedFloorCount} Infernums present)
                        </div>
                        <p className="mt-1 text-[color:var(--wf-text)]">
                            Tenno-Hub renders only verified floors present in this week&apos;s feed and never fabricates missing floors from another rotation.
                        </p>
                        {rotation.missingFloorIndices.length > 0 ? (
                            <div className="mt-1.5 font-mono text-[11px] text-[color:var(--wf-warning)]">
                                Missing Infernum indices: {rotation.missingFloorIndices.join(", ")}
                            </div>
                        ) : null}
                        {rotation.duplicateFloorIndices.length > 0 ? (
                            <div className="mt-1 font-mono text-[11px] text-[color:var(--wf-warning)]">
                                Deduplicated duplicate floor indices: {rotation.duplicateFloorIndices.join(", ")}
                            </div>
                        ) : null}
                    </div>
                ) : null}

                <div className="mt-4 grid gap-3 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3.5 lg:grid-cols-[auto_1fr]">
                    <div className="space-y-2">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                            Difficulty Track
                        </div>
                        {steelPathMode === undefined && <WorkspaceSegmented className="w-full sm:w-fit">
                            <WorkspaceSegmentedButton
                                active={difficulty === "normal"}
                                onClick={() => setUiState((prev) => ({ ...prev, difficulty: "normal" }))}
                                className="min-h-11 flex-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-9 sm:flex-initial"
                            >
                                Normal (Lv 65–86)
                            </WorkspaceSegmentedButton>
                            <WorkspaceSegmentedButton
                                active={difficulty === "sp"}
                                onClick={() => setUiState((prev) => ({ ...prev, difficulty: "sp" }))}
                                className="min-h-11 flex-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-9 sm:flex-initial"
                            >
                                Steel Path (Lv 165–186)
                            </WorkspaceSegmentedButton>
                        </WorkspaceSegmented>}
                    </div>

                    <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                                    Local personal checklist
                                </span>
                                <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                    {difficulty === "sp" ? "Steel Path track" : "Normal track"}
                                </span>
                            </div>
                            <span className="text-xs font-medium text-[color:var(--wf-text)]">
                                Next checkpoint:{" "}
                                <strong className="text-[color:var(--wf-accent-text)]">
                                    {nextCheckpoint
                                        ? nextCheckpoint.nextCheckpointLabel
                                        : "All checkpoints cleared · Roathe repeatable ready"}
                                </strong>
                            </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            {checkpointStatus.map((cp) => (
                                <button
                                    key={cp.floor}
                                    type="button"
                                    role="checkbox"
                                    aria-checked={cp.done}
                                    onClick={() => handleToggleScopeDone(cp.floor)}
                                    className={[
                                        "inline-flex min-h-11 items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-9",
                                        cp.done
                                            ? "border-[color:var(--wf-success)]/55 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]",
                                    ].join(" ")}
                                >
                                    <span aria-hidden="true" className="font-mono text-xs">
                                        {cp.done ? "✓" : "○"}
                                    </span>
                                    <span>{cp.nextCheckpointLabel}</span>
                                </button>
                            ))}

                            <button
                                type="button"
                                role="checkbox"
                                aria-checked={isFullRunDone}
                                onClick={() => handleToggleScopeDone("full")}
                                className={[
                                    "inline-flex min-h-11 items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-9",
                                    isFullRunDone
                                        ? "border-[color:var(--wf-success)]/65 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                        : "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)]",
                                ].join(" ")}
                            >
                                <span aria-hidden="true" className="font-mono text-xs">
                                    {isFullRunDone ? "✓" : "○"}
                                </span>
                                <span>Full 21-Infernum Run ({difficulty === "sp" ? "SP" : "Normal"})</span>
                            </button>
                        </div>
                    </div>
                </div>

                <div className="mt-4 space-y-3 border-t border-[color:var(--wf-border-subtle)] pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Chapter quick filters">
                            <WorkspacePillButton
                                label="All 21"
                                active={chapterFilter === "all"}
                                onClick={() => setUiState((prev) => ({ ...prev, chapterFilter: "all" }))}
                                className="min-h-11 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-8"
                            />
                            <WorkspacePillButton
                                label="Ch. I (1–7 · Marie)"
                                active={chapterFilter === 1}
                                onClick={() => setUiState((prev) => ({ ...prev, chapterFilter: 1 }))}
                                className="min-h-11 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-8"
                            />
                            <WorkspacePillButton
                                label="Ch. II (8–14 · Lyon)"
                                active={chapterFilter === 2}
                                onClick={() => setUiState((prev) => ({ ...prev, chapterFilter: 2 }))}
                                className="min-h-11 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-8"
                            />
                            <WorkspacePillButton
                                label="Ch. III (15–21 · Roathe)"
                                active={chapterFilter === 3}
                                onClick={() => setUiState((prev) => ({ ...prev, chapterFilter: 3 }))}
                                className="min-h-11 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-8"
                            />
                        </div>

                        <button
                            type="button"
                            onClick={handleExpandCollapseAll}
                            disabled={allObservedIndices.length === 0}
                            className="inline-flex min-h-11 items-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs font-medium text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-8"
                        >
                            {areAllExpanded ? "Collapse all floors" : "Expand all floors"}
                        </button>
                    </div>

                    <div aria-label="Direct Infernum floor navigation" className="flex flex-wrap gap-1.5">
                        {Array.from({ length: EXPECTED_DESCENDIA_FLOOR_COUNT }, (_, idx) => idx + 1).map((floorNum) => {
                            const present = floorByIndex.has(floorNum);
                            const isCheckpoint = floorNum === 7 || floorNum === 14 || floorNum === 21;
                            const isCurrent = activeFloor === floorNum;
                            const floorDone =
                                isFullRunDone
                                || doneSet.has(descendiaCompletionKey(rotationToken, difficulty, floorNum));
                            return (
                                <button
                                    key={floorNum}
                                    type="button"
                                    disabled={!present}
                                    onClick={() => handleJumpToFloor(floorNum)}
                                    aria-label={
                                        present
                                            ? `Jump to Infernum ${floorNum}${isCheckpoint ? " checkpoint" : ""}`
                                            : `Infernum ${floorNum} missing from upstream feed`
                                    }
                                    aria-current={isCurrent ? "true" : undefined}
                                    className={[
                                        "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border px-2 font-mono text-xs font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-8 sm:min-w-8",
                                        !present
                                            ? "cursor-not-allowed border-dashed border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)]/50 text-[color:var(--wf-warning)] opacity-70"
                                            : isCurrent
                                                ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                : floorDone
                                                    ? "border-[color:var(--wf-success)]/50 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)] hover:bg-[color:var(--wf-hover)]"
                                                    : isCheckpoint
                                                        ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)]"
                                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]",
                                    ].join(" ")}
                                >
                                    {floorNum}
                                </button>
                            );
                        })}
                    </div>
                </div>
            </WorkspacePanel>

            {visibleChapters.map((chapterGroup) => (
                <WorkspacePanel key={chapterGroup.chapter} className="p-4 sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[color:var(--wf-border-subtle)] pb-3">
                        <div>
                            <h3 className="text-base font-semibold text-[color:var(--wf-text-strong)]">
                                {chapterGroup.title}
                            </h3>
                            <div className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">
                                Infernums {chapterGroup.floorRange[0]}–{chapterGroup.floorRange[1]} · Checkpoint at Infernum{" "}
                                {chapterGroup.checkpointFloor}
                            </div>
                        </div>
                        <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-text-muted)]">
                            {chapterGroup.floors.length} of 7 floors loaded
                        </span>
                    </div>

                    {chapterGroup.floors.length === 0 ? (
                        <div className="mt-3 rounded-xl border border-dashed border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] p-4 text-xs text-[color:var(--wf-warning)]">
                            No floor records for this chapter were included in the current upstream World State snapshot.
                        </div>
                    ) : (
                        <div className="mt-3 space-y-2.5">
                            {chapterGroup.floors.map((floor) => {
                                const isExpanded = expandedSet.has(floor.index);
                                const isHighlighted = activeFloor === floor.index;
                                const floorScopeKey = descendiaCompletionKey(rotationToken, difficulty, floor.index);
                                const isFloorDone = isFullRunDone || doneSet.has(floorScopeKey);
                                const isClaimedViaLaterCheckpoint =
                                    !isFloorDone && highestCompletedScope >= floor.index;
                                const activeEnemyLevel =
                                    difficulty === "sp" ? floor.steelPathEnemyLevel : floor.normalEnemyLevel;
                                const panelId = `descendia-floor-panel-${floor.index}`;
                                const nextCadenceReward =
                                    floor.rewardTier === null ? getNextCadenceRewardFloor(floor.index) : null;

                                const rewardStatusLabel = floor.rewardTier
                                    ? isFloorDone || isClaimedViaLaterCheckpoint
                                        ? floor.rewardTier.repeatable
                                            ? "Earned locally · Repeatable pool"
                                            : "Earned / Claimed locally"
                                        : "Eligible this run"
                                    : null;

                                return (
                                    <article
                                        key={floor.index}
                                        id={`descendia-floor-${floor.index}`}
                                        data-descendia-floor={floor.index}
                                        className={[
                                            "rounded-xl border transition-colors",
                                            isHighlighted
                                                ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-surface-2)] ring-1 ring-[color:var(--wf-accent-border)]"
                                                : floor.checkpoint
                                                    ? "border-[color:var(--wf-accent-border)]/65 bg-[color:var(--wf-surface-soft)]"
                                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]",
                                        ].join(" ")}
                                    >
                                        <div className="flex items-stretch gap-1.5 p-2 sm:p-2.5">
                                            <button
                                                type="button"
                                                role="checkbox"
                                                aria-checked={isFloorDone}
                                                aria-label={`Mark Infernum ${floor.index} (${floor.objectiveTitle}) completed on ${difficultyTitle}`}
                                                onClick={() => handleToggleScopeDone(floor.index)}
                                                className={[
                                                    "flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border font-mono text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                                    isFloorDone
                                                        ? "border-[color:var(--wf-success)]/60 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text-dim)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)]",
                                                ].join(" ")}
                                            >
                                                {isFloorDone ? "✓" : floor.index}
                                            </button>

                                            <button
                                                ref={(node) => {
                                                    if (node) floorExpandButtonRefs.current.set(floor.index, node);
                                                    else floorExpandButtonRefs.current.delete(floor.index);
                                                }}
                                                type="button"
                                                aria-expanded={isExpanded}
                                                aria-controls={panelId}
                                                onClick={() => handleToggleFloorExpanded(floor.index)}
                                                className="flex min-h-11 min-w-0 flex-1 flex-wrap items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                            >
                                                <div className="min-w-0 flex-1 space-y-1">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <span className="font-mono text-xs font-semibold text-[color:var(--wf-text-dim)]">
                                                            Infernum {floor.index}
                                                        </span>
                                                        <span
                                                            className={[
                                                                "text-sm font-semibold",
                                                                isFloorDone
                                                                    ? "text-[color:var(--wf-text-muted)] line-through"
                                                                    : "text-[color:var(--wf-text-strong)]",
                                                            ].join(" ")}
                                                        >
                                                            {floor.objectiveTitle}
                                                        </span>
                                                        <span className="text-xs text-[color:var(--wf-text-muted)]">
                                                            · {floor.penanceTitle}
                                                        </span>
                                                    </div>

                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[color:var(--wf-text)]">
                                                            Lv {activeEnemyLevel}
                                                        </span>

                                                        {floor.checkpoint ? (
                                                            <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[color:var(--wf-accent-text)]">
                                                                {floor.checkpoint.hostName} ·{" "}
                                                                {floor.checkpoint.role === "final_boss"
                                                                    ? "Final Boss"
                                                                    : "Sanctuary Checkpoint"}
                                                            </span>
                                                        ) : null}

                                                        {floor.rewardTier ? (
                                                            <span className="rounded-full border border-[color:var(--wf-accent-gold)]/55 bg-[color:var(--wf-warning-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[color:var(--wf-warning)]">
                                                                {floor.rewardTier.label}
                                                            </span>
                                                        ) : null}

                                                        {floor.modifiers.length > 0 ? (
                                                            <span className="rounded-full border border-[color:var(--wf-info)]/45 bg-[color:var(--wf-info-soft)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-info)]">
                                                                {floor.modifiers.length} modifier
                                                                {floor.modifiers.length === 1 ? "" : "s"}
                                                            </span>
                                                        ) : null}

                                                        {floor.hasSourceGap ? (
                                                            <span className="rounded-full border border-[color:var(--wf-warning)]/55 bg-[color:var(--wf-warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-warning)]">
                                                                Unverified key
                                                            </span>
                                                        ) : null}
                                                    </div>
                                                </div>

                                                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[color:var(--wf-text-muted)]">
                                                    <span>{isExpanded ? "Hide details" : "Inspect"}</span>
                                                    <svg
                                                        className={[
                                                            "h-4 w-4 transition-transform",
                                                            isExpanded ? "rotate-180" : "",
                                                        ].join(" ")}
                                                        viewBox="0 0 24 24"
                                                        fill="none"
                                                        stroke="currentColor"
                                                        strokeWidth="2"
                                                        strokeLinecap="round"
                                                        strokeLinejoin="round"
                                                        aria-hidden="true"
                                                    >
                                                        <path d="m6 9 6 6 6-6" />
                                                    </svg>
                                                </span>
                                            </button>
                                        </div>

                                        {isExpanded ? (
                                            <div
                                                id={panelId}
                                                className="space-y-3 border-t border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3.5 sm:p-4"
                                            >
                                                <div className="grid gap-3 md:grid-cols-2">
                                                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                                                        <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                                                            Floor Objective · {floor.objectiveTitle}
                                                        </div>
                                                        <p className="mt-1 text-xs leading-relaxed text-[color:var(--wf-text)]">
                                                            {floor.objectiveHelp}
                                                        </p>
                                                        {floor.arenaLabel ? (
                                                            <div className="mt-2 text-[11px] text-[color:var(--wf-text-muted)]">
                                                                Arena layout: <span className="font-medium text-[color:var(--wf-text)]">{floor.arenaLabel}</span>
                                                            </div>
                                                        ) : null}
                                                    </div>

                                                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                                                        <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                                                            Primary Penance / Encounter · {floor.penanceTitle}
                                                        </div>
                                                        <p className="mt-1 text-xs leading-relaxed text-[color:var(--wf-text)]">
                                                            {floor.penanceSummary}
                                                        </p>
                                                    </div>
                                                </div>

                                                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                                        <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                                                            Encounter Modifiers ({floor.modifiers.length})
                                                        </div>
                                                        <span className="text-[11px] text-[color:var(--wf-text-muted)]">
                                                            Showing all {floor.modifiers.length} modifier
                                                            {floor.modifiers.length === 1 ? "" : "s"} without truncation
                                                        </span>
                                                    </div>

                                                    {floor.modifiers.length === 0 ? (
                                                        <p className="mt-2 text-xs text-[color:var(--wf-text-muted)]">
                                                            No additional Penance auras or Enemy Mix modifiers are active on this floor.
                                                        </p>
                                                    ) : (
                                                        <ul className="mt-2.5 space-y-2">
                                                            {floor.modifiers.map((mod) => (
                                                                <li
                                                                    key={mod.id}
                                                                    data-descendia-modifier-id={mod.id}
                                                                    className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-2.5"
                                                                >
                                                                    <div className="flex flex-wrap items-center gap-2">
                                                                        <span
                                                                            className={[
                                                                                "rounded-full border px-2 py-0.5 text-[11px] font-semibold",
                                                                                mod.kind === "penance"
                                                                                    ? "border-[color:var(--wf-warning)]/50 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]"
                                                                                    : "border-[color:var(--wf-info)]/50 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]",
                                                                            ].join(" ")}
                                                                        >
                                                                            {mod.kind === "penance" ? "Penance" : "Enemy Mix"}
                                                                        </span>
                                                                        <span className="text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                                                            {mod.label}
                                                                        </span>
                                                                        <span className="font-mono text-[11px] text-[color:var(--wf-text-dim)]">
                                                                            {mod.id}
                                                                        </span>
                                                                        {!mod.isKnownEffect ? (
                                                                            <span className="rounded-full border border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-danger-soft)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-danger)]">
                                                                                Unverified upstream modifier key ({mod.rawName})
                                                                            </span>
                                                                        ) : null}
                                                                    </div>
                                                                    <p className="mt-1.5 text-xs leading-relaxed text-[color:var(--wf-text)]">
                                                                        {mod.effectDescription}
                                                                    </p>
                                                                </li>
                                                            ))}
                                                        </ul>
                                                    )}
                                                </div>

                                                {floor.checkpoint ? (
                                                    <div className="rounded-xl border border-[color:var(--wf-accent-border)]/65 bg-[color:var(--wf-accent-soft)]/35 p-3">
                                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                                            <div>
                                                                <div className="text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                                                    {floor.checkpoint.nodeName} — {floor.checkpoint.hostName} ({floor.checkpoint.protoframeLabel})
                                                                </div>
                                                                <div className="mt-0.5 font-mono text-[11px] text-[color:var(--wf-text-muted)]">
                                                                    Node {floor.checkpoint.nodeTag} · Checkpoint {floor.checkpoint.checkpointNumber} of 3
                                                                </div>
                                                            </div>
                                                        </div>
                                                        <p className="mt-2 text-xs leading-relaxed text-[color:var(--wf-text)]">
                                                            {floor.checkpoint.summary}
                                                        </p>

                                                        {floor.checkpoint.knownBlessings && floor.checkpoint.knownBlessings.length > 0 ? (
                                                            <div className="mt-3 space-y-1.5">
                                                                <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                                                                    Sanctuary Blessing Options ({floor.checkpoint.hostName})
                                                                </div>
                                                                <div className="grid gap-2 sm:grid-cols-2">
                                                                    {floor.checkpoint.knownBlessings.map((blessing) => (
                                                                        <div
                                                                            key={blessing.name}
                                                                            className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2"
                                                                        >
                                                                            <div className="text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                                                                {blessing.name}
                                                                            </div>
                                                                            <div className="mt-0.5 text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                                                                                {blessing.effect}
                                                                            </div>
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            </div>
                                                        ) : null}

                                                        {floor.checkpoint.role === "final_boss" ? (
                                                            <div className="mt-3 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2 text-xs leading-relaxed text-[color:var(--wf-text)]">
                                                                <strong className="text-[color:var(--wf-text-strong)]">Repeatable Roathe Farming &amp; Steel Path Trophy:</strong>{" "}
                                                                Once Infernum 21 is reached for the week, Roathe&apos;s Oblivion (SolNode256) can be re-entered directly to farm all 8 Uriel and Vinquibus blueprints (12.5% each). Per Hotfix 42.0.4, completing Descendia from initial Descend (SolNode253) plus one Roathe victory on Steel Path satisfies Dark Refractory Steel Path completion.
                                                            </div>
                                                        ) : null}
                                                    </div>
                                                ) : null}

                                                <div
                                                    className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3"
                                                    data-inventory-meta-ready={inventoryMetaVersion}
                                                >
                                                    {floor.rewardTier ? (
                                                        <>
                                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                                <div className="flex flex-wrap items-center gap-2">
                                                                    <span className="text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                                                        {floor.rewardTier.label}
                                                                    </span>
                                                                    {rewardStatusLabel ? (
                                                                        <span
                                                                            className={[
                                                                                "rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                                                                                isFloorDone || isClaimedViaLaterCheckpoint
                                                                                    ? "border-[color:var(--wf-success)]/55 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                                                                    : "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]",
                                                                            ].join(" ")}
                                                                        >
                                                                            {rewardStatusLabel}
                                                                        </span>
                                                                    ) : null}
                                                                    <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                                                        {floor.rewardTier.repeatable ? "Repeatable boss pool" : "Once per weekly reset"}
                                                                    </span>
                                                                </div>
                                                                <span className="text-[11px] text-[color:var(--wf-text-dim)]">
                                                                    Possible drop pool ({difficulty === "sp" ? "Steel Path" : "Normal"})
                                                                </span>
                                                            </div>

                                                            <p className="mt-2 text-xs leading-relaxed text-[color:var(--wf-text)]">
                                                                {difficulty === "sp"
                                                                    ? floor.rewardTier.steelPathSummary ?? floor.rewardTier.normalSummary
                                                                    : floor.rewardTier.normalSummary ?? floor.rewardTier.steelPathSummary}
                                                            </p>

                                                            {floor.rewardTier.notableItems.length > 0 ? (
                                                                <div className="mt-2.5">
                                                                    <div className="mb-1.5 text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                                                                        Possible drop pool items (open in Codex Dossier):
                                                                    </div>
                                                                    <div className="flex flex-wrap gap-2">
                                                                        {floor.rewardTier.notableItems.map((item) => {
                                                                            const detailRef = spoilerLocked
                                                                                ? null
                                                                                : resolveCatalogDetailRef(item.catalogQuery);
                                                                            const thumbCatalogId = spoilerLocked
                                                                                ? undefined
                                                                                : resolveDescendiaRewardCatalogId(item.catalogQuery, detailRef);
                                                                            if (!detailRef) {
                                                                                return (
                                                                                    <span
                                                                                        key={`${item.name}:${item.chanceLabel}`}
                                                                                        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-xs text-[color:var(--wf-text)] sm:min-h-8"
                                                                                    >
                                                                                        {!spoilerLocked ? (
                                                                                            <CatalogThumb
                                                                                                size="xs"
                                                                                                catalogId={thumbCatalogId}
                                                                                                name={item.name}
                                                                                                spoilerRevealed
                                                                                            />
                                                                                        ) : null}
                                                                                        <span>{item.name}</span>
                                                                                        <span className="font-mono text-[11px] text-[color:var(--wf-text-dim)]">
                                                                                            {item.chanceLabel}
                                                                                        </span>
                                                                                    </span>
                                                                                );
                                                                            }
                                                                            return (
                                                                                <a
                                                                                    key={`${item.name}:${item.chanceLabel}`}
                                                                                    href={buildSearchDetailHash(detailRef)}
                                                                                    onClick={(e) => handleOpenRewardDetail(e, detailRef, floor.index)}
                                                                                    className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[color:var(--wf-accent-border)]/70 bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-selection)] hover:text-[color:var(--wf-selection-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-8"
                                                                                >
                                                                                    {!spoilerLocked ? (
                                                                                        <CatalogThumb
                                                                                            size="xs"
                                                                                            catalogId={thumbCatalogId}
                                                                                            name={item.name}
                                                                                            spoilerRevealed
                                                                                        />
                                                                                    ) : null}
                                                                                    <span className="underline underline-offset-2">{item.name}</span>
                                                                                    <span className="font-mono text-[11px] text-[color:var(--wf-text-muted)]">
                                                                                        {item.chanceLabel}
                                                                                    </span>
                                                                                </a>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                </div>
                                                            ) : null}
                                                        </>
                                                    ) : (
                                                        <>
                                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                                <span className="text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                                                    Floor Spoils &amp; 2-Infernum Reward Cadence
                                                                </span>
                                                                {nextCadenceReward ? (
                                                                    <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                                                        Next reward cache: Infernum {nextCadenceReward.floorIndex} ({nextCadenceReward.tier.label})
                                                                    </span>
                                                                ) : null}
                                                            </div>
                                                            <p className="mt-1.5 text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                                                                Chapter cache rewards drop every 2 Infernums (Floors 2, 4, 6 · 9, 11, 13 · 16, 18, 20) plus Roathe on Floor 21. Clearing Infernum {floor.index} yields Precipice resource drops and advances toward{" "}
                                                                {nextCadenceReward
                                                                    ? `Infernum ${nextCadenceReward.floorIndex} (${nextCadenceReward.tier.label}).`
                                                                    : "weekly completion."}
                                                            </p>
                                                            <div className="mt-2.5 flex flex-wrap gap-2">
                                                                {[
                                                                    ...BASE_FLOOR_SPOILS,
                                                                    ...(nextCadenceReward ? nextCadenceReward.tier.notableItems.slice(0, 3) : []),
                                                                ].map((item) => {
                                                                    if (spoilerLocked) return null;
                                                                    const detailRef = resolveCatalogDetailRef(item.catalogQuery);
                                                                    if (!detailRef) return null;
                                                                    const thumbCatalogId = resolveDescendiaRewardCatalogId(item.catalogQuery, detailRef);
                                                                    return (
                                                                        <a
                                                                            key={`${floor.index}:${item.name}:${item.chanceLabel}`}
                                                                            href={buildSearchDetailHash(detailRef)}
                                                                            onClick={(e) => handleOpenRewardDetail(e, detailRef, floor.index)}
                                                                            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-accent-text)] transition-colors hover:border-[color:var(--wf-accent-border)] hover:bg-[color:var(--wf-selection)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-8"
                                                                        >
                                                                            <CatalogThumb
                                                                                size="xs"
                                                                                catalogId={thumbCatalogId}
                                                                                name={item.name}
                                                                                spoilerRevealed
                                                                            />
                                                                            <span className="underline underline-offset-2">{item.name}</span>
                                                                            <span className="font-mono text-[11px] text-[color:var(--wf-text-dim)]">
                                                                                {item.chanceLabel}
                                                                            </span>
                                                                        </a>
                                                                    );
                                                                })}
                                                            </div>
                                                        </>
                                                    )}
                                                </div>

                                                {floor.rawWarnings.length > 0 ? (
                                                    <div className="rounded-xl border border-[color:var(--wf-warning)]/50 bg-[color:var(--wf-warning-soft)] p-3 text-xs text-[color:var(--wf-warning)]">
                                                        <div className="font-semibold">Upstream feed diagnostics</div>
                                                        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[color:var(--wf-text)]">
                                                            {floor.rawWarnings.map((warning) => (
                                                                <li key={warning}>{warning}</li>
                                                            ))}
                                                        </ul>
                                                    </div>
                                                ) : null}
                                            </div>
                                        ) : null}
                                    </article>
                                );
                            })}
                        </div>
                    )}
                </WorkspacePanel>
            ))}

            <WorkspacePanel className="p-4 sm:p-5">
                <details className="group">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 py-1 text-sm font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-9">
                        <span>Mechanics &amp; Sources ({DESCENDIA_EVIDENCE_SOURCES.length} verified references)</span>
                        <span className="text-xs font-medium text-[color:var(--wf-text-muted)] group-open:rotate-180 transition-transform">
                            ▾
                        </span>
                    </summary>
                    <div className="mt-3 space-y-2 border-t border-[color:var(--wf-border-subtle)] pt-3">
                        {DESCENDIA_EVIDENCE_SOURCES.map((source) => (
                            <div
                                key={source.id}
                                className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-xs"
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--wf-text-strong)]">
                                            {authorityBadgeLabel(source.authority)}
                                        </span>
                                        <span className="font-semibold text-[color:var(--wf-text)]">{source.section}</span>
                                    </div>
                                    <span className="font-mono text-[11px] text-[color:var(--wf-text-dim)]">
                                        Patch {source.patchVersion}
                                    </span>
                                </div>
                                <p className="mt-1.5 leading-relaxed text-[color:var(--wf-text-muted)]">{source.summary}</p>
                                <div className="mt-1.5">
                                    {source.url.startsWith("https://") ? (
                                        <a
                                            href={source.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[color:var(--wf-accent-text)] underline underline-offset-2 hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                        >
                                            {source.url}
                                        </a>
                                    ) : (
                                        <span className="font-mono text-[11px] text-[color:var(--wf-text-dim)]">
                                            {source.url}
                                        </span>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </details>
            </WorkspacePanel>
        </div>
    );
}
