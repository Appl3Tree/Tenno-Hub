import { useMemo, useState } from "react";
import { getAllRelics, getRelicByKey, type RelicEntry } from "../../domain/catalog/relicCatalog";
import { getReconciledRelicAvailabilityStatus } from "../../domain/logic/acquisitionAvailability";
import {
    getObservedMarketQuoteFreshness,
    isEvergreenPeritaRelicKey,
    isEvergreenRelicKey,
    type RelicAvailabilityStatus,
} from "../../domain/catalog/relicAvailability";
import {
    expectedDucatsPerRelic,
    expectedPlatPerRelic,
    type RelicRewardPriceLookup,
} from "../../domain/logic/relicEfficiency";
import { formatPlatPrice, lookupMarketPrice, useMarketPrices } from "../../lib/warframeMarket";
import { useWorldStateData, useWorldStateNow } from "../../lib/useWorldStateData";
import { isWorldStateEntryActive } from "../../lib/worldStateCache";
import missionRewardsRaw from "../../../external/warframe-drop-data/raw/missionRewards.json";
import { CatalogThumb } from "../../components/media/CatalogThumb";
import { InfoHint } from "../../ui/components/InfoHint";
import {
    WorkspaceAction,
    WorkspaceEmptyState,
    WorkspacePanel,
    WorkspacePillButton,
    WorkspaceSection,
} from "../../components/workspace/WorkspaceChrome";
import { RelicRewardName } from "./RelicRewardName";

const missionTypesByNode = new Map<string, string>();
{
    const doc = missionRewardsRaw as unknown as { missionRewards?: Record<string, Record<string, { gameMode?: string }>> };
    for (const [planet, nodes] of Object.entries(doc.missionRewards ?? {})) {
        for (const [node, data] of Object.entries(nodes)) {
            if (data?.gameMode) missionTypesByNode.set(`${planet} / ${node}`, data.gameMode);
        }
    }
}

const TIER_ORDER = ["Lith", "Meso", "Neo", "Axi", "Requiem"] as const;
const TIER_FILTERS = ["all", "lith", "meso", "neo", "axi", "requiem"] as const;
const OMNIA_COMPATIBLE_TIERS: Record<string, true> = {
    Lith: true,
    Meso: true,
    Neo: true,
    Axi: true,
};
const DEFAULT_VISIBLE_FISSURES = 9;
const NODE_PAGE_SIZE = 24;
const FOCUS_CLASS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--wf-focus-ring)]";

type FarmingMode = "max-drops" | "coverage" | "total-chance";
type RotationLimit = null | "A" | "B";

const ROTATION_TOOLTIPS: Record<string, Record<string, string>> = {
    Defense: { A: "Waves 3, 6, 15, 18, 27, 30…", B: "Waves 9, 21, 33…", C: "Waves 12, 24, 36…" },
    Survival: { A: "5, 10, 25, 30… min", B: "15, 35, 55… min", C: "20, 40, 60… min" },
    Interception: { A: "Rounds 1, 2, 5, 6, 9, 10…", B: "Rounds 3, 7, 11…", C: "Rounds 4, 8, 12…" },
    Excavation: { A: "Drills 1, 2, 5, 6, 9, 10…", B: "Drills 3, 7, 11…", C: "Drills 4, 8, 12…" },
    Defection: { A: "2, 4, 10, 12… squads escorted", B: "6, 14… squads escorted", C: "8, 16… squads escorted" },
    "Infested Salvage": { A: "Rounds 1, 2, 5, 6…", B: "Rounds 3, 7…", C: "Rounds 4, 8…" },
    "Sanctuary Onslaught": { A: "Zones 2, 4, 10, 12…", B: "Zones 6, 14…", C: "Zones 8, 16…" },
    "Void Armageddon": { A: "Angel kills 1, 2, 5, 6…", B: "Angel kills 3, 7…", C: "Angel kills 4, 8…" },
    "Void Cascade": { A: "4, 8, 20, 24 Exolizers retired", B: "12, 28 Exolizers retired", C: "16, 32 Exolizers retired" },
    "Void Flood": { A: "3, 6, 15, 18 Void Ruptures sealed", B: "9, 21 Void Ruptures sealed", C: "12, 24 Void Ruptures sealed" },
    Alchemy: { A: "Crucibles 1, 2, 5, 6…", B: "Crucibles 3, 7…", C: "Crucibles 4, 8…" },
    "Legacyte Harvest": { A: "Legacytes 1, 2, 5, 6… captured", B: "Legacytes 3, 7…", C: "Legacytes 4, 8…" },
    Disruption: { A: "Earlier rounds or fewer conduits defended", B: "Round 3+ with 2–3 conduits", C: "Round 3+ with 3–4 conduits" },
    Spy: { A: "1st vault hacked", B: "2nd vault hacked", C: "3rd vault hacked" },
    Caches: { A: "1st cache found", B: "2nd cache found", C: "3rd cache found" },
    Sabotage: { A: "1st cache found", B: "2nd cache found", C: "3rd cache found" },
    Skirmish: { A: "Runs 1, 2, 5, 6…", B: "Runs 3, 7…", C: "Runs 4, 8…" },
    Rush: { A: "1 transport destroyed", B: "2 transports destroyed", C: "All 3 transports destroyed" },
};

interface RotationEntry {
    rotation: string;
    relics: Array<{ relic: RelicEntry; chance: number }>;
}

interface ScoredNode {
    groupKey: string;
    planet: string;
    node: string;
    rotations: RotationEntry[];
    totalDropCount: number;
    uniqueRelicCount: number;
    totalChance: number;
    missionType: string | undefined;
}

export interface RelicFarmingProps {
    selectedKeys: Set<string>;
    setSelectedKeys: React.Dispatch<React.SetStateAction<Set<string>>>;
    goalKeys?: ReadonlySet<string>;
}

function tierClass(tier: string): string {
    const colors: Record<string, string> = {
        Lith: "border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]",
        Meso: "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]",
        Neo: "border-[color:var(--wf-accent-primary)]/40 bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]",
        Axi: "border-[color:var(--wf-accent-gold)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-accent-gold)]",
        Requiem: "border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]",
        Omnia: "border-[color:var(--wf-accent-teal)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-accent-teal)]",
    };
    return colors[tier] ?? "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]";
}

function tierLabelClass(tier: string): string {
    const colors: Record<string, string> = {
        Lith: "text-[color:var(--wf-info)]",
        Meso: "text-[color:var(--wf-success)]",
        Neo: "text-[color:var(--wf-accent-text)]",
        Axi: "text-[color:var(--wf-accent-gold)]",
        Requiem: "text-[color:var(--wf-danger)]",
    };
    return colors[tier] ?? "text-[color:var(--wf-text-muted)]";
}

function parsePath(pathLabel: string): { planet: string; node: string; rotation: string } {
    const parts = pathLabel.replace(/^missionRewards\s*\/\s*/, "").split(/\s*\/\s*/);
    return { planet: parts[0] ?? "", node: parts[1] ?? "", rotation: parts[2] ?? "" };
}

function computeScores(rotations: RotationEntry[]): Pick<ScoredNode, "totalDropCount" | "uniqueRelicCount" | "totalChance"> {
    const seenKeys = new Set<string>();
    let totalDropCount = 0;
    let totalChance = 0;
    for (const rot of rotations) {
        totalDropCount += rot.relics.length;
        for (const item of rot.relics) {
            seenKeys.add(item.relic.key);
            totalChance += item.chance;
        }
    }
    return { totalDropCount, uniqueRelicCount: seenKeys.size, totalChance };
}

function AvailBadge({ avail, relicKey }: { avail: RelicAvailabilityStatus; relicKey?: string }) {
    if (avail === "available") {
        if (relicKey && isEvergreenPeritaRelicKey(relicKey)) {
            return (
                <span
                    title="Evergreen Prime Legends (Perita) — permanently obtainable on Perita and from Catulast; not subject to Prime Vaulting"
                    className="shrink-0 rounded border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[color:var(--wf-success)]"
                >
                    PERITA
                </span>
            );
        }
        if (relicKey && isEvergreenRelicKey(relicKey)) {
            return (
                <span
                    title="Evergreen relic — permanently obtainable and not subject to Prime Vaulting"
                    className="shrink-0 rounded border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[color:var(--wf-success)]"
                >
                    EVERGREEN
                </span>
            );
        }
        return null;
    }
    if (avail === "prime_resurgence") {
        return (
            <span
                title="Prime Resurgence — active Varzia rotation (Aya)"
                className="shrink-0 rounded border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[color:var(--wf-accent-text)]"
            >
                PR
            </span>
        );
    }
    if (avail === "baro") {
        return (
            <span
                title="Baro Ki'Teer rotation"
                className="shrink-0 rounded border border-[color:var(--wf-accent-gold)]/40 bg-[color:var(--wf-warning-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[color:var(--wf-accent-gold)]"
            >
                BARO
            </span>
        );
    }
    if (avail === "vaulted" || avail === "retired") {
        return (
            <span
                title={avail === "retired"
                    ? "Retired from drop tables — owned copies can still be opened"
                    : "Vaulted — not currently farmable; owned copies can still be opened"}
                className="shrink-0 rounded border border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[color:var(--wf-danger)]"
            >
                {avail === "retired" ? "RET" : "V"}
            </span>
        );
    }
    return (
        <span
            title="Current farming availability is unverified"
            className="shrink-0 text-[11px] text-[color:var(--wf-text-dim)]"
        >
            UNVERIFIED
        </span>
    );
}

function NodeCard({
    node,
    availabilityByKey,
    mode,
}: {
    node: ScoredNode;
    availabilityByKey: Map<string, RelicAvailabilityStatus>;
    mode: FarmingMode;
}) {
    const { planet, node: nodeName, rotations, totalDropCount, uniqueRelicCount, totalChance, missionType } = node;
    const multiRotation = rotations.length > 1 || (rotations.length === 1 && rotations[0]?.rotation !== "");
    const primaryScore = mode === "coverage" ? uniqueRelicCount : mode === "total-chance" ? totalChance : totalDropCount;
    const badgeHighlight = mode === "total-chance" ? primaryScore >= 25 : primaryScore >= 3;
    const badgeLabel = mode === "coverage"
        ? `${uniqueRelicCount} unique`
        : mode === "total-chance"
            ? `${totalChance.toFixed(1)}%`
            : `${totalDropCount} drop${totalDropCount === 1 ? "" : "s"}`;

    return (
        <article className="min-w-0 rounded-2xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] p-3.5 shadow-[var(--wf-shadow-panel)]">
            <div className="mb-2 flex items-center gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-1.5 text-sm font-semibold text-[color:var(--wf-text-strong)]">
                    <span className="shrink-0 text-xs text-[color:var(--wf-text-muted)]">{planet}</span>
                    <span className="shrink-0 text-[color:var(--wf-text-dim)]">›</span>
                    <span className="truncate">{nodeName}</span>
                    {missionType ? <span className="shrink-0 text-[11px] font-normal text-[color:var(--wf-text-dim)]">{missionType}</span> : null}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                    {mode !== "total-chance" ? (
                        <span className="font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]" title="Combined drop % across shown rotations">
                            {totalChance.toFixed(1)}%
                        </span>
                    ) : null}
                    <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                            badgeHighlight
                                ? "border-[color:var(--wf-accent-gold)]/50 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-accent-gold)]"
                                : "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                        }`}
                    >
                        {badgeLabel}
                    </span>
                </div>
            </div>

            <div className={multiRotation ? "space-y-2.5" : "space-y-1.5"}>
                {rotations.map((rot) => {
                    const tip = rot.rotation ? ROTATION_TOOLTIPS[missionType ?? ""]?.[rot.rotation] : undefined;
                    return (
                        <div key={rot.rotation || "__"}>
                            {multiRotation ? (
                                <div
                                    className={`mb-1 w-fit text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)] ${tip ? "cursor-help underline decoration-dotted" : ""}`}
                                    title={tip}
                                >
                                    {rot.rotation ? `Rotation ${rot.rotation}` : "Drop"}
                                </div>
                            ) : null}
                            <div className="space-y-1">
                                {rot.relics.map(({ relic, chance }) => {
                                    const avail = availabilityByKey.get(relic.key) ?? "unknown";
                                    const [relicTier, relicCode] = relic.key.trim().toLowerCase().split(/\s+/);
                                    const relicId = relicTier && relicCode ? `data:relic/${relicTier}/${relicCode}` : relic.key;
                                    return (
                                        <div key={relic.key} className="flex min-w-0 items-center gap-2 text-xs">
                                            <CatalogThumb catalogId={relicId} name={relic.displayName} size="xs" />
                                            <span className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[11px] font-bold uppercase ${tierClass(relic.tier)}`}>
                                                {relic.tier}
                                            </span>
                                            <RelicRewardName
                                                relic={relic}
                                                className={`min-w-0 flex-1 truncate cursor-help ${
                                                    avail === "vaulted" || avail === "retired"
                                                        ? "text-[color:var(--wf-text-dim)]"
                                                        : "text-[color:var(--wf-text)]"
                                                }`}
                                            />
                                            <AvailBadge avail={avail} relicKey={relic.key} />
                                            <span className="shrink-0 font-mono tabular-nums text-[color:var(--wf-text-muted)]">
                                                {chance.toFixed(1)}%
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    );
                })}
            </div>
        </article>
    );
}

export default function RelicFarming({ selectedKeys, setSelectedKeys, goalKeys }: RelicFarmingProps) {
    const worldState = useWorldStateData();
    const marketIndex = useMarketPrices();
    const rewardLookup = useMemo<RelicRewardPriceLookup>(
        () => (reward) => lookupMarketPrice(marketIndex, { catalogId: reward.catalogId, name: reward.itemName }),
        [marketIndex],
    );
    const vaultTrader = worldState?.vaultTrader ?? null;
    const now = useWorldStateNow(30_000);

    const allRelics = useMemo(() => getAllRelics().slice().sort((a, b) => a.relicName.localeCompare(b.relicName)), []);
    const availabilityByKey = useMemo(
        () => new Map(allRelics.map((relic) => [relic.key, getReconciledRelicAvailabilityStatus(relic.key, vaultTrader)] as const)),
        [allRelics, vaultTrader],
    );

    const [showVaulted, setShowVaulted] = useState(false);
    const [tierFilter, setTierFilter] = useState("all");
    const [search, setSearch] = useState("");
    const [farmingMode, setFarmingMode] = useState<FarmingMode>("max-drops");
    const [rotationLimit, setRotationLimit] = useState<RotationLimit>(null);
    const [excludedMissionTypes, setExcludedMissionTypes] = useState<Set<string>>(new Set());
    const [showAllFissures, setShowAllFissures] = useState(false);

    const activeGoalRelicKeys = useMemo(() => {
        if (!goalKeys || goalKeys.size === 0) return [];
        return [...goalKeys].filter((key) => {
            const avail = availabilityByKey.get(key);
            const relic = getRelicByKey(key);
            return Boolean(relic && relic.missions.length > 0 && avail !== "vaulted" && avail !== "retired");
        });
    }, [availabilityByKey, goalKeys]);

    const filteredRelics = useMemo(() => {
        const q = search.trim().toLowerCase();
        return allRelics.filter((relic) => {
            const avail = availabilityByKey.get(relic.key) ?? "unknown";
            if (!showVaulted && (avail === "vaulted" || avail === "retired")) return false;
            if (tierFilter !== "all" && relic.tier.toLowerCase() !== tierFilter) return false;
            if (!q) return true;
            return relic.displayName.toLowerCase().includes(q) || relic.rewards.some((rw) => rw.itemName.toLowerCase().includes(q));
        });
    }, [allRelics, availabilityByKey, search, showVaulted, tierFilter]);

    const byTier = useMemo(() => {
        const groups = new Map<string, RelicEntry[]>(TIER_ORDER.map((t) => [t, []]));
        for (const relic of filteredRelics) groups.get(relic.tier)?.push(relic);
        return groups;
    }, [filteredRelics]);

    const scoredNodes = useMemo((): ScoredNode[] => {
        if (selectedKeys.size === 0) return [];
        type RotationMap = Map<string, Map<string, { relic: RelicEntry; chance: number }>>;
        const nodeMap = new Map<string, { planet: string; node: string; rotationMap: RotationMap }>();

        for (const key of selectedKeys) {
            const relic = getRelicByKey(key);
            if (!relic) continue;
            for (const { pathLabel, chance } of relic.missions) {
                if (!(chance > 0)) continue;
                const { planet, node, rotation } = parsePath(pathLabel);
                const groupKey = `${planet} / ${node}`;
                let entry = nodeMap.get(groupKey);
                if (!entry) {
                    entry = { planet, node, rotationMap: new Map() };
                    nodeMap.set(groupKey, entry);
                }
                let rotationRelics = entry.rotationMap.get(rotation);
                if (!rotationRelics) {
                    rotationRelics = new Map();
                    entry.rotationMap.set(rotation, rotationRelics);
                }
                const previous = rotationRelics.get(key);
                if (!previous || chance > previous.chance) rotationRelics.set(key, { relic, chance });
            }
        }

        return Array.from(nodeMap.values()).map(({ planet, node, rotationMap }) => {
            const rotations: RotationEntry[] = Array.from(rotationMap.entries())
                .map(([rotation, relicMap]) => ({
                    rotation,
                    relics: Array.from(relicMap.values()).sort((a, b) => b.chance - a.chance || a.relic.key.localeCompare(b.relic.key)),
                }))
                .sort((a, b) => a.rotation.localeCompare(b.rotation));
            const groupKey = `${planet} / ${node}`;
            return { groupKey, planet, node, rotations, ...computeScores(rotations), missionType: missionTypesByNode.get(groupKey) };
        });
    }, [selectedKeys]);

    const allMissionTypes = useMemo(() => {
        const set = new Set<string>();
        for (const node of scoredNodes) set.add(node.missionType ?? "Unknown");
        return Array.from(set).sort();
    }, [scoredNodes]);

    const sortedNodes = useMemo(() => {
        const list: ScoredNode[] = [];
        for (const node of scoredNodes) {
            if (excludedMissionTypes.has(node.missionType ?? "Unknown")) continue;
            if (rotationLimit === null) {
                list.push(node);
                continue;
            }
            const rotations = node.rotations.filter(({ rotation }) => rotation === "" || rotation === "A" || (rotationLimit === "B" && rotation === "B"));
            if (rotations.length > 0) list.push({ ...node, rotations, ...computeScores(rotations) });
        }
        return list.sort((a, b) => {
            const score = farmingMode === "coverage"
                ? b.uniqueRelicCount - a.uniqueRelicCount || b.totalChance - a.totalChance
                : farmingMode === "total-chance"
                    ? b.totalChance - a.totalChance || b.totalDropCount - a.totalDropCount
                    : b.totalDropCount - a.totalDropCount || b.totalChance - a.totalChance;
            return score || a.groupKey.localeCompare(b.groupKey);
        });
    }, [excludedMissionTypes, farmingMode, rotationLimit, scoredNodes]);
    const [nodePage, setNodePage] = useState(0);
    const [trackedNodes, setTrackedNodes] = useState(sortedNodes);
    if (trackedNodes !== sortedNodes) {
        setTrackedNodes(sortedNodes);
        setNodePage(0);
    }
    const firstNode = nodePage * NODE_PAGE_SIZE;
    const lastNode = Math.min(firstNode + NODE_PAGE_SIZE, sortedNodes.length);

    const selectedTiers = useMemo(() => {
        const tiers = new Set<string>();
        for (const key of selectedKeys) {
            const relic = getRelicByKey(key);
            if (relic) tiers.add(relic.tier);
        }
        return tiers;
    }, [selectedKeys]);

    const hasOmniaCompatibleSelection = useMemo(
        () => Array.from(selectedTiers).some((tier) => Boolean(OMNIA_COMPATIBLE_TIERS[tier])),
        [selectedTiers],
    );

    const activeFissures = useMemo(
        () => (worldState?.fissures ?? [])
            .filter((fissure) => isWorldStateEntryActive(fissure, now))
            .filter((fissure) => {
                if (selectedTiers.size === 0) return true;
                if (fissure.tier === "Omnia") return hasOmniaCompatibleSelection;
                return selectedTiers.has(fissure.tier);
            })
            .sort((a, b) => a.tierNum - b.tierNum || Date.parse(a.expiry) - Date.parse(b.expiry)),
        [hasOmniaCompatibleSelection, now, selectedTiers, worldState],
    );

    const visibleFissures = showAllFissures
        ? activeFissures
        : activeFissures.slice(0, DEFAULT_VISIBLE_FISSURES);

    const { isStale: quoteIsStale, snapshotLabel } = getObservedMarketQuoteFreshness(marketIndex, now);

    const vaultedSelectedCount = Array.from(selectedKeys).filter((key) => {
        const status = availabilityByKey.get(key) ?? "unknown";
        return status === "vaulted" || status === "retired";
    }).length;

    const modeDescriptions: Record<FarmingMode, string> = {
        "max-drops": "Sorted by total relic drops across all rotations — a relic in two rotations counts twice.",
        coverage: "Sorted by unique relics per node — duplicate rotations do not inflate score.",
        "total-chance": "Sorted by highest summed drop % across all rotations.",
    };

    const hasResults = selectedKeys.size > 0 && scoredNodes.length > 0;

    return (
        <div className="grid min-w-0 grid-cols-1 items-start gap-4 lg:grid-cols-[340px_minmax(0,1fr)] xl:grid-cols-[380px_minmax(0,1fr)]">
            <WorkspacePanel className="min-w-0 space-y-3 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold uppercase tracking-wide text-[color:var(--wf-text-muted)]">
                        Select Relics
                        {selectedKeys.size > 0 ? <span className="ml-1.5 text-[color:var(--wf-text-strong)]">{selectedKeys.size} selected</span> : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                        {activeGoalRelicKeys.length > 0 ? (
                            <button
                                type="button"
                                onClick={() => setSelectedKeys(new Set(activeGoalRelicKeys))}
                                className="min-h-9 rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 text-[11px] font-medium text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-selection)]"
                            >
                                Select all active goal relics ({activeGoalRelicKeys.length})
                            </button>
                        ) : null}
                        {selectedKeys.size > 0 ? (
                            <button
                                type="button"
                                onClick={() => setSelectedKeys(new Set())}
                                className="min-h-9 px-2 text-xs text-[color:var(--wf-text-muted)] underline hover:text-[color:var(--wf-text-strong)]"
                            >
                                Clear
                            </button>
                        ) : null}
                    </div>
                </div>

                <input
                    type="text"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search relic name or reward…"
                    aria-label="Search relic name or reward"
                    className={`min-h-11 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] focus:border-[color:var(--wf-accent-border)] ${FOCUS_CLASS}`}
                />

                <div className="flex flex-wrap items-center gap-1.5">
                    {TIER_FILTERS.map((t) => (
                        <WorkspacePillButton
                            key={t}
                            label={t === "all" ? "All" : t[0]!.toUpperCase() + t.slice(1)}
                            active={tierFilter === t}
                            onClick={() => setTierFilter(t)}
                            className="min-h-10 px-2.5 py-1 text-xs"
                        />
                    ))}
                    <WorkspacePillButton
                        label={showVaulted ? "Hide vaulted" : "Show vaulted"}
                        active={showVaulted}
                        onClick={() => setShowVaulted((value) => !value)}
                        className="ml-auto min-h-10 px-2.5 py-1 text-xs"
                    />
                </div>

                <p className="text-[11px] text-[color:var(--wf-text-dim)]">
                    Primary value: Ducats · Platinum: observed warframe.market quotes
                    {snapshotLabel ? ` (${quoteIsStale ? "stale · " : ""}${snapshotLabel})` : " (no recent quote)"}.
                </p>

                <div role="region" aria-label="Available relics" tabIndex={0} className="max-h-[34rem] space-y-4 overflow-y-auto pr-1">
                    {TIER_ORDER.map((tier) => {
                        const relics = byTier.get(tier) ?? [];
                        if (!relics.length) return null;
                        return (
                            <div key={tier}>
                                <div className={`mb-1.5 text-[11px] font-bold uppercase tracking-widest ${tierLabelClass(tier)}`}>
                                    {tier}
                                </div>
                                <div className="space-y-1">
                                    {relics.map((relic) => {
                                        const avail = availabilityByKey.get(relic.key) ?? "unknown";
                                        const checked = selectedKeys.has(relic.key);
                                        const [relicTier, relicCode] = relic.key.trim().toLowerCase().split(/\s+/);
                                        const relicId = relicTier && relicCode ? `data:relic/${relicTier}/${relicCode}` : relic.key;
                                        const expPlat = marketIndex ? expectedPlatPerRelic(relic.rewards, "Intact", rewardLookup) : null;
                                        return (
                                            <label
                                                key={relic.key}
                                                className={`flex min-h-11 cursor-pointer select-none items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs transition-colors ${
                                                    checked
                                                        ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-text-strong)]"
                                                        : "border-transparent text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-subtle)] hover:bg-[color:var(--wf-hover)]"
                                                } ${avail === "vaulted" || avail === "retired" ? "opacity-70" : ""}`}
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    onChange={() => setSelectedKeys((prev) => {
                                                        const next = new Set(prev);
                                                        if (next.has(relic.key)) next.delete(relic.key);
                                                        else next.add(relic.key);
                                                        return next;
                                                    })}
                                                    className="h-4 w-4 shrink-0 rounded border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] accent-[color:var(--wf-accent-primary)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                />
                                                <CatalogThumb catalogId={relicId} name={relic.displayName} size="xs" />
                                                <RelicRewardName relic={relic} className="min-w-0 flex-1 truncate cursor-help" />
                                                <span className="shrink-0 font-mono text-[11px] tabular-nums text-[color:var(--wf-accent-gold)]" title="Primary in-game value: expected Ducats per Intact relic">
                                                    ~{expectedDucatsPerRelic(relic.rewards, "Intact", rewardLookup).toFixed(0)}D
                                                </span>
                                                {expPlat ? (
                                                    <span
                                                        className="shrink-0 font-mono text-[11px] tabular-nums text-[color:var(--wf-accent-text)]"
                                                        title={`${quoteIsStale ? "Stale observed quote" : "Observed quote"} per Intact relic from warframe.market (${expPlat.pricedSlots}/${expPlat.tradableSlots} tradable drops${snapshotLabel ? ` · ${snapshotLabel}` : ""})`}
                                                    >
                                                        ~{formatPlatPrice(expPlat.expectedPlat)}{quoteIsStale ? "*" : ""}
                                                    </span>
                                                ) : (
                                                    <span className="shrink-0 text-[11px] text-[color:var(--wf-text-dim)]" title="No recent observed warframe.market quote for this relic's tradable drops">
                                                        No quote
                                                    </span>
                                                )}
                                                <AvailBadge avail={avail} relicKey={relic.key} />
                                            </label>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })}
                    {filteredRelics.length === 0 ? (
                        <WorkspaceEmptyState title="No relics match" description="Try another era, availability toggle, or search query." className="py-6" />
                    ) : null}
                </div>
            </WorkspacePanel>

            <div className="min-w-0 space-y-4">
                {activeFissures.length > 0 ? (
                    <WorkspaceSection
                        title="Live matching fissures"
                        subtitle="Active World State fissures to crack your farmed relics. Omnia fissures accept Lith, Meso, Neo, and Axi relics only (never Requiem)."
                        bodyClassName="mt-3"
                    >
                        <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                            {visibleFissures.map((fissure) => {
                                const isOmnia = fissure.tier === "Omnia";
                                const minutes = Math.max(0, Math.floor((Date.parse(fissure.expiry) - now) / 60_000));
                                return (
                                    <div
                                        key={fissure.id}
                                        title={isOmnia ? "Omnia · Cracks Lith, Meso, Neo, or Axi relics (excludes Requiem)" : undefined}
                                        className={`min-w-0 rounded-xl border p-2.5 text-xs ${
                                            isOmnia
                                                ? "border-[color:var(--wf-accent-teal)]/50 bg-[color:var(--wf-accent-soft)]"
                                                : "border-[color:var(--wf-info)]/30 bg-[color:var(--wf-info-soft)]"
                                        }`}
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex min-w-0 items-center gap-1.5">
                                                <span className={`font-semibold ${isOmnia ? "text-[color:var(--wf-accent-teal)]" : "text-[color:var(--wf-text-strong)]"}`}>
                                                    {fissure.tier}{fissure.isStorm ? " Storm" : ""}
                                                </span>
                                                {isOmnia ? (
                                                    <span
                                                        title="Omnia · Cracks Lith, Meso, Neo, or Axi relics (excludes Requiem)"
                                                        className="shrink-0 rounded-full border border-[color:var(--wf-accent-teal)]/40 bg-[color:var(--wf-info-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[color:var(--wf-accent-teal)]"
                                                    >
                                                        Lith–Axi
                                                    </span>
                                                ) : null}
                                            </div>
                                            <div className="flex items-center gap-1.5">
                                                <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${fissure.isHard ? "bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]" : "bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"}`}>
                                                    {fissure.isHard ? "Steel Path" : "Normal"}
                                                </span>
                                                <span className="font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">{minutes}m</span>
                                            </div>
                                        </div>
                                        <div className="mt-1 truncate text-[11px] text-[color:var(--wf-text-muted)]">
                                            {fissure.missionType} · {fissure.node}
                                        </div>
                                        {isOmnia ? (
                                            <div className="mt-0.5 text-[11px] font-medium text-[color:var(--wf-accent-teal)]">
                                                Omnia · Lith, Meso, Neo, or Axi only (no Requiem)
                                            </div>
                                        ) : null}
                                    </div>
                                );
                            })}
                        </div>
                        {activeFissures.length > DEFAULT_VISIBLE_FISSURES ? (
                            <div className="mt-3 flex justify-end">
                                <button
                                    type="button"
                                    onClick={() => setShowAllFissures((prev) => !prev)}
                                    aria-expanded={showAllFissures}
                                    className="min-h-11 rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2 text-xs font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    {showAllFissures
                                        ? "Show fewer"
                                        : `Show all ${activeFissures.length} active fissures`}
                                </button>
                            </div>
                        ) : null}
                    </WorkspaceSection>
                ) : null}

                {hasResults ? (
                    <WorkspacePanel className="space-y-3 p-3.5">
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                            <div className="space-y-1.5">
                                <div className="text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)]">Ranking mode</div>
                                <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Ranking mode">
                                    {([
                                        { key: "max-drops" as FarmingMode, label: "Max Drops", desc: "Every relic × rotation counts" },
                                        { key: "coverage" as FarmingMode, label: "Coverage", desc: "Count each unique relic once per node" },
                                        { key: "total-chance" as FarmingMode, label: "Total %", desc: "Highest combined drop %" },
                                    ] as const).map((entry) => (
                                        <button
                                            key={entry.key}
                                            type="button"
                                            title={entry.desc}
                                            aria-pressed={farmingMode === entry.key}
                                            onClick={() => setFarmingMode(entry.key)}
                                            className={`min-h-11 rounded-xl border px-2.5 py-2 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] ${
                                                farmingMode === entry.key
                                                    ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]"
                                            }`}
                                        >
                                            {entry.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <div className="text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)]">Rotation limit</div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                    {([
                                        { key: null as RotationLimit, label: "All rotations" },
                                        { key: "A" as RotationLimit, label: "Stop at A" },
                                        { key: "B" as RotationLimit, label: "Stop at B" },
                                    ] as const).map((opt) => (
                                        <WorkspacePillButton
                                            key={opt.label}
                                            label={opt.label}
                                            active={rotationLimit === opt.key}
                                            onClick={() => setRotationLimit(opt.key)}
                                            className="min-h-10 text-xs"
                                        />
                                    ))}
                                </div>
                            </div>
                        </div>

                        {allMissionTypes.length > 1 ? (
                            <div className="space-y-1.5 border-t border-[color:var(--wf-border-subtle)] pt-3">
                                <div className="flex items-center gap-2">
                                    <span className="text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)]">Mission type</span>
                                    {excludedMissionTypes.size > 0 ? (
                                        <button
                                            type="button"
                                            onClick={() => setExcludedMissionTypes(new Set())}
                                            className="text-xs text-[color:var(--wf-accent-text)] underline"
                                        >
                                            Show all
                                        </button>
                                    ) : null}
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                    {allMissionTypes.map((type) => {
                                        const excluded = excludedMissionTypes.has(type);
                                        return (
                                            <WorkspacePillButton
                                                key={type}
                                                label={type}
                                                active={!excluded}
                                                onClick={() => setExcludedMissionTypes((prev) => {
                                                    const next = new Set(prev);
                                                    if (next.has(type)) next.delete(type);
                                                    else next.add(type);
                                                    return next;
                                                })}
                                                className={`min-h-10 text-xs ${excluded ? "line-through opacity-60" : ""}`}
                                            />
                                        );
                                    })}
                                </div>
                            </div>
                        ) : null}
                    </WorkspacePanel>
                ) : null}

                {selectedKeys.size === 0 ? (
                    <WorkspaceEmptyState
                        title="Select relics to rank drop nodes"
                        description="Pick relics from the list or load all currently farmable relics from your active goals."
                        actionLabel={activeGoalRelicKeys.length > 0 ? `Select all active goal relics (${activeGoalRelicKeys.length})` : undefined}
                        onAction={activeGoalRelicKeys.length > 0 ? () => setSelectedKeys(new Set(activeGoalRelicKeys)) : undefined}
                    />
                ) : sortedNodes.length === 0 ? (
                    <WorkspaceEmptyState
                        title="No nodes match the current filters"
                        description="Try relaxing the rotation limit or re-enabling excluded mission types."
                        actionLabel="Reset node filters"
                        onAction={() => {
                            setRotationLimit(null);
                            setExcludedMissionTypes(new Set());
                        }}
                    />
                ) : (
                    <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[color:var(--wf-text-muted)]">
                            <span>
                                {sortedNodes.length} node{sortedNodes.length === 1 ? "" : "s"} reward your {selectedKeys.size} selected relic{selectedKeys.size === 1 ? "" : "s"}.{" "}
                                <InfoHint label="Ranking mode details">{modeDescriptions[farmingMode]}</InfoHint>
                                {vaultedSelectedCount > 0 ? (
                                    <span className="ml-1.5 text-[color:var(--wf-danger)]">
                                        ({vaultedSelectedCount} vaulted/retired relic{vaultedSelectedCount === 1 ? "" : "s"} have no active drops — only owned copies can be opened.)
                                    </span>
                                ) : null}
                            </span>
                            <WorkspaceAction onClick={() => setSelectedKeys(new Set())} className="min-h-10 py-1.5 text-xs">
                                Clear selected relics
                            </WorkspaceAction>
                        </div>
                        {sortedNodes.length > NODE_PAGE_SIZE ? (
                            <nav aria-label="Ranked node pages" className="flex flex-wrap items-center gap-2 text-xs text-[color:var(--wf-text-muted)]">
                                <button
                                    type="button"
                                    aria-disabled={firstNode === 0}
                                    onClick={() => { if (firstNode > 0) setNodePage((page) => page - 1); }}
                                    className={`min-h-11 rounded-lg border border-[color:var(--wf-border-strong)] px-3 font-semibold aria-disabled:opacity-50 ${FOCUS_CLASS}`}
                                >
                                    Previous nodes
                                </button>
                                <span role="status">Showing {firstNode + 1}–{lastNode} of {sortedNodes.length} nodes</span>
                                <button
                                    type="button"
                                    aria-disabled={lastNode === sortedNodes.length}
                                    onClick={() => { if (lastNode < sortedNodes.length) setNodePage((page) => page + 1); }}
                                    className={`min-h-11 rounded-lg border border-[color:var(--wf-border-strong)] px-3 font-semibold aria-disabled:opacity-50 ${FOCUS_CLASS}`}
                                >
                                    Next nodes
                                </button>
                            </nav>
                        ) : null}
                        <div className="grid min-w-0 grid-cols-1 gap-3 xl:grid-cols-2">
                            {sortedNodes.slice(firstNode, lastNode).map((node) => (
                                <NodeCard key={node.groupKey} node={node} availabilityByKey={availabilityByKey} mode={farmingMode} />
                            ))}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
