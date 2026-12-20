import { useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useTrackerStore } from "../store/store";
import { getAllRelics, scoreRelicsForItems, type RelicEntry } from "../domain/catalog/relicCatalog";
import type { RelicAvailabilityStatus } from "../domain/catalog/relicAvailability";
import { getReconciledRelicAvailabilityStatus } from "../domain/logic/acquisitionAvailability";
import { buildRelicGoalItemIds } from "../domain/logic/relicGoalExpansion";
import { deriveCompletedMap } from "../domain/logic/syndicatePrereqs";
import { getOwnedRelicCount, getRelicInventoryIds } from "../domain/items/relicInventory";
import { VOID_TRACES_ID } from "../domain/items/relicRefinementInputs";
import { useVaultTraderData } from "../lib/useVaultTraderData";
import { useWorldStateData } from "../lib/useWorldStateData";
import { isWorldStateEntryActive } from "../lib/worldStateCache";
import { expectedDucatsPerRelic, recommendRefinement, type RelicRarity } from "../domain/logic/relicEfficiency";
import { RelicAcquisitionMethods } from "../components/acquisition/RelicAcquisitionMethods";
import { RelicRewardName } from "./relics/RelicRewardName";
import RelicFarming from "./relics/RelicFarming";
import VoidTraceCalc from "./relics/VoidTraceCalc";
import {
    WorkspaceAction,
    WorkspaceCommandBar,
    WorkspaceEmptyState,
    WorkspaceHero,
    WorkspacePillButton,
    WorkspaceSection,
    WorkspaceSegmented,
    WorkspaceSegmentedButton,
    WorkspaceSplitPane,
    WorkspaceStat,
} from "../components/workspace/WorkspaceChrome";

const EMPTY_BOOLEAN_RECORD: Record<string, boolean> = {};
const EMPTY_NUMBER_RECORD: Record<string, number> = {};
const EMPTY_LIST: never[] = [];
const ERA_FILTERS = ["all", "lith", "meso", "neo", "axi", "requiem", "omnia"] as const;
type EraFilter = typeof ERA_FILTERS[number];
type ListFilter = "all" | "goal" | "owned" | "vaulted";
type OverviewTab = "farm" | "traces";

function tierClass(tier: string): string {
    const classes: Record<string, string> = {
        Lith: "border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]",
        Meso: "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]",
        Neo: "border-[color:var(--wf-accent-primary)]/40 bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]",
        Axi: "border-[color:var(--wf-accent-gold)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-accent-gold)]",
        Requiem: "border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]",
        Omnia: "border-[color:var(--wf-accent-teal)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-accent-teal)]",
    };
    return classes[tier] ?? "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]";
}

function availabilityLabel(status: RelicAvailabilityStatus): string {
    if (status === "available") return "Current";
    if (status === "prime_resurgence") return "Resurgence";
    if (status === "baro") return "Baro";
    if (status === "vaulted") return "Vaulted";
    if (status === "retired") return "Retired";
    return "Unconfirmed";
}

function availabilityBadgeClass(status: RelicAvailabilityStatus): string {
    if (status === "available") return "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]";
    if (status === "prime_resurgence") return "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]";
    if (status === "baro") return "border-[color:var(--wf-accent-gold)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-accent-gold)]";
    if (status === "vaulted" || status === "retired") return "border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]";
    return "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]";
}

function rarityClass(rarity: string): string {
    if (rarity === "Rare") return "text-[color:var(--wf-accent-gold)]";
    if (rarity === "Uncommon") return "text-[color:var(--wf-info)]";
    return "text-[color:var(--wf-text-muted)]";
}

function refinementIds(relicKey: string): Array<{ label: string; id: string | undefined }> {
    const [tier, name] = relicKey.split(" ");
    const ids = tier && name ? getRelicInventoryIds(`data:relic/${tier}/${name}`) : [];
    const suffixes = ["Bronze", "Silver", "Gold", "Platinum"];
    const mapped = suffixes.map((suffix, index) => ({
        label: ["Intact", "Exceptional", "Flawless", "Radiant"][index]!,
        id: ids.find((value) => value.endsWith(suffix)),
    }));
    if (mapped.every((entry) => !entry.id) && ids.length > 0) {
        return [{ label: "Intact", id: ids[0] }];
    }
    return mapped;
}

function RelicInspector({
    relic,
    availability,
    goalItemIds,
    counts,
    now,
    setCount,
}: {
    relic: RelicEntry;
    availability: RelicAvailabilityStatus;
    goalItemIds: Set<string>;
    counts: Record<string, number>;
    now: number;
    setCount: (key: string, count: number) => void;
}) {
    const worldState = useWorldStateData();
    const activeFissures = useMemo(
        () => (worldState?.fissures ?? [])
            .filter((entry) => isWorldStateEntryActive(entry, now) && (entry.tier === relic.tier || entry.tier === "Omnia"))
            .slice(0, 8),
        [now, relic.tier, worldState],
    );
    const ownedIds = refinementIds(relic.key);
    const totalOwned = ownedIds.reduce((sum, entry) => sum + (entry.id ? Number(counts[entry.id] ?? 0) : 0), 0);
    const ducats = expectedDucatsPerRelic(
        relic.rewards.map((reward) => ({ rarity: reward.rarity as RelicRarity, itemName: reward.itemName })),
    );
    const goalMatches = relic.rewards.filter((reward) => reward.catalogId && goalItemIds.has(reward.catalogId));
    const topTargetRarity = goalMatches[0]?.rarity as RelicRarity | undefined;
    const recommendation = topTargetRarity ? recommendRefinement(topTargetRarity) : null;

    return (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 sm:p-4">
            <WorkspaceSection
                title={relic.displayName}
                subtitle={`${availabilityLabel(availability)} · ${totalOwned.toLocaleString()} owned · ~${ducats.toFixed(0)} Intact Ducats`}
                actions={
                    <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${availabilityBadgeClass(availability)}`}>
                            {availabilityLabel(availability)}
                        </span>
                        {goalMatches.length > 0 && (
                            <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[color:var(--wf-accent-text)]">
                                {goalMatches.length} goal match{goalMatches.length === 1 ? "" : "es"}
                            </span>
                        )}
                        {recommendation && (
                            <span
                                title={recommendation.reason}
                                className="rounded-full border border-[color:var(--wf-accent-gold)]/40 bg-[color:var(--wf-warning-soft)] px-2 py-0.5 text-[10px] font-semibold text-[color:var(--wf-accent-gold)]"
                            >
                                Rec: {recommendation.tier}
                            </span>
                        )}
                    </div>
                }
            >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[color:var(--wf-text-muted)]">
                    <span>
                        Intact table:{" "}
                        <RelicRewardName
                            relic={relic}
                            className="cursor-help font-semibold text-[color:var(--wf-text-strong)] underline decoration-dotted underline-offset-4"
                        />
                    </span>
                    <span className="font-mono text-[11px] tabular-nums">{relic.rewards.length} reward slots</span>
                </div>
                <div className="space-y-1.5">
                    {relic.rewards.map((reward, index) => {
                        const isGoal = reward.catalogId ? goalItemIds.has(reward.catalogId) : false;
                        return (
                            <div
                                key={`${reward.itemName}-${index}`}
                                className={`flex min-w-0 items-center gap-2 rounded-xl border px-2.5 py-2 text-xs ${
                                    isGoal
                                        ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]"
                                }`}
                            >
                                <span className={`w-16 shrink-0 font-semibold ${rarityClass(reward.rarity)}`}>{reward.rarity}</span>
                                <span className="min-w-0 flex-1 truncate font-medium text-[color:var(--wf-text-strong)]">
                                    {reward.quantity && reward.quantity > 1 ? `${reward.quantity}× ` : ""}
                                    {reward.itemName}
                                </span>
                                <span className="shrink-0 font-mono tabular-nums text-[color:var(--wf-text-muted)]">
                                    {reward.chance.toFixed(2)}%
                                </span>
                                <span
                                    className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] ${
                                        isGoal
                                            ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                            : "border-[color:var(--wf-border-subtle)] text-[color:var(--wf-text-dim)]"
                                    }`}
                                >
                                    {isGoal ? "Goal" : "Pool"}
                                </span>
                            </div>
                        );
                    })}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {ownedIds.map((entry) => {
                        const qty = entry.id ? Math.max(0, Math.floor(Number(counts[entry.id] ?? 0) || 0)) : 0;
                        return (
                            <div
                                key={entry.label}
                                className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-2"
                            >
                                <div className="text-[10px] text-[color:var(--wf-text-dim)]">{entry.label}</div>
                                <div className="mt-1 flex items-center justify-between gap-1">
                                    <span className="font-mono text-sm tabular-nums text-[color:var(--wf-text-strong)]">{qty}</span>
                                    {entry.id ? (
                                        <span className="flex gap-1">
                                            <button
                                                type="button"
                                                aria-label={`Decrease ${entry.label} relics`}
                                                onClick={() => setCount(entry.id!, Math.max(0, qty - 1))}
                                                className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                                            >
                                                −
                                            </button>
                                            <button
                                                type="button"
                                                aria-label={`Increase ${entry.label} relics`}
                                                onClick={() => setCount(entry.id!, qty + 1)}
                                                className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                                            >
                                                +
                                            </button>
                                        </span>
                                    ) : null}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </WorkspaceSection>

            <WorkspaceSection
                title="Best drop nodes & live fissures"
                subtitle="Active World State fissures and mission/vendor acquisition paths."
            >
                {activeFissures.length > 0 && (
                    <div className="mb-3 grid gap-2 sm:grid-cols-2">
                        {activeFissures.map((fissure) => {
                            const minutes = Math.max(0, Math.floor((Date.parse(fissure.expiry) - now) / 60_000));
                            return (
                                <div
                                    key={fissure.id}
                                    className="min-w-0 rounded-xl border border-[color:var(--wf-info)]/30 bg-[color:var(--wf-info-soft)] p-2.5 text-xs"
                                >
                                    <div className="flex items-center justify-between gap-2 font-semibold text-[color:var(--wf-info)]">
                                        <span>{fissure.tier}{fissure.isStorm ? " Storm" : ""}{fissure.isHard ? " · SP" : ""}</span>
                                        <span className="font-mono text-[10px] tabular-nums">{minutes}m</span>
                                    </div>
                                    <div className="mt-1 truncate text-[color:var(--wf-text)]">{fissure.node} · {fissure.missionType}</div>
                                </div>
                            );
                        })}
                    </div>
                )}
                {relic.missions.length > 0 ? (
                    <div className="space-y-1.5">
                        {relic.missions
                            .slice()
                            .sort((a, b) => b.chance - a.chance)
                            .slice(0, 8)
                            .map((mission, index) => (
                                <div
                                    key={`${mission.pathLabel}-${index}`}
                                    className="flex min-w-0 items-center gap-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-2 text-xs"
                                >
                                    <span className="min-w-0 flex-1 truncate text-[color:var(--wf-text)]">
                                        {mission.pathLabel.replace(/^missionRewards\s*\/\s*/, "")}
                                    </span>
                                    <span className="shrink-0 font-mono tabular-nums text-[color:var(--wf-text-muted)]">
                                        {mission.chance.toFixed(1)}%
                                    </span>
                                </div>
                            ))}
                    </div>
                ) : (
                    <WorkspaceEmptyState
                        title="No active mission drops"
                        description="This relic is vaulted or only available through rotating traders or owned inventory."
                        className="py-5"
                    />
                )}
                <div className="mt-3 border-t border-[color:var(--wf-border-subtle)] pt-3">
                    <RelicAcquisitionMethods relicKey={relic.key} availability={availability} />
                </div>
            </WorkspaceSection>

            <WorkspaceSection
                title="Refinement, Radshare & efficiency"
                subtitle="Compare trace spending, target rarity odds, and Ducat return."
            >
                <VoidTraceCalc selectedRelicKey={relic.key} compact />
            </WorkspaceSection>
        </div>
    );
}

function OverviewInspector({
    tab,
    onTabChange,
    farmingKeys,
    setFarmingKeys,
}: {
    tab: OverviewTab;
    onTabChange: (tab: OverviewTab) => void;
    farmingKeys: Set<string>;
    setFarmingKeys: React.Dispatch<React.SetStateAction<Set<string>>>;
}) {
    return (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-[color:var(--wf-accent-primary)]">
                        Relic Operations Overview
                    </div>
                    <p className="text-xs text-[color:var(--wf-text-muted)]">
                        Select any relic on the left for its full dossier, or use the system-wide farm & trace planners below.
                    </p>
                </div>
                <WorkspaceSegmented>
                    <WorkspaceSegmentedButton active={tab === "farm"} onClick={() => onTabChange("farm")}>
                        Top Farm Nodes
                    </WorkspaceSegmentedButton>
                    <WorkspaceSegmentedButton active={tab === "traces"} onClick={() => onTabChange("traces")}>
                        Void Trace Planner
                    </WorkspaceSegmentedButton>
                </WorkspaceSegmented>
            </div>
            {tab === "farm" ? (
                <RelicFarming selectedKeys={farmingKeys} setSelectedKeys={setFarmingKeys} />
            ) : (
                <VoidTraceCalc compact />
            )}
        </div>
    );
}

export default function RelicPlanner() {
    const vaultTrader = useVaultTraderData();
    const worldState = useWorldStateData();
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 30_000);
        return () => window.clearInterval(timer);
    }, []);

    const { goals, inventory, completedPrereqs, syndicates, masteryRank, nodeCompleted, railjackIntrinsics, setCount } = useTrackerStore(
        useShallow((state) => ({
            goals: state.state.goals ?? EMPTY_LIST,
            inventory: state.state.inventory,
            completedPrereqs: state.state.prereqs?.completed ?? EMPTY_BOOLEAN_RECORD,
            syndicates: state.state.syndicates ?? EMPTY_LIST,
            masteryRank: state.state.player?.masteryRank ?? null,
            nodeCompleted: state.state.missions?.nodeCompleted ?? EMPTY_BOOLEAN_RECORD,
            railjackIntrinsics: state.state.intrinsics?.railjack ?? EMPTY_NUMBER_RECORD,
            setCount: state.setCount,
        })),
    );
    const completed = useMemo(
        () => deriveCompletedMap(completedPrereqs, syndicates, masteryRank, nodeCompleted, railjackIntrinsics, inventory.counts ?? EMPTY_NUMBER_RECORD),
        [completedPrereqs, inventory.counts, masteryRank, nodeCompleted, railjackIntrinsics, syndicates],
    );
    const goalItemIds = useMemo(
        () => buildRelicGoalItemIds({
            goals: goals.filter((goal) => goal.isActive !== false && (goal.type === "item" || goal.type === "mod" || goal.type === "arcane")),
            inventory,
            completedPrereqs: completed,
        }),
        [completed, goals, inventory],
    );
    const allRelics = useMemo(
        () => getAllRelics().slice().sort((a, b) => a.displayName.localeCompare(b.displayName)),
        [],
    );
    const availabilityByKey = useMemo(
        () => new Map(allRelics.map((relic) => [relic.key, getReconciledRelicAvailabilityStatus(relic.key, vaultTrader)] as const)),
        [allRelics, vaultTrader],
    );
    const ownedByKey = useMemo(
        () => new Map(allRelics.map((relic) => [relic.key, getOwnedRelicCount(relic.key, inventory.counts ?? EMPTY_NUMBER_RECORD)] as const)),
        [allRelics, inventory.counts],
    );
    const scoredByKey = useMemo(
        () => new Map(scoreRelicsForItems(goalItemIds).map((entry) => [entry.relic.key, entry] as const)),
        [goalItemIds],
    );
    const goalKeys = useMemo(() => new Set(scoredByKey.keys()), [scoredByKey]);

    const [era, setEra] = useState<EraFilter>("all");
    const [listFilter, setListFilter] = useState<ListFilter>(goalKeys.size > 0 ? "goal" : "all");
    const [search, setSearch] = useState("");
    const [selectedKey, setSelectedKey] = useState<string | null>(null);
    const [overviewTab, setOverviewTab] = useState<OverviewTab>("farm");
    const [mobileOverviewOpen, setMobileOverviewOpen] = useState(false);
    const [farmingKeys, setFarmingKeys] = useState<Set<string>>(new Set());

    const activeFissures = useMemo(
        () => (worldState?.fissures ?? []).filter((entry) => isWorldStateEntryActive(entry, now)),
        [now, worldState],
    );

    const filteredRelics = useMemo(() => {
        const query = search.trim().toLowerCase();
        return allRelics.filter((relic) => {
            const availability = availabilityByKey.get(relic.key) ?? "unknown";
            const owned = ownedByKey.get(relic.key) ?? 0;
            if (era !== "all" && era !== "omnia" && relic.tier.toLowerCase() !== era) return false;
            if (listFilter === "goal" && !goalKeys.has(relic.key)) return false;
            if (listFilter === "owned" && owned === 0) return false;
            if (listFilter === "vaulted" && availability !== "vaulted") return false;
            return !query || relic.displayName.toLowerCase().includes(query) || relic.rewards.some((reward) => reward.itemName.toLowerCase().includes(query));
        });
    }, [allRelics, availabilityByKey, era, goalKeys, listFilter, ownedByKey, search]);

    const selectedRelic = selectedKey ? allRelics.find((relic) => relic.key === selectedKey) ?? null : null;
    const activeGoalFissures = activeFissures.filter(
        (entry) => entry.tier === "Omnia" || [...goalKeys].some((key) => key.startsWith(`${entry.tier.toLowerCase()} `)),
    ).length;
    const ownedTotal = [...ownedByKey.values()].reduce((sum, value) => sum + value, 0);

    const openOverview = (targetTab: OverviewTab) => {
        setSelectedKey(null);
        setOverviewTab(targetTab);
        setMobileOverviewOpen(true);
    };

    const master = (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
            <WorkspaceCommandBar className="shrink-0">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <input
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Search relics or rewards…"
                        aria-label="Search relics or rewards"
                        className="min-w-0 flex-1 basis-48 rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] outline-none focus:border-[color:var(--wf-accent-border)]"
                    />
                    <div className="flex max-w-full flex-wrap gap-1">
                        {ERA_FILTERS.map((filter) => (
                            <WorkspacePillButton
                                key={filter}
                                label={filter === "all" ? "All" : filter[0]!.toUpperCase() + filter.slice(1)}
                                active={era === filter}
                                onClick={() => setEra(filter)}
                            />
                        ))}
                    </div>
                </div>
                <div className="mt-2 flex max-w-full flex-wrap items-center justify-between gap-2">
                    <div className="flex max-w-full flex-wrap gap-1">
                        {(["all", "goal", "owned", "vaulted"] as const).map((filter) => (
                            <WorkspacePillButton
                                key={filter}
                                label={filter === "all" ? "All relics" : filter[0]!.toUpperCase() + filter.slice(1)}
                                active={listFilter === filter}
                                onClick={() => setListFilter(filter)}
                            />
                        ))}
                    </div>
                    <span className="text-xs tabular-nums text-[color:var(--wf-text-dim)]">
                        {filteredRelics.length.toLocaleString()} relics
                    </span>
                </div>
                {era === "omnia" && (
                    <div className="mt-2 rounded-xl border border-[color:var(--wf-accent-teal)]/35 bg-[color:var(--wf-info-soft)] px-3 py-1.5 text-xs text-[color:var(--wf-accent-teal)]">
                        Omnia Void Fissures accept relics from any era (Lith, Meso, Neo, Axi, and Requiem).
                    </div>
                )}
            </WorkspaceCommandBar>

            <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
                {filteredRelics.length === 0 ? (
                    <WorkspaceEmptyState
                        title="No relics match"
                        description="Adjust the era, status, or search filters to view matching relics."
                        actionLabel="Show all relics"
                        onAction={() => {
                            setEra("all");
                            setListFilter("all");
                            setSearch("");
                        }}
                    />
                ) : (
                    <div className="space-y-2">
                        {filteredRelics.map((relic) => {
                            const availability = availabilityByKey.get(relic.key) ?? "unknown";
                            const owned = ownedByKey.get(relic.key) ?? 0;
                            const selected = selectedKey === relic.key;
                            const goalCount = scoredByKey.get(relic.key)?.matchedItems.length ?? 0;
                            const previewReward = scoredByKey.get(relic.key)?.matchedItems[0]
                                ?? relic.rewards.find((reward) => reward.rarity === "Rare")
                                ?? relic.rewards[0];

                            return (
                                <button
                                    key={relic.key}
                                    type="button"
                                    onClick={() => {
                                        setSelectedKey(relic.key);
                                        setFarmingKeys(new Set([relic.key]));
                                        setMobileOverviewOpen(false);
                                    }}
                                    className={`w-full min-w-0 rounded-2xl border p-3 text-left transition-colors md:flex md:items-center md:justify-between md:gap-3 md:px-3.5 md:py-2.5 ${
                                        selected
                                            ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)]"
                                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]"
                                    }`}
                                >
                                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                        <span className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[9px] font-bold uppercase ${tierClass(relic.tier)}`}>
                                            {relic.tier}
                                        </span>
                                        <div className="min-w-0 flex-1">
                                            <div className="truncate text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                                {relic.displayName}
                                            </div>
                                            {previewReward && (
                                                <div className="truncate text-xs text-[color:var(--wf-text-muted)]">
                                                    {goalCount > 0 ? "Goal: " : "Top: "}{previewReward.itemName}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] md:mt-0 md:shrink-0 md:justify-end">
                                        <span className={`rounded-full border px-2 py-0.5 font-medium ${availabilityBadgeClass(availability)}`}>
                                            {availabilityLabel(availability)}
                                        </span>
                                        <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 tabular-nums text-[color:var(--wf-text-muted)]">
                                            Owned ×{owned}
                                        </span>
                                        {goalCount > 0 && (
                                            <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 font-semibold text-[color:var(--wf-accent-text)]">
                                                {goalCount} goal
                                            </span>
                                        )}
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );

    const overviewInspector = (
        <OverviewInspector
            tab={overviewTab}
            onTabChange={setOverviewTab}
            farmingKeys={farmingKeys}
            setFarmingKeys={setFarmingKeys}
        />
    );

    const inspectorNode = selectedRelic ? (
        <RelicInspector
            relic={selectedRelic}
            availability={availabilityByKey.get(selectedRelic.key) ?? "unknown"}
            goalItemIds={goalItemIds}
            counts={inventory.counts ?? EMPTY_NUMBER_RECORD}
            now={now}
            setCount={setCount}
        />
    ) : overviewInspector;

    return (
        <div className="flex min-h-0 min-w-0 flex-col gap-3 lg:h-full">
            <WorkspaceHero
                eyebrow="Orbital Command · Void Relics"
                title="Relic Planner"
                description="Track goal parts, farm the best nodes, and refine relics with Radshare-aware trace planning."
                stats={
                    <>
                        <WorkspaceStat label="Goal relics" value={goalKeys.size} />
                        <WorkspaceStat label="Owned relics" value={ownedTotal.toLocaleString()} />
                        <WorkspaceStat label="Active goal fissures" value={activeGoalFissures} />
                        <WorkspaceStat label="Void traces" value={Number(inventory.counts?.[VOID_TRACES_ID] ?? 0).toLocaleString()} />
                    </>
                }
                actions={
                    <>
                        <WorkspaceAction variant="primary" onClick={() => openOverview("farm")}>
                            Top Farm Nodes
                        </WorkspaceAction>
                        <WorkspaceAction onClick={() => openOverview("traces")}>
                            Trace Planner
                        </WorkspaceAction>
                    </>
                }
            />
            <WorkspaceSplitPane
                master={master}
                inspector={inspectorNode}
                inspectorOpen={Boolean(selectedRelic) || mobileOverviewOpen}
                inspectorTitle={selectedRelic?.displayName ?? (overviewTab === "farm" ? "Top Farm Nodes" : "Void Trace Planner")}
                onCloseInspector={() => {
                    setSelectedKey(null);
                    setMobileOverviewOpen(false);
                }}
                emptyInspector={overviewInspector}
                className="min-h-0"
                masterClassName="min-h-0"
                inspectorClassName="min-h-0"
            />
        </div>
    );
}
