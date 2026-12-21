/* eslint-disable react-refresh/only-export-components -- Pure Nightwave session-planner engine exported alongside its UI component for unit testing. */
import { useId, useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { Nightwave, NightwaveAct } from "../../lib/worldStateCache";

export type { Nightwave, NightwaveAct };
export type NightwaveChallenge = NightwaveAct;

export const NIGHTWAVE_STANDING_PER_TIER = 10_000;
export const NORA_PRESTIGE_CREDS_PER_TIER = 15;

export type NightwaveActivityTag =
    | "elemental_damage"
    | "weapon_slot"
    | "eximus_kills"
    | "general_kills"
    | "in_mission_utility"
    | "relic_fissure"
    | "exterminate"
    | "capture"
    | "sabotage"
    | "spy"
    | "survival"
    | "endless_mission"
    | "assassination_boss"
    | "special_mode"
    | "steel_path"
    | "railjack"
    | "open_world"
    | "syndicate"
    | "orbiter_instant";

export type NightwaveEffortTier = "quick" | "short" | "endurance";

export type NightwaveActTierKind = "daily" | "weekly" | "elite_weekly" | "permanent_weekly";

type OpenWorldZone = "plains" | "vallis" | "cambion" | "zariman" | "duviri" | "deepmines" | "any_landscape";

type ExclusiveWeaponSlot = "primary" | "secondary" | "melee" | "pistol_glaive" | "all_three";

type WeaponCategory = "primary" | "secondary" | "melee" | "archgun";

type RequiredMissionMode =
    | "orbiter"
    | "exterminate"
    | "capture"
    | "sabotage"
    | "spy"
    | "survival"
    | "defense"
    | "mirror_defense"
    | "disruption"
    | "excavation"
    | "alchemy"
    | "void_flood"
    | "void_armageddon"
    | "sanctuary_onslaught"
    | "arbitration"
    | "assassination"
    | "nightmare"
    | "invasion"
    | "sortie"
    | "archon_hunt"
    | "kuva_siphon"
    | "netracell"
    | "archimedea"
    | "index"
    | "railjack"
    | "open_world"
    | `special:${string}`;

export interface ClassifiedNightwaveAct {
    id: string;
    title: string;
    cleanDesc: string;
    reputation: number;
    actTier: NightwaveActTierKind;
    actTierLabel: string;
    tags: NightwaveActivityTag[];
    elements: string[];
    weaponHint: string | null;
    effortTier: NightwaveEffortTier;
    effortLabel: string;
    estimatedMinutesHeuristic: number;
    efficiencyScore: number;
    overlapCount: number;
}

export interface NightwaveOverlapCombo {
    id: string;
    label: string;
    loadoutHint: string | null;
    actIds: string[];
    acts: ClassifiedNightwaveAct[];
    combinedStanding: number;
}

export interface NightwaveSessionPlan {
    totalActs: number;
    completedActsCount: number;
    remainingActsCount: number;
    earnedStanding: number;
    totalAvailableStanding: number;
    totalRemainingStanding: number;
    currentStandingInTier: number;
    projectedStandingAfterAll: number;
    tiersGained: number;
    standingIntoNextTier: number;
    standingNeededForNextTier: number;
    rankedActs: ClassifiedNightwaveAct[];
    completedActs: ClassifiedNightwaveAct[];
    overlapCombos: NightwaveOverlapCombo[];
}

interface InternalParsedAct extends ClassifiedNightwaveAct {
    exclusiveWeaponSlot: ExclusiveWeaponSlot | null;
    requiredWeaponCategory: WeaponCategory | null;
    openWorldZone: OpenWorldZone | null;
    isDedicatedSyndicateMission: boolean;
    requiresMissionMode: RequiredMissionMode | null;
}

const DT_TOKEN_MAP: ReadonlyArray< readonly [RegExp, string] > = [
    [/<DT_FIRE(?:_COLOR)?>\s*(?=heat\b)/gi, ""],
    [/<DT_FIRE(?:_COLOR)?>/gi, "Heat "],
    [/<DT_FREEZE(?:_COLOR)?>\s*(?=cold\b)/gi, ""],
    [/<DT_FREEZE(?:_COLOR)?>/gi, "Cold "],
    [/<DT_ELECTRICITY(?:_COLOR)?>\s*(?=electric(?:ity)?\b)/gi, ""],
    [/<DT_ELECTRICITY(?:_COLOR)?>/gi, "Electricity "],
    [/<DT_POISON(?:_COLOR)?>\s*(?=toxin\b)/gi, ""],
    [/<DT_POISON(?:_COLOR)?>/gi, "Toxin "],
    [/<DT_EXPLOSION(?:_COLOR)?>\s*(?=blast\b)/gi, ""],
    [/<DT_EXPLOSION(?:_COLOR)?>/gi, "Blast "],
    [/<DT_CORROSIVE(?:_COLOR)?>\s*(?=corrosive\b)/gi, ""],
    [/<DT_CORROSIVE(?:_COLOR)?>/gi, "Corrosive "],
    [/<DT_GAS(?:_COLOR)?>\s*(?=gas\b)/gi, ""],
    [/<DT_GAS(?:_COLOR)?>/gi, "Gas "],
    [/<DT_MAGNETIC(?:_COLOR)?>\s*(?=magnetic\b)/gi, ""],
    [/<DT_MAGNETIC(?:_COLOR)?>/gi, "Magnetic "],
    [/<DT_RADIA(?:TION|NT)(?:_COLOR)?>\s*(?=radiation\b)/gi, ""],
    [/<DT_RADIA(?:TION|NT)(?:_COLOR)?>/gi, "Radiation "],
    [/<DT_VIRAL(?:_COLOR)?>\s*(?=viral\b)/gi, ""],
    [/<DT_VIRAL(?:_COLOR)?>/gi, "Viral "],
];

const ELEMENT_MATCHERS: ReadonlyArray< readonly [string, RegExp] > = [
    ["Heat", /\bheat\s+damage\b/i],
    ["Cold", /\bcold\s+damage\b/i],
    ["Electricity", /\belectric(?:ity)?\s+damage\b/i],
    ["Toxin", /\btoxin\s+damage\b/i],
    ["Blast", /\bblast\s+damage\b/i],
    ["Corrosive", /\bcorrosive\s+damage\b/i],
    ["Gas", /\bgas\s+damage\b/i],
    ["Magnetic", /\bmagnetic\s+damage\b/i],
    ["Radiation", /\bradiation\s+damage\b/i],
    ["Viral", /\bviral\s+damage\b/i],
];

const EFFORT_META: Readonly<Record<NightwaveEffortTier, { label: string; minutes: number }>> = {
    quick: { label: "Quick (1–5m est.)", minutes: 3 },
    short: { label: "Short (5–15m est.)", minutes: 10 },
    endurance: { label: "Endurance / Multi-run (15–30m+ est.)", minutes: 22 },
};

const TAG_LABELS: Readonly<Record<NightwaveActivityTag, string>> = {
    elemental_damage: "Elemental Kills",
    weapon_slot: "Weapon Loadout",
    eximus_kills: "Eximus",
    general_kills: "Combat Kills",
    in_mission_utility: "Any Mission",
    relic_fissure: "Void Fissure",
    exterminate: "Exterminate",
    capture: "Capture",
    sabotage: "Sabotage",
    spy: "Spy",
    survival: "Survival",
    endless_mission: "Endless",
    assassination_boss: "Boss",
    special_mode: "Special Mode",
    steel_path: "Steel Path",
    railjack: "Railjack",
    open_world: "Open World",
    syndicate: "Syndicate",
    orbiter_instant: "Orbiter / Hub",
};

export function cleanNightwaveText(raw: string): string {
    let text = raw;
    for (const [pattern, replacement] of DT_TOKEN_MAP) {
        text = text.replace(pattern, replacement);
    }
    return text
        .replace(/<[A-Z0-9_/]+>/gi, "")
        .replace(/\|[A-Z0-9_]+\|/gi, "")
        .replace(/\s+/g, " ")
        .trim();
}

function normalizeStandingInTier(value?: number | null): number {
    if (value == null || !Number.isFinite(value) || value <= 0) return 0;
    return Math.floor(value) % NIGHTWAVE_STANDING_PER_TIER;
}

function detectSpecialSubMode(haystack: string): string | null {
    if (/\bmobile defense\b/i.test(haystack)) return "mobile_defense";
    if (/\brescue missions?\b/i.test(haystack)) return "rescue";
    if (/\bclem\b/i.test(haystack)) return "clem";
    if (/\bayatan\b/i.test(haystack)) return "ayatan";
    if (/\bhalls of ascension\b/i.test(haystack)) return "lua_puzzles";
    if (/\bdragon key vaults?\b/i.test(haystack)) return "dragon_vaults";
    if (/\bgranum crown\b/i.test(haystack)) return "granum";
    if (/\bperita rebellion\b/i.test(haystack)) return "perita";
    if (/\bollie's crash course\b/i.test(haystack)) return "ollie_race";
    if (/\bsilver grove\b/i.test(haystack)) return "silver_grove";
    if (/\bnecramech\b/i.test(haystack)) return "necramech";
    if (/\blich\b|\bthrall\b/i.test(haystack)) return "adversary";
    return null;
}

function estimateEffortTier(
    challenge: NightwaveAct,
    haystack: string,
    requiresMissionMode: RequiredMissionMode | null,
): NightwaveEffortTier {
    if (requiresMissionMode === "orbiter") return "quick";
    if (/\bless than 90 seconds\b/i.test(haystack)) return "quick";

    if (
        /\b20 minutes\b|\bsurvive for over\b|\bmirror defense\b|\barchon hunt\b|\barchimedea\b|\bsorties\b|\beidolon hydrolyst\b|\bexploiter orb\b|\borowyrm\b|\bdecrees\b|\bsanctuary onslaught\b|\bera\/tier of relic\b|\bthe index\b|\brare fish\b|\brare servofish\b|\brare gems\b|\bperfect animal captures?\b/i.test(
            haystack,
        )
    ) {
        return "endurance";
    }

    if (/\bbounties\b/i.test(haystack)) {
        return "endurance";
    }

    const missionCountMatch = /\bcomplete\s+(\d+)\s+/i.exec(haystack);
    if (missionCountMatch?.[1]) {
        const count = Number(missionCountMatch[1]);
        if (Number.isFinite(count) && count >= 5) return "endurance";
        if (Number.isFinite(count) && count === 1) return "quick";
    }

    if (challenge.isDaily && !challenge.isPermanent) return "quick";

    if (
        /\bcomplete a mission\b|\bclem\b|\bayatan\b|\btusk thumper\b|\bgranum crown\b|\brequiem obelisks?\b|\bk-drive race\b|\bshawzin\b|\bpuzzle in duviri\b|\bforward artillery\b|\bboarding party\b|\b20 enemies in 5 seconds\b/i.test(
            haystack,
        )
    ) {
        return "quick";
    }

    return "short";
}

function parseNightwaveActInternal(challenge: NightwaveAct): InternalParsedAct {
    const cleanTitle = cleanNightwaveText(challenge.title || "Untitled Act");
    const cleanDesc = cleanNightwaveText(challenge.desc || "");
    const haystack = `${cleanTitle} ${cleanDesc}`.toLowerCase();
    const reputation = Number.isFinite(challenge.reputation) && challenge.reputation > 0
        ? Math.floor(challenge.reputation)
        : 0;

    const actTier: NightwaveActTierKind = challenge.isElite
        ? "elite_weekly"
        : challenge.isDaily && !challenge.isPermanent
            ? "daily"
            : challenge.isPermanent
                ? "permanent_weekly"
                : "weekly";

    const actTierLabel = actTier === "elite_weekly"
        ? "Elite Weekly"
        : actTier === "daily"
            ? "Daily"
            : actTier === "permanent_weekly"
                ? "Permanent"
                : "Weekly";

    const tags: NightwaveActivityTag[] = [];
    const pushTag = (tag: NightwaveActivityTag) => {
        if (!tags.includes(tag)) tags.push(tag);
    };

    const elements: string[] = [];
    for (const [label, pattern] of ELEMENT_MATCHERS) {
        if (pattern.test(haystack)) elements.push(label);
    }

    let exclusiveWeaponSlot: ExclusiveWeaponSlot | null = null;
    let requiredWeaponCategory: WeaponCategory | null = null;
    let weaponHint: string | null = null;

    if (/\bonly a primary weapon equipped\b/i.test(haystack)) {
        exclusiveWeaponSlot = "primary";
        requiredWeaponCategory = "primary";
        weaponHint = "Only Primary";
    } else if (/\bonly a secondary weapon equipped\b/i.test(haystack)) {
        exclusiveWeaponSlot = "secondary";
        requiredWeaponCategory = "secondary";
        weaponHint = "Only Secondary";
    } else if (/\bonly a melee weapon equipped\b/i.test(haystack)) {
        exclusiveWeaponSlot = "melee";
        requiredWeaponCategory = "melee";
        weaponHint = "Only Melee";
    } else if (/\bonly a single pistol and a glaive equipped\b/i.test(haystack)) {
        exclusiveWeaponSlot = "pistol_glaive";
        weaponHint = "Pistol + Glaive";
    } else if (/\bprimary,\s*secondary,\s*and\s*melee\s*weapons\b/i.test(haystack)) {
        exclusiveWeaponSlot = "all_three";
        weaponHint = "Primary + Secondary + Melee";
    } else if (/\bprimary bow\b|\bsingle bow shot\b|\bwith a bow\b/i.test(haystack)) {
        requiredWeaponCategory = "primary";
        weaponHint = "Primary Bow";
    } else if (/\bprimary rifle\b|\bwith a rifle\b/i.test(haystack)) {
        requiredWeaponCategory = "primary";
        weaponHint = "Primary Rifle";
    } else if (/\bprimary shotgun\b|\bwith a shotgun\b/i.test(haystack)) {
        requiredWeaponCategory = "primary";
        weaponHint = "Primary Shotgun";
    } else if (/\bprimary sniper\b|\bsniper rifle\b/i.test(haystack)) {
        requiredWeaponCategory = "primary";
        weaponHint = "Primary Sniper";
    } else if (/\bwith a primary weapon\b/i.test(haystack)) {
        requiredWeaponCategory = "primary";
        weaponHint = "Primary";
    } else if (/\bwith a secondary weapon\b/i.test(haystack)) {
        requiredWeaponCategory = "secondary";
        weaponHint = "Secondary";
    } else if (/\bwith (?:a |your )?melee weapon\b|\bheavy slam melee\b/i.test(haystack)) {
        requiredWeaponCategory = "melee";
        weaponHint = "Melee";
    } else if (/\bwith an archgun\b/i.test(haystack)) {
        requiredWeaponCategory = "archgun";
        weaponHint = "Archgun";
    } else if (/\bincarnon form\b|\bincarnon weapon\b/i.test(haystack)) {
        weaponHint = "Incarnon";
    }

    let requiresMissionMode: RequiredMissionMode | null = null;
    let openWorldZone: OpenWorldZone | null = null;
    let isDedicatedSyndicateMission = false;

    const isOrbiter =
        /\b(claim an item from your foundry|customize .* colors|decoration in your orbiter|sell any item .* for credits|feed the helminth|dissolve an arcane|riven slivers|mod transmutations?|polarize a weapon|interact with your kubrow|visit a featured dojo|donate to the leverian)\b/i.test(
            haystack,
        );

    if (isOrbiter) {
        pushTag("orbiter_instant");
        requiresMissionMode = "orbiter";
    } else {
        if (elements.length > 0) pushTag("elemental_damage");
        if (exclusiveWeaponSlot !== null || requiredWeaponCategory !== null || weaponHint !== null) {
            pushTag("weapon_slot");
        }
        if (/\beximus\b/i.test(haystack)) {
            pushTag("eximus_kills");
        }
        if (/\b(unlock (?:\d+ )?relics?|era\/tier of relic|open .* relics?|void traces|void fissures?|fissure missions?)\b/i.test(haystack)) {
            pushTag("relic_fissure");
        }
        if (/\bsteel path\b/i.test(haystack)) {
            pushTag("steel_path");
        }
        if (/\b(syndicate|medallions?|cephalon simaris)\b/i.test(haystack)) {
            pushTag("syndicate");
            const isPassive = /\bgain a total of .* standing across all syndicate\b/i.test(haystack);
            const isSimaris = /\bcephalon simaris\b/i.test(haystack);
            if (!isPassive && !isSimaris) {
                isDedicatedSyndicateMission = true;
            }
        }

        if (/\b(railjack|crewships?|forward artillery|boarding party)\b/i.test(haystack)) {
            pushTag("railjack");
            requiresMissionMode = "railjack";
        } else if (/\b(plains of eidolon|tusk thumper|eidolon hydrolyst|earth fisher|earth miner|earth bounty)\b/i.test(haystack)) {
            openWorldZone = "plains";
            pushTag("open_world");
            requiresMissionMode = "open_world";
        } else if (/\b(orb vallis|servofish|profit-taker|exploiter orb|perfect animal captures?|venus fisher|venus miner|venus bounty)\b/i.test(haystack) && !/\bcambion drift\b/i.test(haystack)) {
            openWorldZone = "vallis";
            pushTag("open_world");
            requiresMissionMode = "open_world";
        } else if (/\bcambion drift\b|\bisolation vault\b|\bvome or fass\b|\brequiem obelisks?\b/i.test(haystack) && !/\borb vallis\b/i.test(haystack)) {
            openWorldZone = "cambion";
            pushTag("open_world");
            requiresMissionMode = "open_world";
        } else if (/\b(duviri|orowyrm|kaithe|shawzin|the circuit|isleweaver)\b/i.test(haystack)) {
            openWorldZone = "duviri";
            pushTag("open_world");
            requiresMissionMode = "open_world";
        } else if (/\b(bounties in the zariman|zariman bounty|void angels? in the zariman)\b/i.test(haystack)) {
            openWorldZone = "zariman";
            pushTag("open_world");
            requiresMissionMode = "open_world";
        } else if (/\bdeepmines\b/i.test(haystack)) {
            openWorldZone = "deepmines";
            pushTag("open_world");
            requiresMissionMode = "open_world";
        } else if (/\b(k-drive|velocipod|atomicycle)\b/i.test(haystack)) {
            openWorldZone = "any_landscape";
            pushTag("open_world");
            requiresMissionMode = "open_world";
        }

        if (/\b(profit-taker|exploiter orb|eidolon hydrolyst|orowyrm)\b/i.test(haystack)) {
            pushTag("assassination_boss");
        }

        if (requiresMissionMode === null) {
            if (/\bexterminat(?:e|ion)\b/i.test(haystack)) {
                pushTag("exterminate");
                requiresMissionMode = "exterminate";
            } else if (/\bcapture missions?\b|\bfast capture\b/i.test(haystack)) {
                pushTag("capture");
                requiresMissionMode = "capture";
            } else if (/\bsabotage\b|\bcaches across any mission\b|\bresource caches\b|\bcache hunter\b/i.test(haystack)) {
                pushTag("sabotage");
                requiresMissionMode = "sabotage";
            } else if (/\bspy\b/i.test(haystack)) {
                pushTag("spy");
                requiresMissionMode = "spy";
            } else if (/\bsurvival\b|\bsurvive for\b/i.test(haystack)) {
                pushTag("survival");
                requiresMissionMode = "survival";
            } else if (/\bmirror defense\b/i.test(haystack)) {
                pushTag("endless_mission");
                requiresMissionMode = "mirror_defense";
            } else if (/\bdefense missions?\b|\breaching at least wave\b/i.test(haystack)) {
                pushTag("endless_mission");
                requiresMissionMode = "defense";
            } else if (/\bdisruption\b|\bconduits\b/i.test(haystack)) {
                pushTag("endless_mission");
                requiresMissionMode = "disruption";
            } else if (/\bexcavat(?:or|ion)\b/i.test(haystack)) {
                pushTag("endless_mission");
                requiresMissionMode = "excavation";
            } else if (/\balchemy\b/i.test(haystack)) {
                pushTag("endless_mission");
                requiresMissionMode = "alchemy";
            } else if (/\bvoid flood\b|\bruptures\b/i.test(haystack)) {
                pushTag("endless_mission");
                requiresMissionMode = "void_flood";
            } else if (/\bvoid armageddon\b/i.test(haystack)) {
                pushTag("endless_mission");
                requiresMissionMode = "void_armageddon";
            } else if (/\bsanctuary onslaught\b/i.test(haystack)) {
                pushTag("endless_mission");
                requiresMissionMode = "sanctuary_onslaught";
            } else if (/\barbitration\b/i.test(haystack)) {
                pushTag("endless_mission");
                requiresMissionMode = "arbitration";
            } else if (/\bassassination\b|\bropalolyst\b|\befervon tank\b|\bdefeat roathe\b|\bdescendia\b/i.test(haystack)) {
                pushTag("assassination_boss");
                requiresMissionMode = "assassination";
            } else if (/\bnightmare missions?\b/i.test(haystack)) {
                pushTag("special_mode");
                requiresMissionMode = "nightmare";
            } else if (/\binvasion missions?\b/i.test(haystack)) {
                pushTag("special_mode");
                requiresMissionMode = "invasion";
            } else if (/\bsorties?\b/i.test(haystack)) {
                pushTag("special_mode");
                requiresMissionMode = "sortie";
            } else if (/\barchon hunt\b/i.test(haystack)) {
                pushTag("special_mode");
                requiresMissionMode = "archon_hunt";
            } else if (/\bkuva siphon\b/i.test(haystack)) {
                pushTag("special_mode");
                requiresMissionMode = "kuva_siphon";
            } else if (/\bnetracell\b/i.test(haystack)) {
                pushTag("special_mode");
                requiresMissionMode = "netracell";
            } else if (/\barchimedea\b/i.test(haystack)) {
                pushTag("special_mode");
                requiresMissionMode = "archimedea";
            } else if (/\bthe index\b/i.test(haystack)) {
                pushTag("special_mode");
                requiresMissionMode = "index";
            } else {
                const specialSub = detectSpecialSubMode(haystack);
                if (specialSub) {
                    pushTag("special_mode");
                    requiresMissionMode = `special:${specialSub}`;
                }
            }
        }

        const hasSpecificKillTag =
            tags.includes("elemental_damage") ||
            tags.includes("weapon_slot") ||
            tags.includes("eximus_kills") ||
            tags.includes("assassination_boss") ||
            requiresMissionMode === "open_world" ||
            requiresMissionMode === "railjack";

        if (
            !hasSpecificKillTag &&
            /\b(kill (?:\d+|an?) enemies|kill \d+ enemies in \d+ seconds|with abilities|head\s*shots?|finishers?|aim gliding|while sliding|mercy kill|suspend .* enemies|drones or ospreys)\b/i.test(
                haystack,
            )
        ) {
            pushTag("general_kills");
        }

        if (tags.length === 0) {
            pushTag("in_mission_utility");
        }
    }

    const effortTier = estimateEffortTier(challenge, haystack, requiresMissionMode);
    const effortInfo = EFFORT_META[effortTier];
    const efficiencyScore = Math.round(reputation / effortInfo.minutes);

    return {
        id: challenge.id,
        title: cleanTitle,
        cleanDesc,
        reputation,
        actTier,
        actTierLabel,
        tags,
        elements,
        weaponHint,
        effortTier,
        effortLabel: effortInfo.label,
        estimatedMinutesHeuristic: effortInfo.minutes,
        efficiencyScore,
        overlapCount: 0,
        exclusiveWeaponSlot,
        requiredWeaponCategory,
        openWorldZone,
        isDedicatedSyndicateMission,
        requiresMissionMode,
    };
}

export function classifyNightwaveAct(challenge: NightwaveAct): ClassifiedNightwaveAct {
    const parsed = parseNightwaveActInternal(challenge);
    return {
        id: parsed.id,
        title: parsed.title,
        cleanDesc: parsed.cleanDesc,
        reputation: parsed.reputation,
        actTier: parsed.actTier,
        actTierLabel: parsed.actTierLabel,
        tags: parsed.tags,
        elements: parsed.elements,
        weaponHint: parsed.weaponHint,
        effortTier: parsed.effortTier,
        effortLabel: parsed.effortLabel,
        estimatedMinutesHeuristic: parsed.estimatedMinutesHeuristic,
        efficiencyScore: parsed.efficiencyScore,
        overlapCount: parsed.overlapCount,
    };
}

type QueueOverlay = "relic_fissure" | "syndicate" | "nightmare" | "invasion" | null;
type LoadoutMode = "full" | "only_primary" | "only_secondary" | "only_melee" | "pistol_glaive";

interface RunTemplate {
    baseMode: RequiredMissionMode | "fast_combat";
    openWorldZone: OpenWorldZone | null;
    queueOverlay: QueueOverlay;
    steelPath: boolean;
    loadoutMode: LoadoutMode;
}

const FISSURE_COMPATIBLE_MODES: Readonly<Record<string, true>> = {
    fast_combat: true,
    exterminate: true,
    capture: true,
    sabotage: true,
    spy: true,
    survival: true,
    defense: true,
    disruption: true,
    excavation: true,
    alchemy: true,
    void_flood: true,
    railjack: true,
};

const ALERT_OVERLAY_COMPATIBLE_MODES: Readonly<Record<string, true>> = {
    fast_combat: true,
    exterminate: true,
    capture: true,
    sabotage: true,
    spy: true,
    survival: true,
    defense: true,
    excavation: true,
};

function canActProgressInTemplate(act: InternalParsedAct, template: RunTemplate): boolean {
    if (act.requiresMissionMode === "orbiter") return false;

    if (act.exclusiveWeaponSlot === "primary" && template.loadoutMode !== "only_primary") return false;
    if (act.exclusiveWeaponSlot === "secondary" && template.loadoutMode !== "only_secondary") return false;
    if (act.exclusiveWeaponSlot === "melee" && template.loadoutMode !== "only_melee") return false;
    if (act.exclusiveWeaponSlot === "pistol_glaive" && template.loadoutMode !== "pistol_glaive") return false;
    if (act.exclusiveWeaponSlot === "all_three" && template.loadoutMode !== "full") return false;

    if (template.loadoutMode === "only_primary" && (act.requiredWeaponCategory === "secondary" || act.requiredWeaponCategory === "melee")) return false;
    if (template.loadoutMode === "only_secondary" && (act.requiredWeaponCategory === "primary" || act.requiredWeaponCategory === "melee")) return false;
    if (template.loadoutMode === "only_melee" && (act.requiredWeaponCategory === "primary" || act.requiredWeaponCategory === "secondary")) return false;
    if (template.loadoutMode === "pistol_glaive" && act.requiredWeaponCategory === "primary") return false;

    if (
        template.baseMode === "open_world" &&
        template.openWorldZone === "duviri" &&
        (act.tags.includes("weapon_slot") ||
            act.tags.includes("elemental_damage") ||
            act.exclusiveWeaponSlot !== null ||
            act.tags.includes("in_mission_utility"))
    ) {
        return false;
    }

    if (template.baseMode === "index" && act.tags.includes("in_mission_utility")) {
        return false;
    }

    if (act.tags.includes("relic_fissure") && template.queueOverlay !== "relic_fissure") return false;
    if (act.isDedicatedSyndicateMission && template.queueOverlay !== "syndicate") return false;
    if (act.requiresMissionMode === "nightmare" && template.queueOverlay !== "nightmare") return false;
    if (act.requiresMissionMode === "invasion" && template.queueOverlay !== "invasion") return false;
    if (act.tags.includes("steel_path") && !template.steelPath) return false;

    if (act.requiresMissionMode === "open_world") {
        if (template.baseMode !== "open_world") return false;
        if (act.openWorldZone === "any_landscape") {
            return template.openWorldZone === "plains" || template.openWorldZone === "vallis" || template.openWorldZone === "cambion" || template.openWorldZone === "any_landscape";
        }
        return act.openWorldZone === template.openWorldZone;
    }

    if (act.requiresMissionMode === "nightmare" || act.requiresMissionMode === "invasion") {
        return true;
    }

    if (act.requiresMissionMode !== null) {
        return template.baseMode === act.requiresMissionMode;
    }

    return true;
}

const MODE_DISPLAY_LABELS: Readonly<Record<string, string>> = {
    fast_combat: "Fast Capture / Exterminate",
    exterminate: "Exterminate",
    capture: "Capture",
    sabotage: "Sabotage",
    spy: "Spy",
    survival: "Survival",
    defense: "Defense",
    mirror_defense: "Mirror Defense",
    disruption: "Disruption",
    excavation: "Excavation",
    alchemy: "Alchemy",
    void_flood: "Void Flood",
    void_armageddon: "Void Armageddon",
    sanctuary_onslaught: "Sanctuary Onslaught",
    arbitration: "Arbitration",
    assassination: "Assassination",
    sortie: "Sortie",
    archon_hunt: "Archon Hunt",
    kuva_siphon: "Kuva Siphon",
    netracell: "Netracell",
    archimedea: "Archimedea",
    index: "The Index",
    railjack: "Railjack",
};

const ZONE_DISPLAY_LABELS: Readonly<Record<OpenWorldZone, string>> = {
    plains: "Plains of Eidolon",
    vallis: "Orb Vallis",
    cambion: "Cambion Drift",
    zariman: "Zariman",
    duviri: "Duviri",
    deepmines: "Deepmines",
    any_landscape: "Open Landscape",
};

function formatTemplateLabel(template: RunTemplate): string {
    const parts: string[] = [];
    if (template.steelPath) parts.push("Steel Path");

    if (template.queueOverlay === "relic_fissure") {
        if (template.baseMode === "railjack") {
            parts.push("Void Storm Railjack");
        } else if (template.baseMode === "fast_combat") {
            parts.push("Void Fissure (Capture / Exterminate)");
        } else {
            parts.push(`Void Fissure ${MODE_DISPLAY_LABELS[template.baseMode] ?? "Mission"}`);
        }
    } else if (template.queueOverlay === "syndicate") {
        parts.push(
            template.baseMode === "fast_combat"
                ? "Syndicate Mission"
                : `Syndicate ${MODE_DISPLAY_LABELS[template.baseMode] ?? "Mission"}`,
        );
    } else if (template.queueOverlay === "nightmare") {
        parts.push(
            template.baseMode === "fast_combat"
                ? "Nightmare Mission"
                : `Nightmare ${MODE_DISPLAY_LABELS[template.baseMode] ?? "Mission"}`,
        );
    } else if (template.queueOverlay === "invasion") {
        parts.push(
            template.baseMode === "fast_combat"
                ? "Invasion Mission"
                : `Invasion ${MODE_DISPLAY_LABELS[template.baseMode] ?? "Mission"}`,
        );
    } else if (template.baseMode === "open_world" && template.openWorldZone) {
        parts.push(`${ZONE_DISPLAY_LABELS[template.openWorldZone]} Session`);
    } else if (template.baseMode.startsWith("special:")) {
        const sub = template.baseMode.slice("special:".length).replace(/_/g, " ");
        parts.push(`${sub.charAt(0).toUpperCase()}${sub.slice(1)} Run`);
    } else {
        parts.push(`${MODE_DISPLAY_LABELS[template.baseMode] ?? "Combat"} Run`);
    }

    return parts.join(" ");
}

function buildLoadoutHint(acts: ReadonlyArray<InternalParsedAct>, loadoutMode: LoadoutMode): string | null {
    const hints: string[] = [];
    if (loadoutMode === "only_primary") hints.push("Equip Primary only");
    else if (loadoutMode === "only_secondary") hints.push("Equip Secondary only");
    else if (loadoutMode === "only_melee") hints.push("Equip Melee only");
    else if (loadoutMode === "pistol_glaive") hints.push("Equip Single Pistol + Glaive");
    else {
        const weaponHints = Array.from(
            new Set(acts.map((a) => a.weaponHint).filter((w): w is string => Boolean(w))),
        );
        if (weaponHints.length > 0) {
            hints.push(`Use ${weaponHints.join(" + ")}`);
        }
    }

    const elements = Array.from(new Set(acts.flatMap((a) => a.elements)));
    if (elements.length > 0) {
        hints.push(`Mod for ${elements.join(" + ")}`);
    }

    return hints.length > 0 ? hints.join(" · ") : null;
}

function templateSimplicityScore(template: RunTemplate): number {
    let score = 0;
    if (!template.steelPath) score += 4;
    if (template.loadoutMode === "full") score += 2;
    if (template.queueOverlay === null) score += 1;
    if (template.baseMode === "capture" || template.baseMode === "exterminate" || template.baseMode === "fast_combat") {
        score += 3;
    }
    return score;
}

function detectOverlapCombos(uncompleted: ReadonlyArray<InternalParsedAct>): {
    combos: NightwaveOverlapCombo[];
    maxOverlapByActId: Map<string, number>;
} {
    const maxOverlapByActId = new Map<string, number>();
    if (uncompleted.length < 2) {
        return { combos: [], maxOverlapByActId };
    }

    const baseModes = new Set<RequiredMissionMode | "fast_combat">(["fast_combat"]);
    const openWorldZones = new Set<OpenWorldZone>();
    const overlays = new Set<QueueOverlay>([null]);
    let hasSteelPathAct = false;
    const loadoutModes = new Set<LoadoutMode>(["full"]);

    for (const act of uncompleted) {
        if (act.requiresMissionMode === "orbiter") continue;
        if (act.requiresMissionMode === "open_world" && act.openWorldZone) {
            openWorldZones.add(act.openWorldZone);
        } else if (
            act.requiresMissionMode !== null &&
            act.requiresMissionMode !== "nightmare" &&
            act.requiresMissionMode !== "invasion"
        ) {
            baseModes.add(act.requiresMissionMode);
        }

        if (act.tags.includes("relic_fissure")) overlays.add("relic_fissure");
        if (act.isDedicatedSyndicateMission) overlays.add("syndicate");
        if (act.requiresMissionMode === "nightmare") overlays.add("nightmare");
        if (act.requiresMissionMode === "invasion") overlays.add("invasion");
        if (act.tags.includes("steel_path")) hasSteelPathAct = true;

        if (act.exclusiveWeaponSlot === "primary") loadoutModes.add("only_primary");
        else if (act.exclusiveWeaponSlot === "secondary") loadoutModes.add("only_secondary");
        else if (act.exclusiveWeaponSlot === "melee") loadoutModes.add("only_melee");
        else if (act.exclusiveWeaponSlot === "pistol_glaive") loadoutModes.add("pistol_glaive");
    }

    const steelPathOptions = hasSteelPathAct ? [false, true] : [false];
    const templates: RunTemplate[] = [];

    for (const baseMode of baseModes) {
        for (const queueOverlay of overlays) {
            if (queueOverlay === "relic_fissure" && !FISSURE_COMPATIBLE_MODES[baseMode]) continue;
            if (
                (queueOverlay === "syndicate" || queueOverlay === "nightmare" || queueOverlay === "invasion") &&
                !ALERT_OVERLAY_COMPATIBLE_MODES[baseMode]
            ) {
                continue;
            }
            for (const steelPath of steelPathOptions) {
                for (const loadoutMode of loadoutModes) {
                    templates.push({
                        baseMode,
                        openWorldZone: null,
                        queueOverlay,
                        steelPath,
                        loadoutMode,
                    });
                }
            }
        }
    }

    for (const zone of openWorldZones) {
        for (const steelPath of steelPathOptions) {
            for (const loadoutMode of loadoutModes) {
                templates.push({
                    baseMode: "open_world",
                    openWorldZone: zone,
                    queueOverlay: null,
                    steelPath,
                    loadoutMode,
                });
            }
        }
    }

    const bestBySignature = new Map<
        string,
        { template: RunTemplate; acts: InternalParsedAct[]; actIdSet: Set<string>; combinedStanding: number }
    >();

    for (const template of templates) {
        const compatible = uncompleted.filter((act) => canActProgressInTemplate(act, template));
        if (compatible.length < 2) continue;

        const sortedIds = compatible.map((a) => a.id).sort();
        const signature = sortedIds.join("|");
        const existing = bestBySignature.get(signature);
        if (!existing || templateSimplicityScore(template) > templateSimplicityScore(existing.template)) {
            const combinedStanding = compatible.reduce((sum, act) => sum + act.reputation, 0);
            bestBySignature.set(signature, {
                template,
                acts: compatible,
                actIdSet: new Set(sortedIds),
                combinedStanding,
            });
        }
    }

    const candidates = [...bestBySignature.values()];
    const maximal = candidates.filter((candidate, idx) => {
        for (let otherIdx = 0; otherIdx < candidates.length; otherIdx += 1) {
            if (idx === otherIdx) continue;
            const other = candidates[otherIdx]!;
            if (other.actIdSet.size <= candidate.actIdSet.size) continue;
            let isSubset = true;
            for (const id of candidate.actIdSet) {
                if (!other.actIdSet.has(id)) {
                    isSubset = false;
                    break;
                }
            }
            if (isSubset) return false;
        }
        return true;
    });

    maximal.sort((a, b) => {
        if (b.acts.length !== a.acts.length) return b.acts.length - a.acts.length;
        if (b.combinedStanding !== a.combinedStanding) return b.combinedStanding - a.combinedStanding;
        return formatTemplateLabel(a.template).localeCompare(formatTemplateLabel(b.template));
    });

    for (const entry of maximal) {
        const partnerCount = entry.acts.length - 1;
        for (const act of entry.acts) {
            const prev = maxOverlapByActId.get(act.id) ?? 0;
            if (partnerCount > prev) maxOverlapByActId.set(act.id, partnerCount);
        }
    }

    const combos: NightwaveOverlapCombo[] = maximal.map((entry, idx) => ({
        id: `combo-${idx}-${[...entry.actIdSet].join("_")}`,
        label: formatTemplateLabel(entry.template),
        loadoutHint: buildLoadoutHint(entry.acts, entry.template.loadoutMode),
        actIds: entry.acts.map((a) => a.id),
        acts: entry.acts.map((a) => ({
            id: a.id,
            title: a.title,
            cleanDesc: a.cleanDesc,
            reputation: a.reputation,
            actTier: a.actTier,
            actTierLabel: a.actTierLabel,
            tags: a.tags,
            elements: a.elements,
            weaponHint: a.weaponHint,
            effortTier: a.effortTier,
            effortLabel: a.effortLabel,
            estimatedMinutesHeuristic: a.estimatedMinutesHeuristic,
            efficiencyScore: a.efficiencyScore,
            overlapCount: maxOverlapByActId.get(a.id) ?? 0,
        })),
        combinedStanding: entry.combinedStanding,
    }));

    return { combos, maxOverlapByActId };
}

function toPublicAct(act: InternalParsedAct, overlapCount: number): ClassifiedNightwaveAct {
    return {
        id: act.id,
        title: act.title,
        cleanDesc: act.cleanDesc,
        reputation: act.reputation,
        actTier: act.actTier,
        actTierLabel: act.actTierLabel,
        tags: act.tags,
        elements: act.elements,
        weaponHint: act.weaponHint,
        effortTier: act.effortTier,
        effortLabel: act.effortLabel,
        estimatedMinutesHeuristic: act.estimatedMinutesHeuristic,
        efficiencyScore: act.efficiencyScore,
        overlapCount,
    };
}

export function buildNightwaveSessionPlan(
    challenges: ReadonlyArray<NightwaveAct>,
    doneIds: ReadonlySet<string> | ReadonlyArray<string>,
    currentStandingInTier?: number | null,
): NightwaveSessionPlan {
    const doneSet: ReadonlySet<string> = doneIds instanceof Set ? doneIds : new Set(doneIds);
    const standingInTier = normalizeStandingInTier(currentStandingInTier);

    const parsedAll = challenges.map(parseNightwaveActInternal);
    const completedInternal = parsedAll.filter((act) => doneSet.has(act.id));
    const remainingInternal = parsedAll.filter((act) => !doneSet.has(act.id));

    const earnedStanding = completedInternal.reduce((sum, act) => sum + act.reputation, 0);
    const totalRemainingStanding = remainingInternal.reduce((sum, act) => sum + act.reputation, 0);
    const totalAvailableStanding = earnedStanding + totalRemainingStanding;

    const { combos, maxOverlapByActId } = detectOverlapCombos(remainingInternal);

    const rankedActs = remainingInternal
        .map((act) => toPublicAct(act, maxOverlapByActId.get(act.id) ?? 0))
        .sort((a, b) => {
            if (b.efficiencyScore !== a.efficiencyScore) return b.efficiencyScore - a.efficiencyScore;
            if (b.overlapCount !== a.overlapCount) return b.overlapCount - a.overlapCount;
            if (b.reputation !== a.reputation) return b.reputation - a.reputation;
            return a.title.localeCompare(b.title);
        });

    const completedActs = completedInternal.map((act) => toPublicAct(act, 0));

    const projectedStandingAfterAll = standingInTier + totalRemainingStanding;
    const tiersGained = Math.floor(projectedStandingAfterAll / NIGHTWAVE_STANDING_PER_TIER);
    const standingIntoNextTier = projectedStandingAfterAll % NIGHTWAVE_STANDING_PER_TIER;
    const standingNeededForNextTier = NIGHTWAVE_STANDING_PER_TIER - standingIntoNextTier;

    return {
        totalActs: challenges.length,
        completedActsCount: completedActs.length,
        remainingActsCount: rankedActs.length,
        earnedStanding,
        totalAvailableStanding,
        totalRemainingStanding,
        currentStandingInTier: standingInTier,
        projectedStandingAfterAll,
        tiersGained,
        standingIntoNextTier,
        standingNeededForNextTier,
        rankedActs,
        completedActs,
        overlapCombos: combos,
    };
}

export interface NightwaveChallengeOptimizerProps {
    challenges: ReadonlyArray<NightwaveAct>;
    doneIds: ReadonlySet<string> | ReadonlyArray<string>;
    onToggleDone: (challengeId: string) => void;
    currentStanding?: number | null;
    className?: string;
}

const FOCUS_RING =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]";

function actTierBadgeClass(tier: NightwaveActTierKind): string {
    switch (tier) {
        case "elite_weekly":
            return "border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]";
        case "daily":
            return "border-[color:var(--wf-info)]/45 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]";
        case "permanent_weekly":
            return "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-strong)] text-[color:var(--wf-text-muted)]";
        default:
            return "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]";
    }
}

function effortBadgeClass(effort: NightwaveEffortTier): string {
    switch (effort) {
        case "quick":
            return "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]";
        case "short":
            return "border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]";
        default:
            return "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]";
    }
}

export function NightwaveChallengeOptimizer(props: NightwaveChallengeOptimizerProps) {
    const standingInputId = useId();
    const [standingOverride, setStandingOverride] = useState<number | null>(null);
    const [showCompleted, setShowCompleted] = useState(false);
    const [showAllCombos, setShowAllCombos] = useState(false);

    const effectiveStanding = standingOverride ?? normalizeStandingInTier(props.currentStanding);

    const plan = useMemo(
        () => buildNightwaveSessionPlan(props.challenges, props.doneIds, effectiveStanding),
        [props.challenges, props.doneIds, effectiveStanding],
    );

    if (props.challenges.length === 0) {
        return (
            <div
                className={[
                    "rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4",
                    props.className,
                ].filter(Boolean).join(" ")}
            >
                <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                    No active Nightwave acts right now
                </div>
                <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                    Active Daily, Weekly, and Elite Weekly acts will be ranked and grouped into single-run combos once a Nightwave broadcast is live.
                </p>
            </div>
        );
    }

    const visibleCombos = showAllCombos ? plan.overlapCombos : plan.overlapCombos.slice(0, 3);
    const prestigeCredEstimate = plan.tiersGained * NORA_PRESTIGE_CREDS_PER_TIER;

    const efficiencyRows: ReactNode[] = [];
    let runningStanding = plan.currentStandingInTier;

    plan.rankedActs.forEach((act, index) => {
        const beforeStanding = runningStanding;
        runningStanding += act.reputation;
        const tiersBefore = Math.floor(beforeStanding / NIGHTWAVE_STANDING_PER_TIER);
        const tiersAfter = Math.floor(runningStanding / NIGHTWAVE_STANDING_PER_TIER);

        efficiencyRows.push(
            <div
                key={act.id}
                className="flex items-start justify-between gap-3 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2.5 transition-colors hover:border-[color:var(--wf-border-strong)]"
            >
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    <button
                        type="button"
                        aria-pressed={false}
                        aria-label={`Mark ${act.title} completed`}
                        onClick={() => props.onToggleDone(act.id)}
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] text-xs font-bold text-[color:var(--wf-text-muted)] transition hover:border-[color:var(--wf-success)] hover:bg-[color:var(--wf-success-soft)] hover:text-[color:var(--wf-success)] sm:h-9 sm:w-9 ${FOCUS_RING}`}
                    >
                        ✓
                    </button>
                    <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[11px] font-semibold text-[color:var(--wf-text-dim)]">
                                #{index + 1}
                            </span>
                            <span
                                className={[
                                    "rounded-full border px-2 py-0.5 text-[11px] font-semibold",
                                    actTierBadgeClass(act.actTier),
                                ].join(" ")}
                            >
                                {act.actTierLabel}
                            </span>
                            <span className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                {act.title}
                            </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">{act.cleanDesc}</p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <span
                                className={[
                                    "rounded-full border px-2 py-0.5 text-[11px] font-medium",
                                    effortBadgeClass(act.effortTier),
                                ].join(" ")}
                            >
                                {act.effortLabel}
                            </span>
                            {act.overlapCount > 0 ? (
                                <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--wf-accent-text)]">
                                    Stacks with +{act.overlapCount} act{act.overlapCount === 1 ? "" : "s"}
                                </span>
                            ) : null}
                            {act.tags.map((tag) => (
                                <span
                                    key={tag}
                                    className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[11px] text-[color:var(--wf-text-dim)]"
                                >
                                    {TAG_LABELS[tag]}
                                </span>
                            ))}
                        </div>
                    </div>
                </div>
                <div className="shrink-0 text-right">
                    <div className="font-mono text-sm font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                        +{act.reputation.toLocaleString()}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[color:var(--wf-text-dim)]">
                        {runningStanding.toLocaleString()} cum.
                    </div>
                </div>
            </div>,
        );

        if (tiersAfter > tiersBefore) {
            const crossedCount = tiersAfter - tiersBefore;
            efficiencyRows.push(
                <div
                    key={`tier-milestone-${act.id}-${tiersAfter}`}
                    className="flex items-center gap-2 py-1"
                >
                    <div className="h-px flex-1 bg-[color:var(--wf-border-strong)]" />
                    <span className="rounded-full border border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[color:var(--wf-warning)]">
                        Tier +{tiersAfter} reached{crossedCount > 1 ? ` (+${crossedCount} tiers)` : ""} · 10,000 Standing / Tier
                    </span>
                    <div className="h-px flex-1 bg-[color:var(--wf-border-strong)]" />
                </div>,
            );
        }
    });

    return (
        <div className={["space-y-4", props.className].filter(Boolean).join(" ")}>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                        Remaining Standing
                    </div>
                    <div className="mt-1 font-mono text-base font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                        {plan.totalRemainingStanding.toLocaleString()}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                        {plan.remainingActsCount} of {plan.totalActs} acts uncompleted
                    </div>
                </div>

                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                        Projected Tiers Gained
                    </div>
                    <div className="mt-1 font-mono text-base font-semibold tabular-nums text-[color:var(--wf-warning)]">
                        +{plan.tiersGained} {plan.tiersGained === 1 ? "Tier" : "Tiers"}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                        {plan.standingIntoNextTier.toLocaleString()} / 10,000 carry-over
                        {prestigeCredEstimate > 0 ? ` · ≈${prestigeCredEstimate} Prestige Creds` : ""}
                    </div>
                </div>

                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                        Top 1-Run Combo
                    </div>
                    <div className="mt-1 font-mono text-base font-semibold tabular-nums text-[color:var(--wf-accent-text)]">
                        {plan.overlapCombos[0]
                            ? `${plan.overlapCombos[0].acts.length} Acts · +${plan.overlapCombos[0].combinedStanding.toLocaleString()}`
                            : "No Multi-Act Stack"}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-[color:var(--wf-text-muted)]">
                        {plan.overlapCombos[0] ? plan.overlapCombos[0].label : "Remaining acts run individually"}
                    </div>
                </div>

                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                        <label
                            htmlFor={standingInputId}
                            className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]"
                        >
                            In-Tier Standing (0–9,999)
                        </label>
                        {standingOverride !== null ? (
                            <button
                                type="button"
                                onClick={() => setStandingOverride(null)}
                                className={`rounded px-1.5 py-0.5 text-[11px] font-semibold text-[color:var(--wf-accent-text)] hover:underline ${FOCUS_RING}`}
                            >
                                Reset
                            </button>
                        ) : null}
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                        <input
                            id={standingInputId}
                            type="number"
                            min={0}
                            max={NIGHTWAVE_STANDING_PER_TIER - 1}
                            step={500}
                            value={plan.currentStandingInTier}
                            onChange={(event) => {
                                const parsed = Number(event.target.value);
                                if (!Number.isFinite(parsed) || parsed <= 0) {
                                    setStandingOverride(0);
                                } else {
                                    setStandingOverride(Math.min(NIGHTWAVE_STANDING_PER_TIER - 1, Math.floor(parsed)));
                                }
                            }}
                            className={`min-h-11 w-full rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2.5 font-mono text-xs tabular-nums text-[color:var(--wf-text-strong)] sm:min-h-8 ${FOCUS_RING}`}
                        />
                    </div>
                </div>
            </div>

            {plan.remainingActsCount === 0 ? (
                <div className="rounded-2xl border border-[color:var(--wf-success)]/45 bg-[color:var(--wf-success-soft)] px-4 py-3 text-sm font-medium text-[color:var(--wf-success)]">
                    All {plan.totalActs} active Nightwave acts completed ({plan.earnedStanding.toLocaleString()} standing earned).
                </div>
            ) : (
                <>
                    {plan.overlapCombos.length > 0 ? (
                        <div className="space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                    <h3 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                        Stackable in 1 Run ({plan.overlapCombos.length})
                                    </h3>
                                    <p className="text-xs text-[color:var(--wf-text-muted)]">
                                        Multi-act overlap combos where one mission progresses multiple active acts simultaneously.
                                    </p>
                                </div>
                                {plan.overlapCombos.length > 3 ? (
                                    <button
                                        type="button"
                                        aria-expanded={showAllCombos}
                                        onClick={() => setShowAllCombos((prev) => !prev)}
                                        className={`inline-flex min-h-11 items-center rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs font-semibold text-[color:var(--wf-accent-text)] transition hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] sm:min-h-8 ${FOCUS_RING}`}
                                    >
                                        {showAllCombos ? "Show top 3" : `Show all ${plan.overlapCombos.length}`}
                                    </button>
                                ) : null}
                            </div>

                            <div className="grid gap-2.5 lg:grid-cols-2">
                                {visibleCombos.map((combo) => (
                                    <div
                                        key={combo.id}
                                        className="rounded-2xl border border-[color:var(--wf-accent-border)]/65 bg-[color:var(--wf-surface-1)] p-3.5"
                                    >
                                        <div className="flex flex-wrap items-start justify-between gap-2">
                                            <div>
                                                <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                                    {combo.label}
                                                </div>
                                                {combo.loadoutHint ? (
                                                    <div className="mt-0.5 text-xs font-medium text-[color:var(--wf-accent-text)]">
                                                        {combo.loadoutHint}
                                                    </div>
                                                ) : null}
                                            </div>
                                            <span className="shrink-0 rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-[color:var(--wf-accent-text)]">
                                                {combo.acts.length} Acts · +{combo.combinedStanding.toLocaleString()}
                                            </span>
                                        </div>

                                        <div className="mt-2.5 space-y-1.5">
                                            {combo.acts.map((act) => (
                                                <div
                                                    key={`${combo.id}:${act.id}`}
                                                    className="flex items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1.5"
                                                >
                                                    <div className="flex min-w-0 flex-1 items-center gap-2">
                                                        <button
                                                            type="button"
                                                            aria-pressed={false}
                                                            aria-label={`Mark ${act.title} completed`}
                                                            onClick={() => props.onToggleDone(act.id)}
                                                            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] text-xs font-bold text-[color:var(--wf-text-muted)] transition hover:border-[color:var(--wf-success)] hover:bg-[color:var(--wf-success-soft)] hover:text-[color:var(--wf-success)] sm:h-7 sm:w-7 ${FOCUS_RING}`}
                                                        >
                                                            ✓
                                                        </button>
                                                        <div className="min-w-0 flex-1">
                                                            <div className="truncate text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                                                {act.title}
                                                            </div>
                                                            <div className="truncate text-[11px] text-[color:var(--wf-text-muted)]">
                                                                {act.cleanDesc}
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                                                        +{act.reputation.toLocaleString()}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ) : null}

                    <div className="space-y-2.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <h3 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                Remaining Acts by Standing Efficiency ({plan.rankedActs.length})
                            </h3>
                            <p className="text-[11px] text-[color:var(--wf-text-muted)]">
                                Effort tiers (Quick 1–5m, Short 5–15m, Endurance 15–30m+) are planning heuristics; DE does not publish completion timers.
                            </p>
                        </div>
                        <div className="space-y-2">{efficiencyRows}</div>
                    </div>
                </>
            )}

            {plan.completedActs.length > 0 ? (
                <div className="border-t border-[color:var(--wf-border-subtle)] pt-3">
                    <button
                        type="button"
                        aria-expanded={showCompleted}
                        onClick={() => setShowCompleted((prev) => !prev)}
                        className={`inline-flex min-h-11 items-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs font-semibold text-[color:var(--wf-text-muted)] transition hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)] sm:min-h-8 ${FOCUS_RING}`}
                    >
                        {showCompleted
                            ? `Hide completed (${plan.completedActs.length})`
                            : `Show completed (${plan.completedActs.length})`}
                    </button>

                    {showCompleted ? (
                        <div className="mt-2.5 space-y-1.5">
                            {plan.completedActs.map((act) => (
                                <div
                                    key={`done-${act.id}`}
                                    className="flex items-center justify-between gap-3 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/60 px-3 py-2 opacity-80"
                                >
                                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                        <button
                                            type="button"
                                            aria-pressed={true}
                                            aria-label={`Mark ${act.title} uncompleted`}
                                            onClick={() => props.onToggleDone(act.id)}
                                            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[color:var(--wf-success)]/50 bg-[color:var(--wf-success-soft)] text-xs font-bold text-[color:var(--wf-success)] transition hover:brightness-110 sm:h-8 sm:w-8 ${FOCUS_RING}`}
                                        >
                                            ✓
                                        </button>
                                        <div className="min-w-0 flex-1">
                                            <div className="truncate text-xs font-semibold line-through text-[color:var(--wf-text-muted)]">
                                                {act.title}
                                            </div>
                                            <div className="truncate text-[11px] text-[color:var(--wf-text-dim)]">
                                                {act.cleanDesc}
                                            </div>
                                        </div>
                                    </div>
                                    <span className="shrink-0 font-mono text-xs tabular-nums text-[color:var(--wf-text-muted)]">
                                        +{act.reputation.toLocaleString()}
                                    </span>
                                </div>
                            ))}
                        </div>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}

export default NightwaveChallengeOptimizer;
