import {
    isGroundMeleeCategory,
    usesMeleeDamageModel,
    type WeaponCategory,
} from "../../domain/catalog/weaponCatalog";
import { type IncarnonTier } from "../../domain/catalog/incarnonCatalog";
import { type WikiMeleeStanceCombo } from "../../domain/catalog/meleeStanceCombos";
import {
    normalizeOptimizeGoal,
    type LegacyOptimizeGoal,
    type OptimizeGoal,
    type TargetProfileOverride,
} from "../../domain/logic/buildOptimizer";
import {
    calculateBuild,
    type ConditionalState,
    type MeleeAverageDpsParameters,
} from "../../domain/logic/damageCalc";

const _polSvgRaw = import.meta.glob<string>("../../assets/polarities/*.svg", {
    eager: true,
    query: "?raw",
    import: "default",
});
const POL_SVG_RAW: Record<string, string> = {};
for (const [p, svg] of Object.entries(_polSvgRaw)) {
    POL_SVG_RAW[p.split("/").pop()!.replace(".svg", "").toLowerCase()] = svg as string;
}

export const POL_FILE: Record<string, string> = {
    madurai: "madurai_pol", naramon: "naramon_pol", vazarin: "vazarin_pol",
    zenurik: "zenurik_pol", unairu: "unairu_pol", penjaga: "penjaga_pol",
    umbra: "umbra_pol", any: "any_pol", omni: "any_pol",
};

export type OptimizeMode = "optimize" | "fill";

export const GOAL_OPTIONS: { key: OptimizeGoal; label: string; desc: string }[] = [
    {
        key: "burst",
        label: "Burst DPS",
        desc: "Useful for short attack windows and targets that may die before reloads or prolonged status pressure matter (often lower-durability enemies). Measures fresh-magazine output without reload downtime. This is a rule of thumb, not a level or armor cutoff; status damage is estimated rather than simulated as a timed opening sequence. For damage resolved in the first five seconds, use 5s Avg DPS.",
    },
    {
        key: "scaling",
        label: "Sustained DPS",
        desc: "Useful for longer fights against durable targets that survive repeated attacks and reloads, giving damage ramps and DoT more time to contribute. Includes reload downtime and a steady-state status estimate, not a finite proc/tick timeline. This often helps status-heavy builds, but target defenses and attack cadence can change the winner; use Expected TTK for a specific target.",
    },
    {
        key: "timeToKill",
        label: "Expected TTK",
        desc: "Ranks legal builds by finite expected time to kill; kills within 600 seconds rank first, and if both reach the simulation cap, expected damage per second breaks the tie.",
    },
    {
        key: "windowDps",
        label: "5s Avg DPS",
        desc: "Ranks a single target by damage events resolved during the first five seconds, divided by five. Status and attached-damage events at or after 5s are excluded, overkill is clipped, and results use deterministic mean-field estimates rather than Underframe's seeded sample mean.",
    },
    {
        key: "meleeDps",
        label: "Wiki Stance DPS",
        desc: "Ranks melee builds by the selected Wiki Neutral-combo estimate in Initial state: direct combo damage plus forced Slash over approximate timing. It applies the selected faction mod, but does not score target defenses or full stance/status histories.",
    },
    {
        key: "tennokaiDps",
        label: "Tennokai Cycle DPS",
        desc: "Ranks a supported four-cycle Normal Attack / Heavy Attack or Heavy Slam sequence with ordered melee Slash applications and Bleed ticks. Direct hits and ticks deplete the selected pools, stop when a target dies, then continue against identical targets. Full-pool optimization uses a one-cycle shortlist and re-scores finalists on four cycles plus the Bleed tail. Other statuses, melee range, and numeric Heavy Attack wind-up are excluded.",
    },
    {
        key: "vileDischargeDps",
        label: "Vile Discharge Cycle DPS",
        desc: "Ranks four Embolist Normal Attack charge-and-release cycles with Vile Discharge. Primary hits and expected DoT ticks fill the selected rank cap; Alt-Fire adds a modded 10 Impact contact hit and a separate 6m Toxin explosion. Configured same-profile neighbors use area-uniform falloff estimates because the Wiki gives only approximate edge falloff. Reloads, release-at-cap, expected status rolls, and raw-pool overkill assumptions are shown.",
    },
];

export function fmt(n: number, d = 0) {
    return n.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
}

export function usesHitTerminology(category: WeaponCategory) {
    return usesMeleeDamageModel(category);
}

export function averageDamageLabel(category: WeaponCategory) {
    return usesHitTerminology(category) ? "Avg Hit" : "Avg Shot";
}

export function actionRateLabel(category: WeaponCategory) {
    return usesHitTerminology(category) ? "Attack Speed" : "Fire Rate";
}

function svgPolarityIconMarkup(polarity: string | null | undefined, x: number, y: number, size = 16) {
    const normalized = (polarity ?? "").toLowerCase();
    const raw = POL_SVG_RAW[POL_FILE[normalized] ?? ""] ?? null;
    if (!raw) return `<text x="${x}" y="${y + size - 2}" class="slotMeta">○</text>`;
    const inner = raw
        .replace(/<\?xml[\s\S]*?\?>/g, "")
        .replace(/<svg[^>]*>/i, "")
        .replace(/<\/svg>\s*$/i, "")
        .replace(/<metadata[\s\S]*?<\/metadata>/gi, "")
        .replace(/<defs[\s\S]*?<\/defs>/gi, "")
        .replace(/<defs[^>]\/>/gi, "")
        .replace(/<sodipodi:namedview[\s\S]*?\/>/gi, "")
        .replace(/\s+[a-zA-Z_][\w.-]*:[\w.-]+="[^"]*"/g, "")
        .replace(/\s+[a-zA-Z_][\w.-]*:[\w.-]+='[^']*'/g, "")
        .replace(/<\/?[a-zA-Z_][\w.-]*:[\w.-]+[^>]*>/g, "")
        .replace(/fill:#000000/gi, "fill:#cbd5e1")
        .replace(/stroke:#000000/gi, "stroke:#cbd5e1");
    const scale = size / 50;
    return `<g transform="translate(${x}, ${y}) scale(${scale})" opacity="0.78">${inner}</g>`;
}

export interface BuildMathSection {
    title: string;
    lines: string[];
}

export interface BuildMathBreakdown {
    sections: BuildMathSection[];
}

export type MeleeDpsInputState = WikiMeleeStanceCombo;

export function readWarframeArmor(value: number | undefined): number | undefined {
    if (!Number.isFinite(value) || (value ?? -1) < 0) return undefined;
    return Math.floor(Math.min(10_000, value ?? 0));
}

export function parseWarframeArmorInput(value: string): number | undefined {
    if (!value.trim()) return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0
        ? Math.floor(Math.min(10_000, parsed))
        : undefined;
}

export function parseWarframeMaxEnergyInput(value: string): number | undefined {
    if (!value.trim()) return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0
        ? Math.floor(Math.min(10_000, parsed))
        : undefined;
}

export function parseWarframeEnergyPercentInput(value: string): number | undefined {
    if (!value.trim()) return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0
        ? Math.min(100, parsed)
        : undefined;
}

export function parseExternalHeatBonusPercentInput(value: string): number {
    if (!value.trim()) return 0;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0
        ? Math.min(10_000, parsed)
        : 0;
}

export function readExternalHeatBonusPercent(value: number | undefined): number {
    return Number.isFinite(value) && (value ?? -1) >= 0
        ? Math.min(10_000, value ?? 0)
        : 0;
}

export interface BuildExportPayload {
    exportedAt: string;
    source: string;
    scoreAvailability?: {
        targetDamageAndDpsAvailable: boolean;
        reason?: string;
        sourceUrl?: string;
        sustainedDpsAvailable?: boolean;
        sustainedDpsReason?: string;
        dotDpsAvailable?: boolean;
        dotDpsReason?: string;
        finiteTargetScoringAvailable?: boolean;
        finiteTargetScoringReason?: string;
    };
    weapon: {
        name: string;
        uniqueName: string;
        category: WeaponCategory;
        selectedAttack: string | null;
    };
    assumptions: {
        goal: LegacyOptimizeGoal;
        targetFaction: string | null;
        targetProfileOverride?: TargetProfileOverride;
        weaponRank: number;
        masteryRank: number;
        hasCatalyst: boolean;
        formaCount: number;
        valenceBonusPct?: number;
        valenceElement?: string | null;
        optimizeValenceElement?: boolean;
        incarnonUnlockedTier?: number;
        incarnonSelectedOptionsByTier?: Partial<Record<IncarnonTier, string>>;
        optimizeIncarnonSelections?: boolean;
        includeArcaneStats: boolean;
        warframeArmor?: number;
        warframeMaxEnergy?: number;
        warframeEnergyPercent?: number;
        selectedAttackIdx: number;
        meleeStanceCombo: (WikiMeleeStanceCombo & { sourceUrl: string; verifiedAt: string }) | null;
    };
    optimizer: {
        mode: OptimizeMode;
        options: {
            respectCapacity: boolean;
            allowNonMaxRank: boolean;
            ownedOnly: boolean;
            factionFocus: boolean;
            allowCatalyst: boolean;
            allowForma: boolean;
            maxFormaAllowed: number;
            optimizeExilus: boolean;
            optimizeArcane: boolean;
            conditionalState?: ConditionalState;
        };
        pools: {
            compatibleMods: number;
            compatibleArcanes: number;
            ownedMods?: Array<{
                name: string;
                uniqueName: string;
                ownedMaxRank: number;
                ownedRankCounts: Record<string, number>;
                unrankedCopies: number;
            }>;
            ownedArcanes?: Array<{
                name: string;
                uniqueName: string;
                ownedMaxRank: number;
            }>;
            excludedMods?: Array<{
                name: string;
                uniqueName: string;
            }>;
        };
    };
    build: {
        stance: {
            mod: string | null;
            uniqueName: string | null;
            rank: number;
            slotPolarity: string;
            statsLabel: string | null;
        };
        slots: Array<{
            slot: number;
            mod: string | null;
            uniqueName: string | null;
            rank: number;
            slotPolarity: string;
            modPolarity: string | null;
            statsLabel: string | null;
        }>;
        exilus: {
            enabled: boolean;
            mod: string | null;
            uniqueName: string | null;
            rank: number;
            slotPolarity: string;
            statsLabel: string | null;
        };
        arcane: {
            mod: string | null;
            uniqueName: string | null;
            rank: number;
            statsLabel: string | null;
        };
    };
    calculated: (ReturnType<typeof calculateBuild> & {
        meleeAverageDps?: (MeleeAverageDpsParameters & { averageHit: number; averageDps: number }) | null;
    }) | null;
    math: BuildMathBreakdown | null;
}

function escapeSvgText(value: string) {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
}

function wrapSvgText(value: string, maxChars: number) {
    const words = value.trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [""];
    const lines: string[] = [];
    let current = "";
    for (const word of words) {
        const next = current ? `${current} ${word}` : word;
        if (next.length <= maxChars) {
            current = next;
            continue;
        }
        if (current) lines.push(current);
        if (word.length <= maxChars) {
            current = word;
            continue;
        }
        const chunks = word.match(new RegExp(`.{1,${maxChars}}`, "g")) ?? [word];
        lines.push(...chunks.slice(0, -1));
        current = chunks[chunks.length - 1] ?? "";
    }
    if (current) lines.push(current);
    return lines;
}

function goalLabelForShare(goal: LegacyOptimizeGoal) {
    return GOAL_OPTIONS.find((option) => option.key === normalizeOptimizeGoal(goal))?.label ?? goal;
}

function renderSvgParagraph(lines: string[], x: number, y: number, lineHeight: number, className: string) {
    const escaped = lines.map((line) => escapeSvgText(line));
    return `<text x="${x}" y="${y}" class="${className}">${escaped
        .map((line, index) => `<tspan x="${x}" dy="${index === 0 ? 0 : lineHeight}">${line}</tspan>`)
        .join("")}</text>`;
}

export function renderBuildShareSvg(payload: BuildExportPayload) {
    const width = 1440;
    const isMelee = isGroundMeleeCategory(payload.weapon.category);
    const stats = payload.calculated?.modded ?? null;
    const burstDps = payload.calculated?.burstDPS ?? 0;
    const sustainedDps = payload.calculated?.sustainedDPS ?? 0;
    const scoreUnavailable = payload.scoreAvailability?.targetDamageAndDpsAvailable === false;
    const sustainedDpsUnavailable = scoreUnavailable || payload.scoreAvailability?.sustainedDpsAvailable === false;
    const dotDpsUnavailable = scoreUnavailable || payload.scoreAvailability?.dotDpsAvailable === false;
    const attackLabel = payload.weapon.selectedAttack ?? "Default Attack";
    const factionLabel = payload.assumptions.targetFaction ?? "General Use";
    const goalLabel = goalLabelForShare(payload.assumptions.goal);
    const weaponSubtitle = `${payload.weapon.category} • ${attackLabel}`;
    const avgDamageStatLabel = averageDamageLabel(payload.weapon.category);
    const rateStatLabel = actionRateLabel(payload.weapon.category);
    const summaryStats = [
        ["Burst DPS", scoreUnavailable ? "Unavailable" : fmt(burstDps)],
        ["Sustain DPS", sustainedDpsUnavailable ? "Unavailable" : fmt(sustainedDps)],
        [scoreUnavailable ? `Reference ${avgDamageStatLabel}` : avgDamageStatLabel, fmt(stats?.averageShotDamage ?? 0)],
        ...((stats?.energyChannelNextHitBonusDamage ?? 0) > 0
            ? [["Energy Channel next-hit bonus", `+${fmt(stats?.energyChannelNextHitBonusDamage ?? 0)}`]]
            : []),
        [scoreUnavailable ? "Reference Direct" : "Quantized Direct", fmt(stats?.totalDamage ?? 0)],
        [scoreUnavailable ? "Reference Arsenal Total" : "Arsenal Total", fmt(stats?.arsenalDamage ?? 0)],
        ["Crit Chance", `${fmt((stats?.critChance ?? 0) * 100, 1)}%`],
        ["Crit Mult", `${fmt(stats?.critMultiplier ?? 0, 2)}x`],
        ["Status", `${fmt((stats?.statusChance ?? 0) * 100, 1)}%`],
        ["Multishot", `${fmt(stats?.multishot ?? 0, 2)}x`],
        [rateStatLabel, `${fmt(stats?.fireRate ?? 0, 2)}/s`],
        ["Magazine", stats ? fmt(stats.magazineSize, 0) : "0"],
        ["Shots / Mag", stats ? (stats.infiniteAmmoActive ? "∞" : fmt(stats.shotsPerMag, 0)) : "0"],
        ["Reload", stats?.infiniteAmmoActive ? "None" : `${fmt(stats?.reloadTime ?? 0, 2)}s`],
        ["DoT DPS", dotDpsUnavailable ? "Unavailable" : fmt(stats?.dotDps ?? 0)],
        ...(payload.calculated?.meleeAverageDps
            ? [["Stance Avg DPS", scoreUnavailable ? "Unavailable" : fmt(payload.calculated.meleeAverageDps.averageDps)]]
            : []),
    ];
    const burstOnlyAssumptions = [
        (stats?.strainInfectionCritDamageBonus ?? 0) > 0
            ? `Strain Infection assumes ${stats?.strainInfectionCystsAtImpact ?? 0}/8 active cysts at impact for Burst scoring; cyst timing and uptime are not modeled.`
            : "",
        (stats?.strainFeverDamageBonus ?? 0) > 0
            ? `Strain Fever assumes ${stats?.strainInfectionCystsAtImpact ?? 0}/8 active cysts at impact for Helminth Claws Burst scoring; cyst timing and uptime are not modeled.`
            : "",
        (stats?.dreadfulKillshotBonus ?? 0) > 0
            ? `Dreadful Killshot assumes ${fmt(stats?.dreadfulKillshotCurrentHealth ?? 0)} current Warframe Health for Burst scoring; health changes are not modeled.`
            : "",
        (stats?.necrophagicVigorBonus ?? 0) > 0
            ? `Necrophagic Vigor assumes ${fmt(stats?.necrophagicVigorHealthDrained ?? 0)} Health drained by the prior Hema reload and adds +${fmt((stats?.necrophagicVigorBonus ?? 0) * 100, 0)}% to Critical Chance and Critical Damage for Burst scoring; it assumes solo/host play.`
            : "",
        (stats?.energyChannelNextHitBonusDamage ?? 0) > 0
            ? `Energy Channel assumes ${fmt(stats?.energyChannelEnergySpent ?? 0, 1)} Energy spent before one next melee hit and shows +${fmt(stats?.energyChannelNextHitBonusDamage ?? 0)} raw bonus damage after the critical multiplier. The Wiki says Elemental Mods amplify it, but this estimate does not apply elemental scaling or target mitigation because the damage type is not assigned.`
            : "",
        (stats?.avengingTruthStoredDamage ?? 0) > 0
            ? `Avenging Truth assumes ${fmt(stats?.avengingTruthIncomingDamageBlocked ?? 0)} incoming damage was blocked and shows +${fmt(stats?.avengingTruthStoredDamage ?? 0)} raw stored damage for one direct Heavy Attack. The Wiki says this is added after base-damage mods and before elemental bonuses, and is multiplied by combo; this separate value is not converted to target damage or included in the selected score.`
            : "",
        (stats?.deadlyManeuversHeadshotCritChanceBonus ?? 0) > 0
            ? `Deadly Maneuvers assumes ${stats?.deadlyManeuversShotsRemaining ?? 0} buffed shot(s) remain after a dodge; Burst averages the next two shots at the configured headshot share. Dodge and shot history are not modeled.`
            : "",
        (stats?.criticalPrecisionCritChanceBonus ?? 0) > 0
            ? `Critical Precision assumes ${stats?.criticalPrecisionHeadshotProjectiles ?? 0} prior headshot projectiles and adds +${fmt((stats?.criticalPrecisionCritChanceBonus ?? 0) * 100, 1)}% to base Critical Chance. Missed-burst decay and shot history are not modeled.`
            : "",
        (stats?.unseenDreadCritDamageBonus ?? 0) > 0
            ? `Unseen Dread assumes Dread is invisible and adds +${fmt((stats?.unseenDreadCritDamageBonus ?? 0) * 100, 0)}% Critical Damage. The three-enemy trigger and invisibility duration/history are not modeled.`
            : "",
        (stats?.criticalMutationBonus ?? 0) > 0
            ? `Critical Mutation assumes ${stats?.criticalMutationPriorKills ?? 0} prior kills and adds +${fmt((stats?.criticalMutationBonus ?? 0) * 100, 0)}% to base Critical Chance and Critical Damage. Stack changes and grenade-hit reduction are not modeled.`
            : "",
        payload.scoreAvailability?.finiteTargetScoringAvailable === false &&
            payload.scoreAvailability.finiteTargetScoringReason?.toLowerCase().includes("overpressured rounds")
            ? "Overpressured Rounds uses a user-entered post-kill spread snapshot plus the selected rank's sourced Falloff Distance bonus for one Buckshot event in Burst only; kill timing, buff consumption, sustained/DoT DPS, and finite target scoring are unavailable."
            : "",
    ].filter(Boolean).join(" ");
    const damageRows = stats
        ? Object.entries(stats.rawDamageBreakdown)
              .filter(([, value]) => value > 0)
              .sort((a, b) => b[1] - a[1])
              .slice(0, 6)
        : [];
    const slotCardWidth = 206;
    const slotGap = 16;
    const slotTopY = 258;
    const leftPanelX = 72;
    const slotCards = payload.build.slots.map((slot) => {
        const titleLines = wrapSvgText(slot.mod ?? `Empty Slot ${slot.slot}`, 20);
        const bodyLines = wrapSvgText(slot.statsLabel ?? "Open slot", 27);
        const height = 128 + Math.max(0, titleLines.length - 1) * 18 + bodyLines.length * 15;
        return {
            title: slot.mod ?? `Empty Slot ${slot.slot}`,
            subtitle: slot.mod ? `Rank ${slot.rank}` : "No mod equipped",
            body: slot.statsLabel ?? "Open slot",
            accent: slot.mod ? "#60a5fa" : "#475569",
            slotLabel: `Slot ${slot.slot}`,
            polarity: slot.slotPolarity,
            titleLines,
            bodyLines,
            height,
        };
    });
    const slotRows = [slotCards.slice(0, 4), slotCards.slice(4, 8)];
    const slotRowHeights = slotRows.map((row) => Math.max(...row.map((card) => card.height)));
    const slotRowYs = slotRowHeights.reduce<number[]>((ys, _, index) => {
        if (index === 0) return [slotTopY];
        return [...ys, ys[index - 1] + slotRowHeights[index - 1] + 22];
    }, []);
    const slotBlocks = slotRows
        .map((row, rowIndex) =>
            row
                .map((slot, colIndex) => {
                    const x = leftPanelX + colIndex * (slotCardWidth + slotGap);
                    const y = slotRowYs[rowIndex];
                    return `
                      <g transform="translate(${x}, ${y})">
                        <rect width="${slotCardWidth}" height="${slotRowHeights[rowIndex]}" rx="18" fill="#091120" fill-opacity="0.76" stroke="${slot.accent}" stroke-opacity="0.35" />
                        <rect x="16" y="18" width="${slotCardWidth - 32}" height="10" rx="5" fill="${slot.accent}" fill-opacity="0.22" />
                        <text x="16" y="45" class="slotEyebrow">${escapeSvgText(slot.slotLabel)}</text>
                        ${svgPolarityIconMarkup(slot.polarity, slotCardWidth - 32, 26, 16)}
                        ${renderSvgParagraph(slot.titleLines, 16, 67, 18, "slotTitle")}
                        <text x="16" y="${85 + Math.max(0, slot.titleLines.length - 1) * 18}" class="slotMeta">${escapeSvgText(slot.subtitle)}</text>
                        ${renderSvgParagraph(slot.bodyLines, 16, 105 + Math.max(0, slot.titleLines.length - 1) * 18, 15, "slotBody")}
                      </g>
                    `;
                })
                .join(""),
        )
        .join("");
    const modGridBottom = slotRowYs[slotRowYs.length - 1] + slotRowHeights[slotRowHeights.length - 1];
    const stanceTitleLines = wrapSvgText(payload.build.stance.mod ?? "No Stance", 28);
    const stanceBodyLines = wrapSvgText(payload.build.stance.statsLabel ?? "No stance mod equipped", 34);
    const stanceHeight = 96 + Math.max(0, stanceTitleLines.length - 1) * 18 + stanceBodyLines.length * 17;
    const exilusTitleLines = wrapSvgText(payload.build.exilus.mod ?? "No Exilus", 28);
    const exilusBodyLines = wrapSvgText(payload.build.exilus.statsLabel ?? "No exilus mod equipped", 34);
    const exilusHeight = 96 + Math.max(0, exilusTitleLines.length - 1) * 18 + exilusBodyLines.length * 17;
    const arcaneTitleLines = wrapSvgText(payload.build.arcane.mod ?? "No Arcane", 28);
    const arcaneBodyLines = wrapSvgText(payload.build.arcane.statsLabel ?? "No arcane equipped", 34);
    const arcaneHeight = 96 + Math.max(0, arcaneTitleLines.length - 1) * 18 + arcaneBodyLines.length * 17;
    const rightRailX = leftPanelX + 4 * (slotCardWidth + slotGap) + 34;
    const rightRailWidth = 398;
    const arcaneY = isMelee ? 234 : slotRowYs[0] + Math.max(0, (slotRowHeights[0] - arcaneHeight) / 2);
    const exilusY = isMelee ? modGridBottom + 28 : slotRowYs[1] + Math.max(0, (slotRowHeights[1] - exilusHeight) / 2);
    const specialRowHeight = Math.max(stanceHeight, exilusHeight);
    const topSectionBottom = Math.max(
        modGridBottom,
        arcaneY + arcaneHeight,
        exilusY + exilusHeight,
        isMelee ? exilusY + specialRowHeight : 0,
    );
    const bottomSectionY = topSectionBottom + 54;
    const performanceTitleY = bottomSectionY + 4;
    const statGridY = bottomSectionY + (scoreUnavailable ? 52 : 28);
    const damageMixTopY = statGridY + 350;

    const defs = `
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#08101f" />
          <stop offset="55%" stop-color="#0f172a" />
          <stop offset="100%" stop-color="#1a1230" />
        </linearGradient>
        <linearGradient id="panel" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#111c33" stop-opacity="0.94" />
          <stop offset="100%" stop-color="#091120" stop-opacity="0.98" />
        </linearGradient>
        <linearGradient id="hero" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#fb923c" stop-opacity="0.22" />
          <stop offset="45%" stop-color="#60a5fa" stop-opacity="0.14" />
          <stop offset="100%" stop-color="#22d3ee" stop-opacity="0.18" />
        </linearGradient>
        <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="18" stdDeviation="20" flood-color="#020617" flood-opacity="0.45" />
        </filter>
        <style>
          .eyebrow { fill: #fdba74; font: 700 18px Inter, system-ui, sans-serif; letter-spacing: 0.32em; text-transform: uppercase; }
          .title { fill: #f8fafc; font: 800 48px Inter, system-ui, sans-serif; }
          .subtitle { fill: #cbd5e1; font: 500 21px Inter, system-ui, sans-serif; }
          .chip { fill: #e2e8f0; font: 700 18px Inter, system-ui, sans-serif; }
          .chipMuted { fill: #94a3b8; font: 600 15px Inter, system-ui, sans-serif; letter-spacing: 0.08em; text-transform: uppercase; }
          .section { fill: #94a3b8; font: 700 15px Inter, system-ui, sans-serif; letter-spacing: 0.18em; text-transform: uppercase; }
          .slotTitle { fill: #f8fafc; font: 700 16px Inter, system-ui, sans-serif; }
          .slotMeta { fill: #94a3b8; font: 600 12px Inter, system-ui, sans-serif; }
          .slotBody { fill: #cbd5e1; font: 500 11px Inter, system-ui, sans-serif; }
          .slotEyebrow { fill: #64748b; font: 700 10px Inter, system-ui, sans-serif; letter-spacing: 0.18em; text-transform: uppercase; }
          .statLabel { fill: #94a3b8; font: 600 13px Inter, system-ui, sans-serif; letter-spacing: 0.05em; text-transform: uppercase; }
          .statValue { fill: #f8fafc; font: 800 24px Inter, system-ui, sans-serif; }
          .damageLabel { fill: #cbd5e1; font: 600 16px Inter, system-ui, sans-serif; }
          .damageValue { fill: #f8fafc; font: 700 18px Inter, system-ui, sans-serif; }
          .footer { fill: #64748b; font: 500 13px Inter, system-ui, sans-serif; }
        </style>
      </defs>
    `;

    const statBlocks = summaryStats
        .map(([label, value], index) => {
            const col = index % 4;
            const x = 72 + col * 322;
            const y = statGridY + Math.floor(index / 4) * 108;
            return `
              <g transform="translate(${x}, ${y})">
                <rect width="290" height="86" rx="18" fill="#08101f" fill-opacity="0.82" stroke="#334155" stroke-opacity="0.7" />
                <text x="18" y="30" class="statLabel">${escapeSvgText(label)}</text>
                <text x="18" y="62" class="statValue">${escapeSvgText(value)}</text>
              </g>
            `;
        })
        .join("");

    const damageBlocks = damageRows
        .map(([key, value], index) => {
            const y = damageMixTopY + 24 + index * 46;
            const pct = stats && stats.totalDamage > 0 ? `${fmt((value / stats.totalDamage) * 100, 1)}%` : "0%";
            return `
              <g transform="translate(72, ${y})">
                <rect width="576" height="34" rx="17" fill="#08101f" fill-opacity="0.75" />
                <text x="18" y="23" class="damageLabel">${escapeSvgText(key.charAt(0).toUpperCase() + key.slice(1))}</text>
                <text x="432" y="23" text-anchor="end" class="damageLabel">${escapeSvgText(pct)}</text>
                <text x="558" y="23" text-anchor="end" class="damageValue">${escapeSvgText(fmt(value, 1))}</text>
              </g>
            `;
        })
        .join("");
    const specialCardWidth = 428;
    const exilusBlock = `
      <g transform="translate(${isMelee ? leftPanelX + specialCardWidth + slotGap : rightRailX}, ${exilusY})">
        <rect width="${isMelee ? specialCardWidth : rightRailWidth}" height="${exilusHeight}" rx="22" fill="#091120" fill-opacity="0.76" stroke="${payload.build.exilus.mod ? "#f59e0b" : "#475569"}" stroke-opacity="0.35" />
        <text x="26" y="26" class="slotEyebrow">Exilus</text>
        ${svgPolarityIconMarkup(payload.build.exilus.slotPolarity, (isMelee ? specialCardWidth : rightRailWidth) - 34, 18, 18)}
        ${renderSvgParagraph(exilusTitleLines, 26, 54, 18, "slotTitle")}
        <text x="26" y="${78 + Math.max(0, exilusTitleLines.length - 1) * 18}" class="slotMeta">${escapeSvgText(
            payload.build.exilus.mod ? `Exilus • Rank ${payload.build.exilus.rank}` : "Exilus slot",
        )}</text>
        ${renderSvgParagraph(exilusBodyLines, 26, 102 + Math.max(0, exilusTitleLines.length - 1) * 18, 17, "slotBody")}
      </g>
    `;
    const stanceBlock = isMelee ? `
      <g transform="translate(72, ${exilusY})">
        <rect width="${specialCardWidth}" height="${stanceHeight}" rx="22" fill="#091120" fill-opacity="0.76" stroke="${payload.build.stance.mod ? "#f472b6" : "#475569"}" stroke-opacity="0.35" />
        <text x="26" y="26" class="slotEyebrow">Stance</text>
        ${svgPolarityIconMarkup(payload.build.stance.slotPolarity, specialCardWidth - 34, 18, 18)}
        ${renderSvgParagraph(stanceTitleLines, 26, 54, 18, "slotTitle")}
        <text x="26" y="${78 + Math.max(0, stanceTitleLines.length - 1) * 18}" class="slotMeta">${escapeSvgText(
            payload.build.stance.mod ? `Stance • Rank ${payload.build.stance.rank}` : "Stance slot",
        )}</text>
        ${renderSvgParagraph(stanceBodyLines, 26, 102 + Math.max(0, stanceTitleLines.length - 1) * 18, 17, "slotBody")}
      </g>
    ` : "";
    const arcaneBlock = `
      <g transform="translate(${rightRailX}, ${arcaneY})">
        <rect width="${rightRailWidth}" height="${arcaneHeight}" rx="22" fill="#091120" fill-opacity="0.76" stroke="${payload.build.arcane.mod ? "#c084fc" : "#475569"}" stroke-opacity="0.35" />
        <text x="26" y="26" class="slotEyebrow">Arcane</text>
        ${renderSvgParagraph(arcaneTitleLines, 26, 54, 18, "slotTitle")}
        <text x="26" y="${78 + Math.max(0, arcaneTitleLines.length - 1) * 18}" class="slotMeta">${escapeSvgText(
            payload.build.arcane.mod ? `Arcane • Rank ${payload.build.arcane.rank}` : "Arcane slot",
        )}</text>
        ${renderSvgParagraph(arcaneBodyLines, 26, 102 + Math.max(0, arcaneTitleLines.length - 1) * 18, 17, "slotBody")}
      </g>
    `;
    const bottomPanelHeight = 540;
    const footerY = Math.max(bottomSectionY + bottomPanelHeight + 26, damageMixTopY + 24 + damageRows.length * 46 + 54, 1088);
    const height = footerY + 40;
    const titleChipStartX = Math.min(760, 92 + payload.weapon.name.length * 26);
    const titleChipY = 110;

    return `
      <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
        ${defs}
        <rect width="${width}" height="${height}" fill="url(#bg)" />
        <circle cx="1200" cy="120" r="240" fill="#0ea5e9" fill-opacity="0.08" />
        <circle cx="180" cy="980" r="220" fill="#f97316" fill-opacity="0.10" />
        <rect x="38" y="38" width="${width - 76}" height="${height - 76}" rx="34" fill="url(#panel)" stroke="#334155" stroke-opacity="0.85" filter="url(#shadow)" />
        <rect x="56" y="56" width="${width - 112}" height="156" rx="28" fill="url(#hero)" />
        <rect x="56" y="${bottomSectionY - 20}" width="${width - 112}" height="${footerY - (bottomSectionY - 20) - 26}" rx="28" fill="#0a1324" fill-opacity="0.72" stroke="#1e293b" stroke-opacity="0.55" />

        <text x="84" y="100" class="eyebrow">Arsenal Modding</text>
        <text x="84" y="150" class="title">${escapeSvgText(payload.weapon.name)}</text>
        <text x="84" y="184" class="subtitle">${escapeSvgText(weaponSubtitle)}</text>
        <g transform="translate(${titleChipStartX}, ${titleChipY})">
          <rect width="126" height="34" rx="17" fill="#0f172a" fill-opacity="0.78" stroke="#475569" stroke-opacity="0.65" />
          <text x="63" y="22" text-anchor="middle" class="chip">${escapeSvgText(`${payload.assumptions.formaCount} Forma`)}</text>
        </g>
        ${
            payload.assumptions.hasCatalyst
                ? `<g transform="translate(${titleChipStartX + 138}, ${titleChipY})">
          <rect width="128" height="34" rx="17" fill="#451a03" fill-opacity="0.35" stroke="#f59e0b" stroke-opacity="0.6" />
          <text x="64" y="22" text-anchor="middle" class="chip">Catalyst</text>
        </g>`
                : ""
        }

        <g transform="translate(920, 94)">
          <rect width="170" height="40" rx="20" fill="#0f172a" fill-opacity="0.78" stroke="#fb923c" stroke-opacity="0.45" />
          <text x="85" y="26" text-anchor="middle" class="chip">${escapeSvgText(goalLabel)}</text>
        </g>
        <g transform="translate(1106, 94)">
          <rect width="214" height="40" rx="20" fill="#0f172a" fill-opacity="0.78" stroke="#60a5fa" stroke-opacity="0.45" />
          <text x="107" y="18" text-anchor="middle" class="chipMuted">Target</text>
          <text x="107" y="32" text-anchor="middle" class="chip">${escapeSvgText(factionLabel)}</text>
        </g>

        <text x="72" y="234" class="section">Mods</text>
        ${slotBlocks}
        ${stanceBlock}
        ${exilusBlock}
        ${arcaneBlock}

        <text x="72" y="${performanceTitleY}" class="section">${scoreUnavailable ? "Reference Stats — Scoring Unavailable" : "Performance"}</text>
        ${scoreUnavailable ? `<text x="72" y="${performanceTitleY + 22}" class="slotMeta">Per-attack values below are references only. Target damage, DPS, and TTK are unavailable for this attack model.</text>` : ""}
        ${statBlocks}

        <text x="72" y="${damageMixTopY}" class="section">${scoreUnavailable ? "Reference Damage Mix" : "Damage Mix"}</text>
        ${damageBlocks || `<text x="72" y="${damageMixTopY + 44}" class="slotBody">No damage data available for this build snapshot.</text>`}

        <text x="72" y="${footerY}" class="footer">Generated by Tenno Hub • ${escapeSvgText(new Date(payload.exportedAt).toLocaleString("en-US"))}${burstOnlyAssumptions ? ` • ${escapeSvgText(burstOnlyAssumptions)}` : ""}</text>
      </svg>
    `.trim();
}

export async function generateBuildShareImage(payload: BuildExportPayload) {
    const svg = renderBuildShareSvg(payload);
    const svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const svgUrl = URL.createObjectURL(svgBlob);
    try {
        const image = await new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error("Unable to render build share image."));
            img.src = svgUrl;
        });
        const scale = 2;
        const canvas = document.createElement("canvas");
        canvas.width = image.width * scale;
        canvas.height = image.height * scale;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Unable to create image canvas.");
        ctx.scale(scale, scale);
        ctx.drawImage(image, 0, 0);
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
        if (!blob) throw new Error("Unable to export build image.");
        return blob;
    } finally {
        URL.revokeObjectURL(svgUrl);
    }
}
