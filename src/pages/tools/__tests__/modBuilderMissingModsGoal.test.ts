import { describe, expect, it } from "vitest";
import { getMissingModsGoalEntries } from "../modBuilderMissingModsGoal";
import type { ModEntry } from "../../../domain/catalog/modCatalog";
import type { ArcaneEntry } from "../../../domain/catalog/arcaneCatalog";

function mod(uniqueName: string, name: string, overrides: Partial<ModEntry> = {}): ModEntry {
    return { uniqueName, path: uniqueName, name, fusionLimit: 5, incompatGroup: "", incompatibilityGroup: "", effect: {}, ...overrides } as unknown as ModEntry;
}

function arcane(uniqueName: string, name: string): ArcaneEntry {
    return { uniqueName, name, maxRank: 5 } as unknown as ArcaneEntry;
}

describe("getMissingModsGoalEntries", () => {
    it("collects unowned regular, exilus, stance mods and arcanes while skipping owned and active goals", () => {
        const serration = mod("/Lotus/Upgrades/Mods/Rifle/Serration", "Serration");
        const vigilante = mod("/Lotus/Upgrades/Mods/Rifle/VigilanteSupplies", "Vigilante Supplies", { isExilus: true });
        const stance = mod("/Lotus/Upgrades/Mods/Melee/Stance", "Crimson Dervish");
        const ownedMod = mod("/Lotus/Upgrades/Mods/Rifle/SplitChamber", "Split Chamber");
        const rankedOnlyMod = mod("/Lotus/Upgrades/Mods/Rifle/VitalSense", "Vital Sense");
        const existingGoalMod = mod("/Lotus/Upgrades/Mods/Rifle/PointStrike", "Point Strike");
        const primaryMerciless = arcane("/Lotus/Upgrades/CosmeticEnhancers/PrimaryMerciless", "Primary Merciless");

        const result = getMissingModsGoalEntries({
            slots: [serration, serration, ownedMod, rankedOnlyMod, existingGoalMod, null],
            exilusMod: vigilante,
            stanceMod: stance,
            arcane: primaryMerciless,
            inventory: {
                counts: { [`mods:${ownedMod.uniqueName}`]: 1 },
                modRanks: { [rankedOnlyMod.uniqueName]: 5 },
                arcaneRanks: {},
            },
            goals: [
                { type: "mod", catalogId: `mods:${existingGoalMod.uniqueName}`, isActive: true },
                { type: "mod", catalogId: `mods:${serration.uniqueName}`, isActive: false },
            ],
        });

        expect(result).toEqual([
            { catalogId: `mods:${serration.uniqueName}`, name: "Serration", kind: "mod" },
            { catalogId: `mods:${vigilante.uniqueName}`, name: "Vigilante Supplies", kind: "mod" },
            { catalogId: `mods:${stance.uniqueName}`, name: "Crimson Dervish", kind: "mod" },
            { catalogId: `mods:${primaryMerciless.uniqueName}`, name: "Primary Merciless", kind: "arcane" },
        ]);
    });

    it("skips owned arcanes and riven slots", () => {
        const riven = mod("/Lotus/Upgrades/Mods/Randomized/Riven", "Braton Riven", { compatBucket: "Riven" });
        const deadhead = arcane("/Lotus/Upgrades/CosmeticEnhancers/PrimaryDeadhead", "Primary Deadhead");

        const result = getMissingModsGoalEntries({
            slots: [riven],
            arcane: deadhead,
            inventory: {
                counts: {},
                arcaneRanks: { [deadhead.uniqueName]: { "5": 1 } },
            },
            goals: [],
        });

        expect(result).toEqual([]);
    });

    it("treats zero-rank mod entries with zero owned copies as missing", () => {
        const zeroRankMod = mod("/Lotus/Upgrades/Mods/Rifle/HammerShot", "Hammer Shot");

        const result = getMissingModsGoalEntries({
            slots: [zeroRankMod],
            inventory: {
                counts: {},
                modRanks: { [zeroRankMod.uniqueName]: 0 },
                arcaneRanks: {},
            },
            goals: [],
        });

        expect(result).toEqual([
            { catalogId: `mods:${zeroRankMod.uniqueName}`, name: "Hammer Shot", kind: "mod" },
        ]);
    });
});
