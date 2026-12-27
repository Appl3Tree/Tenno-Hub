import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useShallow } from "zustand/react/shallow";
import wfcdArcanes from "../../../external/warframe-items/raw/Arcanes.json";
import ArcaneRankInventoryEditor from "../../components/ArcaneRankInventoryEditor";
import { CatalogThumb } from "../../components/media/CatalogThumb";
import { getCurrencyRewardsForSource } from "../../catalog/items/currencyRewards";
import { getAcquisitionByCatalogId } from "../../catalog/items/itemAcquisition";
import { describePrereqCondition, PREREQ_REGISTRY, type PrereqDef } from "../../catalog/prereqs/prereqRegistry";
import { SOURCE_INDEX } from "../../catalog/sources/sourceCatalog";
import { getCanonicalCatalogId } from "../../domain/catalog/catalogIdentity";
import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import { STAR_CHART_DATA } from "../../domain/catalog/starChart";
import { getExportRegionJunctionMeta } from "../../domain/catalog/starChart/exportRegions";
import { getRegionResourceProfile } from "../../domain/catalog/starChart/regionResources";
import { tracksStarChartClear } from "../../domain/logic/starChartMastery";
import { getOwnedCountForGoal } from "../../domain/goals/catalogGoals";
import { PR } from "../../domain/ids/prereqIds";
import type { SourceId } from "../../domain/ids/sourceIds";
import { currencyRewardDisplayName, type CurrencyReward } from "../../domain/items/currencyRewardData";
import { getSteelPathEnemyLevels } from "../../domain/logic/steelPathScaling";
import { deriveCompletedMap } from "../../domain/logic/syndicatePrereqs";
import type { StarChartNode, StarChartPlanet } from "../../domain/models/starChart";
import { getSearchDetailRefForCatalogId } from "../../domain/search/catalogDetailRef";
import { openSearchDetailFromWorkspace } from "../../domain/search/searchDetailNavigation";
import { useBelowLgViewport } from "../../lib/useIsMobileViewport";
import { setPendingRelicSearch } from "../../store/starChartNav";
import { useTrackerStore } from "../../store/store";
import { useAccessibleDialog } from "../../ui/hooks/useAccessibleDialog";
import { formatSourceDisplayLabel } from "../../utils/sourceLabels";
import { EMPTY_NODE_COMPLETED, VORS_PRIZE_IMPLIES_COMPLETED, groupPlanetNodesForDisplay, type NodeGroup } from "./starChartMapData";
import { itemNameKey } from "./starChartUtils";
import {
    ROTATIONS,
    buildRewardSelection,
    collectLoot,
    resolveCatalogId,
    type LootRow,
    type RewardSelection,
    type RewardTab,
    type Rotation,
} from "./starChartRewardLoot";
import {
    getRecordedRewardStock,
    getRewardArcaneInventory,
    getRewardItemStatus,
    isOwnableRewardId,
    matchesRewardStatusFilter,
    type RewardItemStatus,
    type RewardStatusFilter,
} from "./starChartRewardStatus";

const CONTROL = "inline-flex min-h-11 min-w-11 max-w-full items-center justify-center rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-3 py-1.5 text-sm text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)] aria-disabled:opacity-60";
const ACTION_SM = "inline-flex min-h-11 min-w-11 max-w-full items-center justify-center rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-text-strong)] transition-colors hover:border-[color:var(--wf-accent-border)] hover:bg-[color:var(--wf-hover)] aria-disabled:opacity-55";
const FIELD = "min-h-11 w-full min-w-0 rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 text-base sm:text-sm text-[color:var(--wf-text-strong)]";
const CARD = "space-y-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3";
const HEADING = "text-xs font-semibold uppercase tracking-wide text-[color:var(--wf-text-strong)]";
const MUTED = "text-sm text-[color:var(--wf-text-muted)]";
const CHIP = "rounded-full border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-2 py-0.5 text-xs text-[color:var(--wf-text)]";
const TABLE_LINK = "https://www.warframe.com/droptables";
const EXTERNAL_LINK = "inline-flex min-h-11 items-center px-1 text-[color:var(--wf-accent-text)] underline underline-offset-2";
const EMPTY_COUNTS: Record<string, number> = {};
const NUMBER = new Intl.NumberFormat(undefined, { maximumFractionDigits: 8 });

const PLANET_BY_ID = new Map(STAR_CHART_DATA.planets.map((planet) => [planet.id, planet]));
const NODE_BY_ID = new Map(STAR_CHART_DATA.nodes.map((node) => [node.id, node]));
const PREREQ_BY_ID = new Map<string, PrereqDef>(PREREQ_REGISTRY.map((definition) => [definition.id, definition]));
const QUEST_BY_NAME = new Map(PREREQ_REGISTRY
    .filter(({ category }) => category === "Quests" || category === "SideQuests")
    .map((definition) => [itemNameKey(definition.label), definition.id]));

const HUB_ROLES: Readonly<Record<string, string>> = {
    "maroos-bazaar": "Trading hub — Ayatan Sculpture hunts and player-to-player trading.",
    "iron-wake": "Steel Meridian outpost — Palladino and the weekly Riven Sliver exchange.",
    dormizone: "Personal quarters — Zariman Dormizone and Acrithis vendor access.",
    cetus: "Open-world hub — Ostrons, The Quills, and Plains of Eidolon access.",
    fortuna: "Open-world hub — Solaris United, Vox Solaris, Ventkids, and Orb Vallis access.",
    necralisk: "Open-world hub — Entrati, Necraloid, and Cambion Drift access.",
    chrysalith: "Syndicate hub — The Holdfasts and Zariman Ten Zero bounties.",
    "sanctum-anatomica": "Syndicate hub — Cavia, Deep Archimedea, and Albrecht’s Laboratories.",
    "central-mall": "Syndicate hub — The Hex, 1999 bounties, and POM-2 access.",
    "pontis-tower": "Railjack hub — Uranus Proxima outpost.",
};

function setRewardOwnedCount(catalogId: CatalogId, kind: Exclude<RewardItemStatus["kind"], "arcane">, nextCount: number) {
    const store = useTrackerStore.getState();
    const safeCount = Math.max(0, Math.floor(nextCount));
    if (kind === "mod") store.setModCount(catalogId.slice(catalogId.indexOf(":") + 1), safeCount, 0);
    else store.setCount(catalogId, safeCount);
}

const LEGACY_ARCANE_MAX_RANK: Readonly<Record<string, number>> = { QA_NONE: 0, QA_LOW: 3, QA_MEDIUM: 5, QA_HIGH: 5, QA_VERY_HIGH: 10 };
let arcaneMaxRankByPath: Map<string, number> | undefined;

function getRewardArcaneMaxRank(catalogId: CatalogId, path: string) {
    if (!arcaneMaxRankByPath) {
        arcaneMaxRankByPath = new Map();
        for (const { uniqueName, levelStats } of wfcdArcanes) {
            if (levelStats?.length) arcaneMaxRankByPath.set(uniqueName, levelStats.length - 1);
        }
    }
    const publishedRank = arcaneMaxRankByPath.get(path);
    if (publishedRank !== undefined) return publishedRank;
    const raw = FULL_CATALOG.recordsById[catalogId]?.raw as { data?: { FusionLimit?: string } } | undefined;
    return LEGACY_ARCANE_MAX_RANK[raw?.data?.FusionLimit ?? ""] ?? 5;
}

function ArcaneRewardEditor({ catalogId, name }: { catalogId: CatalogId; name: string }) {
    const inventory = useTrackerStore((store) => store.state.inventory);
    const path = catalogId.slice(catalogId.indexOf(":") + 1);
    const exact = useMemo(() => getRewardArcaneInventory(catalogId, inventory), [catalogId, inventory]);
    return <ArcaneRankInventoryEditor mode="popover" arcaneName={name} maxRank={getRewardArcaneMaxRank(catalogId, path)}
        rankCounts={exact.rankCounts} unknownCount={exact.unknownCount}
        onChange={(rankCounts, unknownCount) => useTrackerStore.getState().setArcaneRankInventory(path, rankCounts, unknownCount)} />;
}

function RewardItem({
    row,
    itemStatus,
    steelPathMode,
    showTable,
    closeOnNavigation,
}: {
    row: LootRow;
    itemStatus: RewardItemStatus | null;
    steelPathMode: boolean;
    showTable: boolean;
    closeOnNavigation: () => void;
}) {
    const { name, catalogId, slots, roll, relicKey } = row;
    const ownable = isOwnableRewardId(catalogId) && itemStatus !== null;
    const detail = catalogId ? getSearchDetailRefForCatalogId(catalogId) : null;
    const eventNote = roll?.table.isEvent ? "Event table · current availability unconfirmed" : null;
    const kind = itemStatus?.kind;
    const rotationLabel = roll?.rotation ? `Rotation ${roll.rotation}` : "Mission completion";
    const ownedCount = itemStatus?.ownedCount ?? null;
    const isOwned = itemStatus?.isOwned ?? false;
    const masteryTarget = itemStatus?.masteryTarget ?? null;
    const isMastered = itemStatus?.isMastered ?? false;
    const parentStatus = itemStatus?.parentStatus ?? null;
    const parentOwnedCount = itemStatus?.parentOwnedCount ?? null;
    const inGoals = itemStatus?.inGoals ?? false;
    const canToggleMastery = ownable && (masteryTarget?.kind === "direct" || masteryTarget?.kind === "parent");

    return (
        <li className="flex flex-col gap-2 border-b border-[color:var(--wf-border-subtle)] py-2.5 last:border-0">
            <div className="flex min-w-0 items-start gap-2.5">
                <CatalogThumb catalogId={catalogId} name={name} size="xs" />
                <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                        <span className={`wrap-anywhere text-sm font-semibold ${isMastered || isOwned ? "text-[color:var(--wf-text)]" : "text-[color:var(--wf-text-strong)]"}`}>
                            {name}
                        </span>
                        {ownable && (
                            <span
                                className={`inline-flex items-center rounded border px-1.5 py-px font-mono text-[10px] font-medium tabular-nums ${
                                    isOwned
                                        ? "border-[color:var(--wf-success)]/45 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]"
                                }`}
                            >
                                {ownedCount === null ? "Unrecorded" : `Have ${ownedCount.toLocaleString()}`}
                            </span>
                        )}
                        {masteryTarget?.kind === "direct" && (
                            <span
                                className={`inline-flex items-center rounded border px-1.5 py-px text-[10px] font-semibold ${
                                    isMastered
                                        ? "border-[color:var(--wf-success)]/45 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]"
                                }`}
                            >
                                {isMastered ? "✓ Mastered" : "Unmastered"}
                            </span>
                        )}
                        {masteryTarget?.kind === "parent" && parentStatus === "mastered" && (
                            <span className="inline-flex items-center rounded border border-[color:var(--wf-success)]/45 bg-[color:var(--wf-success-soft)] px-1.5 py-px text-[10px] font-semibold text-[color:var(--wf-success)]">
                                ✓ {masteryTarget.name} mastered
                            </span>
                        )}
                        {masteryTarget?.kind === "parent" && parentStatus === "owned" && (
                            <span className="inline-flex items-center rounded border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-1.5 py-px text-[10px] font-semibold text-[color:var(--wf-accent-text)]">
                                {masteryTarget.name} owned
                            </span>
                        )}
                        {masteryTarget?.kind === "consumable" && parentOwnedCount !== null && (
                            <span className="inline-flex items-center rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1.5 py-px font-mono text-[10px] tabular-nums text-[color:var(--wf-text-muted)]">
                                Built ×{parentOwnedCount.toLocaleString()}
                            </span>
                        )}
                        {inGoals && (
                            <span className="inline-flex items-center rounded border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] px-1.5 py-px text-[10px] font-semibold text-[color:var(--wf-warning)]">
                                In Goals
                            </span>
                        )}
                    </div>
                    {slots && roll ? (
                        <p className="text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                            {showTable && `${roll.table.name} · `}
                            {roll.table.variant === "extra" ? "Steel Path table · " : roll.table.variant === "caches" ? "Caches · " : steelPathMode ? "Normal table · " : ""}
                            {rotationLabel} · {slots.length > 1 ? "Published slot chances: " : ""}
                            {slots.map(({ chance, rarity }) => `${typeof chance === "number" && Number.isFinite(chance) ? `${NUMBER.format(chance)}%` : "chance not published"}${rarity && rarity !== "Unknown" ? ` (${rarity})` : ""}`).join(" / ")}
                            {slots.length > 1 ? " per table roll" : ""}
                            {eventNote && ` · ${eventNote}`}
                        </p>
                    ) : <p className="text-xs text-[color:var(--wf-text-muted)]">Catalog source · chance not published here.</p>}
                </div>
            </div>
            {(detail || relicKey || ownable) && (
                <div className="flex flex-wrap items-center gap-1.5">
                    {ownable && catalogId && kind && (kind === "arcane" ? (
                        <ArcaneRewardEditor catalogId={catalogId} name={name} />
                    ) : isOwned ? (
                        <div className="inline-flex min-h-11 max-w-full items-center rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] text-xs tabular-nums">
                            <button type="button" aria-label={`Decrease owned count: ${name}`}
                                onClick={() => setRewardOwnedCount(catalogId, kind, (ownedCount ?? 1) - 1)}
                                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-s-lg px-2 font-semibold text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)]">
                                −
                            </button>
                            <span className="border-x border-[color:var(--wf-border-subtle)] px-2 font-mono font-semibold text-[color:var(--wf-text-strong)]">
                                {(ownedCount ?? 0).toLocaleString()}
                            </span>
                            <button type="button" aria-label={`Increase owned count: ${name}`}
                                onClick={() => setRewardOwnedCount(catalogId, kind, (ownedCount ?? 0) + 1)}
                                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-e-lg px-2 font-semibold text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)]">
                                +
                            </button>
                        </div>
                    ) : (
                        <button type="button" className={ACTION_SM} aria-label={`Mark owned: ${name}`} onClick={() => setRewardOwnedCount(catalogId, kind, 1)}>
                            Mark owned
                        </button>
                    ))}
                    {canToggleMastery && masteryTarget && (
                        <button
                            type="button"
                            aria-pressed={isMastered}
                            aria-label={`${isMastered ? "Unmark mastered" : "Mark mastered"}: ${masteryTarget.name}`}
                            onClick={() => {
                                const store = useTrackerStore.getState();
                                if (masteryTarget.isOverLevel) store.setOverLevelMastered(masteryTarget.catalogId, !isMastered);
                                else store.setMastered(masteryTarget.catalogId, !isMastered);
                            }}
                            className={`inline-flex min-h-11 min-w-11 max-w-full items-center justify-center rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                                isMastered
                                    ? "border-[color:var(--wf-success)]/45 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)] hover:opacity-90"
                                    : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text-strong)] hover:border-[color:var(--wf-accent-border)] hover:bg-[color:var(--wf-hover)]"
                            }`}
                        >
                            {masteryTarget.kind === "direct"
                                ? (isMastered ? "✓ Mastered" : "Mark Mastered")
                                : (isMastered ? `✓ ${masteryTarget.name} mastered` : `Mark ${masteryTarget.name} mastered`)}
                        </button>
                    )}
                    {ownable && catalogId && itemStatus && (
                        <button
                            type="button"
                            className={ACTION_SM}
                            aria-label={`${inGoals ? "In Goals" : "Add to Goals"}: ${name}`}
                            aria-disabled={inGoals || undefined}
                            onClick={() => {
                                if (!inGoals) useTrackerStore.getState().addGoalCatalog(catalogId, 1, itemStatus.kind);
                            }}
                        >
                            {inGoals ? "In Goals" : "Add to Goals"}
                        </button>
                    )}
                    {detail && (
                        <button
                            type="button"
                            className={ACTION_SM}
                            aria-label={`Dossier for ${name}`}
                            onClick={() => {
                                closeOnNavigation();
                                openSearchDetailFromWorkspace(detail);
                            }}
                        >
                            Dossier
                        </button>
                    )}
                    {relicKey && (
                        <button
                            type="button"
                            className={ACTION_SM}
                            aria-label={`Relic Planner for ${name}`}
                            onClick={() => {
                                setPendingRelicSearch(relicKey);
                                closeOnNavigation();
                                useTrackerStore.getState().setActivePage("relic_planner");
                            }}
                        >
                            Relic Planner
                        </button>
                    )}
                </div>
            )}
        </li>
    );
}

function WantedHere({ sources }: { sources: readonly string[] }) {
    const goals = useTrackerStore((store) => store.state.goals);
    const inventory = useTrackerStore((store) => store.state.inventory);
    const wanted = useMemo(() => {
        const selected = new Set(sources);
        return goals.flatMap((goal) => {
            if (goal.isActive === false || !getAcquisitionByCatalogId(goal.catalogId as CatalogId)?.sources.some((source) => selected.has(source))) return [];
            const remaining = Math.max(0, goal.qty - getOwnedCountForGoal(goal, inventory));
            return remaining ? [{ id: goal.id, name: FULL_CATALOG.recordsById[goal.catalogId as CatalogId]?.displayName ?? goal.catalogId, remaining }] : [];
        }).sort((a, b) => b.remaining - a.remaining || a.name.localeCompare(b.name));
    }, [sources, goals, inventory]);
    return <section className={CARD}>
        <h3 className={HEADING}>Wanted Here</h3>
        {wanted.length ? <ul className="flex flex-wrap gap-1.5">{wanted.map((row) => <li className={CHIP} key={row.id}>{row.name} · {row.remaining} left</li>)}</ul>
            : <p className={MUTED}>No active goals overlap these sources.</p>}
    </section>;
}

function CurrencyRewards({ rewards, steelPathMode }: { rewards: readonly CurrencyReward[]; steelPathMode: boolean }) {
    if (!rewards.length) return null;
    const riskOrder = ["Low", "Medium", "High"];
    const ordered = [...rewards].sort((a, b) => riskOrder.indexOf(a.indexWager?.risk ?? "") - riskOrder.indexOf(b.indexWager?.risk ?? "")
        || (a.context.rotation ?? "").localeCompare(b.context.rotation ?? "") || b.unitsPerBundle - a.unitsPerBundle);
    return <section className={CARD}>
        <h3 className={HEADING}>Published currency rewards</h3>
        <ul className="divide-y divide-[color:var(--wf-border-subtle)] text-sm">
            {ordered.map((reward) => {
                const chance = reward.chance;
                const percent = chance.kind === "unknown" ? null : `${NUMBER.format(chance.value * 100)}%`;
                const odds = chance.kind === "unknown" ? "Chance not published"
                    : chance.kind === "conditional" ? `${percent} when the table rolls${chance.trigger.kind === "known" ? ` (${NUMBER.format(chance.trigger.value * 100)}% trigger)` : " (trigger chance not published)"}`
                        : chance.semantics === "table-slot" ? `${percent} per table roll` : percent;
                const context = [
                    steelPathMode && reward.context.gameMode !== "Caches" ? (reward.sourceId.endsWith("-extra") ? "Steel Path table" : "Published base table") : null,
                    reward.context.stageLabel ?? (reward.context.gameMode === "Caches" && reward.context.rotation && ROTATIONS.some((letter) => letter === reward.context.rotation)
                        ? `Find ${ROTATIONS.indexOf(reward.context.rotation as Rotation) + 1} caches` : reward.context.gameMode),
                    reward.context.rotation ? `Rotation ${reward.context.rotation}` : null,
                    reward.matchingSlot && reward.context.gameMode !== "Caches" ? `Slot ${reward.matchingSlot}` : null,
                    reward.context.isEvent ? "Event table · current availability unconfirmed" : null,
                ].filter(Boolean).join(" · ");
                return <li key={reward.id} className="space-y-1 py-2">
                    <div className="font-semibold text-[color:var(--wf-text-strong)]">{reward.bundleCount > 1 ? `${reward.bundleCount} × ` : ""}{reward.unitsPerBundle.toLocaleString()} {currencyRewardDisplayName(reward)}</div>
                    {context && <p className={MUTED}>{context}</p>}
                    {reward.indexWager && <p className={MUTED}>{reward.indexWager.risk} risk · {reward.indexWager.entryCredits.toLocaleString()} Credits wager per match · {reward.indexWager.pointTarget} points for full return</p>}
                    <p>{odds}{reward.publishedSlotChances && ` · Published slot chances: ${reward.publishedSlotChances.map((value) => `${NUMBER.format(value * 100)}%`).join(" / ")}`}</p>
                    {reward.indexWager && <a className={EXTERNAL_LINK} href="https://wiki.warframe.com/w/The_Index" target="_blank" rel="noreferrer">Wager details</a>}
                </li>;
            })}
        </ul>
        <a className={EXTERNAL_LINK} href={TABLE_LINK} target="_blank" rel="noreferrer">Official drop tables</a>
    </section>;
}

function Rewards({ tabs, knownRolls, steelPathMode, closeOnNavigation }: RewardSelection & { steelPathMode: boolean; closeOnNavigation: () => void }) {
    const [tabKind, setTabKind] = useState<RewardTab["kind"]>("all");
    const all = tabs[0];
    const active = tabs.find((tab) => tab.kind === tabKind) ?? all;
    const lootByTab = useMemo(() => new Map(tabs.map((tab) => [tab.kind, collectLoot(tab, knownRolls)])), [knownRolls, tabs]);
    const currencyIds = all.currencySources;
    const [currency, setCurrency] = useState<{ ids: readonly string[]; rewards: CurrencyReward[]; incomplete: boolean }>();
    useEffect(() => {
        if (!currencyIds.length) return;
        let cancelled = false;
        void Promise.allSettled(currencyIds.map((id) => getCurrencyRewardsForSource(id))).then((results) => {
            if (cancelled) return;
            const rewards = new Map<string, CurrencyReward>();
            for (const result of results) if (result.status === "fulfilled") {
                for (const reward of result.value) rewards.set(reward.id, reward);
            }
            setCurrency({ ids: currencyIds, rewards: [...rewards.values()], incomplete: results.some((result) => result.status === "rejected") });
        });
        return () => { cancelled = true; };
    }, [currencyIds]);
    const currentCurrency = currency?.ids === currencyIds ? currency : undefined;
    return <div className="space-y-3">
        {tabs.length > 1 && <div className="flex flex-wrap gap-1.5" role="group" aria-label="Drop variants">
            {tabs.map((tab) => <button type="button" className={`${CONTROL} aria-pressed:bg-[color:var(--wf-selection)] aria-pressed:text-[color:var(--wf-selection-text)]`} key={tab.kind} aria-pressed={active.kind === tab.kind} onClick={() => setTabKind(tab.kind)}>
                {tab.label} ({lootByTab.get(tab.kind)?.length ?? 0})
            </button>)}
        </div>}
        <RewardList key={active.kind} tab={active} loot={lootByTab.get(active.kind) ?? []} currency={currentCurrency} steelPathMode={steelPathMode} closeOnNavigation={closeOnNavigation} />
    </div>;
}

function RewardList({ tab, loot, currency, steelPathMode, closeOnNavigation }: {
    tab: RewardTab;
    loot: readonly LootRow[];
    currency?: { rewards: readonly CurrencyReward[]; incomplete: boolean };
    steelPathMode: boolean;
    closeOnNavigation: () => void;
}) {
    const [query, setQuery] = useState("");
    const [rotation, setRotation] = useState("");
    const [statusFilter, setStatusFilter] = useState<RewardStatusFilter>("all");
    const [visibleLimit, setVisibleLimit] = useState(100);
    const [inventory, mastery, goals] = useTrackerStore(useShallow((store) => [
        store.state.inventory,
        store.state.mastery,
        store.state.goals,
    ] as const));
    const q = itemNameKey(query);
    const availableCurrency = useMemo(() => currency?.rewards.filter((reward) => {
        const scope = tab.currencyRotations?.get(reward.sourceId);
        return tab.currencySources.includes(reward.sourceId) && (!scope || scope.has(reward.context.rotation ?? ""));
    }) ?? [], [currency, tab]);
    const currencyLabels = useMemo(() => new Set(availableCurrency.map((reward) => `${reward.sourceId}|${reward.context.rotation ?? ""}|${itemNameKey(reward.sourceLabel)}`)), [availableCurrency]);
    const lootRows = useMemo(
        () => loot.filter((row) => !row.roll || !currencyLabels.has(`${row.roll.table.nodeSource}|${row.roll.rotation ?? ""}|${itemNameKey(row.name)}`)),
        [currencyLabels, loot],
    );
    const statusByKey = useMemo(() => {
        const map = new Map<string, RewardItemStatus | null>();
        for (const row of lootRows) {
            map.set(row.key, isOwnableRewardId(row.catalogId) ? getRewardItemStatus(row.catalogId, inventory, mastery, goals) : null);
        }
        return map;
    }, [goals, inventory, lootRows, mastery]);
    const summary = useMemo(() => {
        const uniqueOwnable = new Set<string>();
        const uniqueOwned = new Set<string>();
        const masterableTargets = new Set<string>();
        const masteredTargets = new Set<string>();
        for (const row of lootRows) {
            const st = statusByKey.get(row.key);
            if (!st || !row.catalogId) continue;
            const cid = getCanonicalCatalogId(row.catalogId);
            uniqueOwnable.add(cid);
            if (st.isOwned) uniqueOwned.add(cid);
            if (st.masteryTarget && (st.masteryTarget.kind === "direct" || st.masteryTarget.kind === "parent")) {
                masterableTargets.add(st.masteryTarget.catalogId);
                if (st.isMastered) masteredTargets.add(st.masteryTarget.catalogId);
            }
        }
        return {
            ownable: uniqueOwnable.size,
            owned: uniqueOwned.size,
            masterable: masterableTargets.size,
            mastered: masteredTargets.size,
        };
    }, [lootRows, statusByKey]);
    const matches = lootRows.filter((row) =>
        (!rotation || row.roll?.rotation === rotation)
        && (!q || itemNameKey(row.name).includes(q) || row.catalogId?.toLowerCase().includes(q))
        && matchesRewardStatusFilter(statusByKey.get(row.key) ?? null, statusFilter));
    const filteredCurrency = statusFilter === "all" ? availableCurrency.filter((reward) => (!rotation || reward.context.rotation === rotation)
        && (!q || itemNameKey(reward.sourceLabel).includes(q) || itemNameKey(currencyRewardDisplayName(reward)).includes(q))) : [];
    const hasRotations = tab.rolls.some((roll) => roll.rotation);
    const showTable = tab.rolls.some((roll) => roll.table !== tab.rolls[0]?.table);
    return <div className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-2">
            <input type="search" className={`${FIELD} sm:col-span-2`} placeholder="Filter items by name or ID…" aria-label="Filter rewards by name or ID" value={query} onChange={(event) => setQuery(event.target.value)} />
            <select className={FIELD} value={statusFilter} aria-label="Reward ownership status" onChange={(event) => setStatusFilter(event.currentTarget.value as RewardStatusFilter)}>
                <option value="all">All statuses</option>
                <option value="needed">Still needed</option>
                <option value="owned">Owned</option>
                <option value="mastered">Mastered</option>
                <option value="unmastered">Unmastered</option>
            </select>
            {hasRotations && <select className={FIELD} value={rotation} aria-label="Reward rotation" onChange={(event) => setRotation(event.target.value)}>
                <option value="">All rotations</option>
                {ROTATIONS.filter((letter) => tab.rolls.some((roll) => roll.rotation === letter)).map((letter) => <option key={letter} value={letter}>Rotation {letter}</option>)}
            </select>}
        </div>
        {tab.usesNormalFallback && <p className={MUTED}>Normal table fallback · No separate Steel Path reward table is published for this mission.</p>}
        <details className={CARD}>
            <summary className="flex min-h-11 cursor-pointer items-center font-medium text-[color:var(--wf-accent-text)] before:mr-2 before:content-['▸']">Drop tables and sources</summary>
            {tab.sources.length ? <ul className="space-y-1 text-xs">
                {tab.sources.map((id) => <li key={id}>{formatSourceDisplayLabel(SOURCE_INDEX[id as SourceId]?.label ?? id)} <code className="text-[color:var(--wf-text-muted)]">{id}</code></li>)}
            </ul> : <p className={MUTED}>No reward sources are mapped here.</p>}
            {tab.rolls.length > 0 && <a className={EXTERNAL_LINK} href={TABLE_LINK} target="_blank" rel="noreferrer">Official drop tables</a>}
        </details>
        <WantedHere sources={tab.sources} />
        {statusFilter === "all" && !currency && tab.currencySources.length > 0 && <p role="status" className={MUTED}>Loading currency rewards…</p>}
        {statusFilter === "all" && currency?.incomplete && <p className="text-sm text-[color:var(--wf-warning)]">Some currency reward data could not be loaded.</p>}
        <CurrencyRewards rewards={filteredCurrency} steelPathMode={steelPathMode} />
        <section className={CARD}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className={HEADING}>{hasRotations ? "Rewards by rotation" : "Obtainable here"}</h3>
                {summary.ownable > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
                        <span className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-1.5 py-px font-medium text-[color:var(--wf-text-muted)]">
                            Owned {summary.owned}/{summary.ownable}
                        </span>
                        {summary.masterable > 0 && (
                            <span className={`rounded border px-1.5 py-px font-medium ${
                                summary.mastered === summary.masterable
                                    ? "border-[color:var(--wf-success)]/45 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text-muted)]"
                            }`}>
                                Mastered {summary.mastered}/{summary.masterable}
                            </span>
                        )}
                    </div>
                )}
            </div>
            {matches.length === 0 ? <p className={MUTED}>{q || rotation || statusFilter !== "all" ? "No matching item rewards for these filters." : "No item rewards are mapped here."}</p> : <>
                <p className={MUTED}>Showing {Math.min(visibleLimit, matches.length).toLocaleString()} of {lootRows.length.toLocaleString()} item rows</p>
                <ul>{matches.slice(0, visibleLimit).map((row) => <RewardItem key={row.key} row={row} itemStatus={statusByKey.get(row.key) ?? null} steelPathMode={steelPathMode} showTable={showTable} closeOnNavigation={closeOnNavigation} />)}</ul>
                {matches.length > visibleLimit && <button type="button" className={CONTROL} onClick={() => setVisibleLimit((limit) => limit + 100)}>Show more rewards</button>}
            </>}
        </section>
    </div>;
}

function Junction({ node, completed, completedPrereqs, completedNodes }: {
    node: StarChartNode;
    completed: boolean;
    completedPrereqs: Readonly<Record<string, boolean>>;
    completedNodes: Readonly<Record<string, boolean>>;
}) {
    const observed = useTrackerStore((store) => store.state.accountObservations?.challenges);
    const meta = useMemo(() => getExportRegionJunctionMeta(node.junctionTag), [node.junctionTag]);
    const definition = PREREQ_BY_ID.get(node.id.replace(/^node:/, ""));
    const labelFor = (id: string) => PREREQ_BY_ID.get(id)?.label ?? id;
    const from = PLANET_BY_ID.get(node.planetId)?.name ?? meta?.planetName ?? node.planetId;
    const destination = node.unlocksPlanetId ? PLANET_BY_ID.get(node.unlocksPlanetId)?.name ?? node.unlocksPlanetId : undefined;
    return <section className={CARD}>
        <h3 className={HEADING}>Junction</h3>
        {destination && <p className="font-semibold text-[color:var(--wf-text-strong)]">{from} to {destination}</p>}
        {!!meta?.nextNodeNames.length && <p className={MUTED}>Opens: {meta.nextNodeNames.join(", ")}</p>}
        {meta?.tasks.length ? <div>
            <h4 className={HEADING}>Junction Tasks</h4>
            <ul className="mt-1 space-y-1 text-sm">
                {meta.tasks.map(({ challengeId, label }) => {
                    const questName = /^Complete Quest:\s*(.+)$/i.exec(label)?.[1];
                    const questId = questName && QUEST_BY_NAME.get(itemNameKey(questName));
                    const observedDone = observed?.some((challenge) => challenge.completed === true && (
                        challenge.name === challengeId || challenge.name.endsWith(`/${challengeId}`) || challenge.id?.endsWith(`/${challengeId}`)
                    ));
                    const conditionDone = definition?.conditions?.some((condition) => {
                        if (condition.type !== "node_complete" || !completedNodes[condition.nodeId]) return false;
                        const name = NODE_BY_ID.get(condition.nodeId)?.name;
                        return name !== undefined && itemNameKey(label).includes(itemNameKey(name));
                    });
                    const done = completed || observedDone || conditionDone || Boolean(questId && completedPrereqs[questId]);
                    return <li key={challengeId} className="flex gap-2"><span aria-hidden="true" className={done ? "text-[color:var(--wf-success)]" : "text-[color:var(--wf-text-muted)]"}>{done ? "✓" : "○"}</span><span><span className="sr-only">{done ? "Complete: " : "Incomplete: "}</span>{label}</span></li>;
                })}
            </ul>
        </div> : definition && <div>
            <h4 className={HEADING}>Requirements</h4>
            <ul className="list-inside list-disc space-y-1 text-sm">
                {definition.prerequisites.map((id) => <li key={id}>{labelFor(id)}</li>)}
                {!!definition.anyPrerequisites?.length && <li>Either {definition.anyPrerequisites.map(labelFor).join(" or ")}</li>}
                {definition.conditions?.map((condition, index) => <li key={index}>{condition.type === "node_complete" ? `Complete ${NODE_BY_ID.get(condition.nodeId)?.name ?? condition.nodeId}` : describePrereqCondition(condition, labelFor)}</li>)}
            </ul>
            <p className={MUTED}>{definition.description}</p>
        </div>}
        {meta && (meta.credits > 0 || meta.masteryExp > 0 || meta.rewardItems.length > 0) && <div>
            <h4 className={HEADING}>Completion Rewards</h4>
            <ul className="mt-1 space-y-1.5 text-sm">
                {meta.credits > 0 && <li className="flex items-center gap-2"><CatalogThumb catalogId="currency:credits" name="Credits" size="xs" />{meta.credits.toLocaleString()} Credits</li>}
                {meta.masteryExp > 0 && <li>{meta.masteryExp.toLocaleString()} Mastery XP</li>}
                {meta.rewardItems.map((reward) => <li key={reward} className="flex items-center gap-2">
                    <CatalogThumb name={reward.replace(/^Quest:\s*/i, "")} entityKind={/^Quest:/i.test(reward) ? "quest" : undefined} size="xs" />{reward}
                </li>)}
            </ul>
        </div>}
    </section>;
}

function Hub({ node, planet }: { node: StarChartNode; planet?: StarChartPlanet }) {
    const incoming = useMemo(() => STAR_CHART_DATA.nodes.filter((entry) => entry.planetId === node.planetId && entry.edges.includes(node.id)), [node]);
    const outgoing = node.edges.map((id) => NODE_BY_ID.get(id)?.name ?? id);
    const key = node.id.split("/").at(-1) ?? "";
    return <section className={CARD}>
        <h3 className={HEADING}>Relay / Hub</h3>
        {planet && <p className="font-semibold text-[color:var(--wf-text-strong)]">{planet.name}</p>}
        <p className={MUTED}>{HUB_ROLES[key] ?? (/relay/i.test(node.name) ? "Tenno Relay — Syndicate rooms, Cephalon Simaris, Darvo’s Market, and Baro Ki’Teer visits." : "Social hub")}</p>
        {incoming.length > 0 && <p className={MUTED}>From: {incoming.map((entry) => entry.name).join(", ")}</p>}
        {outgoing.length > 0 && <p className={MUTED}>To: {outgoing.join(", ")}</p>}
    </section>;
}

function LocationProgress({ node, planet, steelPathMode, lockReason, prerequisites, nodeProgress }: {
    node?: StarChartNode;
    planet?: StarChartPlanet;
    steelPathMode: boolean;
    lockReason?: string;
    prerequisites?: Readonly<Record<string, boolean>>;
    nodeProgress?: ReadonlyMap<string, { done: boolean; tracked: boolean; lockReason?: string }>;
}) {
    const normal = useTrackerStore((store) => store.state.missions?.nodeCompleted ?? EMPTY_NODE_COMPLETED);
    const spAll = useTrackerStore((store) => store.state.missions?.steelPathNodeCompleted ?? EMPTY_NODE_COMPLETED);
    const steel = steelPathMode ? spAll : EMPTY_NODE_COMPLETED;
    const base = useTrackerStore((store) => store.state.prereqs?.completed ?? EMPTY_NODE_COMPLETED);
    const syndicates = useTrackerStore((store) => store.state.syndicates);
    const rank = useTrackerStore((store) => store.state.player?.masteryRank ?? null);
    const railjack = useTrackerStore((store) => store.state.intrinsics?.railjack ?? EMPTY_COUNTS);
    const counts = useTrackerStore((store) => store.state.inventory?.counts ?? EMPTY_COUNTS);
    const observations = useTrackerStore((store) => store.state.accountObservations);
    const mastered = useTrackerStore((store) => store.state.mastery?.mastered);
    const derivedPrereqs = useMemo(
        () => prerequisites ?? deriveCompletedMap(base, syndicates ?? [], rank, normal, railjack, counts, observations, spAll, undefined, mastered),
        [prerequisites, base, syndicates, rank, normal, railjack, counts, observations, spAll, mastered],
    );
    const completedNodes = useMemo(() => derivedPrereqs[PR.VORS_PRIZE] ? { ...VORS_PRIZE_IMPLIES_COMPLETED, ...normal } : normal, [derivedPrereqs, normal]);
    const bulkIds = useMemo(() => node || !planet ? [] : groupPlanetNodesForDisplay(STAR_CHART_DATA.nodes.filter((entry) => entry.planetId === planet.id))
        .flatMap(({ baseNodeId }) => {
            const entry = NODE_BY_ID.get(baseNodeId);
            return entry && tracksStarChartClear(entry, steelPathMode) ? [baseNodeId] : [];
        }), [node, planet, steelPathMode]);
    const availableBulkIds = useMemo(() => bulkIds.filter((id) => {
        const status = nodeProgress?.get(id);
        return !status?.lockReason || status.done;
    }), [bulkIds, nodeProgress]);
    const raw = steelPathMode ? steel : completedNodes;
    const junctionDone = node?.nodeType === "junction" && (normal[node.id] ?? derivedPrereqs[node.id.replace(/^node:/, "")] ?? false);
    const localNodeDone = Boolean(node && (raw[node.id] ?? (!steelPathMode && junctionDone)));
    const implied = Boolean(node && !steelPathMode && localNodeDone && !normal[node.id]);
    const path = steelPathMode ? "Steel Path" : "Normal";
    const bulkMarked = bulkIds.filter((id) => raw[id]).length;
    const lockedBulkCount = bulkIds.length - availableBulkIds.length;
    const remainingAvailable = availableBulkIds.filter((id) => !raw[id]);
    const allAvailableMarked = availableBulkIds.length > 0 && remainingAvailable.length === 0;
    const manuallyMarked = steelPathMode ? steel : normal;
    const canUnmark = allAvailableMarked && availableBulkIds.some((id) => manuallyMarked[id]);
    const levels = node ? getSteelPathEnemyLevels(node, steelPathMode) : null;
    const displayMissionType = node?.missionType && node.tileset?.startsWith("Archwing") && !/\bArchwing\b/i.test(node.missionType)
        ? `${node.missionType} (Archwing)`
        : node?.missionType;

    return <>
        {node && (displayMissionType || node.faction || node.targetLabel || levels) && <div className="flex flex-wrap gap-1.5">
            {displayMissionType && <span className={CHIP}>{displayMissionType}</span>}
            {node.faction && <span className={CHIP}>{node.faction}</span>}
            {levels && <span className={CHIP}>Enemy levels {levels.min}–{levels.max}{levels.levelDelta > 0 && ` (${path} +${levels.levelDelta})`}</span>}
            {node.targetLabel && <span className={CHIP}>Target: {node.targetLabel}</span>}
        </div>}
        {node?.nodeType === "junction" && <Junction node={node} completed={junctionDone} completedNodes={completedNodes} completedPrereqs={derivedPrereqs} />}
        {node?.nodeType === "hub" && <Hub node={node} planet={planet} />}
        {node && tracksStarChartClear(node, steelPathMode) && <div className={CARD}>
            <h3 className={HEADING}>{path} completion</h3>
            {implied ? <p className={MUTED}>Completed through prerequisite progress.</p> : lockReason ? <p className={MUTED}>{localNodeDone ? "Completed" : "Not completed"}</p> : (
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-[color:var(--wf-text-strong)]">
                    <input type="checkbox" className="size-4 accent-[color:var(--wf-accent-primary)]" checked={localNodeDone} onChange={(event) => {
                        const store = useTrackerStore.getState();
                        (steelPathMode ? store.setSteelPathNodeCompleted : store.setNodeCompleted)(node.id, event.target.checked);
                    }} />
                    {localNodeDone ? "Node completed" : "Mark node as completed"}
                </label>
            )}
        </div>}
        {bulkIds.length > 0 && <section className={CARD}>
            <h3 className={HEADING}>{path} completion</h3>
            <p className={MUTED}>{bulkMarked} of {bulkIds.length} tracked nodes completed{lockedBulkCount > 0 ? ` (${lockedBulkCount} locked)` : ""}</p>
            {!lockReason && availableBulkIds.length > 0 && (!allAvailableMarked || canUnmark) && <button type="button" className={CONTROL} onClick={() => {
                const store = useTrackerStore.getState();
                (steelPathMode ? store.setBulkSteelPathNodesCompleted : store.setBulkNodesCompleted)(
                    allAvailableMarked ? availableBulkIds.filter((id) => manuallyMarked[id]) : remainingAvailable,
                    !allAvailableMarked,
                );
            }}>{allAvailableMarked ? "Unmark manual completions" : lockedBulkCount > 0 ? `Mark ${remainingAvailable.length} unlocked complete` : "Mark remaining complete"}</button>}
        </section>}
    </>;
}

function ResourceStock({ catalogId }: { catalogId: CatalogId }) {
    const stock = useTrackerStore(({ state }) => getRecordedRewardStock(catalogId, state.inventory));
    return <span className={MUTED}>{stock === null ? "Stock unrecorded" : `Owned: ${stock.toLocaleString()}`}</span>;
}

function Resources({ planet, nodeId }: { planet: StarChartPlanet; nodeId?: string }) {
    const profile = useMemo(() => getRegionResourceProfile(planet.id, nodeId), [planet.id, nodeId]);
    const resources = useMemo(() => profile.ambient.map(({ name, rarity }) => ({
        name, rarity, catalogId: resolveCatalogId(itemNameKey(name), undefined),
    })), [profile]);
    return <section className={CARD}>
        <h3 className={HEADING}>Region Resources</h3>
        {profile.note && <p className={MUTED}>{profile.note}</p>}
        {resources.length > 0 && <ul className="space-y-1.5 text-sm">
            {resources.map(({ name, rarity, catalogId }) => <li key={name} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <span className="flex min-w-0 items-center gap-2"><CatalogThumb catalogId={catalogId} name={name} size="xs" />{name}</span>
                <span className="flex flex-wrap items-center gap-2">{rarity && <span className={CHIP}>{rarity}</span>}{catalogId && <ResourceStock catalogId={catalogId} />}</span>
            </li>)}
        </ul>}
        {profile.conditional.length > 0 && <details>
            <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">Conditional rewards and pickups</summary>
            <ul className="space-y-2 text-sm">{profile.conditional.map((pickup) => <li key={`${pickup.name}:${pickup.condition}`}><strong>{pickup.name}</strong> — {pickup.condition}</li>)}</ul>
        </details>}
        {profile.evidence[0] && <a className={EXTERNAL_LINK} href={profile.evidence[0].url} target="_blank" rel="noreferrer">Resource source</a>}
    </section>;
}

export function StarChartInspector({ planet, group, activity, steelPathMode, isInModal, onClose, children, lockReason, prerequisites, nodeProgress }: {
    planet?: StarChartPlanet;
    group?: NodeGroup;
    activity?: { title: string; sourceIds: readonly string[] };
    steelPathMode: boolean;
    isInModal?: boolean;
    onClose: () => void;
    children?: ReactNode;
    lockReason?: string;
    prerequisites?: Readonly<Record<string, boolean>>;
    nodeProgress?: ReadonlyMap<string, { done: boolean; tracked: boolean; lockReason?: string }>;
}) {
    const mobile = useBelowLgViewport();
    const headingId = useId();
    const dialogRef = useRef<HTMLElement>(null);
    const frameRef = useRef<HTMLDivElement>(null);
    const closeRef = useRef<HTMLButtonElement>(null);
    const returnFocusRef = useRef<HTMLElement | SVGElement | null>(null);
    const node = group ? NODE_BY_ID.get(group.baseNodeId) : undefined;
    const region = planet ?? (group ? PLANET_BY_ID.get(group.planetId) : undefined);
    const sourceIds = activity?.sourceIds;
    const selection = activity ? `activity:${activity.title}` : group?.key ?? region?.id;
    const title = activity?.title ?? group?.displayName ?? region?.name;
    const rewards = useMemo(() => group || sourceIds ? buildRewardSelection(group, region, sourceIds, steelPathMode) : undefined, [group, region, sourceIds, steelPathMode]);

    useAccessibleDialog({ isOpen: mobile && Boolean(title), onClose, dialogRef, initialFocusRef: closeRef });
    useEffect(() => {
        const frame = frameRef.current;
        const viewport = window.visualViewport;
        if (!frame || !viewport) return;
        // The on-screen keyboard can shrink the visual viewport without
        // resizing fixed CSS boxes. Keep the header and scroller on screen.
        const fitViewport = () => {
            frame.style.top = `${viewport.offsetTop}px`;
            frame.style.height = `${viewport.height}px`;
        };
        fitViewport();
        viewport.addEventListener("resize", fitViewport);
        viewport.addEventListener("scroll", fitViewport);
        return () => {
            viewport.removeEventListener("resize", fitViewport);
            viewport.removeEventListener("scroll", fitViewport);
        };
    }, [mobile, title]);
    useEffect(() => {
        if (mobile || !selection) return;
        const target = document.activeElement;
        if (target !== document.body && (target instanceof HTMLElement || target instanceof SVGElement) && !dialogRef.current?.contains(target)) {
            returnFocusRef.current = target;
        }
    }, [mobile, selection]);

    if (!title) return null;
    const kind = activity ? "Activity" : node?.nodeType === "hub" || region?.kind === "hub" ? "Hub" : group ? "Node" : "Region";
    const close = () => {
        onClose();
        if (!mobile && returnFocusRef.current?.isConnected) returnFocusRef.current.focus({ preventScroll: true });
    };
    const panel = <>
        <header className="flex shrink-0 items-start justify-between gap-2 border-b border-[color:var(--wf-border-subtle)] px-3 py-2">
            <div className="min-w-0 self-center [overflow-wrap:anywhere]">
                <p className="text-xs uppercase tracking-wide text-[color:var(--wf-text-muted)]">{kind} · {steelPathMode ? "Steel Path" : "Normal"}</p>
                <h2 id={headingId} className="text-base font-semibold text-[color:var(--wf-text-strong)]">{title}</h2>
                {region && (group || activity) && <p className={MUTED}>{region.name}</p>}
            </div>
            <button ref={closeRef} type="button" className={`${CONTROL} shrink-0`} aria-label="Close Star Chart inspector" onClick={close}>Close</button>
        </header>
        <div key={selection} className="min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 py-3 scroll-py-3 [overflow-wrap:anywhere]">
            {lockReason && <p className="rounded-lg border border-[color:var(--wf-warning)]/35 bg-[color:var(--wf-warning-soft)] p-2 text-sm text-[color:var(--wf-warning)]">{lockReason}</p>}
            {!activity && <LocationProgress node={node} planet={region} steelPathMode={steelPathMode} lockReason={lockReason} prerequisites={prerequisites} nodeProgress={nodeProgress} />}
            {children}
            {!activity && region && <Resources planet={region} nodeId={node?.id} />}
            {!activity && !group && region?.selectable === false && <p className={MUTED}>No mission nodes are mapped for this region.</p>}
            {rewards?.tabs.length && (activity || node?.nodeType !== "junction" && node?.nodeType !== "hub" || rewards.tabs[0].sources.length > 0) ? (
                <Rewards key={`${selection}:${steelPathMode}`} {...rewards} steelPathMode={steelPathMode} closeOnNavigation={() => { if (mobile || isInModal) onClose(); }} />
            ) : null}
        </div>
    </>;

    if (mobile) return createPortal(
        <div ref={frameRef} className="wf-dialog-frame fixed inset-x-0 top-0 z-[60] flex h-dvh items-end justify-center [@media(orientation:landscape)]:items-center">
            <div aria-hidden="true" className="wf-modal-backdrop absolute inset-0" onClick={onClose} />
            <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={headingId} tabIndex={-1}
                className="wf-dialog relative flex max-h-full w-full min-w-0 flex-col overflow-hidden rounded-2xl border focus:outline-none">
                {panel}
            </section>
        </div>,
        document.body,
    );

    return <aside ref={dialogRef} aria-labelledby={headingId} className={`wf-inspector flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border lg:sticky lg:top-4 ${isInModal ? "max-h-[calc(100dvh-6rem)]" : "max-h-[calc(100dvh-2rem)]"}`}>
        {panel}
    </aside>;
}
