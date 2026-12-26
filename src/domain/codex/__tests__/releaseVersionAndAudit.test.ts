import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import {
    buildCodexReleaseRegistry,
    compareVersionSegments,
    matchesResolvedReleaseRange,
    resolveCodexReleaseFilter,
    searchCodexMajorFamilies,
    searchCodexReleases,
    type CodexEntityReleaseWindow,
    type CodexReleaseRecord,
} from "../releaseVersion";
import { auditCodexDataset } from "../../../../scripts/auditCodexReleases";
import type { CodexIndexEntry } from "../../../../scripts/generate/generateCodexReleaseIndex";
import { getStandaloneCatalogRedirect } from "../../catalog/acquisitionEligibility";
import { isNonPlayableCatalogRecord, isRecordUnresolvedReleaseHold } from "../../catalog/unreleasedCatalogRecords";
import { getExactProductionRecipeForBlueprint } from "../../items/productionFarmingRecipes";

const timeline = JSON.parse(
    fs.readFileSync(path.resolve("src/data/_generated/codex-release-timeline.v1.auto.json"), "utf8"),
) as CodexReleaseRecord[];

const indexDoc = JSON.parse(
    gunzipSync(fs.readFileSync(path.resolve("public/data/codex-index.v1.auto.json.gz"))).toString("utf8"),
) as { entries: CodexIndexEntry[] };

const entries = indexDoc.entries;
const byCid = new Map(entries.map((e) => [e.cid, e]));

function toWindow(e: CodexIndexEntry): CodexEntityReleaseWindow {
    return {
        precision: e.prec,
        releaseId: e.relId,
        majorFamily: e.major,
        minOrder: e.minOrd,
        maxOrder: e.maxOrd,
        releaseDate: e.relDate,
    };
}

describe("Unified Codex releaseVersion & full historical dataset audit", () => {
    const registry = buildCodexReleaseRegistry(timeline);

    it("passes the full bidirectional identity reconciliation and primary regression audit", () => {
        expect(auditCodexDataset(timeline, entries)).toEqual([]);
    });

    it("keeps held, non-playable, and redirected identities out of the published collectibles", () => {
        const leaked = entries.filter(({ path }) => isRecordUnresolvedReleaseHold(path)
            || isNonPlayableCatalogRecord(path) || getStandaloneCatalogRedirect(path));
        expect(leaked.map(({ cid }) => cid)).toEqual([]);
    });

    it("publishes the Grustrag Bolt Release blueprint but not its automatically applied result", () => {
        const blueprintId = "items:/Lotus/Types/Recipes/Components/BrandRemovalBlueprint";
        const appliedEffectId = "items:/Lotus/Types/Recipes/Components/BrandRemovalFakeItem";
        const recipe = getExactProductionRecipeForBlueprint(blueprintId);
        expect(recipe).toMatchObject({
            outputItemId: appliedEffectId,
            outputQuantity: 1,
            buildCredits: 5000,
            buildTimeSeconds: 60,
            blueprints: [{ itemId: blueprintId, count: 1, consumption: "consumed" }],
        });
        expect(byCid.get(blueprintId)).toMatchObject({ ownMode: "stock_balance" });
        expect(byCid.has(appliedEffectId)).toBe(false);
    });

    it("catches injected missing collectibles and injected wrong patch classifications with remediation steps", () => {
        const withoutAtramentum = entries.filter(
            (e) => e.cid !== "items:/Lotus/Types/Gameplay/Shadowgrapher/Resources/ShadowgrapherResource",
        );
        const missingFailures = auditCodexDataset(timeline, withoutAtramentum);
        expect(missingFailures.some((f) => f.code === "MISSING_REQUIRED_ENTITY" && f.remediation.length > 10)).toBe(true);

        const wrongArcaneBattery = entries.map((e) =>
            e.cid === "items:/Lotus/Upgrades/CosmeticEnhancers/Offensive/MaxEnergyForArmor"
                ? { ...e, relId: "u42.0", major: 42 }
                : e,
        );
        const wrongFailures = auditCodexDataset(timeline, wrongArcaneBattery);
        expect(wrongFailures.some((f) => f.code === "WRONG_RELEASE_CLASSIFICATION" && f.remediation.length > 10)).toBe(true);
    });

    it("orders multi-digit hotfixes, 4-segment hotfixes, and 2016 named updates accurately", () => {
        expect(compareVersionSegments([42, 0, 10], [42, 0, 9])).toBeGreaterThan(0);
        expect(compareVersionSegments([42, 0, 6, 1], [42, 0, 6])).toBeGreaterThan(0);

        const u1814 = registry.releases.find((r) => r.majorFamily === 18 && r.segments?.[1] === 14);
        const lunaro = registry.byId.get("u19.lunaro.0")!;
        const sotr = registry.byId.get("u19.sotr.0")!;
        const tsg = registry.byId.get("u19.tsg.0")!;
        const u190 = registry.byId.get("u19.0")!;

        if (u1814) expect(lunaro.chronologicalOrder).toBeGreaterThan(u1814.chronologicalOrder);
        expect(sotr.chronologicalOrder).toBeGreaterThan(lunaro.chronologicalOrder);
        expect(tsg.chronologicalOrder).toBeGreaterThan(sotr.chronologicalOrder);
        expect(u190.chronologicalOrder).toBeGreaterThan(tsg.chronologicalOrder);
    });

    it("satisfies every Update 42, 42.0.6 vs 42.0.6.1, 42.0.10, 43.0, and 43.5 boundary rule", () => {
        const u42Range = resolveCodexReleaseFilter(registry, { mode: "family", from: { kind: "family", value: "42" } });
        expect(u42Range.valid).toBe(true);
        expect(u42Range.chipLabel).toBe("Update 42 · all 42.x");

        const matchedU42 = entries.filter((e) => matchesResolvedReleaseRange(toWindow(e), u42Range));
        const matchedU42Cids = new Set(matchedU42.map((e) => e.cid));

        // Must include Follie, Atramentum, Aspirant Syandana (42.0.5), Voruna Prime (42.0.6), Axi C11, Velox Conclusion, Sentient Incision, Primed Combustion Rounds (42.0.11)
        expect(matchedU42Cids.has("items:/Lotus/Powersuits/Inkblot/Inkblot")).toBe(true);
        expect(matchedU42Cids.has("items:/Lotus/Types/Gameplay/Shadowgrapher/Resources/ShadowgrapherResource")).toBe(true);
        expect(matchedU42Cids.has("items:/Lotus/Upgrades/Skins/Scarves/ZorbaScarf")).toBe(true);
        expect(matchedU42Cids.has("items:/Lotus/Powersuits/Werewolf/VorunaPrime")).toBe(true);
        expect(matchedU42Cids.has("mods:/Lotus/Upgrades/Mods/Pistol/Event/Nightwave/NightwaveVeloxAugmentMod")).toBe(true);
        expect(matchedU42Cids.has("mods:/Lotus/Upgrades/Mods/Melee/Event/Nightwave/NightwaveVenatoAugmentMod")).toBe(true);
        expect(matchedU42Cids.has("mods:/Lotus/Upgrades/Mods/Archwing/Rifle/Expert/ArchwingWeaponFireDamageModExpert")).toBe(true);

        // Zero Arcanes were added in Update 42; Arcane Battery (fixed in 42.0.0), Secura Lecta (changed in 42.0.10), Styanax Prime & Arcane Sculptor (43.0), Primed Electrified Barrel (TBA) MUST NOT appear
        expect(matchedU42.filter((e) => e.cat === "arcanes")).toHaveLength(0);
        expect(matchedU42Cids.has("items:/Lotus/Upgrades/CosmeticEnhancers/Offensive/MaxEnergyForArmor")).toBe(false);
        expect(matchedU42Cids.has("items:/Lotus/Weapons/Syndicates/PerrinSequence/Melee/PSLecta")).toBe(false);
        expect(matchedU42Cids.has("items:/Lotus/Powersuits/Hoplite/StyanaxPrime")).toBe(false);
        expect(matchedU42Cids.has("items:/Lotus/Upgrades/CosmeticEnhancers/Utility/AbilityEfficiencyOnAbilityObjectCreation")).toBe(false);
        expect(matchedU42Cids.has("mods:/Lotus/Upgrades/Mods/Archwing/Rifle/Expert/ArchwingWeaponElectricityDamageModExpert")).toBe(false);

        // Exact 42.0.6 vs 42.0.6.1 vs After 42.0.6 vs Since 42.0.6
        const exact4206 = resolveCodexReleaseFilter(registry, { mode: "exact", from: { kind: "release", value: "u42.0.6" } });
        const exact42061 = resolveCodexReleaseFilter(registry, { mode: "exact", from: { kind: "release", value: "u42.0.6.1" } });
        const after4206 = resolveCodexReleaseFilter(registry, { mode: "after", from: { kind: "release", value: "u42.0.6" } });
        const since4206 = resolveCodexReleaseFilter(registry, { mode: "since", from: { kind: "release", value: "u42.0.6" } });

        const vorunaPrime = toWindow(byCid.get("items:/Lotus/Powersuits/Werewolf/VorunaPrime")!);
        expect(matchesResolvedReleaseRange(vorunaPrime, exact4206)).toBe(true);
        expect(matchesResolvedReleaseRange(vorunaPrime, exact42061)).toBe(false);
        expect(matchesResolvedReleaseRange(vorunaPrime, after4206)).toBe(false);
        expect(matchesResolvedReleaseRange(vorunaPrime, since4206)).toBe(true);
        expect(after4206.minOrder).toBe(registry.byId.get("u42.0.6.1")!.chronologicalOrder);

        // After 42 starts at 43.0, NEVER treated as Since 42!
        const after42 = resolveCodexReleaseFilter(registry, { mode: "after", from: { kind: "family", value: "42" } });
        const styanaxPrime = toWindow(byCid.get("items:/Lotus/Powersuits/Hoplite/StyanaxPrime")!);
        const combustionRounds = toWindow(byCid.get("mods:/Lotus/Upgrades/Mods/Archwing/Rifle/Expert/ArchwingWeaponFireDamageModExpert")!);
        expect(matchesResolvedReleaseRange(combustionRounds, after42)).toBe(false);
        expect(matchesResolvedReleaseRange(styanaxPrime, after42)).toBe(true);

        // Between 42 and 43 includes 43.5 Prototype Shock Coils, excludes 44.0 Entropic Kuva and returning 27.5 Nightwave Landing Craft
        const between42And43 = resolveCodexReleaseFilter(registry, {
            mode: "between",
            from: { kind: "family", value: "42" },
            to: { kind: "family", value: "43" },
        });
        const shockCoils = toWindow(byCid.get("mods:/Lotus/Upgrades/Mods/Pistol/Event/Nightwave/NightwaveLasGooPistolAugmentMod")!);
        const entropicKuva = toWindow(byCid.get("items:/Lotus/Types/Gameplay/Zariman/Resources/EntropicKuvaItem")!);
        const noraShip = toWindow(byCid.get("items:/Lotus/Types/Items/Ships/NoraShip")!);
        expect(matchesResolvedReleaseRange(shockCoils, between42And43)).toBe(true);
        expect(matchesResolvedReleaseRange(entropicKuva, between42And43)).toBe(false);
        expect(matchesResolvedReleaseRange(noraShip, between42And43)).toBe(false);
    });

    it("rejects inverted ranges with a Swap action and prevents numeric substring false positives", () => {
        const inverted = resolveCodexReleaseFilter(registry, {
            mode: "between",
            from: { kind: "family", value: "43" },
            to: { kind: "family", value: "42" },
        });
        expect(inverted.valid).toBe(false);
        expect(inverted.errorReason).toBe("inverted_range");
        expect(inverted.swappedFilter).toEqual({
            mode: "between",
            from: { kind: "family", value: "42" },
            to: { kind: "family", value: "43" },
        });

        // "4" matches only Update 4, never 14, 24, 34, or 40..49
        expect(searchCodexMajorFamilies(registry, "4").map((f) => f.majorFamily)).toEqual([4]);
        expect(searchCodexMajorFamilies(registry, "U42").map((f) => f.majorFamily)).toEqual([42]);
        expect(searchCodexMajorFamilies(registry, "The Shadowgrapher").map((f) => f.majorFamily)).toEqual([42]);
        expect(searchCodexReleases(registry, "42.0.6").map((r) => r.id)).toEqual(["u42.0.6.1", "u42.0.6"]);
    });

    it("accommodates a newly appended major update (Update 46) and keeps existing family boundaries tight", () => {
        const extendedRegistry = buildCodexReleaseRegistry([
            ...timeline,
            {
                id: "u46.0",
                segments: [46, 0, 0],
                majorFamily: 46,
                chronologicalOrder: timeline.length,
                officialName: "Update 46.0",
                updateTitle: "Simulated Next Major",
                aliases: ["46", "U46", "Update 46"],
                date: "2027-03-15",
                platformScope: "PC",
                patchNotesUrl: "https://www.warframe.com/en/patch-notes/pc/46-0-0",
                wikiUrl: "https://wiki.warframe.com/w/Update_46",
                isMajorLaunch: true,
                isNamedMidCycle: false,
                isHotfix: false,
            },
        ]);

        expect(extendedRegistry.latestMajorFamily).toBe(46);
        const fam45 = extendedRegistry.familyByMajor.get(45)!;
        const fam46 = extendedRegistry.familyByMajor.get(46)!;
        expect(fam45.isLatestOpenFamily).toBe(false);
        expect(fam46.isLatestOpenFamily).toBe(true);

        const u45Range = resolveCodexReleaseFilter(extendedRegistry, { mode: "family", from: { kind: "family", value: "45" } });
        const simulated46Entity: CodexEntityReleaseWindow = {
            precision: "exact",
            releaseId: "u46.0",
            majorFamily: 46,
            minOrder: fam46.minOrder,
            maxOrder: fam46.minOrder,
            releaseDate: "2027-03-15",
        };
        expect(matchesResolvedReleaseRange(simulated46Entity, u45Range)).toBe(false);

        const u46Range = resolveCodexReleaseFilter(extendedRegistry, { mode: "family", from: { kind: "family", value: "46" } });
        expect(matchesResolvedReleaseRange(simulated46Entity, u46Range)).toBe(true);
    });
});
