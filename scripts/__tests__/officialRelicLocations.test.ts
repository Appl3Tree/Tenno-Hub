import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { buildOfficialRelicAcquisitionRoutes, reconcileOfficialRelicLocations, officialRelicRouteKey, officialRelicRowKey, removeCircularRelicMissionInputs } from "../lib/officialRelicAcquisition";

const official = { id: "official", rewardItemId: "items:relic", sourceId: "data:node/test", sourceKind: "mission",
    context: { nodeId: "data:node/test", rotation: "A", gameMode: "Defense", isEvent: false },
    rewardAlias: { value: "Lith A1 Relic" }, chance: { kind: "known", value: 0.2, semantics: "table-slot" },
    evidence: [{ source: "official", dataset: "test", confidence: "verified" }] } as unknown as AcquisitionRoute;
const existing = { ...official, id: "existing", context: { ...official.context, tableId: "relic-location/example",
    baseRelicId: "items:relic", refinement: "intact" }, chance: { kind: "unknown", reason: "test" } } as AcquisitionRoute;

describe("official relic location reconciliation", () => {
    it("updates one exact location instead of adding a second opportunity", () => {
        const result = reconcileOfficialRelicLocations([existing], [official]);
        expect(result.additions).toHaveLength(0);
        expect(result.routes[0]).toMatchObject({ id: "existing", chance: official.chance, quantityMin: 1 });
        expect(result.accepted).toEqual([official]);
        expect(officialRelicRouteKey(official)).toBe(officialRelicRowKey({ sourceId: official.sourceId,
            label: "Lith A1 Relic", rotation: "A", gameMode: "Defense", isEvent: false, chance: 0.2 }));
    });
    it("merges an official relic into the existing mission reward table", () => {
        const mission = { ...existing, context: { ...existing.context, tableId: "missionRewards/Eris Mortem/Akkad/C" } };
        const result = reconcileOfficialRelicLocations([mission], [official]);
        expect(result.additions).toEqual([]);
        expect(result.routes[0]).toMatchObject({ id: "existing", chance: official.chance });
        expect(result.routes[0]!.evidence).toEqual(official.evidence);
    });
    it("keeps distinct rotations and withholds ambiguous matches", () => {
        const other = { ...existing, id: "other", context: { ...existing.context, rotation: "B" } };
        expect(reconcileOfficialRelicLocations([other], [official]).additions).toEqual([official]);
        const ambiguous = reconcileOfficialRelicLocations([existing, { ...existing, id: "duplicate" }], [official]);
        expect(ambiguous.ambiguous).toEqual(["official"]);
        expect(ambiguous.accepted).toEqual([]);
        expect(ambiguous.additions).toEqual([]);
    });
});


it("removes self-inputs from mission relic rewards without removing other costs", () => {
    const circular = { ...existing, inputs: [{ itemId: "items:relic", count: 1 }], inputDisposition: "known" } as AcquisitionRoute;
    const result = removeCircularRelicMissionInputs([circular])[0]!;
    expect(result.inputs).toEqual([]);
    expect(result.inputDisposition).toBe("unknown");
    const verified = { ...circular, evidence: [{ source: "official", dataset: "test", recordKey: "Missions", confidence: "verified" }] } as AcquisitionRoute;
    expect(removeCircularRelicMissionInputs([verified])[0]!.inputDisposition).toBe("none");
    const other = { ...circular, inputs: [...circular.inputs, { itemId: "items:other", count: 2 }] } as AcquisitionRoute;
    expect(removeCircularRelicMissionInputs([other])[0]).toMatchObject({
        inputs: [{ itemId: "items:other", count: 2 }], inputDisposition: "partially-known",
    });
    const opening = { ...circular, sourceKind: "relic" } as AcquisitionRoute;
    expect(removeCircularRelicMissionInputs([opening])[0]).toBe(opening);
});


it("preserves the published quality and removes circular mission inputs", () => {
    const opening = { sourceKind: "relic", context: { refinement: "radiant", variant: "Lith A1 Radiant",
        baseRelicId: "items:/Lotus/intact", tableId: "relic-opening//Lotus/radiant" },
        inputs: [{ itemId: "items:/Lotus/radiant", count: 1 }] } as unknown as AcquisitionRoute;
    const row = { section: "Missions", sourceId: "data:node/test", label: "Lith A1 Relic (Radiant)",
        chance: 0.2, gameMode: "Defense", rotation: "A", isEvent: false };
    const result = buildOfficialRelicAcquisitionRoutes([row], [opening], { "data:node/test": {} }, new Set(), new Set());
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ rewardItemId: "items:/Lotus/radiant", inputDisposition: "none", inputs: [],
        context: { baseRelicId: "items:/Lotus/intact", refinement: "radiant" } });
    const legacy = { ...result[0]!, id: "legacy", availability: "unknown", inputDisposition: "known",
        inputs: [{ itemId: "items:/Lotus/intact", count: 1 }],
        context: { ...result[0]!.context, tableId: "missionRewards/test/A" } } as AcquisitionRoute;
    const merged = reconcileOfficialRelicLocations([legacy], result);
    expect(merged.additions).toEqual([]);
    expect(merged.routes[0]).toMatchObject({ id: "legacy", availability: "available", inputs: [], quantityMin: 1 });
    expect(buildOfficialRelicAcquisitionRoutes([{ ...row, label: "Lith A1 Relic" }], [opening],
        { "data:node/test": {} }, new Set(), new Set())).toEqual([]);
});


it("publishes the exact Radiant identity for every Elite Sanctuary Onslaught slot", () => {
    const read = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
    const rows = read("scripts/data/official-drop-rows.v1.json.gz").rows as Array<{ sourceId: string; label: string; chance: number }>;
    const routes = read("public/data/acquisition-routes.v2.auto.json.gz").acquisitionRoutes as AcquisitionRoute[];
    const source = "data:node/sanctuary/elite-sanctuary-onslaught";
    const radiant = rows.filter(r => r.sourceId === source && /Relic \(Radiant\)$/.test(r.label));
    expect(radiant).toHaveLength(29);
    for (const row of radiant) {
        const matches = routes.filter(r => r.sourceId === source && r.rewardAlias.value === row.label);
        expect(matches).toHaveLength(1);
        const route = matches[0]!;
        expect(route.context.refinement).toBe("radiant");
        expect(route.rewardItemId).not.toBe(route.context.baseRelicId);
        expect(route.inputs).toEqual([]);
        expect(route.quantityMin).toBe(1);
        expect(route.chance).toMatchObject({ kind: "known", value: row.chance });
        expect(route.availability).toBe("available");
        expect(route.evidence.some(e => e.source === "official")).toBe(true);
    }
});
