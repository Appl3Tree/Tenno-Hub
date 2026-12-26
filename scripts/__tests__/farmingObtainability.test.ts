import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { RequirementRecipe } from "../../src/domain/logic/sharedRequirementEngine";
import { auditFarmingObtainability, VERIFIED_HISTORICAL_CRAFTING } from "../lib/farmingObtainability";

const route = (id: string, inputs: string[] = []): AcquisitionRoute => ({
    id: `route:${id}`, rewardItemId: id, sourceId: "data:node/test", sourceKind: "mission", context: { nodeId: "data:node/test", isEvent: false },
    quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
    inputDisposition: inputs.length ? "known" : "none", inputs: inputs.map((itemId) => ({ itemId, count: 1 })),
    costsDisposition: "none", costs: [], prerequisitesDisposition: "known", prerequisites: [], availability: "available",
    evidence: [{ source: "official", dataset: "test", recordKey: "Missions", confidence: "verified" }],
    rewardAlias: { value: id, scope: "exact-source", sourceDataset: "test", rationale: "test", evidence: { source: "official", dataset: "test", confidence: "verified" } },
});
const recipe = (id: string, ingredients: string[], blueprints: string[] = ["reusable-bp"]): RequirementRecipe => ({
    id: `recipe:${id}`, outputItemId: id, outputQuantity: 1, buildCredits: null, buildTimeSeconds: null,
    ingredients: ingredients.map((itemId) => ({ itemId, count: 1 })),
    blueprints: blueprints.map((itemId) => ({ itemId, count: 1, consumption: "reusable" })),
});
const audit = (ids: string[], routes: AcquisitionRoute[], recipes: RequirementRecipe[],
    overrides: Partial<Pick<Parameters<typeof auditFarmingObtainability>[0], "historicalCrafting" | "unavailable">> = {}) => {
    const recipesByOutput: Record<string, RequirementRecipe[]> = {};
    for (const row of recipes) (recipesByOutput[row.outputItemId] ??= []).push(row);
    return auditFarmingObtainability({
        ids, items: {}, routes: [...routes, route("reusable-bp")], recipes: recipesByOutput,
        internal: new Set(), inherent: new Set(), unavailable: new Set(), ...overrides,
    });
};

describe("recursive farming obtainability", () => {
    it("requires every blueprint and ingredient and follows route inputs", () => {
        const report = audit(["frame", "part", "bp", "ore", "locator"], [route("bp", ["locator"]), route("ore")],
            [recipe("frame", ["part"]), recipe("part", ["ore"], ["bp"])]);
        expect(report.rows.find((r) => r.id === "frame")?.status).toBe("missing-blueprint");
        expect(report.blockersByImpact.find((r) => r.id === "locator")?.affected).toBeGreaterThanOrEqual(3);
        const complete = audit(["frame", "part", "bp", "ore", "locator"], [route("bp", ["locator"]), route("ore"), route("locator")],
            [recipe("frame", ["part"]), recipe("part", ["ore"], ["bp"])]);
        expect(complete.rows.find((r) => r.id === "frame")?.status).toBe("craftable");
    });
    it("does not prove cycles and accepts a direct alternative to a blocked recipe", () => {
        const result = audit(["a", "b", "c", "missing"], [route("c")], [recipe("a", ["b"]), recipe("b", ["a"]), recipe("c", [], ["missing"])]);
        expect(result.rows.find((r) => r.id === "a")?.proof).toBeNull();
        expect(result.rows.find((r) => r.id === "c")?.status).toBe("direct");
    });
    it("reports both blockers when a recipe is missing a blueprint and an ingredient", () => {
        const result = audit(["part", "bp", "ore"], [], [recipe("part", ["ore"], ["bp"])]);
        expect(result.rows.find((r) => r.id === "part")).toMatchObject({ status: "missing-blueprint", blockers: ["bp", "ore"] });
    });
});

const RELAY = "items:/Lotus/Types/Items/RelayRebuild/PhaseOneClanItem";
const RELAY_BP = "items:/Lotus/Types/Recipes/Components/RelayThermicStrutBlueprint";
const TREMBERA = "items:/Lotus/Types/Items/RelayRebuild/PhaseThreeEarthEssence";
const STALKER = "items:/Lotus/Types/Restoratives/Consumable/StalkerBall";
const STALKER_BP = "items:/Lotus/Types/Recipes/Components/StalkerBallBlueprint";
const PIX_CHIP = "items:/Lotus/Types/Items/MiscItems/1999ConquestBucks";
const DISPLAY = "items:/Lotus/Types/Items/ShipDecos/StickerPictureFrame";
const historicalCrafting = VERIFIED_HISTORICAL_CRAFTING;
const retiredRoute = (id: string): AcquisitionRoute => ({ ...route(id), availability: "retired", sourceKind: "event" });
const stalker = recipe(STALKER, ["ferrite"], [STALKER_BP]);
const relay = { ...recipe(RELAY, [], [RELAY_BP]), ingredients: [{ itemId: TREMBERA, count: 15 }, { itemId: "salvage", count: 5000 }] };

describe("historical Foundry access", () => {
    it("distinguishes retired-event materials, a reusable owned blueprint, and an active offer with no currency payout", () => {
        const display = { ...route(DISPLAY), sourceKind: "vendor", sourceId: "data:vendor/hollvania/peely-pak",
            costsDisposition: "known", costs: [{ currencyId: PIX_CHIP, amount: 10 }] } satisfies AcquisitionRoute;
        const inputRoutes = [retiredRoute(RELAY_BP), retiredRoute(TREMBERA), route("salvage"), route("ferrite"), display];
        const results = audit([RELAY, STALKER, DISPLAY], inputRoutes, [relay, stalker],
            { historicalCrafting, unavailable: new Set([RELAY_BP, TREMBERA]) });
        expect(results.rows.find((r) => r.id === RELAY)).toMatchObject({ status: "retired-event-required", proof: null,
            blockers: [], historicalCrafts: [{ recipeId: relay.id, blueprint: { itemId: RELAY_BP, count: 1 },
                ingredients: [{ itemId: TREMBERA, count: 15 }] }] });
        expect(results.rows.find((r) => r.id === STALKER)).toMatchObject({ status: "owned-blueprint-required", proof: null, blockers: [],
            historicalCrafts: [{ recipeId: stalker.id, blueprint: { itemId: STALKER_BP, count: 1, sources: [
                { method: expect.stringContaining("Rank 6"), acquisition: { locator: "Nightwave/Nora's Mix Volume 7#Ranking_Rewards" } },
                { method: expect.stringContaining("40 Volatile Motes"), acquisition: { locator: "Operation: Belly of the Beast#Commit_Volatile_Motes" } },
            ] }, ingredients: [] }] });
        expect(results.rows.find((r) => r.id === DISPLAY)).toMatchObject({ status: "missing-ingredient", blockers: [PIX_CHIP] });
        expect(results.supported).toBe(0);

        const withPayout = audit([DISPLAY], [...inputRoutes, route(PIX_CHIP)], [relay, stalker], { historicalCrafting });
        expect(withPayout.rows[0]?.proof).toMatchObject({ kind: "direct", id: display.id });
    });

    it("still requires the retired material even if the blueprint has a live route", () => {
        const report = audit([RELAY], [route(RELAY_BP), retiredRoute(TREMBERA), route("salvage")], [relay], { historicalCrafting });
        expect(report.rows[0]).toMatchObject({ status: "retired-event-required", proof: null,
            historicalCrafts: [{ recipeId: relay.id, ingredients: [{ itemId: TREMBERA, count: 15 }] }] });
        expect(report.rows[0]?.historicalCrafts?.[0]?.blueprint).toBeUndefined();
    });
    it("does not excuse unproven materials on the exact recipe or on an active sibling path", () => {
        for (const routes of [[], [{ ...route("ferrite"), availability: "unknown", context: {} }] satisfies AcquisitionRoute[]]) {
            const unprovenMaterial = audit([STALKER], routes, [stalker], { historicalCrafting });
            expect(unprovenMaterial.rows[0]).toMatchObject({ status: "missing-ingredient", blockers: ["ferrite"] });
            expect(unprovenMaterial.rows[0]?.historicalCrafts).toBeUndefined();
        }

        const activeSibling = { ...recipe(STALKER, ["active-part"]), id: "recipe:active-sibling" };
        const siblingBlocked = audit([STALKER], [route("ferrite")], [stalker, activeSibling], { historicalCrafting });
        expect(siblingBlocked.rows[0]).toMatchObject({ status: "missing-ingredient", blockers: ["active-part"],
            historicalCrafts: [{ recipeId: stalker.id }] });
        const siblingReachable = audit([STALKER], [route("ferrite"), route("active-part")], [stalker, activeSibling], { historicalCrafting });
        expect(siblingReachable.rows[0]).toMatchObject({ status: "craftable", proof: { id: activeSibling.id },
            historicalCrafts: [{ status: "owned-blueprint-required", recipeId: stalker.id }] });
    });

    it("requires a separate complete rerun proof rather than relying on an archived payout", () => {
        const rerun: AcquisitionRoute = { ...route(STALKER_BP, ["rerun-currency"]), id: "route:rerun", sourceKind: "event", context: { isEvent: true } };
        const inputRoutes = [retiredRoute(STALKER_BP), rerun, route("ferrite")];
        const blocked = audit([STALKER], inputRoutes, [stalker], { historicalCrafting });
        expect(blocked.rows[0]).toMatchObject({ status: "missing-blueprint", blockers: ["rerun-currency"] });

        const results = audit([STALKER, STALKER_BP], [...inputRoutes, route("rerun-currency")], [stalker], { historicalCrafting });
        expect(results.rows.find((r) => r.id === STALKER_BP)?.proof).toMatchObject({ id: rerun.id, access: 2 });
        expect(results.rows.find((r) => r.id === STALKER)).toMatchObject({ status: "event-or-rotation", proof: { kind: "craft", id: stalker.id } });
        expect(results.rows.find((r) => r.id === STALKER)?.historicalCrafts).toBeUndefined();
    });

    it("never uses historical crafting as an acquisition proof for another output", () => {
        const unrelated = recipe("unrelated", [], [RELAY_BP]);
        const relayUser = recipe("relay-user", [RELAY]);
        const routes = [retiredRoute(RELAY_BP), retiredRoute(TREMBERA), route("salvage"), route("trade", [TREMBERA])];
        const results = audit(["unrelated", "relay-user", "trade"], routes, [relay, unrelated, relayUser], { historicalCrafting });
        expect(results.rows.find((r) => r.id === "unrelated")).toMatchObject({ status: "missing-blueprint", blockers: [RELAY_BP] });
        expect(results.rows.find((r) => r.id === "relay-user")).toMatchObject({ status: "missing-ingredient", blockers: [RELAY] });
        expect(results.rows.find((r) => r.id === "trade")).toMatchObject({ status: "missing-ingredient", blockers: [TREMBERA] });
    });

    it("does not count retired routes by themselves or forgive a mismatched recipe", () => {
        const routes = [retiredRoute(RELAY_BP), retiredRoute(TREMBERA), route("salvage")];
        const changed = { ...relay, ingredients: [{ itemId: TREMBERA, count: 1 }] };
        const noProof = audit([RELAY], routes, [relay]);
        const differentRecipe = audit([RELAY], routes, [changed], { historicalCrafting });
        for (const result of [noProof, differentRecipe]) {
            expect(result.rows[0]).toMatchObject({ status: "missing-blueprint", blockers: [TREMBERA, RELAY_BP] });
        }
    });
});
