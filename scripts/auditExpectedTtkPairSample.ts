import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { resolve } from "node:path";
import { filterBuilderExpertVariants, getModsForWeapon, getUnmodeledDamageEffectLines, type ModEntry } from "../src/domain/catalog/modCatalog";
import { getWeaponCatalog, getWeaponDisplayName, withSelectedAttack } from "../src/domain/catalog/weaponCatalog";
import { countPolarityChanges, fitsWithinCapacity } from "../src/domain/logic/capacityCalc";
import {
    assignModsToSlots,
    debugScoreExpectedEncounter,
    optimizeBuild,
    type TargetProfileOverride,
} from "../src/domain/logic/buildOptimizer";
import type { ConditionalState } from "../src/domain/logic/damageCalc";
import { STATUS_DAMAGE_TYPES, type StatusDamageType } from "../src/domain/logic/damageRuleset";

type Fixture = { category: string; weapon: string; attack: string; selection: "fixed" | "seeded" };
type ScoredBuild = { timeToKillSeconds: number | null; damagePerSecond: number };
type PlacedBuild = {
    mods: (ModEntry | null)[];
    ranks: number[];
    polarities: string[];

    removed: string[];
    added: string[];
};

function option(name: string, fallback: string): string {
    const prefix = `--${name}=`;
    return process.argv.find((argument) => argument.startsWith(prefix))?.slice(prefix.length) ?? fallback;
}

function integerOption(name: string, fallback: number, maximum: number): number {
    const value = Number(option(name, String(fallback)));
    if (!Number.isInteger(value) || value < 0 || value > maximum) {
        throw new Error(`--${name} must be an integer between 0 and ${maximum}`);
    }
    return value;
}

function numberOption(name: string, fallback: number): number {
    const value = Number(option(name, String(fallback)));
    if (!Number.isFinite(value) || value < 0) throw new Error(`--${name} must be a non-negative number`);
    return value;
}

function conditionalStateOption(): ConditionalState["mode"] {
    const state = option("state", "realistic");
    if (state !== "initial" && state !== "realistic" && state !== "fullyStacked") {
        throw new Error("--state must be initial, realistic, or fullyStacked");
    }
    return state;
}

function mulberry32(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        let value = state += 0x6d2b79f5;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

function combinations<T>(values: readonly T[], size: number): T[][] {
    const result: T[][] = [];
    const current: T[] = [];
    const visit = (start: number) => {
        if (current.length === size) {
            result.push([...current]);
            return;
        }
        const remaining = size - current.length;
        for (let index = start; index <= values.length - remaining; index++) {
            current.push(values[index]!);
            visit(index + 1);
            current.pop();
        }
    };
    if (Number.isInteger(size) && size > 0 && size <= values.length) visit(0);
    return result;
}

function combinationCount(valueCount: number, size: number): number {
    if (!Number.isInteger(valueCount) || !Number.isInteger(size) || size < 0 || size > valueCount) return 0;
    const reducedSize = Math.min(size, valueCount - size);
    let count = 1;
    for (let index = 1; index <= reducedSize; index++) {
        count = count * (valueCount - reducedSize + index) / index;
    }
    return Math.round(count);
}

/** Samples one uniform k-subset of [0, valueCount) with Floyd's algorithm. */
function sampleCombinationIndices(valueCount: number, size: number, random: () => number): number[] {
    if (!Number.isInteger(valueCount) || !Number.isInteger(size) || size <= 0 || size > valueCount) return [];
    const selected = new Set<number>();
    for (let value = valueCount - size; value < valueCount; value++) {
        const candidate = Math.floor(random() * (value + 1));
        selected.add(selected.has(candidate) ? value : candidate);
    }
    return [...selected].sort((left, right) => left - right);
}

function isFlawedVariant(path: string): boolean {
    return /\/beginner\//i.test(path) || /Beginner$/i.test(path);
}

function variantFamily(path: string): string {
    return path
        .replace(/\/(Beginner|Intermediate|Expert)\//g, "/")
        .replace(/(Beginner|Intermediate|Expert)$/g, "");
}

function better(candidate: ScoredBuild, incumbent: ScoredBuild): boolean {
    if (candidate.timeToKillSeconds !== null) {
        if (incumbent.timeToKillSeconds === null) return true;
        // Match the Expected TTK optimizer: once both builds kill, only a
        // shorter finite kill time is an improvement. DPS is a tie-breaker
        // only when neither build kills within the encounter cap.
        return candidate.timeToKillSeconds < incumbent.timeToKillSeconds - 1e-9;
    }
    return incumbent.timeToKillSeconds === null &&
        candidate.damagePerSecond > incumbent.damagePerSecond +
            Math.max(1e-9, Math.abs(incumbent.damagePerSecond) * 1e-12);
}

function formatBuild(mods: (ModEntry | null)[], ranks: number[]) {
    return mods.flatMap((mod, index) => mod
        ? [{ name: mod.name, rank: ranks[index] ?? mod.fusionLimit }]
        : []);
}

function runCorpus(): void {
    const seed = integerOption("seed", 20261117, 0xffffffff);
    const sampleCount = integerOption("samples", 1024, 100000);
    const swapSize = integerOption("swap-size", 2, 4);
    if (swapSize < 1) throw new Error("--swap-size must be 1, 2, 3, or 4");
    const stateMode = conditionalStateOption();
    const faction = option("faction", "Grineer");
    const target = {
        health: numberOption("health", 100000),
        shields: numberOption("shields", 0),
        overguard: numberOption("overguard", 0),
        armor: numberOption("armor", 3000),
    };
    if (sampleCount < 1) throw new Error("--samples must be at least 1");
    const corpusRunner = resolve("scripts/auditExpectedTtkCorpus.ts");
    const listed = spawnSync(process.execPath, [
        "--import", "tsx/esm", corpusRunner, `--seed=${seed}`, "--dry-run",
        `--faction=${faction}`, `--state=${stateMode}`,
        `--health=${target.health}`, `--shields=${target.shields}`,
        `--overguard=${target.overguard}`, `--armor=${target.armor}`,
    ], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
    if (listed.error) throw listed.error;
    if (listed.status !== 0) throw new Error(`Fixture listing failed: ${listed.stderr}`);
    const corpus = JSON.parse(listed.stdout) as {
        seed: number;
        randomGenerator: string;
        assumptions: Record<string, unknown>;
        fixtures: Fixture[];
    };

    if (process.argv.includes("--dry-run")) {
        console.log(JSON.stringify({
            seed,
            samplesPerFixture: sampleCount,
            assumptions: {
                ...corpus.assumptions,
                scoring: `exact finite Expected TTK for a seeded legal ${swapSize}-mod replacement sample around Auto Optimize's baseline`,
            },
            fixtureCount: corpus.fixtures.length,
            fixtures: corpus.fixtures.map((fixture, index) => ({
                ...fixture,
                sampleSeed: (seed + Math.imul(index + 1, 0x9e3779b9)) >>> 0,
            })),
        }, null, 2));
        return;
    }

    const results = [];
    const pairRunner = resolve("scripts/auditExpectedTtkPairSample.ts");
    for (const [index, fixture] of corpus.fixtures.entries()) {
        const fixtureSeed = (seed + Math.imul(index + 1, 0x9e3779b9)) >>> 0;
        const child = spawnSync(process.execPath, [
            "--import", "tsx/esm", pairRunner, "--worker",
            `--weapon=${fixture.weapon}`,
            `--attack=${fixture.attack}`,
            `--samples=${sampleCount}`,
            `--swap-size=${swapSize}`,
            `--seed=${fixtureSeed}`,
            `--state=${stateMode}`,
            `--faction=${faction}`,
            `--health=${target.health}`,
            `--shields=${target.shields}`,
            `--overguard=${target.overguard}`,
            `--armor=${target.armor}`,
        ], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
        if (child.error) throw child.error;
        if (child.status !== 0) {
            throw new Error(`${fixture.weapon} / ${fixture.attack} ${swapSize}-mod sample failed (exit ${child.status}): ${child.stderr}`);
        }
        const result = JSON.parse(child.stdout);
        results.push({ category: fixture.category, selection: fixture.selection, ...result });
        console.error(
            `[${index + 1}/${corpus.fixtures.length}] ${fixture.weapon} / ${fixture.attack}: ` +
            `${result.improvementsFound} sampled ${swapSize}-mod improvements in ${result.sampledLegalMoves} ` +
            `legal moves from ${result.rawProposalsExamined} raw tuples; best ${result.bestSampledTtkSeconds}s`,
        );
    }

    const output = JSON.stringify({
        seed,
        randomGenerator: "Mulberry32; fixture seeds are base seed plus Math.imul(index + 1, 0x9e3779b9), uint32",
        sampleMethod: `Uniform sampling without replacement over outgoing-${swapSize}-mod × incoming-eligible-pool-${swapSize}-mod tuples; incompatible or illegal tuples are rejected`,
        swapSize,
        samplesPerFixture: sampleCount,
        assumptions: {
            faction,
            target,
            state: stateMode,
            mainSlots: 8,
            catalyst: true,
            masteryRank: 30,
            formaLimit: 3,
            incomingRanks: "maximum rank",
            arcaneOptimization: false,
            exilusOptimization: false,
            moves: `replace exactly ${swapSize} installed mods with ${swapSize} distinct eligible full-catalog mods; reassign slots and allow up to three Forma`,
            score: "exact finite Expected TTK",
        },
        fixtureCount: corpus.fixtures.length,
        fixtures: corpus.fixtures,
        results,
    }, null, 2);
    const outputPath = process.argv.find((argument) => argument.startsWith("--output="))
        ?.slice("--output=".length);
    if (outputPath) writeFileSync(resolve(outputPath), `${output}\n`, "utf8");
    console.log(output);
}

function runFixture(): void {
    const weaponName = option("weapon", "");
    const attackName = option("attack", "");
    const faction = option("faction", "Grineer");
    const stateMode = conditionalStateOption();
    const seed = integerOption("seed", 0, 0xffffffff);
    const sampleCount = integerOption("samples", 1024, 100000);
    const swapSize = integerOption("swap-size", 2, 4);
    if (swapSize < 1) throw new Error("--swap-size must be 1, 2, 3, or 4");
    if (sampleCount < 1) throw new Error("--samples must be at least 1");
    const statusImmuneTypes = option("immune", "")
        .split(",")
        .map((type) => type.trim().toLowerCase())
        .filter((type): type is StatusDamageType => {
            if (!type) return false;
            if (!STATUS_DAMAGE_TYPES.includes(type as StatusDamageType)) {
                throw new Error(`Unsupported status immunity: ${type}`);
            }
            return true;
        });
    const target: TargetProfileOverride = {
        description: `Seeded full-pool legal ${swapSize}-mod replacement sample: ${faction}, ${numberOption("health", 100000)} Health / ${numberOption("shields", 0)} Shields / ${numberOption("overguard", 0)} Overguard / ${numberOption("armor", 3000)} Armor`,
        health: numberOption("health", 100000),
        shields: numberOption("shields", 0),
        overguard: numberOption("overguard", 0),
        armor: numberOption("armor", 3000),
        ...(statusImmuneTypes.length > 0 ? { statusImmuneTypes } : {}),
    };
    const slotCount = 8;
    const formaLimit = 3;
    const weapon = getWeaponCatalog().find((entry) =>
        entry.name === weaponName || getWeaponDisplayName(entry) === weaponName,
    );
    if (!weapon) throw new Error(`Weapon not found: ${weaponName}`);
    const attackIndex = weapon.attacks.findIndex((attack) => attack.name === attackName);
    if (attackIndex < 0) throw new Error(`Attack not found: ${weaponName} / ${attackName}`);
    const attack = weapon.attacks[attackIndex] ?? null;
    const scoringWeapon = withSelectedAttack(weapon, attackIndex);
    const conditionalState: ConditionalState = { mode: stateMode };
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

    const defaultPolarities = Array.from({ length: slotCount }, (_, index) => weapon.polarities[index] ?? "");
    const capacityConfig = {
        weaponRank: weapon.canOverLevel ? 40 : 30,
        hasCatalyst: true,
        masteryRank: 30,
        canOverLevel: weapon.canOverLevel,
    };
    const optimizerOptions = {
        targetFaction: faction,
        targetProfileOverride: target,
        conditionalState,
        buildForAttack: attack,
        capacityConfig,
        slotPolarities: defaultPolarities,
        defaultSlotPolarities: defaultPolarities,
        allowCatalyst: true,
        allowForma: true,
        maxFormaCount: formaLimit,
        optimizeExilus: false,
        optimizeArcane: false,
    };
    const baselineFixturePath = option("baseline-fixture", "").trim();
    let baselineEntries: Array<{ mod: ModEntry; rank: number }>;
    let baselineFormaUsed: number;
    let optimizerElapsedMs: number | null;
    let baselineSource: "currentOptimizer" | "savedCandidateFixture";
    if (baselineFixturePath) {
        const savedFixture = JSON.parse(readFileSync(resolve(baselineFixturePath), "utf8")) as {
            method?: {
                conditionalState?: string;
                profiles?: Array<{
                    weapon: string;
                    attack: string;
                    targetFaction: string;
                    target: { health: number; shields: number; overguard: number; armor: number };
                    tennoHubCandidate: { mods: Array<{ name: string; rank: number }> };
                }>;
            };
        };
        const savedProfile = savedFixture.method?.profiles?.find((profile) =>
            profile.weapon.toLowerCase() === weaponName.toLowerCase(),
        );
        if (!savedProfile) throw new Error(`Saved candidate missing for ${weaponName}`);
        if (savedProfile.attack !== attackName || savedProfile.targetFaction.toLowerCase() !== faction.toLowerCase()) {
            throw new Error("Saved candidate weapon attack or faction does not match the pair-sample options");
        }
        const targetKeys = ["health", "shields", "overguard", "armor"] as const;
        if (targetKeys.some((key) => Math.abs(savedProfile.target[key] - target[key]) > 1e-9)) {
            throw new Error("Saved candidate target pools do not match the pair-sample options");
        }
        if (savedFixture.method?.conditionalState &&
            savedFixture.method.conditionalState.toLowerCase().replace(/[^a-z]/g, "") !==
                stateMode.toLowerCase()) {
            throw new Error("Saved candidate conditionals do not match the pair-sample options");
        }
        baselineEntries = savedProfile.tennoHubCandidate.mods.map(({ name, rank }) => {
            const variants = candidates.filter((candidate) => candidate.name.toLowerCase() === name.toLowerCase());
            const mod = variants.find((candidate) =>
                !/\/(Beginner|Intermediate|Expert)\//i.test(candidate.path) &&
                !/(Beginner|Intermediate|Expert)$/i.test(candidate.path),
            ) ?? variants[0];
            if (!mod) throw new Error(`Saved candidate mod is unavailable: ${name}`);
            if (!Number.isInteger(rank) || rank < 0 || rank > mod.fusionLimit) {
                throw new Error(`Saved candidate rank is invalid for ${name}: ${rank}`);
            }
            return { mod, rank };
        });
        const assignment = assignModsToSlots(
            baselineEntries.map(({ mod }) => mod),
            baselineEntries.map(({ rank }) => rank),
            defaultPolarities,
            slotCount,
            true,
            formaLimit,
        );
        baselineFormaUsed = countPolarityChanges(defaultPolarities, assignment.resultPolarities);
        if (
            assignment.slotMods.filter(Boolean).length !== baselineEntries.length ||
            baselineFormaUsed > formaLimit ||
            !fitsWithinCapacity(capacityConfig, assignment.resultPolarities, assignment.slotMods, assignment.slotRanks)
        ) throw new Error("Saved candidate is not legal under the pair-sample slot/Forma budget");
        optimizerElapsedMs = null;
        baselineSource = "savedCandidateFixture";
    } else {
        const startedAt = performance.now();
        const optimized = optimizeBuild(weapon, candidates, "timeToKill", slotCount, optimizerOptions);
        optimizerElapsedMs = Math.round((performance.now() - startedAt) * 10) / 10;
        if (!optimized.capacityValid) throw new Error("Optimizer returned an illegal baseline build");
        baselineFormaUsed = countPolarityChanges(defaultPolarities, optimized.slotPolarities);
        baselineEntries = optimized.slots.flatMap((mod, index) => mod
            ? [{ mod, rank: optimized.slotRanks[index] ?? mod.fusionLimit }]
            : []);
        baselineSource = "currentOptimizer";
    }

    const scoreBuild = (mods: (ModEntry | null)[], ranks: number[]) => debugScoreExpectedEncounter(
        scoringWeapon,
        mods.map((mod, index) => mod
            ? mod.effectsByRank[ranks[index] ?? mod.fusionLimit] ?? mod.effect
            : null),
        faction,
        target,
        conditionalState,
    );
    const baseline = scoreBuild(
        baselineEntries.map(({ mod }) => mod),
        baselineEntries.map(({ rank }) => rank),
    );
    const random = mulberry32(seed);
    const baselineNames = new Set(baselineEntries.map(({ mod }) => mod.uniqueName));
    const outgoingSets = combinations(baselineEntries.map((_, index) => index), swapSize);
    const incomingCombinationCount = combinationCount(eligibleCandidates.length, swapSize);
    const rawProposalUniverse = outgoingSets.length * incomingCombinationCount;
    const sampledMoves: PlacedBuild[] = [];
    const seenRawProposals = new Set<string>();
    const seenBuilds = new Set<string>();
    let rawProposalsExamined = 0;

    // Randomly order the raw k-out/k-in tuples and accept legal results.
    // This is a uniform sample without replacement over legal tuples, without
    // enumerating and scoring the whole neighborhood.
    while (sampledMoves.length < sampleCount && seenRawProposals.size < rawProposalUniverse) {
        const outgoingIndex = Math.floor(random() * outgoingSets.length);
        const incomingIndices = sampleCombinationIndices(eligibleCandidates.length, swapSize, random);
        const rawKey = `${outgoingIndex}:${incomingIndices.join(",")}`;
        if (seenRawProposals.has(rawKey)) continue;
        seenRawProposals.add(rawKey);
        rawProposalsExamined++;

        const outgoingIndices = outgoingSets[outgoingIndex];
        if (!outgoingIndices || incomingIndices.length !== swapSize) continue;
        const outgoingIndexSet = new Set(outgoingIndices);
        const retained = baselineEntries.filter((_, index) => !outgoingIndexSet.has(index));
        const incoming = incomingIndices.map((index) => eligibleCandidates[index]);
        if (incoming.some((mod) => !mod || baselineNames.has(mod.uniqueName))) continue;
        const incomingMods = incoming as ModEntry[];

        const selected = [...retained.map(({ mod }) => mod), ...incomingMods];
        const uniqueNames = new Set(selected.map((mod) => mod.uniqueName));
        if (uniqueNames.size !== selected.length) continue;
        const incompatibilityGroups = selected.flatMap((mod) => mod.incompatibilityGroup
            ? [mod.incompatibilityGroup]
            : []);
        if (new Set(incompatibilityGroups).size !== incompatibilityGroups.length) continue;

        const selectedRanks = [
            ...retained.map(({ rank }) => rank),
            ...incomingMods.map((mod) => mod.fusionLimit),
        ];
        const assigned = assignModsToSlots(selected, selectedRanks, defaultPolarities, slotCount, true, formaLimit);
        if (assigned.slotMods.filter(Boolean).length !== selected.length) continue;
        const formaUsed = countPolarityChanges(defaultPolarities, assigned.resultPolarities);
        if (formaUsed > formaLimit) continue;
        if (!fitsWithinCapacity(capacityConfig, assigned.resultPolarities, assigned.slotMods, assigned.slotRanks)) continue;

        const signature = assigned.slotMods.map((mod, index) => mod
            ? `${mod.uniqueName}@${assigned.slotRanks[index]}`
            : "_").join("|");
        if (seenBuilds.has(signature)) continue;
        seenBuilds.add(signature);
        sampledMoves.push({
            mods: assigned.slotMods,
            ranks: assigned.slotRanks,
            polarities: assigned.resultPolarities,
            removed: outgoingIndices.map((index) => baselineEntries[index]?.mod.name ?? ""),
            added: incomingMods.map((mod) => mod.name),
        });
    }

    if (sampledMoves.length === 0) throw new Error(`No legal ${swapSize}-mod replacement candidates were generated`);
    const scored = sampledMoves.map((proposal) => ({ ...proposal, score: scoreBuild(proposal.mods, proposal.ranks) }));
    const improvements = scored.filter(({ score }) => better(score!, baseline)).sort((left, right) =>
        better(left.score!, right.score!) ? -1 : better(right.score!, left.score!) ? 1 : 0,
    );
    const best = [...scored].sort((left, right) =>
        better(left.score!, right.score!) ? -1 : better(right.score!, left.score!) ? 1 : 0,
    )[0]!;
    const maximumDpsSample = scored.reduce((bestSoFar, candidate) =>
        candidate.score!.damagePerSecond > bestSoFar.score!.damagePerSecond
            ? candidate
            : bestSoFar,
    );
    const bestFormaUsed = countPolarityChanges(defaultPolarities, best.polarities);
    const bestCapacityLegal = fitsWithinCapacity(
        capacityConfig,
        best.polarities,
        best.mods,
        best.ranks,
    ) && bestFormaUsed <= formaLimit;

    const output = JSON.stringify({
        weapon: getWeaponDisplayName(weapon),
        attack: attack.name,
        faction,
        target,
        conditionalState: stateMode,
        baselineSource,
        seed,
        candidatePool: candidates.length,
        eligibleFullPoolCandidates: eligibleCandidates.length,
        swapSize,
        optimizerBuild: baselineEntries.map(({ mod, rank }) => ({ name: mod.name, rank })),
        optimizerTtkSeconds: baseline.timeToKillSeconds,
        optimizerDps: baseline.damagePerSecond,
        optimizerFormaUsed: baselineFormaUsed,
        optimizerElapsedMs,
        rawProposalUniverse,
        rawProposalsExamined,
        rawProposalCoveragePercent: Math.round((rawProposalsExamined / rawProposalUniverse) * 100000) / 1000,
        requestedSample: sampleCount,
        sampledLegalMoves: sampledMoves.length,
        ...(swapSize === 2 ? { sampledLegalPairs: sampledMoves.length } : {}),
        legalAcceptanceRatePercent: Math.round((sampledMoves.length / rawProposalsExamined) * 100000) / 1000,
        improvementsFound: improvements.length,
        bestSampledTtkSeconds: best.score?.timeToKillSeconds ?? null,
        bestSampledDps: best.score?.damagePerSecond ?? null,
        maximumSampledDps: maximumDpsSample.score!.damagePerSecond,
        maximumDpsSampleTtkSeconds: maximumDpsSample.score!.timeToKillSeconds,
        bestSampledRemovedMods: best.removed,
        bestSampledAddedMods: best.added,
        bestSampledBuild: {
            mods: formatBuild(best.mods, best.ranks),
            formaUsed: bestFormaUsed,
            capacityLegal: bestCapacityLegal,
        },
        topImprovements: improvements.slice(0, 10).map((entry) => ({
            removedMods: entry.removed,
            addedMods: entry.added,
            ttkSeconds: entry.score?.timeToKillSeconds ?? null,
            dps: entry.score?.damagePerSecond ?? null,
            build: formatBuild(entry.mods, entry.ranks),
            formaUsed: countPolarityChanges(defaultPolarities, entry.polarities),
            capacityLegal: fitsWithinCapacity(
                capacityConfig,
                entry.polarities,
                entry.mods,
                entry.ranks,
            ) && countPolarityChanges(defaultPolarities, entry.polarities) <= formaLimit,
        })),
    }, null, 2);
    const outputPath = process.argv.find((argument) => argument.startsWith("--output="))
        ?.slice("--output=".length);
    if (outputPath) writeFileSync(resolve(outputPath), `${output}\n`, "utf8");
    console.log(output);
}

if (process.argv.includes("--worker")) runFixture();
else runCorpus();
