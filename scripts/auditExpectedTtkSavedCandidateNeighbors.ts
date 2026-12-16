import { readFileSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { resolve } from "node:path";
import {
    filterBuilderExpertVariants,
    getModsForWeapon,
    getUnmodeledDamageEffectLines,
    type ModEntry,
} from "../src/domain/catalog/modCatalog";
import { getWeaponCatalog, getWeaponDisplayName, withSelectedAttack } from "../src/domain/catalog/weaponCatalog";
import { countPolarityChanges, fitsWithinCapacity } from "../src/domain/logic/capacityCalc";
import {
    assignModsToSlots,
    debugScoreExpectedEncounter,
    isExpectedEncounterBetter,
    type TargetProfileOverride,
} from "../src/domain/logic/buildOptimizer";
import type { ConditionalState } from "../src/domain/logic/damageCalc";

interface RequestedMod { name: string; rank: number }
interface SavedCandidateProfile {
    weapon: string;
    attack: string;
    targetFaction: string;
    target: TargetProfileOverride;
    tennoHubCandidate: {
        mods: RequestedMod[];
        currentModelExpectedTtk: { finiteExpectedTtkSeconds: number | null; encounterDps: number };
        currentModelCapacity: { legal: boolean; usedCapacity: number; formaCount: number };
    };
}
interface ReplayFixture {
    method: { conditionalState?: string; profiles: SavedCandidateProfile[] };
}

function option(name: string, fallback: string): string {
    const prefix = `--${name}=`;
    return process.argv.find((argument) => argument.startsWith(prefix))?.slice(prefix.length) ?? fallback;
}

function numericOption(name: string, fallback: number): number {
    const value = Number(option(name, String(fallback)));
    if (!Number.isFinite(value) || value < 0) throw new Error(`--${name} must be a non-negative number`);
    return value;
}

function variantFamily(path: string): string {
    return path
        .replace(/\/(Beginner|Intermediate|Expert)\//g, "/")
        .replace(/(Beginner|Intermediate|Expert)$/g, "");
}

function isFlawedVariant(path: string): boolean {
    return /\/beginner\//i.test(path) || /Beginner$/i.test(path);
}

function better(
    candidate: { timeToKillSeconds: number | null; damagePerSecond: number },
    incumbent: { timeToKillSeconds: number | null; damagePerSecond: number },
): boolean {
    return isExpectedEncounterBetter(
        { timeToKillSeconds: candidate.timeToKillSeconds, score: candidate.damagePerSecond },
        { timeToKillSeconds: incumbent.timeToKillSeconds, score: incumbent.damagePerSecond },
    );
}

const fixturePath = option("fixture", "").trim();
if (!fixturePath) throw new Error("Pass --fixture=<Expected TTK comparison fixture>");
const outputPath = option("output", "").trim();
const fixture = JSON.parse(readFileSync(resolve(fixturePath), "utf8")) as ReplayFixture;
const selectedWeaponName = option("weapon", "").trim().toLowerCase();
const profile = fixture.method.profiles.find((candidate) =>
    !selectedWeaponName || candidate.weapon.toLowerCase() === selectedWeaponName,
);
if (!profile) throw new Error(`No candidate profile found for ${selectedWeaponName || "fixture"}`);

const weapon = getWeaponCatalog().find((entry) =>
    entry.name === profile.weapon || getWeaponDisplayName(entry) === profile.weapon,
);
if (!weapon) throw new Error(`Weapon not found: ${profile.weapon}`);
const attackIndex = weapon.attacks.findIndex((attack) => attack.name === profile.attack);
if (attackIndex < 0) throw new Error(`Attack not found: ${profile.weapon} / ${profile.attack}`);
const scoringWeapon = withSelectedAttack(weapon, attackIndex);
const faction = profile.targetFaction;
const target = profile.target;
const requestedState = option("state", fixture.method.conditionalState ?? "realistic");
const normalizedState = requestedState.toLowerCase().replace(/[^a-z]/g, "");
const stateMode: ConditionalState["mode"] = normalizedState === "fullystacked"
    ? "fullyStacked"
    : normalizedState as ConditionalState["mode"];
if (!["initial", "fullyStacked", "realistic", "custom"].includes(stateMode)) {
    throw new Error(`Unsupported conditional state: ${requestedState}`);
}
const conditionalState: ConditionalState = { mode: stateMode };
const slotCount = Math.max(1, Math.min(8, Math.floor(numericOption("slots", weapon.baseSlotCount))));
const formaLimit = Math.max(0, Math.min(slotCount, Math.floor(numericOption("forma", 3))));
const candidates = filterBuilderExpertVariants(getModsForWeapon(weapon));
const familyHasStandard = new Set<string>();
for (const mod of candidates) {
    if (
        mod.hasDamageEffect && !mod.isAura && !isFlawedVariant(mod.path) &&
        getUnmodeledDamageEffectLines(mod, mod.fusionLimit).length === 0 &&
        (!mod.effect.targetFaction || mod.effect.targetFaction.toLowerCase() === faction.toLowerCase())
    ) familyHasStandard.add(variantFamily(mod.path));
}
const eligibleCandidates = candidates.filter((mod) => {
    if (!mod.hasDamageEffect || mod.isAura) return false;
    if (isFlawedVariant(mod.path) && familyHasStandard.has(variantFamily(mod.path))) return false;
    if (mod.effect.targetFaction && mod.effect.targetFaction.toLowerCase() !== faction.toLowerCase()) return false;
    return getUnmodeledDamageEffectLines(mod, mod.fusionLimit).length === 0;
});

const baselineEntries = profile.tennoHubCandidate.mods.map(({ name, rank }) => {
    const variants = candidates.filter((candidate) => candidate.name.toLowerCase() === name.toLowerCase());
    const mod = variants.find((candidate) =>
        !/\/(Beginner|Intermediate|Expert)\//i.test(candidate.path) &&
        !/(Beginner|Intermediate|Expert)$/i.test(candidate.path),
    ) ?? variants[0];
    if (!mod) throw new Error(`Candidate mod is unavailable for ${profile.weapon}: ${name}`);
    if (!Number.isInteger(rank) || rank < 0 || rank > mod.fusionLimit) {
        throw new Error(`Candidate rank is invalid for ${name}: ${rank}`);
    }
    return { mod, rank };
});
const defaultPolarities = Array.from({ length: slotCount }, (_, index) => weapon.polarities[index] ?? "");
const capacityConfig = {
    weaponRank: weapon.canOverLevel ? 40 : 30,
    hasCatalyst: true,
    masteryRank: 30,
    canOverLevel: weapon.canOverLevel,
};

function assignLegalBuild(entries: Array<{ mod: ModEntry; rank: number }>) {
    const uniqueNames = new Set<string>();
    const incompatibilityGroups = new Set<string>();
    for (const { mod } of entries) {
        const uniqueName = mod.uniqueName.toLowerCase();
        if (uniqueNames.has(uniqueName)) return null;
        uniqueNames.add(uniqueName);
        if (mod.incompatibilityGroup) {
            if (incompatibilityGroups.has(mod.incompatibilityGroup)) return null;
            incompatibilityGroups.add(mod.incompatibilityGroup);
        }
    }
    const placement = assignModsToSlots(
        entries.map(({ mod }) => mod),
        entries.map(({ rank }) => rank),
        defaultPolarities,
        slotCount,
        true,
        formaLimit,
    );
    if (placement.slotMods.filter(Boolean).length !== entries.length) return null;
    const formaUsed = countPolarityChanges(defaultPolarities, placement.resultPolarities);
    if (formaUsed > formaLimit || !fitsWithinCapacity(
        capacityConfig,
        placement.resultPolarities,
        placement.slotMods,
        placement.slotRanks,
    )) return null;
    return { ...placement, formaUsed };
}

const baselinePlacement = assignLegalBuild(baselineEntries);
if (!baselinePlacement) throw new Error("Saved candidate is not legal under the requested slot/Forma budget");
const scoreBuild = (entries: Array<{ mod: ModEntry; rank: number }>) => {
    const effects = entries.map(({ mod, rank }) => mod.effectsByRank[rank] ?? mod.effect);
    return debugScoreExpectedEncounter(scoringWeapon, effects, faction, target, conditionalState);
};
const baselineScore = scoreBuild(baselineEntries);
const start = performance.now();
let legalNeighborhoodCount = 0;
const seen = new Set<string>();
const neighbors: Array<{
    mods: Array<{ name: string; rank: number }>;
    score: { timeToKillSeconds: number | null; damagePerSecond: number };
    change: { kind: "add" | "remove" | "replace"; outgoing?: string; incoming?: string };
}> = [];
let best = {
    entries: baselineEntries,
    score: baselineScore,
    change: null as null | { kind: "add" | "remove" | "replace"; outgoing?: string; incoming?: string },
};

const consider = (
    entries: Array<{ mod: ModEntry; rank: number }>,
    change: { kind: "add" | "remove" | "replace"; outgoing?: string; incoming?: string },
) => {
    if (!assignLegalBuild(entries)) return;
    const signature = entries
        .map(({ mod, rank }) => `${mod.uniqueName.toLowerCase()}@${rank}`)
        .sort()
        .join("|");
    if (seen.has(signature)) return;
    seen.add(signature);
    legalNeighborhoodCount += 1;
    const score = scoreBuild(entries);
    neighbors.push({
        mods: entries.map(({ mod, rank }) => ({ name: mod.name, rank })),
        score,
        change,
    });
    if (better(score, best.score)) best = { entries, score, change };
};

for (let index = 0; index < baselineEntries.length; index += 1) {
    consider(
        baselineEntries.filter((_, entryIndex) => entryIndex !== index),
        { kind: "remove", outgoing: baselineEntries[index]?.mod.name },
    );
    for (const candidate of eligibleCandidates) {
        if (candidate.uniqueName === baselineEntries[index]?.mod.uniqueName) continue;
        consider(
            baselineEntries.map((entry, entryIndex) => entryIndex === index
                ? { mod: candidate, rank: candidate.fusionLimit }
                : entry),
            { kind: "replace", outgoing: baselineEntries[index]?.mod.name, incoming: candidate.name },
        );
    }
}
if (baselineEntries.length < slotCount) {
    for (const candidate of eligibleCandidates) {
        if (baselineEntries.some((entry) => entry.mod.uniqueName === candidate.uniqueName)) continue;
        consider(
            [...baselineEntries, { mod: candidate, rank: candidate.fusionLimit }],
            { kind: "add", incoming: candidate.name },
        );
    }
}

neighbors.sort((left, right) => {
    if (left.score.timeToKillSeconds !== null || right.score.timeToKillSeconds !== null) {
        if (left.score.timeToKillSeconds === null) return 1;
        if (right.score.timeToKillSeconds === null) return -1;
        if (left.score.timeToKillSeconds !== right.score.timeToKillSeconds) {
            return left.score.timeToKillSeconds - right.score.timeToKillSeconds;
        }
    }
    return right.score.damagePerSecond - left.score.damagePerSecond;
});
const scoreSummary = (score: { timeToKillSeconds: number | null; damagePerSecond: number }) => ({
    ttkSeconds: score.timeToKillSeconds,
    damagePerSecond: score.damagePerSecond,
});
const result = {
    weapon: getWeaponDisplayName(weapon),
    attack: profile.attack,
    faction,
    target,
    state: conditionalState.mode,
    slotCount,
    formaLimit,
    baseline: {
        mods: baselineEntries.map(({ mod, rank }) => ({ name: mod.name, rank })),
        score: scoreSummary(baselineScore),
        legal: true,
        formaUsed: baselinePlacement.formaUsed,
    },
    legalNeighborhoodCount,
    bestNeighbor: {
        mods: best.entries.map(({ mod, rank }) => ({ name: mod.name, rank })),
        score: scoreSummary(best.score),
        change: best.change,
    },
    improved: better(best.score, baselineScore),
    topNeighbors: neighbors.slice(0, 10).map((neighbor) => ({
        mods: neighbor.mods,
        score: scoreSummary(neighbor.score),
        change: neighbor.change,
    })),
    exactScoringElapsedMs: Math.round(performance.now() - start),
};
const serializedResult = JSON.stringify(result, null, 2);
if (outputPath) writeFileSync(resolve(outputPath), `${serializedResult}\n`, "utf8");
console.log(serializedResult);
