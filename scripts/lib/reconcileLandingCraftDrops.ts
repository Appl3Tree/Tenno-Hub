import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

const root = "items:/Lotus/Types/Recipes/LandingCraftRecipes/";
const parts: Record<string, { path: string; wiki: string; sources?: readonly string[] }> = {
    "Xiphos Avionics Blueprint": { path: "Gyroscope/GyroscopeAvionicsBlueprint", wiki: "Xiphos" },
    "Xiphos Engines Blueprint": { path: "Gyroscope/GyroscopeEnginesBlueprint", wiki: "Xiphos" },
    "Xiphos Fuselage Blueprint": { path: "Gyroscope/GyroscopeFuselageBlueprint", wiki: "Xiphos" },
    "Scimitar Avionics Blueprint": { path: "BlueSky/BlueSkyAvionicsBlueprint", wiki: "Scimitar", sources: ["zanuka-hunter"] },
    "Scimitar Engines Blueprint": { path: "BlueSky/BlueSkyEnginesBlueprint", wiki: "Scimitar", sources: ["stalker", "shadow-stalker", "protector-stalker"] },
    "Scimitar Fuselage Blueprint": { path: "BlueSky/BlueSkyFuselageBlueprint", wiki: "Scimitar", sources: ["vem-tabook"] },
    "Parallax Avionics Blueprint": { path: "ZarimanShip/ZarimanShipAvionicsBlueprint", wiki: "Parallax", sources: ["reinforced-carrypod"] },
    "Parallax Engines Blueprint": { path: "ZarimanShip/ZarimanShipEnginesBlueprint", wiki: "Parallax", sources: ["reinforced-carrypod"] },
    "Parallax Fuselage Blueprint": { path: "ZarimanShip/ZarimanShipFuselageBlueprint", wiki: "Parallax", sources: ["reinforced-carrypod"] },
    "Mantis Avionics Blueprint": { path: "Mantys/MantysStarChartBlueprint", wiki: "Mantis", sources: ["rare-orokin-storage-container"] },
    "Mantis Engines Blueprint": { path: "Mantys/MantysPowerCoreBlueprint", wiki: "Mantis", sources: ["forgotten-grineer-storage-container", "rare-grineer-storage-container"] },
    "Mantis Fuselage Blueprint": { path: "Mantys/MantysExoskeletonBlueprint", wiki: "Mantis", sources: ["rare-corpus-storage-container"] },
};
const field = "Landing craft blueprint acquisition and access";

function matches(route: AcquisitionRoute, rows: readonly OfficialRow[]) {
    const part = parts[route.rewardAlias.value];
    if (!part || route.rewardItemId !== root + part.path || !route.evidence.some(e => e.source === "public-export"
        && e.recordPath === (root + part.path).slice(6))) return false;
    const chance = route.chance;
    if (part.sources) {
        if (route.sourceKind !== "enemy" || !part.sources.some(s => route.sourceId === "data:enemydrop/" + s)
            || chance.kind !== "conditional" || chance.trigger.kind !== "known") return false;
        const trigger = chance.trigger.value;
        return rows.filter(row => row.section === "Blueprint/Item Drops by Source" && row.sourceId === route.sourceId
            && row.label === route.rewardAlias.value && row.trigger !== undefined && Math.abs(row.trigger - trigger) < 1e-8
            && Math.abs(row.chance - chance.value) < 1e-8).length === 1;
    }
    return route.sourceKind === "mission" && route.sourceId.startsWith("data:node/") && route.context.nodeId === route.sourceId
        && route.context.gameMode === "Caches" && route.context.rotation === "C" && chance.kind === "known"
        && chance.semantics === "table-slot" && rows.filter(row => row.section === "Missions" && row.sourceId === route.sourceId
            && row.label === route.rewardAlias.value && row.gameMode === "Caches" && row.rotation === "C"
            && (row.isEvent ?? false) === (route.context.isEvent ?? false) && Math.abs(row.chance - chance.value) < 1e-8).length === 1;
}

/** The named drops award blueprints, not crafted parts. Preserve the official
 * conditional roll and annotate the action required to obtain the reward. */
export function reconcileLandingCraftDrops(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], protectedRouteIds: ReadonlySet<string>) {
    const changed: string[] = [];
    const result = routes.map(route => {
        if (protectedRouteIds.has(route.id) || !matches(route, rows)) return route;
        const part = parts[route.rewardAlias.value]!;
        const evidence: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: " + part.wiki,
            sourceUrl: "https://wiki.warframe.com/w/" + part.wiki, field, confidence: "verified" };
        const prerequisites = part.wiki === "Parallax" ? [{ kind: "quest" as const, id: "quest_angels_of_the_zariman" }]
            : part.wiki === "Xiphos" ? [{ kind: "other" as const, id: "activity/mission-caches/all-three" }]
            : part.wiki === "Scimitar" ? [{ kind: "other" as const, id: "activity/assassin-death-mark-or-beacon" }] : route.prerequisites;
        changed.push(route.id);
        return { ...route, quantityMin: 1, quantityMax: 1, inputDisposition: "none" as const, inputs: [],
            costsDisposition: "none" as const, costs: [], prerequisites, prerequisitesDisposition: "partially-known" as const,
            availability: "available" as const, evidence: [...route.evidence.filter(e => e.field !== field), evidence] };
    });
    return { routes: result, changed };
}

export function buildLandingCraftDropReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.evidence.some(e => e.field === field)).sort((a, b) => a.id.localeCompare(b.id, "en"))
        .map(r => ({ routeId: r.id, itemId: r.rewardItemId, sourceId: r.sourceId, fingerprint: researchFingerprint(r),
            scope: "landing-craft-blueprint-drop", status: "in progress" }));
}

export function auditLandingCraftDrops(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    let count = 0;
    for (const route of routes) {
        const evidence = route.evidence.filter(e => e.field === field);
        if (!evidence.length) continue;
        const part = parts[route.rewardAlias.value];
        if (!part || evidence.length !== 1 || evidence[0]?.source !== "warframe-wiki" || evidence[0]?.dataset !== "Warframe Wiki: " + part.wiki
            || !matches(route, rows) || route.quantityMin !== 1 || route.quantityMax !== 1 || route.inputs.length || route.costs.length
            || route.availability !== "available" || route.prerequisitesDisposition !== "partially-known")
            throw new Error("Invalid landing craft drop: " + route.id);
        count++;
    }
    if (!count) throw new Error("Landing craft drop review is empty.");
}
