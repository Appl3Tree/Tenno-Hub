import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { PR } from "../../src/domain/ids/prereqIds";
import { auditLaboratoryResources, reconcileLaboratoryResources } from "../lib/laboratoryResourceRoutes";
import pools from "../data/region-resource-pools.v1.json";

const catalog = Object.fromEntries(["Nano", "Cell", "Neurodes", "Mutagen"].map(k =>
    ["items:/Lotus/Types/" + (pools.ids as Record<string, string>)[k], {}]));
const sources = Object.fromEntries(["armatus", "cambire", "effervo", "persto", "nex", "munio"].map(s => ["data:node/deimos/" + s, {}]));
const prior = { id: "route:old", sourceId: "data:node/deimos/armatus", rewardItemId: "items:/Lotus/Types/Items/MiscItems/Nanospores",
    context: { stageLabel: "Regional enemy and container pickups" }, evidence: [{ dataset: "Warframe Wiki: Region Resource" }] } as unknown as AcquisitionRoute;

describe("laboratory regional-resource exceptions", () => {
    it("replaces generic pickups with gated Eximus opportunities and preserves route identity", () => {
        const routes = reconcileLaboratoryResources([prior], catalog, sources);
        expect(routes).toHaveLength(24);
        expect(routes.find(r => r.id === prior.id)).toMatchObject({ quantityMin: null, quantityMax: null, chance: { kind: "unknown" } });
        expect(routes.find(r => r.id === prior.id)?.prerequisites.map(g => g.id)).toEqual([PR.DEADLOCK_PROTOCOL, PR.WHISPERS_WALL]);
        expect(() => auditLaboratoryResources(routes)).not.toThrow();
        expect(() => auditLaboratoryResources(routes.slice(1))).toThrow();
    });
    it("rejects missing identities and duplicate opportunities", () => {
        expect(() => reconcileLaboratoryResources([], {}, sources)).toThrow("Missing Deimos resource");
        expect(() => reconcileLaboratoryResources([prior, { ...prior, id: "duplicate" }], catalog, sources)).toThrow("Duplicate");
        expect(() => reconcileLaboratoryResources([], catalog, {})).toThrow("Missing laboratory mission");
    });
});
