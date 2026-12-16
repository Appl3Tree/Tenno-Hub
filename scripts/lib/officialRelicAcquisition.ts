import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { relicKeyFromRewardName } from "./relicData";

/** Join official mission rewards to the exact intact identities used by relic opening routes. */
export function buildOfficialRelicAcquisitionRoutes(rows: OfficialRow[], openingRoutes: AcquisitionRoute[],
    sources: Readonly<Record<string, unknown>>, vaulted: ReadonlySet<string>, baro: ReadonlySet<string>): AcquisitionRoute[] {
    const idsByKey = new Map<string, Set<string>>();
    for (const route of openingRoutes) {
        if (route.sourceKind !== "relic" || route.context.refinement !== "intact" || !route.context.baseRelicId) continue;
        const match = route.context.variant?.match(/^((?:Lith|Meso|Neo|Axi)\s+[a-z0-9]+)\s+Intact$/i);
        if (!match) continue;
        const key = match[1]!.toLowerCase();
        const ids = idsByKey.get(key) ?? new Set<string>(); ids.add(route.context.baseRelicId); idsByKey.set(key, ids);
    }
    const result: AcquisitionRoute[] = [];
    const seen = new Map<string, number>();
    const conflicting = new Set<string>();
    for (const row of rows) {
        const key = relicKeyFromRewardName(row.label);
        const ids = key ? idsByKey.get(key) : undefined;
        if (row.section !== "Missions" || !ids || ids.size !== 1 || !Number.isFinite(row.chance)) continue;
        const identity = JSON.stringify([ids.values().next().value, row.sourceId, row.rotation, row.gameMode, row.isEvent ?? false]);
        if (seen.has(identity) && seen.get(identity) !== row.chance) conflicting.add(identity);
        seen.set(identity, row.chance);
    }
    const emitted = new Set<string>();
    for (const row of rows) {
        const key = relicKeyFromRewardName(row.label);
        const ids = key ? idsByKey.get(key) : undefined;
        if (row.section !== "Missions" || !row.sourceId.startsWith("data:node/") || !sources[row.sourceId]
            || !row.gameMode || !key || vaulted.has(key) || baro.has(key) || ids?.size !== 1
            || !Number.isFinite(row.chance) || row.chance <= 0 || row.chance > 1) continue;
        const id = ids.values().next().value!;
        const identity = JSON.stringify([id, row.sourceId, row.rotation, row.gameMode, row.isEvent ?? false]);
        if (emitted.has(identity) || conflicting.has(identity)) continue;
        emitted.add(identity);
        const evidence = { source: "official" as const, dataset: "Digital Extremes published drop tables", recordKey: "Missions",
            field: "relic reward and chance", sourceUrl: "https://www.warframe.com/droptables", confidence: "verified" as const };
        result.push(AcquisitionRouteSchema.parse({
            id: `route:official-relic/${createHash("sha256").update(identity).digest("hex").slice(0, 24)}`,
            rewardItemId: id, rewardAlias: { value: row.label, scope: "exact-source", sourceDataset: evidence.dataset,
                rationale: "Official relic label matches one exact intact identity in the reconciled opening tables.", evidence },
            sourceId: row.sourceId, sourceKind: "mission", context: { nodeId: row.sourceId, gameMode: row.gameMode,
                isEvent: row.isEvent ?? false, ...(row.rotation ? { rotation: row.rotation } : {}) },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: row.chance, semantics: "table-slot" },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "unknown", prerequisites: [], availability: "available", evidence: [evidence],
        }));
    }
    return result.sort((a, b) => a.id.localeCompare(b.id));
}
