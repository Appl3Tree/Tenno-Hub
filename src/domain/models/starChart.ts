// ===== FILE: src/domain/models/starChart.ts =====

export type PlanetId = string;
export type NodeId = string;

/**
 * Star Chart planet/region/hub.
 *
 * NOTE: Keep this minimal and canonical. Do not embed drops/rewards here.
 */
export interface StarChartPlanet {
    id: PlanetId;
    name: string;
    /**
     * "planet" for normal planets, "hub" for social hubs, "region" for non-planet regions.
     */
    kind: "planet" | "hub" | "region";
    sortOrder: number;
    /** False for a visible chart landmark whose mission data is not yet curated. */
    selectable?: boolean;
}

/**
 * Star Chart node.
 *
 * "nodeType" is intentionally coarse. Mission metadata (mode/faction/tileset)
 * should only be added when you have canonical, validated sources.
 *
 * Junctions are represented as nodes with nodeType="junction".
 */
export interface StarChartNode {
    id: NodeId;

    /** Canonical identity from the upstream Node.json mission catalog. */
    sourceUniqueName?: string;
    /** Raw system label from Node.json (kept distinct from our chart grouping). */
    sourceSystemName?: string;
    /** Raw mission/faction enum indices from Node.json for audit/import mapping. */
    sourceMissionIndex?: number;
    sourceFactionIndex?: number;

    /**
     * Planet this node belongs to (for junction nodes, this is the "from" planet).
     */
    planetId: PlanetId;

    name: string;

    nodeType: "mission" | "hub" | "junction" | "boss" | "quest" | "special";

    /** Mission type (e.g. "Exterminate", "Defense", "Survival"). */
    missionType?: string;

    /** Enemy faction (e.g. "Grineer", "Corpus", "Infested", "Orokin"). */
    faction?: string;

    /** Canonical base mission level range, before Steel Path scaling. */
    minEnemyLevel?: number;
    maxEnemyLevel?: number;
    /** Optional encounter target shown for assassination missions. */
    targetLabel?: string;

    /** Exact Digital Extremes mastery XP for this location. */
    masteryExp?: number;
    /** Upstream ExportRegions hidden marker. */
    isHiddenNode?: boolean;
    /** Whether this location participates in normal completion / XP counters. */
    isTrackedForCompletion?: boolean;
    /** Canonical DE ExportRegions junction tag. */
    junctionTag?: string;

    pos?: { x: number; y: number };
    /**
     * Adjacency list for navigation and reachability checks.
     * Must be canonical NodeIds.
     */
    edges: NodeId[];

    /**
     * Junction-only: which planet this junction unlocks.
     * Required when nodeType === "junction".
     */
    unlocksPlanetId?: PlanetId;

    /** @deprecated Junction prerequisites now live only in PREREQ_REGISTRY. */
    prereqIds?: string[];
    dropGroupToken?: string;
    dropNodeToken?: string;
}

export interface StarChartData {
    planets: StarChartPlanet[];
    nodes: StarChartNode[];
}

