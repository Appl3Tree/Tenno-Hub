import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CLAN_RESTORE_BLUEPRINTS } from "../../src/domain/items/clanRestoreBlueprints";
import { buildClanRestoreResearchRoutes } from "../lib/clanRestoreResearch";

const bytes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");
const catalog = Object.fromEntries(CLAN_RESTORE_BLUEPRINTS.map(b => [b.id, { displayName: b.displayName }]));

describe("Clan restore research", () => {
    it("keeps all twelve variants separate from Syndicate and Market offers", () => {
        const routes = buildClanRestoreResearchRoutes(bytes, catalog);
        expect(new Set(routes.map(r => r.rewardItemId)).size).toBe(12);
        expect(routes.filter(r => r.sourceId === "data:dojo/energy-lab")).toHaveLength(6);
        expect(routes.filter(r => r.costs[0]?.amount === 5000)).toHaveLength(4);
        expect(routes.filter(r => r.costs[0]?.amount === 250000)).toHaveLength(8);
        expect(routes.every(r => r.sourceKind === "clan" && r.quantityMin === 1
            && r.prerequisitesDisposition === "partially-known")).toBe(true);
    });
    it("rejects missing catalog identities and altered recipe outputs", () => {
        const data = JSON.parse(bytes.toString("utf8"));
        data[CLAN_RESTORE_BLUEPRINTS[0]!.path].num = 100;
        expect(() => buildClanRestoreResearchRoutes(Buffer.from(JSON.stringify(data)), catalog)).toThrow();
        expect(() => buildClanRestoreResearchRoutes(bytes, {})).toThrow();
    });
});
