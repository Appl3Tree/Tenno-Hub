import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { SY } from "../../src/domain/ids/syndicateIds";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditKoumeiBlueprints, FATE_PEARL } from "../lib/koumeiBlueprints";
import { auditSiriusOrionBlueprints, CRIMSON_TALENT, EMERALD_TALENT } from "../lib/siriusOrionBlueprints";
import { auditTempleBlueprints, BEATING_HEARTSTRINGS } from "../lib/templeBlueprints";
import { auditUrielBlueprints, MAPHICA } from "../lib/urielBlueprints";
import type { OfficialRow } from "../lib/officialDropTables";

const parsedRoutes: { acquisitionRoutes: AcquisitionRoute[] } = JSON.parse(
    gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8"),
);
const routes = parsedRoutes.acquisitionRoutes;
const official: { rows: OfficialRow[]; sha256: string } = JSON.parse(
    gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8"),
);
const recipes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");

describe("Final 4 Warframe blueprint certifications (Milestone 1: 66/66)", () => {
    it("certifies Koumei Shrine Defense drops and Fate Pearl shrine exchanges", () => {
        auditKoumeiBlueprints(routes, recipes, official.rows, official.sha256);
        const exchanges = routes.filter((r) => r.id.startsWith("route:koumei-shrine-exchange/"));
        expect(exchanges.map((r) => r.inputs[0]?.count).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([55, 55, 55, 165]);
        expect(exchanges.every((r) => r.inputs[0]?.itemId === FATE_PEARL && classifyRouteAvailability(r) === "permanent")).toBe(true);
        const missions = routes.filter((r) => r.rewardItemId.startsWith("items:/Lotus/Types/Recipes/WarframeRecipes/Koumei") && r.sourceKind === "mission");
        expect(missions).toHaveLength(4);
        expect(missions.every((r) => r.chance.kind === "known" && Math.abs(r.chance.value - 0.0409) < 1e-9 && classifyRouteAvailability(r) === "permanent")).toBe(true);
        const altered = official.rows.map((r) => (r.label === "Koumei Blueprint" ? { ...r, chance: 0.1 } : r));
        expect(() => auditKoumeiBlueprints(routes, recipes, altered, official.sha256)).toThrow("mission drop");
        const withoutShrineOffer = routes.filter(r => r.id !== exchanges[0]!.id);
        expect(() => auditKoumeiBlueprints(withoutShrineOffer, recipes, official.rows, official.sha256))
            .toThrow(/Koumei acquisition changed: .*missing route/);
    });

    it("certifies Sirius & Orion quest, Uranus Proxima drops, and Hunhow Talent exchanges", () => {
        auditSiriusOrionBlueprints(routes, recipes, official.rows, official.sha256);
        const all = routes.filter((r) => r.rewardItemId.startsWith("items:/Lotus/Types/Recipes/WarframeRecipes/SiriusOrion"));
        expect(all).toHaveLength(17);
        expect(all.every((r) => r.prerequisitesDisposition === "known" && classifyRouteAvailability(r) === "permanent")).toBe(true);
        const vendor = all.filter((r) => r.sourceId === "data:vendor/uranus-proxima/hunhow");
        expect(vendor).toHaveLength(8);
        expect(vendor.every((r) => [EMERALD_TALENT, CRIMSON_TALENT].includes(r.costs[0]?.currencyId ?? ""))).toBe(true);
        expect(vendor.map((r) => r.costs[0]?.amount).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([90, 90, 90, 90, 90, 90, 275, 275]);
        const emerald = vendor.find(r => r.costs[0]?.currencyId === EMERALD_TALENT)!;
        const duplicateCurrency = routes.map(r => r.id === emerald.id
            ? { ...r, costs: [{ currencyId: CRIMSON_TALENT, amount: r.costs[0]!.amount }] } : r);
        expect(() => auditSiriusOrionBlueprints(duplicateCurrency, recipes, official.rows, official.sha256)).toThrow("Review Sirius & Orion Hunhow cost");
    });

    it("certifies Temple Solstice Square rotations and Flare Varleon Beating Heartstrings exchanges", () => {
        auditTempleBlueprints(routes, recipes, official.rows, official.sha256);
        const exchanges = routes.filter((r) => r.id.startsWith("route:flare-temple-exchange/"));
        expect(exchanges.map((r) => r.inputs[0]?.count).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([65, 65, 65, 195]);
        expect(exchanges.every((r) => r.inputs[0]?.itemId === BEATING_HEARTSTRINGS && classifyRouteAvailability(r) === "permanent")).toBe(true);
        for (const offer of exchanges) expect(offer.prerequisites).toContainEqual({ kind: "syndicate-rank", id: SY.THE_HEX, minimum: 5 });
        const missions = routes.filter((r) => r.rewardItemId.startsWith("items:/Lotus/Types/Recipes/WarframeRecipes/Temple") && r.sourceKind === "mission");
        expect(missions).toHaveLength(12);
        expect(missions.every((r) => classifyRouteAvailability(r) === "permanent")).toBe(true);
        const altered = official.rows.map((r) => (r.label === "Temple Blueprint" && r.rotation === "C" ? { ...r, chance: 0.2 } : r));
        expect(() => auditTempleBlueprints(routes, recipes, altered, official.sha256)).toThrow("Stage Defense");
        const badRotation = routes.map(r => r.id === missions[0]!.id ? { ...r, context: { ...r.context, rotation: "D" } } : r);
        expect(() => auditTempleBlueprints(badRotation, recipes, official.rows, official.sha256)).toThrow("Stage Defense");
    });

    it("certifies Uriel Old Peace quest, Descendia Roathe boss drops, and Roathe Maphica exchanges", () => {
        auditUrielBlueprints(routes, recipes, official.rows, official.sha256);
        const exchanges = routes.filter((r) => r.id.startsWith("route:roathe-uriel-exchange/"));
        expect(exchanges.map((r) => r.inputs[0]?.count).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([25, 25, 25, 75]);
        expect(exchanges.every((r) => r.inputs[0]?.itemId === MAPHICA && classifyRouteAvailability(r) === "permanent")).toBe(true);
        const quest = routes.filter((r) => r.id.startsWith("route:uriel-old-peace-quest/"));
        expect(quest).toHaveLength(1);
        expect(quest[0]).toMatchObject({ repeatability: "one-time", context: { stageLabel: "Quest completion inbox", availabilityWindow: "First quest completion" } });
        expect(classifyRouteAvailability(quest[0]!)).toBe("permanent");
        const boss = routes.filter((r) => r.sourceId === "data:transient/the-descendia-roathe" && r.rewardItemId.startsWith("items:/Lotus/Types/Recipes/WarframeRecipes/Uriel"));
        expect(boss).toHaveLength(3);
        expect(boss.every((r) => r.chance.kind === "known" && Math.abs(r.chance.value - 0.125) < 1e-9 && classifyRouteAvailability(r) === "permanent")).toBe(true);
        const altered = official.rows.map((r) => (r.label === "Uriel Chassis Blueprint" ? { ...r, chance: 0.5 } : r));
        expect(() => auditUrielBlueprints(routes, recipes, altered, official.sha256)).toThrow("Descendia");
    });
});
