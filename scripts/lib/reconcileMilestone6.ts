import { SOURCE_INDEX_BASE } from "../../src/catalog/sources/sourceCatalogBuilder";
import { STAR_CHART_NODES } from "../../src/domain/catalog/starChart/nodes";
import { PR } from "../../src/domain/ids/prereqIds";
import { currencySourceForStarChartNode } from "../../src/domain/items/currencyRewardData";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import type { OfficialRow } from "./officialDropTables";
import { railjackCacheSource } from "./railjackCacheSources";
import { regionGates } from "./starChartRegionGates";

/** The DE table is exact about reward identity/chance, while the source context
 * establishes whether a regular bounty or permanent dynamic table remains in
 * the current game. Event bounties (Ghoul, Plague Star) and rotating activities
 * (Arbitrations, Sorties, Void Surges) are intentionally excluded. */
const PERMANENT_BOUNTY_SOURCES = /^(?:data:bounty\/(?:cetus|solaris)\/level-(?:5-15|10-30|20-40|30-50|40-50|40-60|50-60|50-70|100-100)-(?:cetus-bounty|orb-vallis-bounty)|data:bounty\/deimos\/level-(?:5-15|15-25|25-30|30-40|40-60|100-100)-cambion-drift-bounty|data:bounty\/deimos\/level-(?:30-40|40-50|50-60)-(?:isolation-vault|arcana-isolation-vault)|data:bounty\/entratilab\/level-(?:55-60|65-70|75-80|95-100|115-120)-entrati-lab-bounty|data:bounty\/hex\/level-(?:55-60|65-70|75-80|85-90|95-100|105-110|115-120)-wf1999-bounty|data:bounty\/zariman\/level-(?:50-55|60-65|70-75|90-95|110-115)-zariman-bounty)$/;

const PERMANENT_DYNAMIC_SOURCES: Record<string, true> = {
    "data:transient/nightmare-mode-rewards": true,
    "data:transient/duviri-static-undercroft-portal": true,
    "data:transient/duviri-static-undercroft-portal-steel-path": true,
};

const OFFICIAL_DATASET = "Digital Extremes published drop tables";
export const MILESTONE6_REVIEW_SCOPE = "milestone6-official-mission-bounty";

const BOUNTY_PREREQUISITES: Record<string, { ids: readonly string[]; url: string; page: string }> = {
    cetus: { ids: [PR.HUB_CETUS], url: "https://wiki.warframe.com/w/Cetus", page: "Cetus" },
    solaris: { ids: [PR.HUB_FORTUNA], url: "https://wiki.warframe.com/w/Fortuna", page: "Fortuna" },
    deimos: { ids: [PR.HEART_OF_DEIMOS, PR.HUB_NECRALISK], url: "https://wiki.warframe.com/w/Necralisk", page: "Necralisk" },
    zariman: { ids: [PR.ANGELS_ZARIMAN, PR.HUB_ZARIMAN], url: "https://wiki.warframe.com/w/Angels_of_the_Zariman", page: "Angels of the Zariman" },
    entratilab: { ids: [PR.WHISPERS_WALL, PR.HUB_SANCTUM], url: "https://wiki.warframe.com/w/Sanctum_Anatomica", page: "Sanctum Anatomica" },
    hex: { ids: [PR.THE_HEX, PR.HUB_HOLLVANIA], url: "https://wiki.warframe.com/w/H%C3%B6llvania", page: "Höllvania" },
};

const PLANET_PREREQ_IDS: Record<string, readonly string[]> = {
    "planet:earth": [],
    "planet:mercury": [PR.JUNCTION_MERCURY_VENUS],
    "planet:venus": [PR.JUNCTION_VENUS_EARTH],
    "planet:mars": [PR.JUNCTION_EARTH_MARS],
    "planet:phobos": [PR.JUNCTION_MARS_PHOBOS],
    "planet:ceres": [PR.JUNCTION_MARS_CERES],
    "planet:deimos": [PR.DEIMOS_ACCESS],
    "planet:jupiter": [PR.JUNCTION_CERES_JUPITER],
    "planet:europa": [PR.JUNCTION_JUPITER_EUROPA],
    "planet:saturn": [PR.JUNCTION_EUROPA_SATURN],
    "planet:uranus": [PR.JUNCTION_SATURN_URANUS],
    "planet:neptune": [PR.JUNCTION_URANUS_NEPTUNE],
    "planet:pluto": [PR.JUNCTION_NEPTUNE_PLUTO],
    "planet:eris": [PR.JUNCTION_PLUTO_SEDNA],
    "planet:sedna": [PR.JUNCTION_SEDNA_ERIS],
    "region:lua": [PR.JUNCTION_EARTH_LUA],
    "region:kuva_fortress": [PR.KUVA_FORTRESS_ACCESS],
    "region:sanctuary": [PR.NEW_STRANGE],
    "region:earth_proxima": [PR.SYSTEM_PROXIMA_ACCESS],
    "region:venus_proxima": [PR.SYSTEM_PROXIMA_ACCESS],
    "region:saturn_proxima": [PR.SYSTEM_PROXIMA_SATURN_ACCESS],
    "region:neptune_proxima": [PR.SYSTEM_PROXIMA_NEPTUNE_ACCESS],
    "region:pluto_proxima": [PR.SYSTEM_PROXIMA_PLUTO_ACCESS],
    "region:veil_proxima": [PR.SYSTEM_PROXIMA_VEIL_ACCESS],
    "region:uranus_proxima": [PR.SYSTEM_URANUS_PROXIMA],
    "region:zariman": [PR.HUB_ZARIMAN],
    "region:hollvania": [PR.HUB_HOLLVANIA],
    "region:duviri": [PR.DUVIRI_PARADOX],
    "region:dark_refractory_deimos": [PR.THE_OLD_PEACE],
    "region:tau_fornax": [PR.TAU_QUEST],
    "region:tau_perita": [PR.TAU_QUEST],
};

const SANCTUM_DEIMOS_NODES: Record<string, true> = {
    "data:node/deimos/armatus": true,
    "data:node/deimos/cambire": true,
    "data:node/deimos/munio": true,
    "data:node/deimos/nex": true,
    "data:node/deimos/persto": true,
};

const PLANET_BY_SOURCE_ID = new Map<string, string>();
for (const node of STAR_CHART_NODES) {
    const source = currencySourceForStarChartNode(node.id);
    if (source) PLANET_BY_SOURCE_ID.set(source, node.planetId);
}

const SINGLE_ITEM_BLUEPRINT_RE = /^items:\/Lotus\/Types\/Recipes\/(?:WarframeRecipes|Weapons|SentinelRecipes|ArchwingRecipes)\//;
const QUANTITY_PREFIX_RE = /^\d[\d,]*\s*(?:x\s*|\s)/i;

export function isMilestone6PermanentBountySource(sourceId: string): boolean {
    return PERMANENT_BOUNTY_SOURCES.test(sourceId);
}

export function isMilestone6PermanentDynamicSource(sourceId: string): boolean {
    return PERMANENT_DYNAMIC_SOURCES[sourceId] === true;
}

function resolveNodePrerequisites(route: AcquisitionRoute): { ids: readonly string[]; evidence: SourceEvidence } | null {
    const sourceId = route.sourceId;
    if (sourceId.startsWith("data:node/void/") || sourceId.startsWith("data:node/murex/") || sourceId === "data:node/sedna/merrow") {
        return null;
    }
    if (SANCTUM_DEIMOS_NODES[sourceId]) {
        return {
            ids: [PR.WHISPERS_WALL, PR.HUB_SANCTUM],
            evidence: {
                source: "warframe-wiki",
                dataset: "Warframe Wiki: Sanctum Anatomica",
                field: "Albrecht's Laboratories mission unlock",
                sourceUrl: "https://wiki.warframe.com/w/Sanctum_Anatomica",
                confidence: "verified",
            },
        };
    }
    if (sourceId === "data:node/jupiter/the-ropalolyst") {
        return {
            ids: [PR.CHIMERA_PROLOGUE],
            evidence: {
                source: "warframe-wiki",
                dataset: "Warframe Wiki: The Ropalolyst",
                field: "Ropalolyst Assassination quest requirement",
                sourceUrl: "https://wiki.warframe.com/w/The_Ropalolyst",
                confidence: "verified",
            },
        };
    }
    if (sourceId.startsWith("data:node/duviri/")) {
        const isSteelPath = route.context.difficulty === "Steel Path" || sourceId.includes("steel-path");
        return {
            ids: isSteelPath ? [PR.DUVIRI_PARADOX, PR.ACTIVITY_DUVIRI_STEEL_PATH] : [PR.DUVIRI_PARADOX],
            evidence: {
                source: "warframe-wiki",
                dataset: "Warframe Wiki: The Duviri Paradox",
                field: "Duviri Circuit and Steel Path access",
                sourceUrl: "https://wiki.warframe.com/w/The_Duviri_Paradox",
                confidence: "verified",
            },
        };
    }
    const rjCache = railjackCacheSource(sourceId);
    if (rjCache) {
        return {
            ids: [rjCache.gate],
            evidence: {
                source: "warframe-wiki",
                dataset: "Warframe Wiki: Empyrean",
                field: "Railjack Proxima region access",
                sourceUrl: "https://wiki.warframe.com/w/Empyrean",
                confidence: "verified",
            },
        };
    }
    const planetId = PLANET_BY_SOURCE_ID.get(sourceId) ?? PLANET_BY_SOURCE_ID.get(sourceId.replace(/-extra$/, ""));
    if (planetId && PLANET_PREREQ_IDS[planetId] !== undefined) {
        const isProxima = planetId.endsWith("_proxima");
        return {
            ids: PLANET_PREREQ_IDS[planetId]!,
            evidence: isProxima ? {
                source: "warframe-wiki",
                dataset: "Warframe Wiki: Empyrean",
                field: "Railjack Proxima region access",
                sourceUrl: "https://wiki.warframe.com/w/Empyrean",
                confidence: "verified",
            } : {
                source: "warframe-wiki",
                dataset: "Warframe Wiki: Star Chart",
                field: "Star Chart region access gate",
                sourceUrl: "https://wiki.warframe.com/w/Star_Chart",
                confidence: "verified",
            },
        };
    }
    const sourceGates = SOURCE_INDEX_BASE[sourceId]?.prereqIds;
    if (sourceGates) {
        return {
            ids: sourceGates,
            evidence: {
                source: "warframe-wiki",
                dataset: "Warframe Wiki: Star Chart",
                field: "Star Chart region access gate",
                sourceUrl: "https://wiki.warframe.com/w/Star_Chart",
                confidence: "verified",
            },
        };
    }
    const region = sourceId.split("/")[1];
    const fallback = region ? regionGates[region] : undefined;
    if (fallback) {
        return {
            ids: fallback,
            evidence: {
                source: "warframe-wiki",
                dataset: "Warframe Wiki: Star Chart",
                field: "Star Chart region access gate",
                sourceUrl: "https://wiki.warframe.com/w/Star_Chart",
                confidence: "verified",
            },
        };
    }
    return null;
}

function resolveBountyPrerequisites(sourceId: string): { ids: readonly string[]; evidence: SourceEvidence } | null {
    const region = sourceId.split("/")[1];
    const base = region ? BOUNTY_PREREQUISITES[region] : undefined;
    if (!base) return null;
    const ids = [...base.ids];
    if (sourceId === "data:bounty/cetus/level-50-70-cetus-bounty" || sourceId === "data:bounty/solaris/level-50-70-orb-vallis-bounty") {
        ids.push(PR.NEW_WAR);
    }
    if (sourceId.includes("/level-100-100-")) {
        ids.push(PR.ACTIVITY_STEEL_PATH);
    }
    return {
        ids,
        evidence: {
            source: "warframe-wiki",
            dataset: `Warframe Wiki: ${base.page}`,
            field: "Hub access for permanent bounty table",
            sourceUrl: base.url,
            confidence: "verified",
        },
    };
}

function resolveDynamicPrerequisites(sourceId: string): { ids: readonly string[]; evidence: SourceEvidence } | null {
    if (sourceId === "data:transient/nightmare-mode-rewards") {
        return {
            ids: [PR.ACTIVITY_NIGHTMARE],
            evidence: {
                source: "warframe-wiki",
                dataset: "Warframe Wiki: Nightmare Mode",
                field: "Planet completion unlock for Nightmare missions",
                sourceUrl: "https://wiki.warframe.com/w/Nightmare_Mode",
                confidence: "verified",
            },
        };
    }
    if (sourceId === "data:transient/duviri-static-undercroft-portal") {
        return {
            ids: [PR.DUVIRI_PARADOX],
            evidence: {
                source: "warframe-wiki",
                dataset: "Warframe Wiki: The Duviri Paradox",
                field: "Duviri Paradox quest unlock",
                sourceUrl: "https://wiki.warframe.com/w/The_Duviri_Paradox",
                confidence: "verified",
            },
        };
    }
    if (sourceId === "data:transient/duviri-static-undercroft-portal-steel-path") {
        return {
            ids: [PR.DUVIRI_PARADOX, PR.ACTIVITY_DUVIRI_STEEL_PATH],
            evidence: {
                source: "warframe-wiki",
                dataset: "Warframe Wiki: The Duviri Paradox",
                field: "Duviri Steel Path access",
                sourceUrl: "https://wiki.warframe.com/w/The_Duviri_Paradox",
                confidence: "verified",
            },
        };
    }
    return null;
}

function hasExactSingleOfficialSlot(
    route: AcquisitionRoute,
    officialBySource: ReadonlyMap<string, readonly OfficialRow[]>,
): boolean {
    if (route.quantityMin !== null || route.quantityMax !== null || route.chance.kind !== "known") return false;
    const isSingleItemType = route.rewardItemId.startsWith("mods:/")
        || SINGLE_ITEM_BLUEPRINT_RE.test(route.rewardItemId);
    if (!isSingleItemType || QUANTITY_PREFIX_RE.test(route.rewardAlias.value)) return false;
    const rows = officialBySource.get(route.sourceId);
    if (!rows?.length) return false;
    const targetAlias = route.rewardAlias.value.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
    const chanceValue = route.chance.value;
    return rows.some((row) =>
        !QUANTITY_PREFIX_RE.test(row.label)
        && row.label.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase() === targetAlias
        && (route.context.rotation ?? "") === (row.rotation ?? "")
        && Math.abs(row.chance - chanceValue) <= 1e-6);
}

/**
 * Reconcile only metadata that primary official DE tables and verified Wiki
 * region/activity gates establish, leaving curated routes, protected items,
 * and unpublished stacks/probabilities untouched.
 */
export function reconcileMilestone6Routes(
    routes: readonly AcquisitionRoute[],
    officialRows: readonly OfficialRow[],
    protectedItems: ReadonlySet<string> = new Set(),
    quantityPinnedRouteIds: ReadonlySet<string> = new Set(),
): AcquisitionRoute[] {
    const officialBySource = new Map<string, OfficialRow[]>();
    for (const row of officialRows) {
        const group = officialBySource.get(row.sourceId) ?? [];
        group.push(row);
        officialBySource.set(row.sourceId, group);
    }

    return routes.map((route) => {
        const isCuratedRoute = route.id.startsWith("route:") && !/^route:[0-9a-f]{24}$/.test(route.id);
        if (protectedItems.has(route.rewardItemId)
            || isCuratedRoute
            || route.sourceKind !== "mission"
            || !route.evidence.some((e) => e.source === "official" && e.dataset === OFFICIAL_DATASET
                && e.confidence === "verified")) return route;

        const permanentBounty = isMilestone6PermanentBountySource(route.sourceId);
        const permanentDynamic = isMilestone6PermanentDynamicSource(route.sourceId);
        const regularMission = route.sourceId.startsWith("data:node/")
            && route.context.isEvent === false;
        if (!permanentBounty && !permanentDynamic && !regularMission) return route;

        const prereqResolution = permanentBounty
            ? resolveBountyPrerequisites(route.sourceId)
            : permanentDynamic
                ? resolveDynamicPrerequisites(route.sourceId)
                : resolveNodePrerequisites(route);

        const addPrerequisites = route.prerequisitesDisposition === "unknown"
            && route.prerequisites.length === 0
            && prereqResolution !== null;
        const addSingleQuantity = !quantityPinnedRouteIds.has(route.id)
            && hasExactSingleOfficialSlot(route, officialBySource);

        const extraEvidence: SourceEvidence[] = [];
        if (addPrerequisites && prereqResolution) extraEvidence.push(prereqResolution.evidence);
        if (addSingleQuantity) {
            extraEvidence.push({
                source: "official",
                dataset: OFFICIAL_DATASET,
                field: "Single item per published mission/bounty/dynamic slot",
                sourceUrl: "https://www.warframe.com/droptables",
                confidence: "verified",
            });
        }

        return {
            ...route,
            ...(route.inputs.length === 0 && route.inputDisposition !== "none"
                ? { inputDisposition: "none" as const } : {}),
            ...(route.costs.length === 0 && route.costsDisposition !== "none"
                ? { costsDisposition: "none" as const } : {}),
            ...(addPrerequisites && prereqResolution ? {
                prerequisitesDisposition: "known" as const,
                prerequisites: prereqResolution.ids.map(sourcePrerequisiteGate),
            } : {}),
            ...(addSingleQuantity ? { quantityMin: 1, quantityMax: 1 } : {}),
            ...(permanentBounty || permanentDynamic ? { availability: "available" as const } : {}),
            ...(extraEvidence.length > 0 ? { evidence: [...route.evidence, ...extraEvidence] } : {}),
        };
    });
}
