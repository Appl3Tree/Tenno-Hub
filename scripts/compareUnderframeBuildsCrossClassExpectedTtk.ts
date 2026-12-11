import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { filterBuilderExpertVariants, getModsForWeapon, type ModEntry } from "../src/domain/catalog/modCatalog";
import { getWeaponCatalog } from "../src/domain/catalog/weaponCatalog";
import { withSelectedAttack } from "../src/domain/catalog/weaponRules";
import {
    assignModsToSlots,
    debugEvaluateExpectedEncounter,
    minimizePolaritiesByCapacity,
} from "../src/domain/logic/buildOptimizerCore";
import { optimizeBuild } from "../src/domain/logic/buildOptimizer";
import { countPolarityChanges, effectiveDrain, fitsWithinCapacity } from "../src/domain/logic/capacityCalc";
import type { ConditionalState } from "../src/domain/logic/damageCalc";

interface CapturedBuildFixture {
    weaponName?: string;
    underframeMods: Array<{ name: string; rank: number }>;
}

interface Profile {
    name: string;
    fixturePath?: string;
    underframeMods?: Array<{ name: string; rank: number }>;
    attackName: string;
    target: {
        description: string;
        health: number;
        shields: number;
        overguard: number;
        armor: number;
        toxinBypassesShields: boolean;
    };
    capturedTargetNote: string;
}

const PROFILES: Profile[] = [
    {
        name: "Lex Prime",
        underframeMods: [
            { name: "Ice Storm", rank: 3 },
            { name: "Pistol Pestilence", rank: 3 },
            { name: "Primed Heated Charge", rank: 10 },
            { name: "Galvanized Shot", rank: 10 },
            { name: "Galvanized Diffusion", rank: 10 },
            { name: "Anemic Agility", rank: 5 },
            { name: "Lethal Torrent", rank: 5 },
            { name: "Frostbite", rank: 3 },
        ],
        attackName: "Normal Attack",
        target: {
            description: "Grineer custom target: 100,000 Health / 3,000 Armor",
            health: 100_000,
            shields: 0,
            overguard: 0,
            armor: 3_000,
            toxinBypassesShields: true,
        },
        capturedTargetNote: "Same finite Expected TTK target as the existing Lex Prime comparison.",
    },
    {
        name: "Braton Prime",
        fixturePath: "underframeBratonOptimizerAutoBuild20261201.json",
        attackName: "Normal Attack",
        target: {
            description: "Grineer common finite target: 2,000,000 Health / 3,000 Armor",
            health: 2_000_000,
            shields: 0,
            overguard: 0,
            armor: 3_000,
            toxinBypassesShields: true,
        },
        capturedTargetNote: "The captured Underframe list came from a 2,000,000,000-Health target; both lists are rescored on this 2,000,000-Health finite target.",
    },
    {
        name: "Gram Prime",
        fixturePath: "underframeGramPrimeAutoBuild20261128.json",
        attackName: "Normal Attack",
        target: {
            description: "Grineer common finite target: 2,000,000 Health / 2,700 Armor",
            health: 2_000_000,
            shields: 0,
            overguard: 0,
            armor: 2_700,
            toxinBypassesShields: true,
        },
        capturedTargetNote: "The captured Underframe list came from a 2,100,000,000-Health target; both lists are rescored on this 2,000,000-Health finite target.",
    },
    {
        name: "Acceltra Prime",
        fixturePath: "underframeAcceltraPrimeStrictAutoBuild20261201.json",
        attackName: "Rocket Explosion",
        target: {
            description: "Corpus mixed-defense target: 2,000,000 Health / 500,000 Shields / 500,000 Overguard / 300 Armor",
            health: 2_000_000,
            shields: 500_000,
            overguard: 500_000,
            armor: 300,
            toxinBypassesShields: true,
        },
        capturedTargetNote: "The captured Underframe list came from the same pool sizes and faction but 2,000,000,000 Health; both lists are rescored on this 2,000,000-Health finite target.",
    },
];

const REALISTIC: ConditionalState = { mode: "realistic" };
const MAX_FORMA = 3;
function option(name: string, fallback: string): string {
    const prefix = `--${name}=`;
    return process.argv.find((argument) => argument.startsWith(prefix))?.slice(prefix.length) ?? fallback;
}

function numericOverride(name: string): number | undefined {
    const rawValue = option(name, "").trim();
    if (!rawValue) return undefined;
    const value = Number(rawValue);
    if (!Number.isFinite(value) || value < 0) throw new Error(`--${name} must be a non-negative number`);
    return value;
}

const selectedWeapon = option("weapon", "").trim().toLowerCase();
const factionOverride = option("faction", "").trim();
const targetOverrides = {
    ...(numericOverride("health") !== undefined ? { health: numericOverride("health") } : {}),
    ...(numericOverride("shields") !== undefined ? { shields: numericOverride("shields") } : {}),
    ...(numericOverride("overguard") !== undefined ? { overguard: numericOverride("overguard") } : {}),
    ...(numericOverride("armor") !== undefined ? { armor: numericOverride("armor") } : {}),
};
const outputPath = option(
    "output",
    "scripts/fixtures/tennohubUnderframeCrossClassExpectedTtkCurrentSource20261210.json",
);
const CAPACITY_CONFIG = {
    weaponRank: 30,
    hasCatalyst: true,
    masteryRank: 30,
    canOverLevel: false,
};

function resolveBuild(
    weapon: ReturnType<typeof withSelectedAttack>,
    pool: ModEntry[],
    requests: Array<{ name: string; rank: number }>,
) {
    const entries = requests.map(({ name, rank }) => {
        const variants = pool.filter((entry) => entry.name.toLowerCase() === name.toLowerCase());
        const mod = variants.find((entry) => !/\/(Beginner|Intermediate|Expert)\//i.test(entry.path)
            && !/(Beginner|Intermediate|Expert)$/i.test(entry.path)) ?? variants[0];
        if (!mod) throw new Error(`${weapon.name}: compatible mod missing: ${name}`);
        if (rank < 0 || rank > mod.fusionLimit) throw new Error(`${weapon.name}: invalid rank: ${name} R${rank}`);
        return { mod, rank };
    });
    return {
        entries,
        effects: entries.map(({ mod, rank }) => mod.effectsByRank[rank] ?? mod.effect),
    };
}

function capacityPlan(
    weapon: ReturnType<typeof withSelectedAttack>,
    entries: Array<{ mod: ModEntry; rank: number }>,
) {
    const slotCount = weapon.baseSlotCount;
    const defaults = [...weapon.polarities];
    while (defaults.length < slotCount) defaults.push("");
    const assigned = assignModsToSlots(entries.map(({ mod }) => mod), entries.map(({ rank }) => rank), defaults, slotCount, true);
    const polarityPlan = minimizePolaritiesByCapacity(
        defaults,
        assigned.slotMods,
        assigned.slotRanks,
        CAPACITY_CONFIG,
        [],
        undefined,
        MAX_FORMA,
    );
    const usedCapacity = assigned.slotMods.reduce((sum, mod, index) => mod
        ? sum + effectiveDrain(mod, polarityPlan.mainPolarities[index] ?? "", assigned.slotRanks[index])
        : sum, 0);
    const formaCount = countPolarityChanges(weapon.polarities, polarityPlan.mainPolarities);
    const uniqueNames = entries.map(({ mod }) => (mod.uniqueName ?? mod.name).toLowerCase());
    const incompatibilityGroups = entries.map(({ mod }) => mod.incompatibilityGroup).filter((group): group is string => !!group);
    const legal = fitsWithinCapacity(CAPACITY_CONFIG, polarityPlan.mainPolarities, assigned.slotMods, assigned.slotRanks)
        && formaCount <= MAX_FORMA
        && new Set(uniqueNames).size === uniqueNames.length
        && new Set(incompatibilityGroups).size === incompatibilityGroups.length;
    return { legal, usedCapacity, formaCount, polarities: polarityPlan.mainPolarities };
}

function score(
    weapon: ReturnType<typeof withSelectedAttack>,
    effects: ReturnType<typeof resolveBuild>["effects"],
    faction: string,
    target: Profile["target"],
) {
    const result = debugEvaluateExpectedEncounter(weapon, effects, faction, target, REALISTIC);
    return {
        finiteExpectedTtkSeconds: result.timeToKillSeconds,
        encounterDps: result.damagePerSecond,
        attacks: result.encounter?.attacks ?? null,
    };
}

const catalog = getWeaponCatalog();
const outputProfiles = [];
const selectedProfiles = PROFILES.filter((profile) =>
    !selectedWeapon || profile.name.toLowerCase() === selectedWeapon,
);
if (selectedProfiles.length === 0) throw new Error(`No comparison profile found for ${selectedWeapon}`);
for (const profile of selectedProfiles) {
    const targetFaction = factionOverride || (profile.name === "Acceltra Prime" ? "Corpus" : "Grineer");
    const target = { ...profile.target, ...targetOverrides };
    if (Object.keys(targetOverrides).length > 0) {
        target.description = `${targetFaction} audit target: ${target.health.toLocaleString("en-US")} Health / ` +
            `${target.shields.toLocaleString("en-US")} Shields / ${target.overguard.toLocaleString("en-US")} Overguard / ` +
            `${target.armor.toLocaleString("en-US")} Armor`;
    }
    const fixture: CapturedBuildFixture = profile.fixturePath
        ? JSON.parse(readFileSync(resolve("scripts/fixtures", profile.fixturePath), "utf8")) as CapturedBuildFixture
        : { weaponName: profile.name, underframeMods: profile.underframeMods ?? [] };
    const catalogWeapon = catalog.find((entry) => entry.name.toLowerCase() === profile.name.toLowerCase());
    if (!catalogWeapon || (fixture.weaponName && fixture.weaponName.toLowerCase() !== profile.name.toLowerCase())) {
        throw new Error(`Weapon mismatch for ${profile.name}: ${fixture.weaponName ?? "missing"}`);
    }
    const attackIndex = catalogWeapon.attacks.findIndex((attack) => attack.name === profile.attackName);
    if (attackIndex < 0) throw new Error(`${profile.name}: attack row missing: ${profile.attackName}`);
    const weapon = withSelectedAttack(catalogWeapon, attackIndex);
    const pool = filterBuilderExpertVariants(getModsForWeapon(weapon));
    const baseline = resolveBuild(weapon, pool, fixture.underframeMods);
    const baselineCapacity = capacityPlan(weapon, baseline.entries);
    const baselineScore = score(weapon, baseline.effects, targetFaction, target);
    const candidates = filterBuilderExpertVariants(getModsForWeapon(weapon));
    const startedAt = Date.now();
    const optimized = optimizeBuild(weapon, candidates, "timeToKill", weapon.baseSlotCount, {
        targetFaction,
        targetProfileOverride: target,
        conditionalState: REALISTIC,
        allowNonMaxRank: false,
        allowCatalyst: true,
        allowForma: true,
        maxFormaCount: MAX_FORMA,
        capacityConfig: CAPACITY_CONFIG,
        slotPolarities: weapon.polarities,
        defaultSlotPolarities: weapon.polarities,
        optimizeArcane: false,
        arcaneCandidates: [],
        optimizeExilus: false,
        buildForAttack: weapon.attacks[attackIndex] ?? null,
    });
    const optimizerElapsedMs = Date.now() - startedAt;
    const optimizedEntries = optimized.slots.flatMap((mod, index) => mod
        ? [{ mod, rank: optimized.slotRanks[index] ?? mod.fusionLimit }]
        : []);
    const optimizedMods = optimizedEntries.map(({ mod, rank }) => ({ name: mod.name, rank }));
    const optimizedUsedCapacity = optimized.slots.reduce((sum, mod, index) => mod
        ? sum + effectiveDrain(mod, optimized.slotPolarities[index] ?? "", optimized.slotRanks[index])
        : sum, 0);
    const optimizedFormaCount = countPolarityChanges(weapon.polarities, optimized.slotPolarities);
    const optimizedCapacity = {
        legal: optimized.capacityValid && optimizedFormaCount <= MAX_FORMA,
        usedCapacity: optimizedUsedCapacity,
        formaCount: optimizedFormaCount,
        polarities: optimized.slotPolarities,
    };
    const optimizedEffects = optimizedEntries.map(({ mod, rank }) => mod.effectsByRank[rank] ?? mod.effect);
    const optimizedScore = score(weapon, optimizedEffects, targetFaction, target);
    const baseTtk = baselineScore.finiteExpectedTtkSeconds;
    const candidateTtk = optimizedScore.finiteExpectedTtkSeconds;

    outputProfiles.push({
        weapon: profile.name,
        category: catalogWeapon.category,
        attack: profile.attackName,
        targetFaction,
        target,
        capturedTargetNote: Object.keys(targetOverrides).length > 0
            ? "The target above was set by this replay; the captured Underframe build may have been generated for another target."
            : profile.capturedTargetNote,
        underframeCaptureFixture: profile.fixturePath ?? "Embedded captured list from D25 Lex Prime replay.",
        underframeBuild: {
            mods: fixture.underframeMods,
            currentModelCapacity: baselineCapacity,
            currentModelExpectedTtk: baselineScore,
        },
        tennoHubCandidate: {
            mods: optimizedMods,
            currentModelCapacity: optimizedCapacity,
            currentModelExpectedTtk: optimizedScore,
            candidatesEvaluated: optimized.encounterCandidatesEvaluated,
            refined: optimized.encounterRefined,
            optimizerElapsedMs,
        },
        sameModelExpectedTtkReductionPercent: typeof baseTtk === "number" && typeof candidateTtk === "number" && baseTtk > 0
            ? (baseTtk - candidateTtk) / baseTtk * 100
            : null,
    });
}

const report = {
    method: {
        objective: "Tenno-Hub finite Expected TTK",
        conditionalState: "Realistic",
        capacity: "Eight standard slots, Catalyst, max-rank search, up to three Forma; Exilus and Arcanes off.",
        comparisonBoundary: "Captured Underframe mod lists and current Tenno-Hub candidates are both rescored by this same Tenno-Hub model on the target shown for each profile. Captures and candidate search may have different original targets. Underframe's Auto Build ranking objective is not assumed to match finite Expected TTK; these are build-choice signals, not native parity or broad superiority evidence.",
        profiles: outputProfiles,
    },
};
const output = JSON.stringify(report, null, 2);
console.log(output);
writeFileSync(resolve(outputPath), `${output}\n`, "utf8");
