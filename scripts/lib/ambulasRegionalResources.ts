import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import pools from "../data/region-resource-pools.v1.json";
import type { OfficialRow } from "./officialDropTables";
import { regionalResourceMissionGates } from "./starChartRegionGates";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";

const sourceId = "data:resourcebyavatar/ambulas";
const names: Record<string, string> = { Alloy: "Alloy Plate", Fieldron: "Fieldron Sample" };
const officialUrl = "https://www.warframe.com/droptables";
const locationUrl = "https://www.warframe.com/en/news/como-obtener-a-trinity-en-warframe";

/** The deployed Ambulas spawn in Pluto's Corpus Outpost tileset. The Hades
 * assassination does not award these drops. Keep the location conditional. */
export function buildAmbulasRegionalResources(rows: readonly OfficialRow[], catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const resource = rows.filter(r => r.sourceId === sourceId && r.section === "Resource Drops by Source");
    if (resource.length !== 2 || !resource.some(r => r.label === "Region Resource" && r.trigger === .5 && Math.abs(r.chance - .9742) < 1e-10)
        || !resource.some(r => r.label === "Orokin Cell" && r.trigger === .5 && Math.abs(r.chance - .0258) < 1e-10))
        throw new Error("Review the Ambulas resource table.");
    const gates = regionalResourceMissionGates("data:node/pluto/minthe");
    if (!gates) throw new Error("Missing Pluto access.");
    const official = { source: "official" as const, dataset: "Digital Extremes published drop tables", sourceUrl: officialUrl,
        field: "Ambulas resource table and outer roll", confidence: "verified" as const };
    const location = { source: "official" as const, dataset: "Digital Extremes: How to Earn Trinity", sourceUrl: locationUrl,
        field: "Deployed Ambulas spawn in Pluto Corpus Outpost missions", confidence: "verified" as const };
    const selection = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Region Resource", sourceUrl: pools.sourceUrl,
        field: "Pluto regional selection and pickup quantities", confidence: "inferred" as const };
    return pools.pools["planet:pluto"].slice(1).map(entry => {
        if (!Array.isArray(entry)) throw new Error("Invalid Pluto resource pool.");
        const [key, min, max, percent] = entry as [string, number, number, number];
        const path = (pools.ids as Record<string, string>)[key];
        const rewardItemId = "items:/Lotus/Types/" + path;
        if (!path || !catalog[rewardItemId]) throw new Error("Missing Pluto resource: " + key);
        const id = createHash("sha256").update(sourceId + "|" + rewardItemId).digest("hex").slice(0, 24);
        return AcquisitionRouteSchema.parse({ id: "route:ambulas-regional-resource/" + id, rewardItemId, sourceId, sourceKind: "enemy",
            rewardAlias: { value: names[key] ?? key, scope: "exact-source", sourceDataset: selection.dataset,
                rationale: "The deployed Ambulas rolls the Pluto regional resource table.", evidence: selection },
            context: { enemyId: sourceId, locationLabel: "Pluto", stageLabel: "Defeat a Condor Dropship deployment in a Corpus Outpost mission. Hades does not drop these resources." },
            quantityMin: min, quantityMax: max,
            chance: { kind: "conditional", value: .9742 * percent / 100, semantics: "table-slot",
                condition: "Pluto regional selection after the Ambulas resource roll", trigger: { kind: "known", value: .5, semantics: "independent-roll" } },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [], prerequisitesDisposition: "partially-known",
            prerequisites: gates.map(sourcePrerequisiteGate), availability: "available", evidence: [official, location, selection] });
    });
}

export function auditAmbulasRegionalResources(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], catalog: Readonly<Record<string, unknown>>) {
    const expected = buildAmbulasRegionalResources(rows, catalog);
    const actual = routes.filter(r => r.id.startsWith("route:ambulas-regional-resource/"));
    const byId = new Map(actual.map(r => [r.id, r]));
    if (actual.length !== expected.length || expected.some(r => JSON.stringify(byId.get(r.id)) !== JSON.stringify(r)))
        throw new Error("Ambulas regional resource routes changed.");
}
