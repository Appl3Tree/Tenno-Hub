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
const catalog = Object.fromEntries(Object.values(pools.ids).map(path => ["items:/Lotus/Types/" + path, {}]));

describe("quest boss regional resources", () => {
    it("preserves distinct boss gates and the published regional roll", () => {
        const routes = buildQuestBossRegionalResources(cells, rows, catalog);
        expect(routes).toHaveLength(12);
        expect(routes.filter(r => r.sourceId.endsWith("councilor-vay-hek"))).toHaveLength(4);
        expect(routes.filter(r => r.sourceId.endsWith("mutalist-alad-v")).every(r => r.costsDisposition === "unknown")).toBe(true);
        expect(routes.every(r => r.chance.kind === "conditional" && r.chance.trigger.kind === "known" && r.chance.trigger.value === 1)).toBe(true);
        expect(() => auditQuestBossRegionalResources([...cells, ...routes], rows, catalog)).not.toThrow();
    });
    it("fails closed on changed tables or missing encounter evidence", () => {
        expect(() => buildQuestBossRegionalResources(cells, rows.slice(1), catalog)).toThrow("Review");
        expect(() => buildQuestBossRegionalResources(cells.slice(1), rows, catalog)).toThrow("Missing verified");
    });
});
