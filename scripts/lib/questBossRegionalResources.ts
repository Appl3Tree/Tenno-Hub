import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import pools from "../data/region-resource-pools.v1.json";
import type { OfficialRow } from "./officialDropTables";

const regions: Record<string, { pool: "planet:earth" | "planet:eris"; page: string }> = {
    "data:resourcebyavatar/councilor-vay-hek": { pool: "planet:earth", page: "Councilor_Vay_Hek" },
    "data:resourcebyavatar/jordas-golem": { pool: "planet:eris", page: "Jordas_Golem" },
    "data:resourcebyavatar/mutalist-alad-v": { pool: "planet:eris", page: "Mutalist_Alad_V" },
};
const names: Record<string, string> = { Detonite: "Detonite Ampule", Nano: "Nano Spores", Mutagen: "Mutagen Sample" };

/** Reuse the verified encounter gates of the direct Cell route for the same
 * boss. The regional pool is a separate slot of its published resource roll. */
export function buildQuestBossRegionalResources(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[],
    catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    return Object.entries(regions).flatMap(([sourceId, region]) => {
        const published = rows.filter(r => r.sourceId === sourceId && r.section === "Resource Drops by Source");
        if (!published.some(r => r.label === "Region Resource") || !published.some(r => r.label === "Orokin Cell")
            || published.some(r => r.trigger !== 1 || (r.label === "Region Resource" ? Math.abs(r.chance - .9742) > 1e-10
                : r.label === "Orokin Cell" ? Math.abs(r.chance - .0258) > 1e-10 : true)))
            throw new Error("Review quest boss resource table: " + sourceId);
        const cells = routes.filter(r => r.sourceId === sourceId && r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/OrokinCell");
        const cell = cells[0];
        if (cells.length !== 1 || !cell || cell.availability !== "available" || !cell.prerequisites.length
            || !cell.evidence.some(e => e.sourceUrl === "https://wiki.warframe.com/w/" + region.page))
            throw new Error("Missing verified quest boss access: " + sourceId);
        const pool = pools.pools[region.pool];
        const official = { source: "official" as const, dataset: "Digital Extremes published drop tables", sourceUrl: "https://www.warframe.com/droptables",
            field: "Quest boss regional resource slot and outer roll", confidence: "verified" as const };
        const regional = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Region Resource", sourceUrl: pools.sourceUrl,
            field: "Regional selection and pickup quantities", confidence: "inferred" as const };
        return pool.slice(1).map(entry => {
            if (!Array.isArray(entry)) throw new Error("Invalid quest boss regional pool.");
            const [key, min, max, percent] = entry as [string, number, number, number];
            const path = (pools.ids as Record<string, string>)[key];
            const rewardItemId = "items:/Lotus/Types/" + path;
            if (!path || !catalog[rewardItemId]) throw new Error("Missing quest boss regional resource: " + key);
            const hash = createHash("sha256").update(sourceId + "|" + rewardItemId).digest("hex").slice(0, 24);
            return AcquisitionRouteSchema.parse({ id: "route:quest-boss-regional-resource/" + hash, rewardItemId, sourceId, sourceKind: "enemy",
                rewardAlias: { value: names[key] ?? key, scope: "exact-source", sourceDataset: regional.dataset,
                    rationale: "The quest boss rolls the regional resource pool at its documented encounter.", evidence: regional },
                context: { ...cell.context, tableId: undefined }, quantityMin: min, quantityMax: max,
                chance: { kind: "conditional", value: .9742 * percent / 100, semantics: "table-slot",
                    condition: "Regional selection after the boss resource roll", trigger: { kind: "known", value: 1, semantics: "independent-roll" } },
                inputDisposition: "none", inputs: [], costsDisposition: sourceId.endsWith("mutalist-alad-v") ? "unknown" : "none", costs: [],
                prerequisitesDisposition: "partially-known", prerequisites: cell.prerequisites, availability: "available",
                evidence: [official, regional, ...cell.evidence.filter(e => e.sourceUrl === "https://wiki.warframe.com/w/" + region.page)] });
        });
    });
}
export function auditQuestBossRegionalResources(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], catalog: Readonly<Record<string, unknown>>) {
    const expected = buildQuestBossRegionalResources(routes, rows, catalog);
    const actual = new Map(routes.filter(r => r.id.startsWith("route:quest-boss-regional-resource/")).map(r => [r.id, r]));
    if (actual.size !== expected.length || expected.some(r => JSON.stringify(actual.get(r.id)) !== JSON.stringify(r)))
        throw new Error("Quest boss regional resource routes changed.");
}
