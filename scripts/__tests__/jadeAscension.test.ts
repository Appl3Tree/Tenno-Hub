import { isClaimedOneTimeQuestReward } from "../../src/domain/logic/sourcePrerequisiteAccess";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { auditJadeAscension, auditJadeQuest, auditJadeWeapons, reconcileJadeAscension, reconcileJadeWeapons, type JadeProjection } from "../lib/jadeAscension";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

const gzip = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
const routes: AcquisitionRoute[] = gzip("public/data/acquisition-routes.v2.auto.json.gz").acquisitionRoutes;
const official = gzip("scripts/data/official-drop-rows.v1.json.gz");
const crosswalk: { entries: JadeProjection[]; officialSha256: string } =
    JSON.parse(readFileSync("scripts/data/acquisition-overhaul/jade-projection-crosswalk.v1.auto.json", "utf8"));

describe("Jade Ascension and Ordis exchanges", () => {
    it("preserves the three mission slots and adds four exact-price exchanges", () => {
        expect(crosswalk.officialSha256).toBe(official.sha256);
        expect(() => auditJadeAscension(crosswalk.entries, routes, official.rows)).not.toThrow();
        const exchanges = routes.filter(
            r => r.sourceId === "data:vendor/earth/ordis/vestigial-motes"
                && r.rewardItemId.startsWith("items:/Lotus/Types/Recipes/WarframeRecipes/"),
        );
        expect(exchanges.map(r => r.costs[0]?.amount).sort((a, b) => Number(a) - Number(b))).toEqual([150, 150, 150, 450]);
        expect(exchanges.every(r => r.availability === "available" && r.prerequisites.some(p => p.id === "quest_jade_shadows"))).toBe(true);
        const result = reconcileJadeAscension([...routes, ...crosswalk.entries.map(e => e.original)], official.rows);
        expect(result.removed).toEqual(crosswalk.entries);
    });
    it("rejects changed official evidence", () => {
        const first = crosswalk.entries[0]!;
        const altered = official.rows.map((r: { sourceId: string; label: string; chance: number }) =>
            r.sourceId === first.original.sourceId && r.label === first.original.rewardAlias.value ? { ...r, chance: 0.5 } : r);
        expect(() => auditJadeAscension(crosswalk.entries, routes, altered)).toThrow();
    });
});

describe("Jade weapon blueprints", () => {
    it("preserves published mission rewards and adds three priced exchanges", () => {
        expect(() => auditJadeWeapons(routes, official.rows)).not.toThrow();
        const exchanges = routes.filter(
            r => r.sourceId === "data:vendor/earth/ordis/vestigial-motes"
                && r.rewardItemId.startsWith("items:/Lotus/Types/Recipes/Weapons/")
                && r.costs[0]?.amount === 300,
        );
        expect(exchanges.map(r => r.rewardAlias.value).sort()).toEqual(["Cantare Blueprint", "Evensong Blueprint", "Harmony Blueprint"]);
        for (const exchange of exchanges) {
            expect(exchange.disagreements).toContainEqual(expect.objectContaining({
                field: "costs", acceptedValue: "300 Vestigial Motes", competingValue: "150 Vestigial Motes",
            }));
        }
    });
    it("rejects changed published weapon slots", () => {
        const altered = official.rows.map((r: { sourceId: string; label: string; chance: number }) =>
            r.sourceId === "data:node/uranus/brutus" && r.label === "Harmony Blueprint" ? { ...r, chance: .5 } : r);
        expect(() => auditJadeWeapons(routes, altered)).toThrow();
        const raw = routes.filter(r => r.context.tableId === "json/Components.json" && r.sourceId === "data:node/uranus/brutus")
            .map(r => ({ ...r, prerequisites: [] }));
        expect(() => reconcileJadeWeapons(raw, altered)).toThrow();
    });
});

describe("Jade blueprint availability", () => {
    it("recognizes both permanent methods for the six component and weapon blueprints", () => {
        const suffixes = ["TnChoirScytheBlueprint", "TnChoirKunaiBlueprint", "TnChoirBowBlueprint", "ChoirChassisBlueprint", "ChoirHelmetBlueprint", "ChoirSystemsBlueprint"];
        for (const suffix of suffixes) {
            const methods = routes.filter(r => r.rewardItemId.endsWith("/" + suffix));
            expect(methods).toHaveLength(2);
            expect(methods.map(classifyRouteAvailability)).toEqual(["permanent", "permanent"]);
        }
    });
});

describe("Jade first-completion reward", () => {
    it("keeps the quest reward separate from the repeatable exchange", () => {
        expect(() => auditJadeQuest(routes)).not.toThrow();
        const quest = routes.find(r => r.sourceId === "data:quest/jade-shadows")!;
        expect(classifyRouteAvailability(quest)).toBe("permanent");
        expect(isClaimedOneTimeQuestReward(quest.sourceId, {})).toBe(false);
        expect(isClaimedOneTimeQuestReward(quest.sourceId, { quest_jade_shadows: true })).toBe(true);
        expect(isClaimedOneTimeQuestReward("data:vendor/earth/ordis/vestigial-motes", { quest_jade_shadows: true })).toBe(false);
    });
});
