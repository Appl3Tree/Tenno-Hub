import { describe, expect, it } from "vitest";
import { buildCatalogSharedRequirementPlan, createCatalogSourceAccessEvaluator } from "../sharedRequirementCatalog";
import { isActionableAcquisitionSource } from "../sharedRequirementEngine";

const item = "items:/Lotus/Types/Items/MiscItems/WeaponAmpArcaneUnlocker";
const canonicalForma = "items:/Lotus/Types/Items/MiscItems/Forma";
const storeForma = "items:/Lotus/StoreItems/Types/Items/MiscItems/Forma";

describe("catalog source access summaries", () => {
    it("matches the planner's actionable source decisions for tracked progression", () => {
        for (const rank of [false, true]) {
            const completedPrereqs = { hub_zariman: true, syndicate_holdfasts_rank5: rank };
            const evaluate = createCatalogSourceAccessEvaluator({ completedPrereqs, counts: {} });
            const plan = buildCatalogSharedRequirementPlan({
                goals: [{ id: "test", type: "item", catalogId: item, qty: 1, isActive: true }],
                inventory: { counts: {}, credits: 0 }, completedPrereqs, spoilerProtection: false,
            });
            const sources = plan.goals[0]!.root.sources;
            const accessible = sources.filter(s => isActionableAcquisitionSource(s)).length;
            const state = evaluate(item).state;
            expect(state === "available" || state === "partial").toBe(accessible > 0);
        }
    });

    it("shares cached access between catalog aliases and reports missing records as unverified", () => {
        const evaluate = createCatalogSourceAccessEvaluator({ completedPrereqs: {} });
        expect(evaluate(canonicalForma)).toBe(evaluate(storeForma));
        expect(evaluate("items:/missing")).toEqual({ state: "unknown", missing: [] });
    });
});
