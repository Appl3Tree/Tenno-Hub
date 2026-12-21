// StarChartListView — flat planet/node list with completion checkboxes.
// Extracted from StarChart.tsx as part of Phase 5 file decomposition.

import { useDeferredValue, useMemo, useState } from "react";
import { STAR_CHART_DATA } from "../../domain/catalog/starChart";
import { PR } from "../../domain/ids/prereqIds";
import type { StarChartNode } from "../../domain/models/starChart";
import { getUnlockedStarChartDestinationIds } from "../../domain/logic/starChartUnlocks";
import { deriveCompletedMap } from "../../domain/logic/syndicatePrereqs";
import { deriveStarChartNodeLockState } from "../../domain/catalog/starChart/starChartTopology";
import { PLANET_ENTRY_NODE_IDS } from "../../domain/catalog/starChart/exportRegions";
import { useTrackerStore } from "../../store/store";
import {
    EMPTY_NODE_COMPLETED,
    VORS_PRIZE_IMPLIES_COMPLETED,
    isInMainMap,
    isInTauMap,
    displayNameFromBase,
    groupPlanetNodesForDisplay,
} from "./starChartMapData";
import { canAccessDuviriStarChart, canAccessTauStarChart } from "./starChartAccess";
import { useFarmingPlannerPreferences } from "../../lib/farmingPlannerPreferences";

const EMPTY_INTRINSICS: Record<string, number> = {};

// ─────────────────────────────────────────────────────────────────────────────
// List view: flat planet/node list with completion checkboxes
// ─────────────────────────────────────────────────────────────────────────────
type SCListProps = {
    steelPathMode: boolean;
    mapMode?: "normal" | "proxima" | "duviri" | "tau";
};

function isProximaRegion(planetId: string): boolean {
    return planetId.endsWith("_proxima");
}

function isDuviriRegion(planetId: string): boolean {
    return planetId === "region:duviri";
}

function StarChartListView({ steelPathMode, mapMode = "normal" }: SCListProps) {
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const setNodeCompleted          = useTrackerStore((s) => s.setNodeCompleted);
    const setSteelPathNodeCompleted = useTrackerStore((s) => s.setSteelPathNodeCompleted);
    const setBulkNodesCompleted          = useTrackerStore((s) => s.setBulkNodesCompleted);
    const setBulkSteelPathNodesCompleted = useTrackerStore((s) => s.setBulkSteelPathNodesCompleted);
    const nodeCompletedMap   = useTrackerStore((s) => s.state.missions?.nodeCompleted           ?? EMPTY_NODE_COMPLETED);
    const spNodeCompletedMap = useTrackerStore((s) => s.state.missions?.steelPathNodeCompleted  ?? EMPTY_NODE_COMPLETED);
    const baseCompletedPrereqs = useTrackerStore((s) => s.state.prereqs?.completed             ?? EMPTY_NODE_COMPLETED);
    const railjackIntrinsics   = useTrackerStore((s) => s.state.intrinsics?.railjack           ?? EMPTY_INTRINSICS);
    const inventoryCounts      = useTrackerStore((s) => s.state.inventory?.counts              ?? EMPTY_INTRINSICS);
    const masteryRank          = useTrackerStore((s) => s.state.player?.masteryRank ?? null);
    const completedPrereqs     = useMemo(
        () => deriveCompletedMap(baseCompletedPrereqs, [], masteryRank, nodeCompletedMap, railjackIntrinsics, inventoryCounts),
        [baseCompletedPrereqs, masteryRank, nodeCompletedMap, railjackIntrinsics, inventoryCounts],
    );
    // Keep the spoiler gate tied to the manually marked quest itself rather
    // than any completion that may be inferred from other profile data.
    const canViewDuviri = canAccessDuviriStarChart(completedPrereqs, spoilerProtection);
    const canViewTau = canAccessTauStarChart(completedPrereqs, spoilerProtection);

    const activeMap        = steelPathMode ? spNodeCompletedMap   : nodeCompletedMap;
    const activeSetOne     = steelPathMode ? setSteelPathNodeCompleted : setNodeCompleted;
    const activeSetBulk    = steelPathMode ? setBulkSteelPathNodesCompleted : setBulkNodesCompleted;

    const effectiveMap = useMemo(() => {
        if (steelPathMode) return activeMap;
        const derived: Record<string, boolean> = completedPrereqs[PR.VORS_PRIZE]
            ? { ...VORS_PRIZE_IMPLIES_COMPLETED }
            : {};
        for (const node of STAR_CHART_DATA.nodes) {
            if (node.nodeType === "junction" && completedPrereqs[node.id.replace(/^node:/, "")] === true) {
                derived[node.id] = true;
            }
        }
        return { ...derived, ...nodeCompletedMap };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [steelPathMode, completedPrereqs, nodeCompletedMap, spNodeCompletedMap]);

    // Build unlocked set (always from normal junctions, not SP)
    const unlockedPlanetIds = useMemo(
        () => getUnlockedStarChartDestinationIds(completedPrereqs, nodeCompletedMap),
        [completedPrereqs, nodeCompletedMap],
    );

    // Planets filtered by current map mode
    const planets = useMemo(() => {
        const all = STAR_CHART_DATA.planets;
        if (mapMode === "proxima") {
            return all.filter(p => isProximaRegion(p.id)).sort((a, b) => a.name.localeCompare(b.name));
        }
        if (mapMode === "duviri") {
            return canViewDuviri
                ? all.filter(p => isDuviriRegion(p.id)).sort((a, b) => a.name.localeCompare(b.name))
                : [];
        }
        if (mapMode === "tau") {
            return canViewTau
                ? all.filter((planet) => isInTauMap(planet) && planet.selectable !== false).sort((a, b) => a.name.localeCompare(b.name))
                : [];
        }
        const canViewHollvania = !spoilerProtection || Boolean(completedPrereqs[PR.THE_HEX]);
        const canViewDarkRefractory = !spoilerProtection || Boolean(completedPrereqs[PR.THE_OLD_PEACE]);
        return all
            .filter((planet) => isInMainMap(planet)
                || (canViewHollvania && planet.id === "region:hollvania")
                || (canViewDarkRefractory && planet.id === "region:dark_refractory_deimos"))
            .sort((a, b) => a.name.localeCompare(b.name));
    }, [mapMode, canViewDuviri, canViewTau, spoilerProtection, completedPrereqs]);

    // Group variants once so Caches/Extra/Mission Rewards are tabs on one
    // logical node rather than duplicate rows. Cache-only DE nodes retain the
    // cache ID as their representative for imported completion compatibility.
    const groupedByPlanet = useMemo(() => {
        const byId = new Map(STAR_CHART_DATA.nodes.map((node) => [node.id, node] as const));
        const grouped = new Map<string, StarChartNode[]>();
        for (const group of groupPlanetNodesForDisplay(STAR_CHART_DATA.nodes)) {
            const representative = byId.get(group.baseNodeId);
            if (!representative) continue;
            const rows = grouped.get(group.planetId) ?? [];
            rows.push(representative);
            grouped.set(group.planetId, rows);
        }
        return grouped;
    }, []);

    const [search, setSearch] = useState("");
    const [incompleteOnly, setIncompleteOnly] = useState(false);
    const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

    const deferredSearch = useDeferredValue(search);
    const q = deferredSearch.trim().toLowerCase();

    const nodeLockStateByPlanet = useMemo(() => {
        const map = new Map<string, ReturnType<typeof deriveStarChartNodeLockState>>();
        for (const planet of planets) {
            const allPlanetNodes = groupedByPlanet.get(planet.id) ?? [];
            map.set(
                planet.id,
                deriveStarChartNodeLockState(
                    allPlanetNodes,
                    effectiveMap,
                    PLANET_ENTRY_NODE_IDS[planet.id] ?? new Set<string>(),
                ),
            );
        }
        return map;
    }, [effectiveMap, groupedByPlanet, planets]);

    const nodeTypeLabel: Record<string, string> = {
        mission: "", junction: "Junction", boss: "Boss", quest: "Quest", hub: "Hub", special: "Special"
    };

    return (
        <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
                <input
                    type="search"
                    aria-label="Search planets, nodes, mission types, or factions"
                    className="flex-1 min-w-[200px] rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    placeholder="Search planets, nodes, mission types, or factions…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                />
                <label className="inline-flex items-center gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-xs text-[color:var(--wf-text)] cursor-pointer select-none">
                    <input
                        type="checkbox"
                        checked={incompleteOnly}
                        onChange={(e) => setIncompleteOnly(e.target.checked)}
                        className="accent-blue-400"
                    />
                    Incomplete only
                </label>
            </div>

            {planets.map((planet) => {
                const allPlanetNodes = groupedByPlanet.get(planet.id) ?? [];
                const nodeLockState = nodeLockStateByPlanet.get(planet.id) ?? {};
                const nodes = allPlanetNodes
                    .filter((n) => {
                        if (incompleteOnly && effectiveMap[n.id]) return false;
                        if (!q) return true;
                        return displayNameFromBase(n).toLowerCase().includes(q)
                            || n.name.toLowerCase().includes(q)
                            || planet.name.toLowerCase().includes(q)
                            || String(n.missionType ?? "").toLowerCase().includes(q)
                            || String(n.faction ?? "").toLowerCase().includes(q);
                    })
                    .sort((a, b) => a.name.localeCompare(b.name));

                if (nodes.length === 0) return null;

                const isUnlocked = steelPathMode || unlockedPlanetIds.has(planet.id);
                const allDone = nodes.every((n) => effectiveMap[n.id]);
                const isCollapsed = collapsed.has(planet.id);
                const doneCount = nodes.filter((n) => effectiveMap[n.id]).length;

                return (
                    <div key={planet.id} className={["rounded-xl border", isUnlocked ? "border-[color:var(--wf-border-strong)]" : "border-[color:var(--wf-border-subtle)]"].join(" ")}>
                        <div className="flex flex-wrap items-center gap-2 px-2 py-1.5">
                            <button
                                type="button"
                                aria-expanded={!isCollapsed}
                                className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 py-1 text-left select-none hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                onClick={() => setCollapsed((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(planet.id)) next.delete(planet.id);
                                    else next.add(planet.id);
                                    return next;
                                })}
                            >
                                <span aria-hidden="true" className="w-3 shrink-0 text-xs text-[color:var(--wf-text-muted)]">{isCollapsed ? "▶" : "▼"}</span>
                                <span className={["min-w-0 flex-1 truncate text-sm font-semibold uppercase tracking-widest", isUnlocked ? "text-[color:var(--wf-text-strong)]" : "text-[color:var(--wf-text-dim)]"].join(" ")}>
                                    {planet.name}
                                </span>
                                <span className="shrink-0 text-xs text-[color:var(--wf-text-muted)]">{doneCount}/{nodes.length}</span>
                            </button>
                            {isUnlocked && (
                                <button
                                    type="button"
                                    className="min-h-10 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-2.5 py-1 text-[11px] text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    onClick={() => activeSetBulk(nodes.map((n) => n.id), !allDone)}
                                >
                                    {allDone ? "Unmark planet" : "Mark remaining complete"}
                                </button>
                            )}
                        </div>
                        <div className="mx-3 mb-2 h-1.5 overflow-hidden rounded-full bg-[color:var(--wf-progress-track)]" aria-label={`${doneCount} of ${nodes.length} nodes complete`} role="progressbar" aria-valuemin={0} aria-valuemax={nodes.length} aria-valuenow={doneCount}>
                            <div className="h-full rounded-full bg-[color:var(--wf-success)] transition-[width]" style={{ width: `${nodes.length ? (doneCount / nodes.length) * 100 : 0}%` }} />
                        </div>

                        {/* Node list */}
                        {!isCollapsed && (
                            <div className="border-t border-[color:var(--wf-border-subtle)] px-3 py-1 space-y-0.5">
                                {nodes.map((node) => {
                                    const isCompleted = Boolean(effectiveMap[node.id]);
                                    const isLocked    = !isUnlocked || nodeLockState[node.id] === true;
                                    const typeLabel   = nodeTypeLabel[node.nodeType] ?? "";
                                    return (
                                        <label
                                            key={node.id}
                                            className={[
                                                "flex cursor-pointer items-center gap-2 rounded px-1 py-1.5 text-xs hover:bg-[color:var(--wf-hover)]",
                                                isLocked ? "opacity-40" : ""
                                            ].join(" ")}
                                        >
                                            <input
                                                type="checkbox"
                                                disabled={isLocked}
                                                checked={isCompleted}
                                                onChange={(e) => activeSetOne(node.id, e.target.checked)}
                                                className="accent-blue-400"
                                            />
                                            <span className={["min-w-0 truncate", isCompleted ? "text-[color:var(--wf-text-muted)] line-through" : "text-[color:var(--wf-text-strong)]"].join(" ")}>
                                                {displayNameFromBase(node)}
                                            </span>
                                            <span className="ml-auto flex items-center gap-1.5 shrink-0">
                                                {isLocked && <span aria-label="Locked" title="Locked by node progression">🔒</span>}
                                                {node.faction && (
                                                    <span className="rounded border border-[color:var(--wf-border-subtle)] px-1 text-[11px] text-[color:var(--wf-text-muted)]">{node.faction}</span>
                                                )}
                                                {node.missionType && (
                                                    <span className="text-[11px] rounded px-1 py-0.5 border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] text-[color:var(--wf-text-muted)]">{node.missionType}</span>
                                                )}
                                                {typeLabel && !node.missionType && (
                                                    <span className="text-[11px] text-[color:var(--wf-text-dim)] uppercase tracking-widest">{typeLabel}</span>
                                                )}
                                            </span>
                                        </label>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                );
            })}
        </div>
    );
}
export { StarChartListView };
