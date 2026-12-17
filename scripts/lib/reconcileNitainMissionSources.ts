import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { STAR_CHART_SOURCE_ID_TO_NODE_ID } from "../../src/domain/catalog/starChart/nodes";
import type { OfficialRow } from "./officialDropTables";
import { NITAIN_ID } from "./nitainCredOffering";
import { regionalResourceMissionGates } from "./starChartRegionGates";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";

// Current Node.json identities verified by exact planet and name. The other published
// cache labels have no current Node.json identity and must remain under review.
const unresolvedEventCaches = new Set(["mercury/neruda", "saturn/pallene", "uranus/portia", "neptune/thalassa", "neptune/halimede", "pluto/charon", "sedna/phithale"]);
const cacheNodes: Record<string, string> = {
    "mercury/terminus": "SolNode28", "venus/ishtar": "SolNode61", "mars/gradivus": "SolNode65",
    "jupiter/adrastea": "SolNode88", "jupiter/carpo": "SolNode121", "saturn/calypso": "SolNode82",
    "pluto/cypress": "SolNode56", "ceres/thon": "SolNode135", "ceres/ker": "SolNode141",
    "sedna/rusalka": "SolNode184", "void/stribog": "SolNode404", "void/marduk": "SolNode411",
    "lua/plato": "SolNode300", "kuva-fortress/dakata": "SolNode746",
};

export function reconcileNitainMissionSources(routes: readonly AcquisitionRoute[], official: readonly OfficialRow[], sha256: string) {
    const reviewed: string[] = [];
    const unresolved: string[] = [];
    const evidence = { source: "official" as const, dataset: "Official Nitain mission rewards", recordKey: sha256,
        sourceUrl: "https://www.warframe.com/droptables", field: "Per-stage or cache reward slot", confidence: "verified" as const };
    const cacheWiki = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Resource Cache",
        sourceUrl: "https://wiki.warframe.com/w/Resource_Cache", field: "Three caches award rotation C", confidence: "verified" as const };
    const ghoulWiki = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Ghoul Purge",
        sourceUrl: "https://wiki.warframe.com/w/Ghoul_Purge", field: "Recurring Cetus bounty access and mastery gates", confidence: "verified" as const };
    const result = routes.map(route => {
        if (route.rewardItemId !== NITAIN_ID) return route;
        const cache = route.sourceId.match(/^data:node\/(.+)-caches$/);
        if (cache) {
            const key = cache[1]!;
            const tag = cacheNodes[key];
            if (!tag) {
                if (!unresolvedEventCaches.has(key)) return route;
                const rows = official.filter(r => r.section === "Missions" && r.sourceId === route.sourceId
                    && r.label === "Nitain Extract" && r.rotation === "C" && r.isEvent === true);
                if (rows.length !== 1 || route.context.isEvent !== true || route.chance.kind !== "known"
                    || Math.abs(route.chance.value - rows[0]!.chance) > 1e-9) throw new Error("Nitain event cache changed: " + key);
                unresolved.push(route.id);
                return { ...route, availability: "unknown" as const, prerequisitesDisposition: "unknown" as const,
                    context: { ...route.context, isEvent: true, stageLabel: "Event cache, rotation C; current access unverified" },
                    evidence: [...route.evidence, evidence, { source: "wfcd" as const, dataset: "Current Node.json identity audit",
                        sourceUrl: "https://github.com/WFCD/warframe-items/blob/master/data/json/Node.json",
                        field: "No matching current planet and node name", confidence: "unknown" as const }] };
            }
            const nodeId = STAR_CHART_SOURCE_ID_TO_NODE_ID[tag];
            const regionGates = regionalResourceMissionGates(route.sourceId.replace(/-caches$/, ""));
            const rows = official.filter(r => r.section === "Missions" && r.sourceId === route.sourceId && r.label === "Nitain Extract" && r.rotation === "C");
            if (!nodeId || !regionGates || rows.length !== 1 || route.costs.length || route.inputs.length || route.chance.kind !== "known" || Math.abs(route.chance.value - rows[0]!.chance) > 1e-9)
                throw new Error("Nitain cache source changed: " + route.sourceId);
            reviewed.push(route.id);
            return { ...route, context: { ...route.context, nodeId, isEvent: false, stageLabel: "Open all three Resource Caches" },
                quantityMin: 1, quantityMax: 1, inputDisposition: "none" as const, inputs: [], costsDisposition: "none" as const, costs: [],
                prerequisitesDisposition: "partially-known" as const, prerequisites: regionGates.map(sourcePrerequisiteGate),
                availability: "available" as const, evidence: [...route.evidence, evidence, cacheWiki] };
        }
        const ghoul = route.sourceId.match(/^data:bounty\/cetus\/level-(15-25|40-50)-ghoul-bounty$/);
        if (ghoul) {
            const rows = official.filter(r => r.section === "Cetus Bounty Rewards" && r.sourceId === route.sourceId
                && r.label === "Nitain Extract" && r.stage === route.context.stageLabel);
            if (rows.length !== 1 || route.costs.length || route.inputs.length || route.chance.kind !== "known" || Math.abs(route.chance.value - rows[0]!.chance) > 1e-9)
                throw new Error("Nitain Ghoul bounty source changed: " + route.sourceId);
            const mastery = ghoul[1] === "15-25" ? 1 : 3;
            reviewed.push(route.id);
            return { ...route, context: { ...route.context, isEvent: true, locationLabel: "Cetus, Earth", availabilityWindow: "Ghoul Purge" },
                quantityMin: 1, quantityMax: 1, inputDisposition: "none" as const, inputs: [], costsDisposition: "none" as const, costs: [],
                prerequisitesDisposition: "known" as const, prerequisites: [{ kind: "mastery" as const, id: "mastery_rank_" + mastery, minimum: mastery },
                    { kind: "other" as const, id: "activity_ghoul_purge" }], availability: "available" as const,
                evidence: [...route.evidence, evidence, ghoulWiki] };
        }
        if (["data:transient/hallowed-flame-mission-caches", "data:transient/hallowed-flame-endurance-caches"].includes(route.sourceId)) {
            const rows = official.filter(r => r.section === "Dynamic Location Rewards" && r.sourceId === route.sourceId
                && r.label === "Nitain Extract" && r.rotation === "C");
            if (rows.length !== 1 || route.costs.length || route.inputs.length || route.chance.kind !== "known"
                || Math.abs(route.chance.value - rows[0]!.chance) > 1e-9) throw new Error("Hallowed Flame cache changed.");
            reviewed.push(route.id);
            return { ...route, context: { ...route.context, isEvent: true, availabilityWindow: "Hallowed Flame Tactical Alert" },
                quantityMin: 1, quantityMax: 1, inputDisposition: "none" as const, inputs: [], costsDisposition: "none" as const, costs: [],
                prerequisitesDisposition: "partially-known" as const, prerequisites: [{ kind: "other" as const, id: "activity_hallowed_flame" }],
                availability: "unknown" as const, evidence: [...route.evidence, evidence, { source: "official" as const,
                    dataset: "Hallowed Flame Tactical Alert", sourceUrl: "https://www.warframe.com/en/news/hallowed-flame-tactical-alert",
                    field: "Historical limited-time alert with caches", confidence: "verified" as const }] };
        }
        return route;
    });
    if (reviewed.length !== 20 || new Set(reviewed).size !== 20 || unresolved.length !== 7) throw new Error("Nitain mission coverage changed.");
    return { routes: result, reviewed: reviewed.sort(), unresolved: unresolved.sort() };
}
