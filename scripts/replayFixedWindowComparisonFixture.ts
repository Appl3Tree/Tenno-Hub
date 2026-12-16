import { readFile } from "node:fs/promises";
import { getWeaponCatalog } from "../src/domain/catalog/weaponCatalog";
import { withSelectedAttack } from "../src/domain/catalog/weaponRules";
import { filterBuilderExpertVariants, getModsForWeapon } from "../src/domain/catalog/modCatalog";
import { assignModsToSlots, debugEvaluateFixedWindowDps } from "../src/domain/logic/buildOptimizerCore";
import { countPolarityChanges, effectiveDrain, fitsWithinCapacity } from "../src/domain/logic/capacityCalc";
import { resolveBuildReplayMod } from "./resolveBuildReplayMod";

type SavedBuild = Array<{ name: string; rank: number; uniqueName?: string }>;
type ComparisonProfile = {
    weapon: string;
    attack: string;
    faction: string;
    target: { health: number; shields: number; overguard: number; armor: number };
    capturedMods: SavedBuild;
    candidateMods: SavedBuild;
};

const fixturePath = process.argv.find((argument) => argument.startsWith("--fixture="))?.slice("--fixture=".length);
if (!fixturePath) throw new Error("Pass --fixture=<saved comparison JSON path>");
const fixture = JSON.parse(await readFile(fixturePath, "utf8")) as { profiles?: ComparisonProfile[] };
if (!Array.isArray(fixture.profiles)) throw new Error("Fixture must contain a profiles array");
const requestedWeapon = process.argv.find((argument) => argument.startsWith("--weapon="))?.slice("--weapon=".length);
const profiles = requestedWeapon
    ? fixture.profiles.filter((profile) => profile.weapon.toLowerCase() === requestedWeapon.toLowerCase())
    : fixture.profiles;
if (profiles.length === 0) throw new Error(`No fixture profile matches ${requestedWeapon ?? "the request"}`);

for (const profile of profiles) {
    const entry = getWeaponCatalog().find((weapon) => weapon.name === profile.weapon);
    if (!entry) throw new Error(`Missing weapon: ${profile.weapon}`);
    const attackIndex = entry.attacks.findIndex((attack) => attack.name === profile.attack);
    if (attackIndex < 0) throw new Error(`Missing attack: ${profile.weapon} / ${profile.attack}`);
    const weapon = withSelectedAttack(entry, attackIndex);
    const pool = filterBuilderExpertVariants(getModsForWeapon(weapon));
    const capacityConfig = {
        weaponRank: weapon.canOverLevel ? 40 : 30,
        hasCatalyst: true,
        masteryRank: 30,
        canOverLevel: weapon.canOverLevel,
    };
    const scores: Record<string, number> = {};

    for (const [label, requests] of [["captured", profile.capturedMods], ["candidate", profile.candidateMods]] as const) {
        const mods = requests.map(({ name, rank, uniqueName }) => resolveBuildReplayMod(pool, name, rank, uniqueName));
        const placement = assignModsToSlots(mods, requests.map(({ rank }) => rank), weapon.polarities, 8, true, 3);
        const forma = countPolarityChanges(weapon.polarities, placement.resultPolarities);
        const capacityUsed = placement.slotMods.reduce((total, mod, index) => total + (mod
            ? effectiveDrain(mod, placement.resultPolarities[index] ?? "", placement.slotRanks[index] ?? mod.fusionLimit)
            : 0), 0);
        const legal = placement.slotMods.filter(Boolean).length === requests.length && forma <= 3 &&
            fitsWithinCapacity(capacityConfig, placement.resultPolarities, placement.slotMods, placement.slotRanks);
        if (!legal) throw new Error(`${profile.weapon} ${label} list does not fit within three Forma`);
        const effects = placement.slotMods.map((mod, index) => mod
            ? mod.effectsByRank[placement.slotRanks[index] ?? mod.fusionLimit] ?? mod.effect
            : null);
        const score = debugEvaluateFixedWindowDps(
            weapon,
            effects,
            profile.faction,
            { ...profile.target, description: "Saved-build current-source replay" },
            { mode: "realistic" },
            null,
            { includeStrictWindowBreakdown: true },
        ).strictWindowBreakdown?.damagePerSecond ?? 0;
        scores[label] = score;
        console.log(JSON.stringify({ weapon: profile.weapon, label, score, capacityUsed, forma, legal }));
    }

    console.log(JSON.stringify({
        weapon: profile.weapon,
        candidateDeltaPercent: (scores.candidate / scores.captured - 1) * 100,
    }));
}
