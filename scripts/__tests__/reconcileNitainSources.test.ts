import { describe, expect, it } from "vitest";
import { reconcileNitainSources } from "../lib/reconcileNitainSources";
import { NITAIN_ID } from "../lib/nitainCredOffering";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";

const beacon = "items:/Lotus/Types/Restoratives/Consumable/AssassinBaitD";
function fixture() {
    const base = { rewardItemId: NITAIN_ID, sourceKind: "enemy", context: {}, quantityMin: null, quantityMax: null,
        costs: [], inputs: [], prerequisites: [], evidence: [] };
    const routes = ["zealoid-prelate", "wolf-of-saturn-six"].flatMap(slug => [
        { ...base, id: "current/" + slug, sourceId: "data:resourcebyavatar/" + slug,
            chance: { kind: "conditional", value: 0.0258, semantics: "table-slot", condition: "Source drop roll",
                trigger: { kind: "known", value: 0.05, semantics: "independent-roll" } } },
        { ...base, id: "legacy/" + slug, sourceId: "data:enemydrop/" + slug, chance: { kind: "unknown", reason: "legacy" } },
    ]);
    routes.push({ ...base, id: "beacon", rewardItemId: beacon, sourceKind: "nightwave",
        sourceId: "data:nightwave/cred-offerings", chance: { kind: "unknown", reason: "legacy" } });
    const official = ["zealoid-prelate", "wolf-of-saturn-six"].map(slug => ({
        section: "Resource Drops by Source", sourceId: "data:resourcebyavatar/" + slug,
        label: "Nitain Extract", chance: 0.0258, trigger: 0.05,
    }));
    return { routes: routes as unknown as AcquisitionRoute[], official: official as OfficialRow[] };
}
describe("Nitain source reconciliation", () => {
    it("merges duplicate enemy views and records the consumed Wolf Beacon", () => {
        const { routes, official } = fixture();
        const result = reconcileNitainSources(routes, official, "snapshot", { [beacon]: {} });
        expect(result.report.crosswalk).toHaveLength(2);
        expect(result.routes).toHaveLength(3);
        expect(result.routes.find(r => r.id === "current/wolf-of-saturn-six")?.inputs).toEqual([{ itemId: beacon, count: 1 }]);
        expect(result.routes.find(r => r.id === "beacon")?.costs).toEqual([{ currencyId: "currency:nightwave-cred", amount: 50 }]);
    });
    it("rejects changed official rates", () => {
        const { routes, official } = fixture();
        official[0]!.chance = 0.1;
        expect(() => reconcileNitainSources(routes, official, "snapshot", { [beacon]: {} })).toThrow();
    });
});
