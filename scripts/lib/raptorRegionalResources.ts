import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import pools from "../data/region-resource-pools.v1.json";
import type { OfficialRow } from "./officialDropTables";
import { regionalResourceMissionGates } from "./starChartRegionGates";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";

const variants = ["raptor-ns", "raptor-mt", "raptor-rv"] as const;
const node = "data:node/europa/naamah";
const sensor = "items:/Lotus/Types/Items/MiscItems/NeuralSensor";
const names: Record<string, string> = { Fieldron: "Fieldron Sample", Control: "Control Module" };
const official = { source: "official" as const, dataset: "Digital Extremes published drop tables",
    sourceUrl: "https://www.warframe.com/droptables", field: "Raptor variant resource table and outer roll", confidence: "verified" as const };
const location = { source: "official" as const, dataset: "Digital Extremes: How to Earn Nova",
    sourceUrl: "https://www.warframe.com/en/news/nova-warframe", field: "Raptors at Naamah on Europa and access", confidence: "verified" as const };
const variantsEvidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Raptors",
    sourceUrl: "https://wiki.warframe.com/w/Raptors", field: "Named Raptor variants and encounter sequence", confidence: "verified" as const };
const regional = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Region Resource",
    sourceUrl: pools.sourceUrl, field: "Europa regional selection and pickup quantities", confidence: "inferred" as const };

function checkTable(rows: readonly OfficialRow[], sourceId: string) {
    const table = rows.filter(r => r.sourceId === sourceId && r.section === "Resource Drops by Source");
    if (table.length !== 2 || table.some(r => r.trigger !== .1 || r.chance !== .5)
        || !table.some(r => r.label === "Region Resource") || !table.some(r => r.label === "Neural Sensors"))
        throw new Error("Review Raptor variant table: " + sourceId);
}

/** The three named Raptors are separate encounters. The generic Raptor table
 * has a different trigger and no verified separate spawn. */
export function buildRaptorRegionalResources(rows: readonly OfficialRow[], catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const gates = regionalResourceMissionGates(node);
    if (!gates) throw new Error("Missing Europa access");
    return variants.flatMap(name => {
        const sourceId = "data:resourcebyavatar/" + name;
        checkTable(rows, sourceId);
        return pools.pools["planet:europa"].slice(1).map(entry => {
            if (!Array.isArray(entry)) throw new Error("Invalid Europa resource pool");
            const [key, min, max, percent] = entry as [string, number, number, number];
            const path = (pools.ids as Record<string, string>)[key];
            const rewardItemId = "items:/Lotus/Types/" + path;
            if (!path || !catalog[rewardItemId]) throw new Error("Missing Europa resource: " + key);
            const hash = createHash("sha256").update(sourceId + "|" + rewardItemId).digest("hex").slice(0, 24);
            return AcquisitionRouteSchema.parse({
                id: "route:raptor-regional-resource/" + hash, rewardItemId, sourceId, sourceKind: "enemy",
                rewardAlias: { value: names[key] ?? key, scope: "exact-source", sourceDataset: regional.dataset,
                    rationale: "This named Raptor rolls the Europa regional resource pool at Naamah.", evidence: regional },
                context: { enemyId: sourceId, nodeId: node, locationLabel: "Europa", stageLabel: "Defeat this Raptor during the Naamah assassination" },
                quantityMin: min, quantityMax: max,
                chance: { kind: "conditional", value: .5 * percent / 100, semantics: "table-slot",
                    condition: "Regional selection after the Raptor resource roll", trigger: { kind: "known", value: .1, semantics: "independent-roll" } },
                inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "partially-known", prerequisites: gates.map(sourcePrerequisiteGate),
                availability: "available", evidence: [official, location, variantsEvidence, regional],
            });
        });
    });
}

export function reconcileRaptorSensorSources(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const seen = new Set<string>();
    const result = routes.map(route => {
        const name = variants.find(v => route.sourceId === "data:resourcebyavatar/" + v);
        if (!name || route.rewardItemId !== sensor) return route;
        checkTable(rows, route.sourceId);
        const gates = regionalResourceMissionGates(node);
        if (!gates || seen.has(name) || route.chance.kind !== "conditional" || route.chance.value !== .5
            || route.chance.trigger.kind !== "known" || route.chance.trigger.value !== .1)
            throw new Error("Review Raptor sensor source: " + route.id);
        seen.add(name);
        return { ...route, quantityMin: 1, quantityMax: 1,
            context: { ...route.context, nodeId: node, locationLabel: "Europa", stageLabel: "Defeat this Raptor during the Naamah assassination" },
            prerequisitesDisposition: "partially-known" as const, prerequisites: gates.map(sourcePrerequisiteGate), availability: "available" as const,
            evidence: [...route.evidence, official, location, variantsEvidence, { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Neural Sensors",
                sourceUrl: "https://wiki.warframe.com/w/Neural_Sensors", field: "Pickup quantity", confidence: "verified" as const }] };
    });
    if (seen.size !== variants.length) throw new Error("Missing Raptor sensor variants");
    return result;
}

export function auditRaptorRegionalResources(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], catalog: Readonly<Record<string, unknown>>) {
    const expected = buildRaptorRegionalResources(rows, catalog);
    const actual = routes.filter(r => r.id.startsWith("route:raptor-regional-resource/"));
    const byId = new Map(actual.map(r => [r.id, r]));
    if (actual.length !== expected.length || expected.some(r => JSON.stringify(byId.get(r.id)) !== JSON.stringify(r)))
        throw new Error("Raptor regional resource routes changed");
    for (const name of variants) {
        const matches = routes.filter(r => r.sourceId === "data:resourcebyavatar/" + name && r.rewardItemId === sensor);
        const r = matches[0];
        if (matches.length !== 1 || !r || r.context.nodeId !== node || r.quantityMin !== 1 || r.quantityMax !== 1
            || r.availability !== "available" || !r.prerequisites.length || r.chance.kind !== "conditional" || r.chance.value !== .5
            || r.chance.trigger.kind !== "known" || r.chance.trigger.value !== .1
            || !r.evidence.some(e => e.sourceUrl === location.sourceUrl)) throw new Error("Invalid Raptor sensor source: " + name);
    }
}
