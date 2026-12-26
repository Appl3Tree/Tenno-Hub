import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { useTrackerStore } from "../../store/store";
import { PR } from "../../domain/ids/prereqIds";
import { SY } from "../../domain/ids/syndicateIds";
import { getStarChartRealm } from "../../domain/catalog/starChart/starChartRealms";
import { deriveStarChartNodeLockState } from "../../domain/catalog/starChart/starChartTopology";
import { PLANET_ENTRY_NODE_IDS } from "../../domain/catalog/starChart/exportRegions";
import { deriveCompletedMap } from "../../domain/logic/syndicatePrereqs";
import { getUnlockedStarChartDestinationIds } from "../../domain/logic/starChartUnlocks";
import { tracksStarChartClear } from "../../domain/logic/starChartMastery";
import type { StarChartNode } from "../../domain/models/starChart";
import type { SyndicateState } from "../../domain/types";
import { EMPTY_NODE_COMPLETED, VORS_PRIZE_IMPLIES_COMPLETED } from "./starChartMapData";
import { chartGroups, chartNodes } from "./starChartLocations";
import type { StarChartNodeProgress } from "./StarChartListView";

const EMPTY_COUNTS: Record<string, number> = {};
const EMPTY_SYNDICATES: SyndicateState[] = [];
const DUVIRI_BASE_NODES = ["node:duviri/experience", "node:duviri/lone_story", "node:mr/duviri/the-circuit"] as const;

const nodesByPlanet = new Map<string, StarChartNode[]>();
for (const group of chartGroups) {
    const node = chartNodes.get(group.baseNodeId);
    if (!node) continue;
    const nodes = nodesByPlanet.get(node.planetId) ?? [];
    nodes.push(node);
    nodesByPlanet.set(node.planetId, nodes);
}

export function useStarChartProgress(steelPath: boolean) {
    const [rawNormal, sp, base, syndicates, masteryRank, railjack, inventoryCounts, observations, mastered] = useTrackerStore(useShallow((store) => {
        const state = store.state;
        return [state.missions?.nodeCompleted ?? EMPTY_NODE_COMPLETED, state.missions?.steelPathNodeCompleted ?? EMPTY_NODE_COMPLETED,
            state.prereqs?.completed ?? EMPTY_NODE_COMPLETED, state.syndicates ?? EMPTY_SYNDICATES, state.player?.masteryRank ?? null,
            state.intrinsics?.railjack ?? EMPTY_COUNTS, state.inventory?.counts ?? EMPTY_COUNTS, state.accountObservations, state.mastery?.mastered] as const;
    }));
    const prerequisites = useMemo(() => deriveCompletedMap(base, syndicates, masteryRank, rawNormal, railjack, inventoryCounts, observations, sp, undefined, mastered),
        [base, syndicates, masteryRank, rawNormal, railjack, inventoryCounts, observations, sp, mastered]);
    const normal = useMemo(() => {
        const derived: Record<string, boolean> = prerequisites[PR.VORS_PRIZE] ? { ...VORS_PRIZE_IMPLIES_COMPLETED } : {};
        for (const node of chartNodes.values()) {
            if (node.nodeType === "junction" && prerequisites[node.id.slice(5)]) derived[node.id] = true;
        }
        return { ...derived, ...rawNormal };
    }, [prerequisites, rawNormal]);
    const completed = steelPath ? sp : normal;
    const unlockedRegions = useMemo(() => getUnlockedStarChartDestinationIds(prerequisites, normal), [prerequisites, normal]);
    const fornaxRank = syndicates.find((syndicate) => syndicate.id === SY.FORNAX_ALLIANCE)?.rank;
    const progress = useMemo(() => {
        const result = new Map<string, StarChartNodeProgress>();
        for (const [planetId, nodes] of nodesByPlanet) {
            const locks = deriveStarChartNodeLockState(nodes, completed, PLANET_ENTRY_NODE_IDS[planetId]);
            const realm = getStarChartRealm(planetId);
            for (const node of nodes) {
                const done = completed[node.id] === true;
                const tracked = tracksStarChartClear(node, steelPath);
                let lockReason: string | undefined;
                if (node.id === "node:hub/tau/natahgasa" && (fornaxRank ?? 0) < 5) lockReason = "Requires Rank 5 with the Fornax Alliance.";
                else if (realm === "tau" && !prerequisites[PR.TAU_QUEST]) lockReason = "Complete the Tau quest.";
                else if (realm === "hollvania" && !prerequisites[PR.THE_HEX]) lockReason = "Complete The Hex.";
                else if (realm === "dark-refractory" && !prerequisites[PR.THE_OLD_PEACE]) lockReason = "Complete The Old Peace for full access.";
                else if (realm === "duviri" && !prerequisites[PR.DUVIRI_PARADOX]) lockReason = "Complete The Duviri Paradox.";
                else if (node.id === "node:duviri/isleweaver" && !prerequisites[PR.THE_HEX]) lockReason = "Complete The Hex.";
                else if (planetId === "region:sanctuary" && !prerequisites[PR.NEW_STRANGE]) lockReason = "Complete The New Strange.";
                else if (tracked && steelPath && !prerequisites[PR.ACTIVITY_STEEL_PATH]) lockReason = "Unlock Steel Path in the Origin System.";
                else if (realm === "duviri" && tracked && steelPath && !DUVIRI_BASE_NODES.every((id) => normal[id])) lockReason = "Clear all three base Duviri modes on Normal.";
                else if (tracked && (realm === "origin" || realm === "proxima") && !unlockedRegions.has(planetId)) lockReason = "Region access not recorded. Check the Junction, quest, or Intrinsic requirement.";
                else if (tracked && locks[node.id]) lockReason = "Clear a preceding mission to unlock this node.";
                result.set(node.id, { done, tracked, lockReason: done ? undefined : lockReason });
            }
        }
        return result;
    }, [completed, fornaxRank, normal, prerequisites, steelPath, unlockedRegions]);
    return { normal, sp, completed, progress, prerequisites, inventoryCounts, unlockedRegions };
}
