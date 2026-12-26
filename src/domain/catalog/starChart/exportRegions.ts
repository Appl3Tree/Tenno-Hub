import rawExportRegions from "../../../data/_generated/star-chart-export-regions.auto.json";

export interface ExportRegionJunctionTask {
    challengeId: string;
    label: string;
}

export interface ExportRegionJunctionData {
    credits: number;
    rewardItems: string[];
    tasks: ExportRegionJunctionTask[];
}

export interface ExportRegionRecord {
    name: string;
    systemName: string;
    nodeType: number;
    minEnemyLevel: number;
    maxEnemyLevel: number;
    masteryExp: number;
    nextNodes: string[];
    missionType?: string;
    faction?: string;
    tileset?: string;
    hidden?: true;
    questReqs?: string[];
    junction?: ExportRegionJunctionData;
}

export const EXPORT_REGIONS: Readonly<Record<string, ExportRegionRecord>> =
    rawExportRegions as unknown as Record<string, ExportRegionRecord>;

export function getExportRegionByTag(tag: string | undefined | null): ExportRegionRecord | null {
    if (!tag) return null;
    return EXPORT_REGIONS[tag] ?? null;
}

export function resolveExportRegionName(tag: string): string {
    return EXPORT_REGIONS[tag]?.name ?? tag;
}

export interface ResolvedJunctionMeta {
    tag: string;
    name: string;
    planetName: string;
    nextNodeTags: string[];
    nextNodeNames: string[];
    credits: number;
    masteryExp: number;
    rewardItems: string[];
    tasks: ExportRegionJunctionTask[];
}

export function getExportRegionJunctionMeta(tag: string | undefined | null): ResolvedJunctionMeta | null {
    const rec = getExportRegionByTag(tag);
    if (!rec || !rec.junction) return null;
    return {
        tag: String(tag),
        name: rec.name,
        planetName: rec.systemName,
        nextNodeTags: [...rec.nextNodes],
        nextNodeNames: rec.nextNodes.map((nextTag) => resolveExportRegionName(nextTag)),
        credits: rec.junction.credits,
        masteryExp: rec.masteryExp,
        rewardItems: [...rec.junction.rewardItems],
        tasks: rec.junction.tasks.map((task) => ({ ...task })),
    };
}

/**
 * Authoritative planet entry node IDs used by `deriveStarChartNodeLockState`.
 * Built from incoming DE cross-system `nextNodes` plus documented quest-script
 * planet entries (Earth starts at E Prime; Mars at Ares; Deimos at Horend;
 * Kuva Fortress at Dakata; Zariman at Chrysalith; standalone hubs open immediately).
 */
export const PLANET_ENTRY_NODE_IDS: Readonly<Record<string, ReadonlySet<string>>> = {
    "planet:earth": new Set([
        "node:mr/earth/e-prime",
        "node:hub/earth/strata-relay",
        "node:hub/earth/iron-wake",
        "node:hub/earth/yuvan-peak",
    ]),
    "planet:venus": new Set([
        "node:mr/venus/e-gate",
        "node:mr/venus/vesper-relay",
        "node:mr/venus/deepmines",
    ]),
    "planet:mercury": new Set([
        "node:mr/mercury/m-prime",
        "node:mr/mercury/pantheon",
        "node:hub/mercury/larunda-relay",
    ]),
    "planet:mars": new Set([
        "node:mr/mars/ares",
    ]),
    "planet:phobos": new Set([
        "node:mr/phobos/roche",
    ]),
    "planet:deimos": new Set([
        "node:mr/deimos/horend",
    ]),
    "planet:ceres": new Set([
        "node:mr/ceres/pallas",
    ]),
    "planet:jupiter": new Set([
        "node:mr/jupiter/elara",
    ]),
    "planet:europa": new Set([
        "node:mr/europa/morax",
    ]),
    "planet:saturn": new Set([
        "node:mr/saturn/cassini",
        "node:mr/saturn/dione",
        "node:hub/saturn/kronia-relay",
    ]),
    "planet:uranus": new Set([
        "node:mr/uranus/sycorax",
    ]),
    "planet:neptune": new Set([
        "node:mr/neptune/galatea",
    ]),
    "planet:pluto": new Set([
        "node:mr/pluto/hydra",
        "node:mr/pluto/minthe",
        "node:hub/pluto/orcus-relay",
    ]),
    "planet:eris": new Set([
        "node:mr/eris/naeglar-(caches)",
        "node:mr/eris/jordas-golem",
        "node:mr/eris/mutalist-alad-v",
    ]),
    "planet:sedna": new Set([
        "node:mr/sedna/naga",
    ]),
    "region:lua": new Set([
        "node:mr/lua/plato-(caches)",
    ]),
    "region:kuva_fortress": new Set([
        "node:mr/kuva-fortress/dakata-(caches)",
    ]),
    "region:void": new Set([
        "node:mr/void/teshub",
        "node:mr/void/tiwaz",
        "node:mr/void/ukko",
        "node:mr/void/aten",
    ]),
    "region:zariman": new Set([
        "node:hub/zariman/chrysalith",
        "node:hub/zariman/dormizone",
    ]),
    "region:earth_proxima": new Set([
        "node:mr/earth/sover-strait",
        "node:mr/earth/free-flight",
    ]),
    "region:venus_proxima": new Set([
        "node:mr/venus/bifrost-echo",
    ]),
    "region:saturn_proxima": new Set([
        "node:mr/saturn/nodo-gap",
    ]),
    "region:neptune_proxima": new Set([
        "node:mr/neptune/arva-vector",
    ]),
    "region:pluto_proxima": new Set([
        "node:mr/pluto/khufu-envoy",
    ]),
    "region:veil_proxima": new Set([
        "node:mr/veil/nsu-grid",
    ]),
    "region:uranus_proxima": new Set([
        "node:mr/uranus-proxima/the-kuva-wytch",
        "node:mr/uranus-proxima/scorias-angel",
        "node:hub/uranus-proxima/pontis-tower",
    ]),
    "region:tau_perita": new Set([
        "node:mr/perita/olivine",
    ]),
};
