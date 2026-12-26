import { describe, expect, it } from "vitest";
import { buildPriorityResourceRoutes } from "../lib/priorityResourceRoutes";
import { buildFishProcessingRoutes } from "../lib/fishProcessingRoutes";

const deimos = "items:/Lotus/Types/Items/Fish/Deimos/";
const fortuna = "items:/Lotus/Types/Items/Fish/Solaris/";
const ids = [
    ...["OrokinUncommonAFishItem", "HybridUncommonBFishItem"].flatMap((fish) =>
        ["", "Medium", "Large"].map((size) => deimos + fish + size)),
    ...["Item", "MediumItem", "LargeItem"].map((size) => fortuna + "CorpusWarmCommonFishB" + size),
    ...["Item", "MediumItem", "LargeItem"].map((size) => fortuna + "SolarisCoolCommonFishA" + size),
    deimos + "FishParts/DeimosOrokinFishBPartItem", fortuna + "FishParts/CorpusFishMuonBatteryItem",
    fortuna + "FishParts/SolarisFishDissipatorCoilItem", deimos + "FishParts/DeimosInfestedFishBPartItem",
    deimos + "FishParts/DeimosGenericOrokinFishPartItem", deimos + "FishParts/DeimosGenericInfestedFishPartItem",
    "items:/Lotus/Types/Items/MiscItems/ShrineFragment",
    "items:/Lotus/Types/Game/FishBait/Infested/InfestedFishBaitA",
];

describe("priority resource routes", () => {
    it("preserves species, processing quantities and warm weather", () => {
        const catalog = Object.fromEntries(ids.map((id) => [id, true]));
        const routes = buildPriorityResourceRoutes(catalog);
        const processing = buildFishProcessingRoutes(catalog);
        const spinal = processing.filter(route => route.rewardItemId.endsWith("DeimosOrokinFishBPartItem"));
        for (const [fish, quantity] of [["OrokinUncommonAFishItem", 2], ["HybridUncommonBFishItem", 1]] as const) {
            for (const [suffix, variant] of [["", "Basic"], ["Medium", "Adorned"], ["Large", "Magnificent"]] as const) {
                expect(spinal).toContainEqual(expect.objectContaining({ context: expect.objectContaining({ variant }),
                    quantityMin: quantity, inputs: [{ itemId: deimos + fish + suffix, count: 1 }] }));
            }
        }
        const brickie = routes.filter((route) => route.rewardItemId.endsWith("CorpusWarmCommonFishBItem"));
        expect(brickie[0]?.context.availabilityWindow).toBe("Warm weather");
        const tink = routes.find((route) => route.rewardItemId.endsWith("SolarisCoolCommonFishAItem"));
        expect(tink?.context.availabilityWindow).toBe("Cold weather");
        expect(processing.filter((route) => route.rewardItemId.endsWith("DeimosInfestedFishBPartItem"))).toHaveLength(3);
        expect(routes.find((route) => route.rewardItemId.endsWith("ShrineFragment"))?.quantityMin).toBe(14);
        const residue = routes.find((route) => route.rewardItemId.endsWith("InfestedFishBaitA"));
        expect(residue?.context.availabilityWindow).toBe("Vome cycle");
        expect(residue?.evidence[0]?.source).toBe("warframe-wiki");
    });
    it("does not create routes for missing identities", () => {
        expect(buildPriorityResourceRoutes({})).toEqual([]);
    });
});

describe("priority resource evidence", () => {
    it("keeps processing inputs, size yields, vendor rank and summon cost distinct", () => {
        const deimos = "items:/Lotus/Types/Items/Fish/Deimos/";
        const fish = ["HybridRareAFishItem", "HybridRareAFishItemMedium", "HybridRareAFishItemLarge"].map((id) => deimos + id);
        const nodule = deimos + "FishParts/DeimosInfestedFishAPartItem";
        const blueprint = "items:/Lotus/Types/Recipes/EidolonRecipes/Prospecting/RareGemACutABlueprint";
        const toroid = "items:/Lotus/Types/Gameplay/Venus/Resources/ArachnoidCamperTerraItem";
        const thermia = "items:/Lotus/Types/Items/MiscItems/Fissureum";
        const catalog = Object.fromEntries([...fish, nodule, blueprint, toroid, thermia].map((id) => [id, {}]));
        const routes = buildPriorityResourceRoutes(catalog);
        const cut = buildFishProcessingRoutes(catalog).filter(route => route.rewardItemId === nodule);
        expect(cut).toHaveLength(3);
        for (const [index, id] of fish.entries()) {
            expect(cut).toContainEqual(expect.objectContaining({ inputs: [{ itemId: id, count: 1 }], quantityMin: index === 2 ? 2 : 1 }));
        }
        expect(routes.find((route) => route.rewardItemId === blueprint)?.prerequisites)
            .toContainEqual({ kind: "syndicate-rank", id: "syndicate_ostron_rank3" });
        expect(routes.find((route) => route.rewardItemId === toroid)).toMatchObject({
            sourceId: "data:orb-vallis/exploiter-deck-12", inputs: [{ itemId: thermia, count: 1 }],
        });
        expect(routes.find((route) => route.rewardItemId === thermia)).toMatchObject({
            sourceId: "data:events/thermia-fractures", sourceKind: "event", quantityMin: 1,
            context: { availabilityWindow: "Recurring Thermia Fractures event" },
        });
    });
});
