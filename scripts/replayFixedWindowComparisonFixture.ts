import { readFile } from "node:fs/promises";
import { getWeaponCatalog } from "../src/domain/catalog/weaponCatalog";
import { withSelectedAttack } from "../src/domain/catalog/weaponRules";
import {
    filterBuilderExpertVariants,
    getModsForWeapon,
    getUnmodeledDamageEffectLines,
    type ModEntry,
} from "../src/domain/catalog/modCatalog";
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
const auditCandidateNeighbors = process.argv.includes("--audit-candidate-neighbors");
const state = process.argv.find((argument) => argument.startsWith("--state="))?.slice("--state=".length) ?? "realistic";
if (state !== "realistic" && state !== "fullyStacked") throw new Error("--state must be realistic or fullyStacked");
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
    const variantFamily = (path: string) => path
        .replace(/\/(Beginner|Intermediate|Expert)\//g, "/")
        .replace(/(Beginner|Intermediate|Expert)$/g, "");
    const isFlawedVariant = (path: string) => /\/beginner\//i.test(path) || /Beginner$/i.test(path);
    const standardFamilies = new Set(pool.filter((mod) =>
        mod.hasDamageEffect && !mod.isAura && !isFlawedVariant(mod.path) &&
        getUnmodeledDamageEffectLines(mod, mod.fusionLimit).length === 0 &&
        (!mod.effect.targetFaction || mod.effect.targetFaction.toLowerCase() === profile.faction.toLowerCase()),
    ).map((mod) => variantFamily(mod.path)));
    const eligibleCandidates = pool.filter((mod) =>
        mod.hasDamageEffect && !mod.isAura &&
        !(isFlawedVariant(mod.path) && standardFamilies.has(variantFamily(mod.path))) &&
        (!mod.effect.targetFaction || mod.effect.targetFaction.toLowerCase() === profile.faction.toLowerCase()) &&
        getUnmodeledDamageEffectLines(mod, mod.fusionLimit).length === 0,
    );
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
            { mode: state },
            null,
            { includeStrictWindowBreakdown: true },
        ).strictWindowBreakdown?.damagePerSecond ?? 0;
        scores[label] = score;
        console.log(JSON.stringify({ weapon: profile.weapon, state, label, score, capacityUsed, forma, legal }));
    }

    console.log(JSON.stringify({
        weapon: profile.weapon,
        candidateDeltaPercent: (scores.candidate / scores.captured - 1) * 100,
    }));

    if (auditCandidateNeighbors) {
        const baselineEntries = profile.candidateMods.map(({ name, rank, uniqueName }) => ({
            mod: resolveBuildReplayMod(pool, name, rank, uniqueName),
            rank,
        }));
        type Change = { kind: "add" | "remove" | "replace"; outgoing?: string; incoming?: string };
        const seen = new Set<string>();
        let evaluated = 0;
        let best: { score: number; mods: SavedBuild; change: Change } | null = null;
        const consider = (entries: Array<{ mod: ModEntry; rank: number }>, change: Change) => {
            const uniqueNames = entries.map(({ mod }) => mod.uniqueName);
            if (new Set(uniqueNames).size !== entries.length) return;
            const incompatibilityGroups = entries.map(({ mod }) => mod.incompatibilityGroup).filter((group): group is string => !!group);
            if (new Set(incompatibilityGroups).size !== incompatibilityGroups.length) return;
            const placement = assignModsToSlots(
                entries.map(({ mod }) => mod),
                entries.map(({ rank }) => rank),
                weapon.polarities,
                8,
                true,
                3,
            );
            const forma = countPolarityChanges(weapon.polarities, placement.resultPolarities);
            if (placement.slotMods.filter(Boolean).length !== entries.length || forma > 3 ||
                !fitsWithinCapacity(capacityConfig, placement.resultPolarities, placement.slotMods, placement.slotRanks)) return;
            const signature = placement.slotMods.map((mod, index) => mod
                ? `${mod.uniqueName}@${placement.slotRanks[index] ?? mod.fusionLimit}` : "-").sort().join("|");
            if (seen.has(signature)) return;
            seen.add(signature);
            const effects = placement.slotMods.map((mod, index) => mod
                ? mod.effectsByRank[placement.slotRanks[index] ?? mod.fusionLimit] ?? mod.effect
                : null);
            const score = debugEvaluateFixedWindowDps(
                weapon,
                effects,
                profile.faction,
                { ...profile.target, description: "Saved-build exact one-mod neighbor" },
                { mode: state },
                null,
                { includeStrictWindowBreakdown: true },
            ).strictWindowBreakdown?.damagePerSecond ?? 0;
            evaluated++;
            if (!best || score > best.score) {
                best = {
                    score,
                    mods: entries.map(({ mod, rank }) => ({ name: mod.name, rank, uniqueName: mod.uniqueName })),
                    change,
                };
            }
        };

        for (let index = 0; index < baselineEntries.length; index++) {
            const outgoing = baselineEntries[index]?.mod.name;
            consider(baselineEntries.filter((_, entryIndex) => entryIndex !== index), { kind: "remove", outgoing });
            for (const candidate of eligibleCandidates) {
                if (candidate.uniqueName === baselineEntries[index]?.mod.uniqueName) continue;
                consider(baselineEntries.map((entry, entryIndex) => entryIndex === index
                    ? { mod: candidate, rank: candidate.fusionLimit }
                    : entry), { kind: "replace", outgoing, incoming: candidate.name });
            }
        }
        if (baselineEntries.length < 8) {
            for (const candidate of eligibleCandidates) {
                if (baselineEntries.some((entry) => entry.mod.uniqueName === candidate.uniqueName)) continue;
                consider([...baselineEntries, { mod: candidate, rank: candidate.fusionLimit }], {
                    kind: "add",
                    incoming: candidate.name,
                });
            }
        }
        const baselineScore = scores.candidate;
        console.log(JSON.stringify({
            weapon: profile.weapon,
            exactLegalOneModNeighbors: evaluated,
            baselineScore,
            bestNeighbor: best,
            improvesBaseline: !!best && best.score > baselineScore + 1e-8,
        }));
    }
}
