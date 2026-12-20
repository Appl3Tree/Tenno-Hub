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

    it("evaluates crafted Warframes, Mods, Arcanes, Vaulted Primes, Baro items, and Retired Founders accurately on an empty profile", () => {
        const evaluate = createCatalogSourceAccessEvaluator({ completedPrereqs: {}, counts: {} });
        expect(evaluate("items:/Lotus/Powersuits/Alchemist/Alchemist").state).toBe("available"); // Lavos
        expect(evaluate("items:/Lotus/Powersuits/Alchemist/LavosPrime").state).toBe("vaulted"); // Lavos Prime (vaulted in snapshot)
        expect(evaluate("items:/Lotus/Powersuits/AntiMatter/Anti").state).toBe("available"); // Nova
        expect(evaluate("items:/Lotus/Powersuits/AntiMatter/NovaPrime").state).not.toBe("unknown"); // Nova Prime
        expect(evaluate("items:/Lotus/Weapons/Tenno/Rifle/BratonPrime").state).toBe("available"); // Braton Prime
        expect(evaluate("items:/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod").state).toBe("available"); // Serration
        expect(evaluate("items:/Lotus/Upgrades/CosmeticEnhancers/Utility/GolemArcaneRadialEnergyOnEnergyPickup").state).toBe("available"); // Arcane Energize
        expect(evaluate("mods:/Lotus/Upgrades/CosmeticEnhancers/Utility/GolemArcaneRadialEnergyOnEnergyPickup").state).toBe("available"); // Arcane Energize (mods: prefix)
        expect(evaluate("items:/Lotus/Weapons/Grineer/LongGuns/GrnOrokinRifle/GrnOrokinRifleWeapon").state).toBe("limited"); // Gotva Prime (Baro)
        expect(evaluate("items:/Lotus/Powersuits/Excalibur/ExcaliburPrime").state).toBe("retired"); // Excalibur Prime (Founders)
    });

    it("surfaces blocked prerequisites when progression flags are explicitly false", () => {
        const evaluate = createCatalogSourceAccessEvaluator({
            completedPrereqs: { hub_necralisk: false },
            counts: {},
        });
        const lavos = evaluate("items:/Lotus/Powersuits/Alchemist/Alchemist");
        expect(lavos.state).toBe("blocked");
        expect(lavos.missing).toContain("hub_necralisk");
    });
});
