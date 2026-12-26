import { describe, expect, it } from "vitest";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { reconcileSteelEssence } from "../lib/steelEssenceAcquisition";

const id = "items:/Lotus/Types/Items/MiscItems/SteelEssence";
const evidence = { source: "official" as const, dataset: "Digital Extremes published drop tables",
    sourceUrl: "https://www.warframe.com/droptables", confidence: "verified" as const };
function route(sourceId: string, rewardItemId = id): AcquisitionRoute {
    return AcquisitionRouteSchema.parse({ id: "test:" + sourceId, rewardItemId, sourceId, sourceKind: "enemy",
        rewardAlias: { value: "Steel Essence", scope: "exact-source", sourceDataset: evidence.dataset, rationale: "Test", evidence },
        context: {}, quantityMin: null, quantityMax: null, chance: { kind: "known", value: 1, semantics: "table-slot" },
        inputDisposition: "unknown", inputs: [], costsDisposition: "unknown", costs: [],
        prerequisitesDisposition: "unknown", prerequisites: [], availability: "unknown", evidence: [evidence] });
}
describe("Steel Essence acquisition", () => {
    it("enriches exact published sources and the Ascension-specific Sister quantity", () => {
        const input = ["data:resourcebyavatar/angst", "data:resourcebyavatar/hokrasten",
            "data:resourcebyavatar/sister-of-parvos-ascension-mode-steel-path", "data:node/duviri/endless-tier-9"].map(id => route(id));
        const result = reconcileSteelEssence(input, { [id]: {} });
        expect(result.slice(0, 4).map(r => r.quantityMin)).toEqual([2, 2, 2, 25]);
        expect(result[1]?.prerequisites).toContainEqual({ kind: "quest", id: "quest_tau" });
        expect(result[3]?.context).toMatchObject({ gameMode: "The Circuit", difficulty: "Steel Path", stageLabel: "Tier 9" });
        expect(result[0]?.prerequisites).toContainEqual({ kind: "steel-path", id: "activity_steel_path" });
        expect(reconcileSteelEssence([route("data:enemydrop/h09-apex")], { [id]: {} })[0]?.quantityMin).toBe(1);
    });
    it("adds separate documented completion methods without touching other items", () => {
        const other = route("data:unrelated", "items:/Lotus/Types/Items/MiscItems/Other");
        const result = reconcileSteelEssence([other], { [id]: {} });
        expect(result[0]).toEqual(other);
        expect(result).toHaveLength(13);
        expect(new Set(result.map(r => r.sourceId)).size).toBe(13);
        expect(result.find(r => r.sourceId.endsWith("/railjack"))).toMatchObject({ quantityMin: 2, availability: "available" });
        expect(result.find(r => r.sourceId.endsWith("/perita-completion"))).toMatchObject({ quantityMin: 3, prerequisites: [
            { kind: "steel-path", id: "activity_steel_path" }, { kind: "quest", id: "quest_the_old_peace" },
        ] });
        expect(result.find(r => r.sourceId.endsWith("/perita-commandeered"))?.prerequisites).toContainEqual({ kind: "quest", id: "quest_the_old_peace" });
        expect(result.find(r => r.sourceId.endsWith("/fornax-bounties"))?.prerequisites).toContainEqual({ kind: "quest", id: "quest_tau" });
        expect(result.find(r => r.sourceId.endsWith("/void-fissures"))?.inputDisposition).toBe("partially-known");
        expect(reconcileSteelEssence([other], {})).toEqual([other]);
    });
});
