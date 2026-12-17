import { describe, expect, it } from "vitest";
import { resolveVerifiedOfficialIdentity } from "../lib/officialRewardIdentityOverrides";
import type { OfficialRow } from "../lib/officialDropTables";

const row: OfficialRow = { section: "Mod Drops by Source", sourceId: "data:enemymod/ambulas", label: "Hellfire", chance: 0.0553 };
describe("official polymer cache identity", () => {
    it.each([240, 300])("resolves %ix caches to the ordinary resource only", quantity => {
        const base = "items:/Lotus/Types/Items/MiscItems/PolymerBundle";
        const candidates = [base + "240TutorialQuest", base + "RaidTutorial", base];
        const cache = { ...row, section: "Missions", gameMode: "Caches", label: quantity + "X Polymer Bundle" };
        expect(resolveVerifiedOfficialIdentity("Polymer Bundle", cache, candidates)?.id).toBe(base);
        expect(resolveVerifiedOfficialIdentity("Polymer Bundle", { ...cache, gameMode: "Survival" }, candidates)).toBeNull();
        expect(resolveVerifiedOfficialIdentity("Polymer Bundle", cache, candidates.slice(0, 2))).toBeNull();
    });
});

describe("official Steel Essence identity", () => {
    it("selects the resource rather than a same-name 20-pack only in reward contexts", () => {
        const resource = "items:/Lotus/Types/Items/MiscItems/SteelEssence";
        const pack = "items:/Lotus/Types/Items/MiscItems/SteelEssence20Pack";
        const drop = { ...row, section: "Resource Drops by Source", label: "Steel Essence" };
        expect(resolveVerifiedOfficialIdentity("Steel Essence", drop, [pack, resource])?.id).toBe(resource);
        expect(resolveVerifiedOfficialIdentity("Steel Essence", drop, [pack])).toBeNull();
        expect(resolveVerifiedOfficialIdentity("Steel Essence", { ...drop, section: "Relics" }, [resource, pack])).toBeNull();
    });
});

describe("official standard mod identity", () => {
    it.each([
        ["Infected Clip", "Rifle/WeaponToxinDamageMod"],
        ["Fury", "Melee/WeaponFireRateMod"],
        ["Melee Prowess", "Melee/WeaponStunChanceMod"],
        ["No Return", "Pistol/WeaponArmorPiercingDamageMod"],
        ["Hornet Strike", "Pistol/WeaponDamageAmountMod"],
        ["Serration", "Rifle/WeaponDamageAmountMod"],
        ["Stretch", "Warframe/AvatarAbilityRangeMod"],
    ])("resolves the pinned standard identity for %s", (name, path) => {
        const id = "mods:/Lotus/Upgrades/Mods/" + path;
        const [category, mod] = path.split("/");
        const flawed = "mods:/Lotus/Upgrades/Mods/" + category + "/Beginner/" + mod + "Beginner";
        expect(resolveVerifiedOfficialIdentity(name, row, [flawed, id])?.id).toBe(id);
        expect(resolveVerifiedOfficialIdentity(name, row, [flawed])).toBeNull();
        expect(resolveVerifiedOfficialIdentity(name, { ...row, section: "Relics" }, [id])).toBeNull();
    });
    it("resolves the named standard mod without assigning its flawed or other variants", () => {
        const standard = "mods:/Lotus/Upgrades/Mods/Rifle/WeaponFireDamageMod";
        const candidates = ["mods:/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponFireDamageModBeginner",
            "mods:/Lotus/Upgrades/Mods/Rifle/Expert/WeaponFireDamageModExpert", standard];
        expect(resolveVerifiedOfficialIdentity("Hellfire", row, candidates)?.id).toBe(standard);
        expect(resolveVerifiedOfficialIdentity("Hellfire", row, candidates.slice(0, 2))).toBeNull();
        expect(resolveVerifiedOfficialIdentity("Hellfire", { ...row, section: "Relics" }, candidates)).toBeNull();
    });
});

describe("official Wrath blade identity", () => {
    it("resolves the Orion blueprint only in the published Scoria's Angel context", () => {
        const base = "items:/Lotus/Types/Recipes/Weapons/WeaponParts/";
        const candidates = [base + "OrionScytheBladeBlueprint", base + "SiriusScytheBladeBlueprint"];
        const mission: OfficialRow = { section: "Missions", sourceId: "data:node/uranus/scorias-angel",
            gameMode: "Skirmish", label: "Wrath Blade Blueprint", chance: 0.1429 };
        expect(resolveVerifiedOfficialIdentity(mission.label, mission, candidates)?.id).toBe(candidates[0]);
        expect(resolveVerifiedOfficialIdentity(mission.label, { ...mission, sourceId: "data:node/uranus/other" }, candidates)).toBeNull();
        expect(resolveVerifiedOfficialIdentity(mission.label, mission, candidates.slice(1))).toBeNull();
    });
});
describe("Hallowed Flame cache identities", () => {
    it.each([
        ["Boot", "items:/Lotus/Types/Items/Fish/Eidolon/GrineerBootItem", "items:/Lotus/Types/Recipes/Weapons/WeaponParts/KogakePrimeBoot"],
        ["Kavat Genetic Code", "items:/Lotus/Types/Game/CatbrowPet/CatbrowGeneticSignature", "items:/Lotus/Types/Game/CatbrowPet/CatbrowGeneticSignatureStarterPack"],
    ])("resolves %s without assigning a similarly named item", (label, item, other) => {
        const cache: OfficialRow = { section: "Dynamic Location Rewards", sourceId: "data:transient/hallowed-flame-endurance-caches", label, chance: 0.0101 };
        expect(resolveVerifiedOfficialIdentity(label, cache, [other, item])?.id).toBe(item);
        expect(resolveVerifiedOfficialIdentity(label, cache, [other])).toBeNull();
        expect(resolveVerifiedOfficialIdentity(label, { ...cache, sourceId: "data:other" }, [other, item])).toBeNull();
    });
});
describe("official Riven reward identities", () => {
    it.each([
        ["Rifle", "LotusRifleRandomModRare", "RawRifleRandomMod"],
        ["Pistol", "LotusPistolRandomModRare", "RawPistolRandomMod"],
        ["Shotgun", "LotusShotgunRandomModRare", "RawShotgunRandomMod"],
        ["Melee", "PlayerMeleeWeaponRandomModRare", "RawMeleeRandomMod"],
        ["Kitgun", "LotusModularPistolRandomModRare", "RawModularPistolRandomMod"],
        ["Zaw", "LotusModularMeleeRandomModRare", "RawModularMeleeRandomMod"],
    ])("uses the Wiki internal path for %s rewards", (name, canonical, raw) => {
        const prefix = "mods:/Lotus/Upgrades/Mods/Randomized/";
        const label = name + " Riven Mod";
        const candidates = [prefix + raw, prefix + canonical];
        for (const section of ["Missions", "Dynamic Location Rewards", "Sorties", "Keys"]) {
            expect(resolveVerifiedOfficialIdentity(label, { ...row, section }, candidates)?.id).toBe(candidates[1]);
        }
        expect(resolveVerifiedOfficialIdentity(label, { ...row, section: "Relics" }, candidates)).toBeNull();
        expect(resolveVerifiedOfficialIdentity(label, { ...row, section: "Missions" }, candidates.slice(0, 1))).toBeNull();
    });
});
it("resolves standard mods in key reward tables", () => {
    const key: OfficialRow = { section: "Keys", sourceId: "data:key/another-betrayer", label: "Magazine Warp", chance: 0.1518 };
    const standard = "mods:/Lotus/Upgrades/Mods/Rifle/WeaponClipMaxMod";
    const flawed = "mods:/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponClipMaxModBeginner";
    expect(resolveVerifiedOfficialIdentity(key.label, key, [flawed, standard])?.id).toBe(standard);
    expect(resolveVerifiedOfficialIdentity(key.label, key, [flawed])).toBeNull();
});