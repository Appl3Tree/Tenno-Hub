import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";
import { auditQuestBossRegionalResources, buildQuestBossRegionalResources } from "../lib/questBossRegionalResources";
import pools from "../data/region-resource-pools.v1.json";

const sources = [
    ["councilor-vay-hek", "Councilor_Vay_Hek"], ["jordas-golem", "Jordas_Golem"], ["mutalist-alad-v", "Mutalist_Alad_V"],
];
const rows: OfficialRow[] = sources.flatMap(([name]) => ["Region Resource", "Orokin Cell"].map(label => ({
    section: "Resource Drops by Source", sourceId: "data:resourcebyavatar/" + name, label,
    trigger: 1, chance: label === "Region Resource" ? .9742 : .0258,
})));
const cells = sources.map(([name, page]) => ({ id: "cell:" + name, sourceId: "data:resourcebyavatar/" + name,
    rewardItemId: "items:/Lotus/Types/Items/MiscItems/OrokinCell", sourceKind: "enemy", availability: "available",
    context: { enemyId: "data:resourcebyavatar/" + name, locationLabel: name === "councilor-vay-hek" ? "Earth" : "Eris", stageLabel: "Boss encounter" },
    prerequisites: [{ kind: "quest", id: "quest_" + name }], evidence: [{ source: "warframe-wiki", dataset: "Warframe Wiki: " + page, confidence: "verified", sourceUrl: "https://wiki.warframe.com/w/" + page }],
}) as unknown as AcquisitionRoute);
const MUTALIST_KEY_ID = "items:/Lotus/Types/Keys/InfestedAladVQuest/AssassinateInfestedAladVKey";
const catalog = {
    ...Object.fromEntries(Object.values(pools.ids).map(path => ["items:/Lotus/Types/" + path, {}])),
    [MUTALIST_KEY_ID]: {},
};

describe("quest boss regional resources", () => {
    it("preserves distinct boss gates and the published regional roll", () => {
        const routes = buildQuestBossRegionalResources(cells, rows, catalog);
        expect(routes).toHaveLength(12);
        const oro = routes.filter(r => r.sourceId.endsWith("councilor-vay-hek"));
        expect(oro).toHaveLength(4);
        expect(oro.every(r => r.context.stageLabel === "Defeat Councilor Vay Hek on Oro"
            && r.prerequisites.length === 1 && r.prerequisites[0]?.id === "mastery_rank_5")).toBe(true);
        const mutalist = routes.filter(r => r.sourceId.endsWith("mutalist-alad-v"));
        expect(mutalist).toHaveLength(4);
        expect(mutalist.every(r => r.costsDisposition === "none" && r.inputDisposition === "known"
            && r.inputs.length === 1 && r.inputs[0]?.itemId === MUTALIST_KEY_ID && r.inputs[0]?.count === 1
            && r.context.availabilityWindow === "Host supplies and consumes one Mutalist Alad V Assassinate Key")).toBe(true);
        expect(routes.every(r => r.chance.kind === "conditional" && r.chance.trigger.kind === "known" && r.chance.trigger.value === 1)).toBe(true);
        expect(() => auditQuestBossRegionalResources([...cells, ...routes], rows, catalog)).not.toThrow();
    });
    it("fails closed on changed tables or missing encounter evidence", () => {
        expect(() => buildQuestBossRegionalResources(cells, rows.slice(1), catalog)).toThrow("Review");
        expect(() => buildQuestBossRegionalResources(cells.slice(1), rows, catalog)).toThrow("Missing verified");
    });
});
