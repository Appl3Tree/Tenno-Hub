import { getWeaponCatalog } from "../src/domain/catalog/weaponCatalog";
import { filterBuilderExpertVariants, getModsForWeapon } from "../src/domain/catalog/modCatalog";
import {
    debugEvaluateExpectedEncounter, debugEvaluateFixedWindowDps, debugGetOptimizerCandidates,
    getBeamStateSignature, isFiniteObjectiveBetter, minimizePolaritiesByCapacity, optimizeBuildCore,
} from "../src/domain/logic/buildOptimizerCore";
import { computeCapacity, countPolarityChanges } from "../src/domain/logic/capacityCalc";
import type { ModEntry } from "../src/domain/catalog/modCatalog";

const goal = process.argv[2] === "windowDps" ? "windowDps" : "timeToKill";
const weaponName = process.argv[3] ?? "Braton Prime";
const weapon = getWeaponCatalog().find((entry) => entry.name === weaponName);
if (!weapon) throw new Error(`Unknown weapon: ${weaponName}`);
const pool = filterBuilderExpertVariants(getModsForWeapon(weapon));
const lockNames = weaponName === "Lex Prime" ? ["Hornet Strike", "Barrel Diffusion"]
    : weaponName === "Gram Prime" ? ["Pressure Point", "Fury"] : ["Serration", "Split Chamber"];
const locked = lockNames.map((name) => {
    const mod = pool.filter((entry) => entry.name === name).sort((a, b) => b.fusionLimit - a.fusionLimit)[0];
    if (!mod) throw new Error(`Missing locked mod: ${name}`);
    return mod;
});
const options = {
    targetFaction: "Corpus",
    targetProfileOverride: { health: 2e6, shields: 5e5, overguard: 5e5, armor: 300 },
    conditionalState: { mode: "realistic" as const },
    capacityConfig: { weaponRank: 30, hasCatalyst: true, masteryRank: 30, canOverLevel: false },
    slotPolarities: weapon.polarities, defaultSlotPolarities: weapon.polarities,
    allowForma: true, maxFormaCount: 3,
    lockedSlots: [...locked, ...Array<ModEntry | null>(6).fill(null)],
    lockedSlotRanks: locked.map((mod) => mod.fusionLimit),
    lockedSlotMask: [true, true, ...Array<boolean>(6).fill(false)],
    optimizeArcane: false, optimizeExilus: false,
};
function evaluate(slots: (ModEntry | null)[], ranks: number[]) {
    const effects = slots.map((mod, index) => mod ? mod.effectsByRank[ranks[index]] ?? mod.effect : null);
    if (goal === "timeToKill") {
        const result = debugEvaluateExpectedEncounter(weapon!, effects, options.targetFaction,
            options.targetProfileOverride, options.conditionalState);
        return { score: result.damagePerSecond, timeToKillSeconds: result.timeToKillSeconds };
    }
    const result = debugEvaluateFixedWindowDps(weapon!, effects, options.targetFaction,
        options.targetProfileOverride, options.conditionalState, null, { includeStrictWindowBreakdown: true });
    return { score: result.strictWindowBreakdown?.damagePerSecond ?? 0, timeToKillSeconds: result.timeToKillSeconds };
}
const start = performance.now();
const result = optimizeBuildCore(weapon, pool, goal, 8, options);
const baseline = evaluate(result.slots, result.slotRanks);
const searchSeconds = (performance.now() - start) / 1000;
if (!result.capacityValid || locked.some((mod, index) =>
    result.slots[index]?.uniqueName !== mod.uniqueName || result.slotRanks[index] !== mod.fusionLimit
)) throw new Error("Invalid result or changed locked slot");
let best = baseline;
let change = "";
let checked = 0;
const seen = new Set<string>();
function inspect(slots: (ModEntry | null)[], ranks: number[], label: string) {
    const layout = minimizePolaritiesByCapacity(weapon!.polarities, slots, ranks, options.capacityConfig,
        [], undefined, options.maxFormaCount, options.lockedSlotMask).mainPolarities;
    if (computeCapacity(options.capacityConfig, layout.map((polarity) => ({ polarity })), slots, ranks).overCapacity) return;
    const key = getBeamStateSignature(slots, ranks, true);
    if (seen.has(key)) return;
    seen.add(key);
    const value = evaluate(slots, ranks);
    checked++;
    if (isFiniteObjectiveBetter(goal, value, best)) { best = value; change = label; }
}
for (let index = 2; index < 8; index++) {
    for (let other = index + 1; other < 8; other++) {
        const slots = [...result.slots], ranks = [...result.slotRanks];
        [slots[index], slots[other]] = [slots[other], slots[index]];
        [ranks[index], ranks[other]] = [ranks[other], ranks[index]];
        inspect(slots, ranks, `swap ${index}/${other}`);
    }
}
const candidates = debugGetOptimizerCandidates(weapon, pool, goal, options);
for (let index = 2; index < 8; index++) {
    for (const candidate of [null, ...candidates]) {
        const mod = candidate?.mod ?? null;
        if (mod && result.slots.some((entry, other) =>
            other !== index && entry && (entry.uniqueName === mod.uniqueName || entry.incompatibilityGroup === mod.incompatibilityGroup)
        )) continue;
        const slots = [...result.slots], ranks = [...result.slotRanks];
        slots[index] = mod; ranks[index] = candidate?.rank ?? 0;
        inspect(slots, ranks, `${index}: ${mod?.name ?? "empty"}`);
    }
}
console.log(JSON.stringify({ weaponName, goal, baseline, best, change, checked, searchSeconds,
    elapsedSeconds: (performance.now() - start) / 1000,
    forma: countPolarityChanges(weapon.polarities, result.slotPolarities),
    slots: result.slots.map((mod, index) => mod ? `${mod.name} R${result.slotRanks[index]}` : null),
    evaluated: result.encounterCandidatesEvaluated }));
