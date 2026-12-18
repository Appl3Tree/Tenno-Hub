import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { railjackCacheSource, railjackCacheStage } from "./railjackCacheSources";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { researchFingerprint } from "./researchFingerprint";

export const RAILJACK_CACHE_MODS = [
    { path: "CrewShipFlaresAbilityCard", label: "Countermeasures", slots: 17 },
    { path: "CrewShipAttractorAbilityCard", label: "Munitions Vortex", slots: 17 },
    { path: "CrewShipEMPAbilityCard", label: "Blackout Pulse", slots: 17 },
    { path: "CrewShipTetherAbilityCard", label: "Tether", slots: 11 },
    { path: "CrewShipRamAbilityCard", label: "Particle Ram", slots: 11 },
    { path: "CrewShipThumperAbilityCard", label: "Shatter Burst", slots: 11 },
] as const;
const modId = (path: string) => "mods:/Lotus/Upgrades/Mods/Railjack/Abilities/" + path;
const byId = new Map(RAILJACK_CACHE_MODS.map(mod => [modId(mod.path), mod]));
const wiki = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Empyrean",
    sourceUrl: "https://wiki.warframe.com/w/Empyrean?oldid=2801308",
    field: "Abandoned Derelict cache access for Railjack Battle mods", confidence: "verified" as const };

export function reconcileRailjackDerelictCaches(routes: readonly AcquisitionRoute[], official: readonly OfficialRow[], sha256: string) {
    const previous: AcquisitionRoute[] = [];
    const seen = new Set<string>();
    const evidence = { source: "official" as const, dataset: "Digital Extremes published drop tables",
        sourceUrl: "https://www.warframe.com/droptables", recordKey: sha256,
        field: "Railjack Abandoned Derelict cache reward", confidence: "verified" as const };
    const result = routes.map(route => {
        const mod = byId.get(route.rewardItemId);
        if (!mod || route.context.gameMode !== "Caches") return route;
        const source = railjackCacheSource(route.sourceId);
        const matching = official.filter(row => row.section === "Missions" && row.gameMode === "Caches"
            && row.sourceId === route.sourceId && row.label === mod.label && row.rotation === route.context.rotation);
        const key = route.rewardItemId + "|" + route.sourceId;
        if ((!source && route.sourceId !== "data:node/neptune/nugua-mines-caches") || seen.has(key) || matching.length !== 1 || matching[0]!.isEvent
            || route.chance.kind !== "known" || Math.abs(route.chance.value - matching[0]!.chance) > 1e-9
            || ![null, 1].includes(route.quantityMin) || ![null, 1].includes(route.quantityMax) || route.costs.length || route.inputs.length)
            throw new Error("Review Railjack derelict cache: " + key);
        seen.add(key); previous.push(route);
        const { nodeId: _oldNodeId, ...context } = route.context;
        void _oldNodeId;
        const unconfirmed = !source || source.grineer;
        return { ...route, quantityMin: 1, quantityMax: 1, context: { ...context,
                ...(source ? { nodeId: source.nodeId } : {}),
                stageLabel: source ? railjackCacheStage(route.sourceId)! : "Published Abandoned Derelict cache; current node unconfirmed",
                ...(unconfirmed ? {} : { variant: "Abandoned Derelict reward after the mission" }) },
            inputDisposition: "none" as const, inputs: [], costsDisposition: "none" as const, costs: [],
            prerequisitesDisposition: unconfirmed ? "unknown" as const : "partially-known" as const,
            prerequisites: unconfirmed ? [] : [sourcePrerequisiteGate(source!.gate)],
            availability: unconfirmed ? "unknown" as const : "available" as const,
            evidence: [...route.evidence, evidence, wiki] };
    });
    for (const mod of RAILJACK_CACHE_MODS) {
        if (previous.filter(r => r.rewardItemId === modId(mod.path)).length !== mod.slots)
            throw new Error("Railjack cache coverage changed: " + mod.label);
    }
    return { routes: result, previous };
}
export function buildRailjackDerelictReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => byId.has(r.rewardItemId) && r.context.gameMode === "Caches")
        .sort((a,b) => a.id.localeCompare(b.id)).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId, itemId: r.rewardItemId, sourceId: r.sourceId, routeIds: [r.id],
            fingerprint: researchFingerprint([r]), scope: "railjack-derelict-cache",
            status: r.availability === "unknown" ? "blocked" : "in progress",
            nextAction: r.availability === "unknown" ? "Resolve the derelict spawn or current node conflict for this source."
                : "Verify remaining enemy drops and other acquisition methods.",
        }));
}
