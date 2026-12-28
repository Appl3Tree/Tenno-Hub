import { createElement } from "react";
import { POL_FILE, usesHitTerminology } from "./modBuilderExport";
import { getFactionFocusOptions, getTargetProfileAssumptions, type TargetProfileOverride } from "../../domain/logic/buildOptimizer";
import { withoutBurstOnlyConditionalAssumptions, type ConditionalState, type HitLocationDamageProfile } from "../../domain/logic/damageCalc";
import { type EnemyScalingFaction } from "../../domain/logic/enemyScaling";
import { type IncarnonTier, resolveIncarnonState } from "../../domain/catalog/incarnonCatalog";
import { normalizeStancePolarity, supportsStanceLikeMods, withSelectedAttack, type WeaponCategory, type WeaponEntry } from "../../domain/catalog/weaponCatalog";
import { type ModEntry, type ModEffect } from "../../domain/catalog/modCatalog";
import { type CustomRivenRecord } from "../../domain/rivens";
import { type SavedBuild } from "../../domain/models/userState";
import { computeCapacity, type CapacityConfig } from "../../domain/logic/capacityCalc";
export function getTargetHitLocationProfile(
    targetFaction: string,
    targetProfileOverride?: TargetProfileOverride | null,
): HitLocationDamageProfile {
    const target = getTargetProfileAssumptions(targetFaction, targetProfileOverride);
    return {
        headshotRate: target.headshotHitRate,
        headshotMultiplier: target.headshotMultiplier,
        criticalHeadshotMultiplier: target.criticalHeadshotMultiplier,
        headIsWeakPoint: target.headIsWeakPoint,
    };
}

export function hasBurstOnlyConditionalAssumption(state: ConditionalState | undefined): boolean {
    return withoutBurstOnlyConditionalAssumptions(state) !== state;
}

// ── Polarity icons ────────────────────────────────────────────────────────────

export const _polImgs = import.meta.glob<string>("../../assets/polarities/*.svg", {
    eager: true, query: "?url", import: "default",
});

// ── Status/damage-type icons ──────────────────────────────────────────────────

export const _statusImgs = import.meta.glob<string>("../../assets/statuses/*.png", {
    eager: true, query: "?url", import: "default",
});
export const _STATUS_FILE_MAP: Record<string, string> = {
    slash:       "SlashSymbol",
    impact:      "ImpactSymbol",
    puncture:    "PunctureSymbol",
    heat:        "HeatSymbol",
    cold:        "ColdSymbol",
    electricity: "ElectricitySymbol",
    toxin:       "ToxinSymbol",
    blast:       "BlastSymbol",
    radiation:   "RadiationSymbol",
    gas:         "GasSymbol",
    magnetic:    "MagneticSymbol",
    viral:       "ViralSymbol",
    corrosive:   "CorrosiveSymbol",
    void:        "VoidSymbol",
};
export const DAMAGE_TYPE_ICON: Record<string, string> = {};
for (const [path, url] of Object.entries(_statusImgs)) {
    const base = path.split("/").pop()!.replace(".png", "");
    for (const [dmgType, file] of Object.entries(_STATUS_FILE_MAP)) {
        if (base === file) DAMAGE_TYPE_ICON[dmgType] = url as string;
    }
}
export const COMBINED_ELEMENT_PARENTS: Record<string, [string, string]> = {
    blast:     ["heat", "cold"],
    radiation: ["heat", "electricity"],
    gas:       ["heat", "toxin"],
    magnetic:  ["cold", "electricity"],
    viral:     ["cold", "toxin"],
    corrosive: ["electricity", "toxin"],
};
export const BEAST_CLAW_CONDITIONING_WIKI_URL: Record<"impact" | "puncture" | "slash", string> = {
    impact: "https://wiki.warframe.com/w/Brute_Conditioning",
    puncture: "https://wiki.warframe.com/w/Disabling_Conditioning",
    slash: "https://wiki.warframe.com/w/Precision_Conditioning",
};
export const BEAST_CLAW_ELEMENTAL_CONVERSION_WIKI_URL: Record<"heat" | "cold" | "electricity" | "toxin", string> = {
    heat: "https://wiki.warframe.com/w/Burning_Claws",
    cold: "https://wiki.warframe.com/w/Chilling_Claws",
    electricity: "https://wiki.warframe.com/w/Shocking_Claws",
    toxin: "https://wiki.warframe.com/w/Sepsis_Claws",
};

export const POL_IMG: Record<string, string> = {};
for (const [p, url] of Object.entries(_polImgs)) {
    POL_IMG[p.split("/").pop()!.replace(".svg", "").toLowerCase()] = url as string;
}
export function PolarityIcon({ polarity, className = "w-4 h-4" }: { polarity: string; className?: string }) {
    const src = POL_IMG[POL_FILE[polarity] ?? ""] ?? null;
    if (!src) {
        return createElement("span", { className: "text-[color:var(--wf-text-disabled)] text-[10px]" }, "○");
    }
    return createElement("img", {
        src,
        alt: polarity,
        className,
        style: { filter: "brightness(0) invert(1) opacity(0.65)" },
    });
}

// ── Constants ─────────────────────────────────────────────────────────────────

export const SLOT_COUNT = 8;
export const INCARNON_TIER_ORDER: IncarnonTier[] = [1, 2, 3, 4, 5];
export const INCARNON_TIER_LABELS: Record<IncarnonTier, string> = {
    1: "I",
    2: "II",
    3: "III",
    4: "IV",
    5: "V",
};
export const INCARNON_PATH_REFINEMENT_LIMIT = 2;
export const WEAPON_FILTER_OPTIONS: Array<{ value: WeaponCategory | "All"; label: string; compactLabel?: string }> = [
    { value: "All", label: "All Weapons", compactLabel: "All" },
    { value: "Primary", label: "Primary" },
    { value: "Secondary", label: "Secondary" },
    { value: "Melee", label: "Melee" },
    { value: "Arch-Gun", label: "Arch Gun" },
    { value: "Arch-Melee", label: "Arch Melee" },
    { value: "Companion", label: "Companion" },
];
export const FACTIONS = getFactionFocusOptions();
export const ENEMY_SCALING_FACTIONS: Array<{ label: string; value: EnemyScalingFaction }> = [
    { label: "Grineer", value: "grineer" },
    { label: "Corpus", value: "corpus" },
    { label: "Infested", value: "infested" },
    { label: "Corrupted / Orokin", value: "corrupted" },
    { label: "Murmur", value: "murmur" },
    { label: "Sentient", value: "sentient" },
    { label: "Anarchs", value: "anarchs" },
    { label: "Unaffiliated", value: "unaffiliated" },
    { label: "Techrot", value: "techrot" },
];
export const VALENCE_ELEMENTS = [
    { key: "impact", label: "Impact" },
    { key: "heat", label: "Heat" },
    { key: "cold", label: "Cold" },
    { key: "electricity", label: "Electricity" },
    { key: "toxin", label: "Toxin" },
    { key: "magnetic", label: "Magnetic" },
    { key: "radiation", label: "Radiation" },
] as const;
export type ValenceElement = typeof VALENCE_ELEMENTS[number]["key"];
export const POLARITY_OPTS = [
    { key: "",        label: "None"    },
    { key: "madurai", label: "Madurai" },
    { key: "naramon", label: "Naramon" },
    { key: "vazarin", label: "Vazarin" },
    { key: "zenurik", label: "Zenurik" },
    { key: "unairu",  label: "Unairu"  },
    { key: "penjaga", label: "Penjaga" },
    { key: "umbra",   label: "Umbra"   },
];
export const STATUS_TIPS: Record<string, string> = {
    impact:      "Stagger (6s; 5 stacks max): repeat procs lengthen the stagger; Ospreys, bosses, and Tenno are immune to it. On heavy, Mercy-eligible units, each stack adds 8 percentage points to the Mercy health threshold (up to +40% / 80% total; Corpus/Eximus with all Shields removed can reach 100%). The panel reports only the mean-field bonus; it does not identify eligible or immune enemies or simulate Mercy outcomes, and the optimizer does not score this utility.",
    puncture:    "Weakened (10s; normally 5 stacks): the target's attacks deal 40% less damage at 1 stack, then 10 percentage points less per added stack (80% at 5). Subsequent weapon hits against it gain +5 percentage points Critical Chance per stack (up to +25%), additive after mods; Area-of-Effect damage and Warframe abilities do not get this bonus. The status panel displays the expected enemy-damage reduction, but no enemy attacks or defensive outcome are simulated and the optimizer does not score it. The crit bonus is omitted only for attacks explicitly marked as AoE, so unclassified rows may be uncertain. Overguarded VIPs cap at 3 stacks; select the Overguarded VIP option in custom target settings to apply the Wiki-documented 3-stack cap.",
    slash:       "Bleed: Deals 35% base damage/sec over 6s, ignoring armor. Each proc is independent — multiple stacks deal multiple simultaneous DoTs.",
    heat:        "Ignite: Deals 50% base damage/sec as Heat DoT over 6s after a 1s delay and gradually strips up to 50% armor over 2s. Panic duration depends on enemy type (about 4s for humanoids, 3s for most Infested, and 2s for MOAs/Chargers); Ospreys, bosses, Tenno, and enemies with active Overguard are immune to the crowd control. Applying Heat again reapplies panic, and breaking Overguard triggers it even without a new Heat proc. This target-dependent utility is not included in the optimizer score.",
    cold:        "Freeze (10 stacks max): −50% movement/fire/attack speed. Each extra stack adds −5% slow (max −90% at 9 stacks). At 10 stacks: enemy freezes solid for 3s, shields stop recharging, +1.0 crit multiplier bonus.",
    electricity: "Tesla Chain: Deals 50% base damage/sec as Electricity to enemies within 3m. Stuns primary target for 3s.",
    toxin:       "Poison: Deals 50% base damage/sec as Toxin DoT over 6s. Bypasses shields — damage goes directly to health.",
    blast:       "Detonate (10 stacks max): Each stack explodes after 1.5s for 30% base damage. At 10 stacks or on death: explosion hits all enemies within 5m for 300% × stacks. Removed the old 'inaccuracy' effect.",
    corrosive:   "Corrosion (10 stacks max): Removes 26% armor on first stack, then 6% per additional stack — max 80% armor stripped at 10 stacks. Lasts 8s per stack.",
    gas:         "Gas Cloud: Deals 50% base damage/sec as Gas DoT in a 3m radius (up to 6m at 10 stacks). Stacks increase radius by 0.3m each.",
    magnetic:    "Disrupt (10 stacks max): Amplifies damage to Shields/Overguard by 100% (first stack), +25% each subsequent stack (max +325%). Stops shield regen. On shield break: deals Electricity damage equal to 3% of max shields per stack.",
    radiation:   "Confusion (10 stacks max): Enemy attacks closest ally, receives +100% friendly-fire damage (first stack), +50% per additional stack (max +550% at 10). Lasts 12s per stack.",
    viral:       "Virus (10 stacks max): Amplifies damage to health by 100% (first stack), +25% each subsequent stack (max +325%). Lasts 6s per stack.",
    void:        "Bullet Attract: Void effects can create a bullet attractor effect on the target.",
    tau:         "Status Vulnerability: Tau effects increase the target's vulnerability to status.",
    true:        "True Damage: Direct damage that bypasses normal mitigation rules.",
};
export const BASIC_STAT_TOOLTIPS: Record<string, string> = {
    attackSpeed: "Modifies how fast the attack animation plays. Actual attacks per second vary by weapon type and stance.",
    fireRate: "Maximum number of discrete attack events or damage instances performed per second.",
    magazine: "The number of uses available before a reload or refill is required. Weapons without an explicit magazine are shown here as infinite.",
    reload: "The time spent replenishing the weapon's available uses, determined by its reload animation speed and any reload speed modifiers.",
    multishot: "The number of damage instances created by a single attack input without consuming additional ammo or uses. Each instance rolls crit and status independently.",
    burstDps: "Burst DPS is a Tenno Hub derived stat: expected damage per second under continuous firing with no reload downtime.",
    sustainedDps: "Sustained DPS is a Tenno Hub derived stat: expected damage per second after accounting for reload downtime where applicable.",
    criticalChance: "Chance that an attack becomes a critical hit. At 50%, about half of hits crit. At 100%, every hit is at least a yellow crit. Above 100%, the extra amount becomes a chance for a stronger crit tier: 125% means every hit is yellow and 25% become orange; 250% means every hit is orange and 50% become red.",
    criticalDamage: "Damage multiplier used when a hit crits. A yellow crit uses the listed multiplier, so 2.0x means double damage and 3.0x means triple. Orange and red crits are stronger tiers: orange uses 1 + 2 × (crit multiplier - 1), and red uses 1 + 3 × (crit multiplier - 1).",
    statusChance: "The probability that each hit inflicts a status effect. Values over 100% can apply multiple status effects in one hit.",
    totalDamage: "Unquantized Arsenal Total Damage after damage construction and multishot, before crit weighting. Modeled unique damage bonuses on generated projectiles are included; quantized per-projectile direct damage is shown separately.",
};

export function describeMultishot(multishot: number) {
    const guaranteed = Math.floor(multishot);
    const extraChance = Math.max(0, multishot - guaranteed);
    if (multishot <= 1) return `This attack currently creates ${multishot.toFixed(2)} damage instances on average, so there are no additional guaranteed instances beyond the base hit.`;
    if (extraChance <= 0.0001) return `This attack currently creates ${guaranteed} damage instances every time. Each instance rolls critical hits and status independently.`;
    return `This attack currently creates ${guaranteed} guaranteed damage instance${guaranteed === 1 ? "" : "s"} with a ${(extraChance * 100).toFixed(1)}% chance to create one more. Each instance rolls critical hits and status independently.`;
}

export function describeStatusChance(statusChance: number) {
    if (statusChance < 1) {
        return `Each damage instance currently has a ${(statusChance * 100).toFixed(1)}% chance to apply a status effect.`;
    }
    const guaranteed = Math.floor(statusChance);
    const extraChance = statusChance - guaranteed;
    if (extraChance <= 0.0001) {
        return `Each damage instance currently applies ${guaranteed} guaranteed status effect${guaranteed === 1 ? "" : "s"}.`;
    }
    return `Each damage instance currently applies ${guaranteed} guaranteed status effect${guaranteed === 1 ? "" : "s"} with a ${(extraChance * 100).toFixed(1)}% chance to apply one additional status effect.`;
}

export function describeCritChance(critChance: number) {
    if (critChance < 1) {
        return `Each damage instance currently has a ${(critChance * 100).toFixed(1)}% chance to be a yellow crit and a ${((1 - critChance) * 100).toFixed(1)}% chance to stay non-critical.`;
    }
    if (critChance < 2) {
        return `Every damage instance is currently at least a yellow crit, with a ${((critChance - 1) * 100).toFixed(1)}% chance to upgrade to an orange crit.`;
    }
    if (critChance < 3) {
        return `Every damage instance is currently at least an orange crit, with a ${((critChance - 2) * 100).toFixed(1)}% chance to upgrade to a red crit.`;
    }
    return `Every damage instance is currently at least a red crit, with a ${((critChance - Math.floor(critChance)) * 100).toFixed(1)}% chance to upgrade to the next crit tier.`;
}

export function describeCritMultiplier(critChance: number, critMultiplier: number) {
    const yellow = critMultiplier;
    const orange = 1 + 2 * (critMultiplier - 1);
    const red = 1 + 3 * (critMultiplier - 1);
    if (critChance < 1) {
        return `A yellow crit currently deals ${yellow.toFixed(2)}x normal damage. Because crit chance is below 100%, only some hits receive that multiplier.`;
    }
    if (critChance < 2) {
        return `A yellow crit currently deals ${yellow.toFixed(2)}x normal damage. Since every hit is at least yellow, that is your baseline crit multiplier, and upgraded orange crits deal ${orange.toFixed(2)}x damage.`;
    }
    return `Orange crits currently deal ${orange.toFixed(2)}x normal damage, and red crits deal ${red.toFixed(2)}x.`;
}
export const EMPTY_SAVED_BUILDS: SavedBuild[] = [];
export const EMPTY_COUNTS: Record<string, number> = {};
export const EMPTY_MOD_RANKS: Record<string, number> = {};
export const EMPTY_MOD_RANK_COUNTS: Record<string, Record<string, number>> = {};
export const EMPTY_MOD_UNKNOWN_RANK_COUNTS: Record<string, number> = {};
export const EMPTY_ARCANE_RANKS: Record<string, Record<string, number>> = {};
export const EMPTY_CUSTOM_RIVENS: CustomRivenRecord[] = [];

// ── Helpers ──────────────────────────────────────────────────────────────────

export function describeLastShotMagazineInactiveReason(reason: string): string {
    switch (reason) {
        case "base-magazine-under-six":
            return "the weapon's base magazine capacity is below 6";
        case "continuous-weapon":
            return "Synth Charge does not affect continuous attacks in this model";
        case "unmodeled-reload-grenade":
            return "the Catabolyst reload-grenade exception is not modeled";
        case "incarnon-attack":
            return "Synth Charge does not affect Incarnon attacks";
        case "exalted-weapon":
            return "Synth Charge does not affect Exalted weapons";
        case "infinite-ammo":
            return "the selected condition assumes the magazine never empties";
        case "one-attack-per-magazine":
            return "this attack consumes the whole magazine in one attack";
        default:
            return "the selected attack does not meet the modeled requirements";
    }
}
export function uid() { return Math.random().toString(36).slice(2, 10); }
export function displayMagazineValue(weapon: WeaponEntry, magazineSize: number) {
    return weapon.hasExplicitMagazineSize ? String(magazineSize) : "∞";
}

export function actionUnitLabel(category: WeaponCategory) {
    return usesHitTerminology(category) ? "hit" : "shot";
}

export function normalizeBuilderModPath(path: string): string {
    return path
        .replace(/\/(Beginner|Intermediate|Expert)\//g, "/")
        .replace(/(Beginner|Intermediate|Expert)$/g, "");
}

export function isBuilderBeginnerPath(path: string): boolean {
    return /\/beginner\//i.test(path) || /Beginner$/i.test(path);
}

export function isBuilderExpertPath(path: string): boolean {
    return /\/expert\//i.test(path) || /Expert$/i.test(path);
}

export function getBuilderModVariantTier(entry: ModEntry): "flawed" | "standard" | "expert" {
    if (isBuilderBeginnerPath(entry.path)) return "flawed";
    if (isBuilderExpertPath(entry.path)) return "expert";
    return normalizeBuilderModPath(entry.path) !== entry.path && /Intermediate/.test(entry.path) ? "standard" : "standard";
}

export function getBuilderDisplayModName(entry: ModEntry): string {
    return getBuilderModVariantTier(entry) === "flawed" ? `${entry.name} (Flawed)` : entry.name;
}

export function capitalizeDamageType(value: string): string {
    return value ? value[0].toUpperCase() + value.slice(1) : value;
}

export function normalizeArcaneDisplayText(value: string | null | undefined) {
    if (!value) return value ?? "";
    const parts = value
        .split(/\s+\|\s+|\s+·\s+/)
        .map((part) => part.trim())
        .filter(Boolean);
    if (!parts.length) return value;

    const baseParts = parts.filter((part) => !/^(On |While |Gain |If |Enemies|Kill|When|Deals)/i.test(part));
    const cleaned = parts
        .map((part) => {
            if (!/^(On |While |Gain |If |Enemies|Kill|When|Deals)/i.test(part)) return part;
            let next = part;
            for (const base of baseParts) {
                if (next.toLowerCase() === base.toLowerCase()) continue;
                next = next
                    .replace(new RegExp(`(?:\\s*[|·]\\s*)?${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i"), "")
                    .replace(/\s{2,}/g, " ")
                    .replace(/\s+\.\s*$/g, ".")
                    .trim();
            }
            return next;
        })
        .filter(Boolean);

    const seen = new Set<string>();
    const deduped = cleaned.filter((part) => {
        const key = part.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
    return deduped.join(" | ");
}


export function applyValenceToDamage(
    damage: WeaponEntry["damage"],
    bonusPct: number,
    element: ValenceElement,
) {
    if (bonusPct <= 0 || damage.total <= 0) return damage;
    const bonus = damage.total * bonusPct;
    return {
        ...damage,
        [element]: damage[element] + bonus,
        total: damage.total + bonus,
    };
}

export function applyValenceToWeapon(
    weapon: WeaponEntry,
    bonusPct: number,
    element: ValenceElement,
): WeaponEntry {
    if (!weapon.isProgenitorWeapon || bonusPct <= 0) return weapon;
    return {
        ...weapon,
        valenceBonusPct: bonusPct,
        damage: applyValenceToDamage(weapon.damage, bonusPct, element),
        attacks: weapon.attacks.map((attack) => {
            const damage = applyValenceToDamage(attack.damage, bonusPct, element);
            return { ...attack, damage, damageTotal: damage.total };
        }),
    };
}

export function makeSelectedAttackWeapon(
    weapon: WeaponEntry,
    selectedAttackIdx: number,
): WeaponEntry {
    return withSelectedAttack(weapon, selectedAttackIdx);
}

export function applyWeaponConfig(
    weapon: WeaponEntry,
    selectedAttackIdx: number,
    buildCfg: BuildCfg,
) {
    const withValence = applyValenceToWeapon(weapon, buildCfg.valenceBonusPct, buildCfg.valenceElement);
    const incarnon = resolveIncarnonState(withValence, selectedAttackIdx, {
        unlockedTier: buildCfg.incarnonUnlockedTier,
        selectedOptionsByTier: buildCfg.incarnonSelectedOptionsByTier,
    });
    return {
        weaponWithIntrinsicOptions: incarnon.weapon,
        selectedWeapon: makeSelectedAttackWeapon(incarnon.weapon, selectedAttackIdx),
        activeIncarnonEffects: incarnon.activeEffects,
        incarnonRecord: incarnon.record,
        appliedIncarnonOptions: incarnon.appliedOptions,
    };
}

export function getSelectedIncarnonTierCount(selectedOptionsByTier: Partial<Record<IncarnonTier, string>>) {
    return INCARNON_TIER_ORDER.filter((tier) => Boolean(selectedOptionsByTier[tier])).length;
}

export function getHighestSelectedIncarnonTier(selectedOptionsByTier: Partial<Record<IncarnonTier, string>>) {
    return INCARNON_TIER_ORDER.reduce((highest, tier) => (
        selectedOptionsByTier[tier] ? tier : highest
    ), 0);
}

export function sumEffects(effects: (ModEffect | null)[]) {
    return effects.reduce((acc, effect) => {
        if (!effect) return acc;
        acc.damageBonus += effect.damageBonus ?? 0;
        acc.sentientIncisionDamageBonus += effect.sentientIncisionDamageBonus ?? 0;
        acc.sentientSurgeMagazineRefillPerKill += effect.sentientSurgeMagazineRefillPerKill ?? 0;
        acc.conditionOverloadDamagePerStatusBonus += effect.conditionOverloadDamagePerStatusBonus ?? 0;
        acc.impactBonus += effect.impactBonus ?? 0;
        acc.punctureBonus += effect.punctureBonus ?? 0;
        acc.slashBonus += effect.slashBonus ?? 0;
        acc.heatBonus += effect.heatBonus ?? 0;
        acc.coldBonus += effect.coldBonus ?? 0;
        acc.electricityBonus += effect.electricityBonus ?? 0;
        acc.toxinBonus += effect.toxinBonus ?? 0;
        acc.blastBonus += effect.blastBonus ?? 0;
        acc.gasBonus += effect.gasBonus ?? 0;
        acc.magneticBonus += effect.magneticBonus ?? 0;
        acc.radiationBonus += effect.radiationBonus ?? 0;
        acc.viralBonus += effect.viralBonus ?? 0;
        acc.corrosiveBonus += effect.corrosiveBonus ?? 0;
        acc.voidBonus += effect.voidBonus ?? 0;
        acc.tauBonus += effect.tauBonus ?? 0;
        acc.trueBonus += effect.trueBonus ?? 0;
        acc.critChanceBonus += effect.critChanceBonus ?? 0;
        acc.comboCritChanceBonus += effect.comboCritChanceBonus ?? 0;
        acc.finalCritChanceBonus += effect.finalCritChanceBonus ?? 0;
        acc.critMultBonus += effect.critMultBonus ?? 0;
        acc.strainInfectionCritDamagePerCyst += effect.strainInfectionCritDamagePerCyst ?? 0;
        acc.strainFeverDamagePerCyst += effect.strainFeverDamagePerCyst ?? 0;
        acc.dreadfulKillshotDamageAndStatusPer75Health += effect.dreadfulKillshotDamageAndStatusPer75Health ?? 0;
        acc.necrophagicVigorCritChanceAndDamagePer20HealthDrained += effect.necrophagicVigorCritChanceAndDamagePer20HealthDrained ?? 0;
        acc.deadlyManeuversHeadshotCritChanceBonus += effect.deadlyManeuversHeadshotCritChanceBonus ?? 0;
        acc.criticalPrecisionCritChancePerHeadshot += effect.criticalPrecisionCritChancePerHeadshot ?? 0;
        acc.unseenDreadCritDamageBonus += effect.unseenDreadCritDamageBonus ?? 0;
        acc.criticalMutationCritChanceAndDamagePerKill += effect.criticalMutationCritChanceAndDamagePerKill ?? 0;
        acc.energyChannelBonusDamagePerEnergy += effect.energyChannelBonusDamagePerEnergy ?? 0;
        acc.energyChannelMaximumBonusDamage += effect.energyChannelMaximumBonusDamage ?? 0;
        acc.avengingTruthDamageAbsorptionFraction += effect.avengingTruthDamageAbsorptionFraction ?? 0;
        acc.finalCritMultiplierBonus += effect.finalCritMultiplierBonus ?? 0;
        acc.statusChanceBonus += effect.statusChanceBonus ?? 0;
        acc.areaDamageStatusChanceBonus += effect.areaDamageStatusChanceBonus ?? 0;
        acc.comboStatusChanceBonus += effect.comboStatusChanceBonus ?? 0;
        acc.finalStatusChanceBonus += effect.finalStatusChanceBonus ?? 0;
        acc.multishotBonus += effect.multishotBonus ?? 0;
        acc.multishotDamageBonus += effect.multishotDamageBonus ?? 0;
        acc.fireRateBonus += effect.fireRateBonus ?? 0;
        acc.chargeRateBonus += effect.chargeRateBonus ?? 0;
        acc.attackSpeedBonus += effect.attackSpeedBonus ?? 0;
        acc.magazineCapacityFlatBonus += effect.magazineCapacityFlatBonus ?? 0;
        acc.magazineBonus += effect.magazineBonus ?? 0;
        acc.reloadSpeedBonus += effect.reloadSpeedBonus ?? 0;
        acc.statusDamageBonus += effect.statusDamageBonus ?? 0;
        acc.statusDurationBonus += effect.statusDurationBonus ?? 0;
        if (effect.targetFaction) acc.factionDamageBonus += effect.factionDamageBonus ?? 0;
        return acc;
    }, {
        damageBonus: 0,
        sentientIncisionDamageBonus: 0,
        sentientSurgeMagazineRefillPerKill: 0,
        conditionOverloadDamagePerStatusBonus: 0,
        impactBonus: 0,
        punctureBonus: 0,
        slashBonus: 0,
        heatBonus: 0,
        coldBonus: 0,
        electricityBonus: 0,
        toxinBonus: 0,
        blastBonus: 0,
        gasBonus: 0,
        magneticBonus: 0,
        radiationBonus: 0,
        viralBonus: 0,
        corrosiveBonus: 0,
        voidBonus: 0,
        tauBonus: 0,
        trueBonus: 0,
        critChanceBonus: 0,
        comboCritChanceBonus: 0,
        finalCritChanceBonus: 0,
        critMultBonus: 0,
        strainInfectionCritDamagePerCyst: 0,
        strainFeverDamagePerCyst: 0,
        dreadfulKillshotDamageAndStatusPer75Health: 0,
        necrophagicVigorCritChanceAndDamagePer20HealthDrained: 0,
        deadlyManeuversHeadshotCritChanceBonus: 0,
        criticalPrecisionCritChancePerHeadshot: 0,
        unseenDreadCritDamageBonus: 0,
        criticalMutationCritChanceAndDamagePerKill: 0,
        energyChannelBonusDamagePerEnergy: 0,
        energyChannelMaximumBonusDamage: 0,
        avengingTruthDamageAbsorptionFraction: 0,
        finalCritMultiplierBonus: 0,
        statusChanceBonus: 0,
        areaDamageStatusChanceBonus: 0,
        comboStatusChanceBonus: 0,
        finalStatusChanceBonus: 0,
        multishotBonus: 0,
        multishotDamageBonus: 0,
        fireRateBonus: 0,
        chargeRateBonus: 0,
        attackSpeedBonus: 0,
        magazineCapacityFlatBonus: 0,
        magazineBonus: 0,
        reloadSpeedBonus: 0,
        statusDamageBonus: 0,
        statusDurationBonus: 0,
        factionDamageBonus: 0,
    });
}

export interface BuildCfg {
    weaponRank: number;
    hasCatalyst: boolean;
    masteryRank: number;
    valenceBonusPct: number;
    valenceElement: ValenceElement;
    optimizeValenceElement: boolean;
    incarnonUnlockedTier: number;
    incarnonSelectedOptionsByTier: Partial<Record<IncarnonTier, string>>;
    optimizeIncarnonSelections: boolean;
}

export type DragSlotKind = "main" | "exilus";

export interface DragSlotRef {
    kind: DragSlotKind;
    index: number;
}

export function shouldAutoInstallCatalyst(
    cfg: CapacityConfig,
    slotPols: string[],
    slots: (ModEntry | null)[],
    ranks: number[],
    extraCapacitySlots: Array<{ mod: ModEntry; rank: number; polarity: string }> = [],
): boolean {
    if (cfg.hasCatalyst) return false;
    const slotCfgs = slotPols.map(polarity => ({ polarity }));
    const extraCfgs = extraCapacitySlots.map(slot => ({ polarity: slot.polarity }));
    const extraMods = extraCapacitySlots.map(slot => slot.mod);
    const extraRanks = extraCapacitySlots.map(slot => slot.rank);
    const uncatalyzed = computeCapacity(cfg, [...extraCfgs, ...slotCfgs], [...extraMods, ...slots], [...extraRanks, ...ranks]);
    if (!uncatalyzed.overCapacity) return false;
    const catalyzed = computeCapacity({ ...cfg, hasCatalyst: true }, [...extraCfgs, ...slotCfgs], [...extraMods, ...slots], [...extraRanks, ...ranks]);
    return !catalyzed.overCapacity;
}

export function resolveSavedStanceSlot(
    weapon: WeaponEntry,
    stanceMods: readonly ModEntry[],
    build: Pick<SavedBuild, "stanceModUniqueName" | "stanceRank" | "stancePol">,
) {
    const fixed = stanceMods.find((mod) => mod.isBuiltIn);
    if (fixed) {
        // Hotfix 38.5.2 restores the fixed polarity to match the built-in stance.
        return { stanceMod: fixed, stanceRank: fixed.fusionLimit, stancePol: weapon.stancePolarity ?? "" };
    }
    const stanceMod = stanceMods.find((mod) => mod.uniqueName === build.stanceModUniqueName) ?? null;
    return {
        stanceMod,
        stanceRank: stanceMod ? (build.stanceRank ?? stanceMod.fusionLimit) : 0,
        stancePol: normalizeStancePolarity(build.stancePol ?? weapon.stancePolarity) ?? "",
    };
}

export function maxOptimizerFormaForWeapon(weapon: WeaponEntry | null) {
    if (!weapon) return 9;
    return supportsStanceLikeMods(weapon) ? 10 : 9;
}
