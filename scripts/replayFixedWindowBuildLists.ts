import { readFile } from "node:fs/promises";
import { getWeaponCatalog, getWeaponDisplayName } from "../src/domain/catalog/weaponCatalog";
import { withSelectedAttack } from "../src/domain/catalog/weaponRules";
import { filterBuilderExpertVariants, getModsForWeapon } from "../src/domain/catalog/modCatalog";
import { assignModsToSlots, debugEvaluateFixedWindowDps } from "../src/domain/logic/buildOptimizerCore";
import { countPolarityChanges, effectiveDrain, fitsWithinCapacity } from "../src/domain/logic/capacityCalc";

function option(name: string, fallback?: string): string {
    const value = process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
    if (value === undefined) throw new Error(`--${name} is required`);
    return value;
}

function numberOption(name: string, fallback: string): number {
    const value = Number(option(name, fallback));
    if (!Number.isFinite(value) || value < 0) throw new Error(`Invalid --${name}`);
    return value;
}

const fixture = JSON.parse(await readFile(option("fixture"), "utf8")) as {
    fixture: { weapon: string; attack: string; faction: string };
    baseline: { requestedMods: Array<{ name: string; rank: number }> };
    tennoHubOptimizerBaseline: { mods: Array<{ name: string; rank: number }> };
};
const entry = getWeaponCatalog().find((weapon) => getWeaponDisplayName(weapon) === fixture.fixture.weapon);
if (!entry) throw new Error("Weapon not found");
const attackIndex = entry.attacks.findIndex((attack) => attack.name === fixture.fixture.attack);
if (attackIndex < 0) throw new Error("Attack not found");
const weapon = withSelectedAttack(entry, attackIndex);
const pool = filterBuilderExpertVariants(getModsForWeapon(weapon));
const target = {
    description: "Fixed-list replay target",
    health: numberOption("health", "2100000000"),
    shields: numberOption("shields", "0"),
    overguard: numberOption("overguard", "0"),
    armor: numberOption("armor", "2700"),
};
const config = {
    weaponRank: weapon.canOverLevel ? 40 : 30,
    hasCatalyst: true,
    masteryRank: 30,
    canOverLevel: weapon.canOverLevel,
};
for (const [label, requests] of [
    ["underframe", fixture.baseline.requestedMods],
    ["tennoHubPrevious", fixture.tennoHubOptimizerBaseline.mods],
] as const) {
    const mods = requests.map(({ name }) => {
        const mod = pool.find((candidate) => candidate.name.toLowerCase() === name.toLowerCase());
        if (!mod) throw new Error(`Missing mod: ${name}`);
        return mod;
    });
    const placement = assignModsToSlots(mods, requests.map(({ rank }) => rank), weapon.polarities, 8, true, 3);
    const effects = placement.slotMods.map((mod, index) => mod
        ? mod.effectsByRank[placement.slotRanks[index] ?? mod.fusionLimit] ?? mod.effect : null);
    const result = debugEvaluateFixedWindowDps(
        weapon, effects, fixture.fixture.faction, target, { mode: "realistic" }, null,
        { includeStrictWindowBreakdown: true },
    );
    console.log(JSON.stringify({
        label, requests, strictDps: result.strictWindowBreakdown?.damagePerSecond,
        capacity: placement.slotMods.reduce((sum, mod, index) => sum + (mod
            ? effectiveDrain(mod, placement.resultPolarities[index] ?? "", placement.slotRanks[index] ?? mod.fusionLimit) : 0), 0),
        forma: countPolarityChanges(weapon.polarities, placement.resultPolarities),
        legal: placement.slotMods.filter(Boolean).length === requests.length &&
            fitsWithinCapacity(config, placement.resultPolarities, placement.slotMods, placement.slotRanks),
    }));
}
