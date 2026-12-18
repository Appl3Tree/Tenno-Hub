import { PR } from "../../src/domain/ids/prereqIds";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { RAILJACK_CACHE_MODS } from "./railjackPointOfInterestCaches";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { researchFingerprint } from "./researchFingerprint";

type WikiTable = { revision: number; url: string; rows: Array<{ enemy: string; trigger: number; chance: number; quantity: number }> };
export type RailjackBattleWiki = { schemaVersion: number; tables: Record<string, WikiTable> };
const modIds = new Map(RAILJACK_CACHE_MODS.map(m => ["mods:/Lotus/Upgrades/Mods/Railjack/Abilities/" + m.path, m.label]));
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const close = (a: number, b: number) => Math.abs(a-b) < 1e-9;

export function reconcileRailjackBattleEnemyDrops(routes: readonly AcquisitionRoute[], official: readonly OfficialRow[],
    wiki: RailjackBattleWiki, sha256: string) {
    if (wiki.schemaVersion !== 1 || RAILJACK_CACHE_MODS.some(m => !wiki.tables[m.label]))
        throw new Error("Review Railjack Battle mod Wiki tables.");
    const previous: AcquisitionRoute[] = [];
    let supported = 0;
    const result = routes.map(route => {
        const label = modIds.get(route.rewardItemId);
        if (!label || route.sourceKind !== "enemy") return route;
        const table = wiki.tables[label]!;
        const published = official.filter(r => r.section === "Mod Drops by Source" && r.sourceId === route.sourceId && r.label === label);
        const chance = route.chance;
        if (!published.length || chance.kind !== "conditional" || chance.trigger.kind !== "known"
            || !published.some(r => close(r.chance, chance.value) && close(r.trigger ?? -1, chance.trigger.kind === "known" ? chance.trigger.value : -1))
            || route.costs.length || route.inputs.length || ![null, 1].includes(route.quantityMin) || ![null, 1].includes(route.quantityMax))
            throw new Error("Review Railjack enemy drop: " + route.id);
        const trigger = chance.trigger.value;
        const matches = table.rows.filter(r => "data:enemymod/" + slug(r.enemy) === route.sourceId
            && close(r.chance, chance.value) && close(r.trigger, trigger) && r.quantity === 1);
        const uniqueChances = new Set(published.map(r => Math.round(r.chance * 1e8)));
        const uniqueRoutes = routes.filter(r => r.rewardItemId === route.rewardItemId && r.sourceId === route.sourceId).length;
        const corroborated = matches.length === 1 && uniqueChances.size === 1 && uniqueRoutes === 1;
        if (corroborated) supported++;
        previous.push(route);
        return { ...route, quantityMin: 1, quantityMax: 1,
            ...(corroborated ? { availability: "available" as const, prerequisitesDisposition: "partially-known" as const,
                prerequisites: [sourcePrerequisiteGate(PR.SYSTEM_PROXIMA_ACCESS)] } : { availability: "unknown" as const }),
            inputDisposition: "none" as const, inputs: [], costsDisposition: "none" as const, costs: [],
            evidence: [...route.evidence,
                { source: "official" as const, dataset: "Digital Extremes published drop tables", sourceUrl: "https://www.warframe.com/droptables",
                    recordKey: sha256, field: "Railjack Battle mod enemy table and independent mod-drop trigger", confidence: "verified" as const },
                { source: "warframe-wiki" as const, dataset: "Warframe Wiki: " + label, sourceUrl: table.url,
                    field: corroborated ? "Railjack Battle mod enemy source corroboration" : "Enemy variant or source access remains unconfirmed",
                    confidence: corroborated ? "verified" as const : "unknown" as const }] };
    });
    if (previous.length !== 113 || supported !== 42) throw new Error("Railjack enemy coverage changed.");
    return { routes: result, previous, supported };
}

export function buildRailjackBattleEnemyReviews(routes: readonly AcquisitionRoute[]) {
    const groups = new Map<string, AcquisitionRoute[]>();
    for (const r of routes.filter(r => modIds.has(r.rewardItemId) && r.sourceKind === "enemy"
        && r.evidence.some(e => e.field === "Railjack Battle mod enemy table and independent mod-drop trigger"))) {
        const key = r.rewardItemId + "|" + r.sourceId;
        const group = groups.get(key) ?? []; group.push(r); groups.set(key, group);
    }
    return [...groups].sort(([a],[b]) => a.localeCompare(b)).map(([key, group]) => {
        group.sort((a,b) => a.id.localeCompare(b.id));
        const blocked = group.some(r => r.availability !== "available");
        return { key, itemId: group[0]!.rewardItemId, sourceId: group[0]!.sourceId, routeIds: group.map(r => r.id),
            fingerprint: researchFingerprint(group), scope: "railjack-battle-enemy-drop",
            status: blocked ? "blocked" : "in progress",
            nextAction: blocked ? "Resolve the exact enemy variant or current source access."
                : "Verify enemy spawn locations and remaining acquisition methods." };
    });
}
