// ===== FILE: src/domain/logic/steelPathScaling.ts =====
//
// Authoritative Warframe Steel Path scaling rules (Update 45: Tau).
// Sources:
//   - https://wiki.warframe.com/w/The_Steel_Path (reviewed 2026-12-25)
//   - https://wiki.warframe.com/w/Update_43:_Jade_Shadows:_Constellations (Railjack SP)
//   - https://wiki.warframe.com/w/Update_45:_Tau (Tau SP & Hokra Brothers)

import type { StarChartNode } from "../models/starChart";

export type SteelPathScope =
    | "standard"
    | "archwing_space"
    | "railjack"
    | "duviri_landscape"
    | "duviri_undercroft"
    | "tau"
    | "not_applicable";

export interface SteelPathModifierSummary {
    scope: SteelPathScope;
    levelDelta: number;
    healthMultiplier: number;
    shieldMultiplier: number;
    resourceDropChanceBonusPct: number;
    modDropChanceBonusPct: number;
    miniBossLabel: string;
    steelEssenceRule: string;
    notes: readonly string[];
}

export interface EnemyLevelBand {
    min: number;
    max: number;
    levelDelta: number;
    scope: SteelPathScope;
}

const DUVIRI_LANDSCAPE_NODE_IDS: Record<string, true> = {
    "node:duviri/experience": true,
    "node:duviri/lone_story": true,
};

const SUBMERSIBLE_URANUS_TILESET_RE = /sealab|underwater|submersible/i;

/**
 * Classifies a Star Chart node into its Steel Path scaling bucket.
 *
 * Key Warframe exceptions:
 * - Space Archwing missions & Railjack Proxima missions add +50 levels (not +100).
 * - Uranus Grineer Sealab underwater Archwing missions still add +100 levels.
 * - Duviri open-landscape missions (Experience / Lone Story) add +20 levels with no HP/Shield multiplier,
 *   whereas The Circuit, The Undercroft, and Isleweaver use standard +100 / 2.5x modifiers.
 * - Tau System (Fornax & Perita) uses +100 / 2.5x and spawns Hokra Brothers instead of Acolytes.
 * - Sanctuary Onslaught / ESO, Hubs, and non-combat nodes do not have a Steel Path toggle.
 */
export function classifySteelPathScope(
    node: Pick<StarChartNode, "id" | "planetId" | "nodeType" | "missionType" | "name"> & { tileset?: string },
): SteelPathScope {
    if (node.nodeType === "hub" || node.planetId === "region:sanctuary" || node.id === "node:mr/earth/free-flight") return "not_applicable";
    if (node.planetId.endsWith("_proxima")) return "railjack";
    if (node.planetId.startsWith("region:tau_")) return "tau";
    if (node.planetId === "region:duviri") {
        if (Object.hasOwn(DUVIRI_LANDSCAPE_NODE_IDS, node.id)) return "duviri_landscape";
        return "duviri_undercroft";
    }

    const missionType = String(node.missionType ?? "");
    const tileset = String(node.tileset ?? "");
    const isArchwingMode =
        /\barchwing\b/i.test(missionType)
        || /\b(pursuit|rush)\b/i.test(missionType)
        || (tileset.length > 0 && /^archwing/i.test(tileset));

    if (isArchwingMode) {
        // Grineer Sealab underwater Archwing on Uranus still uses +100 levels per Wiki.
        if (node.planetId === "planet:uranus" && SUBMERSIBLE_URANUS_TILESET_RE.test(tileset)) {
            return "standard";
        }
        return "archwing_space";
    }

    return "standard";
}

export function getSteelPathModifierSummary(
    node: Pick<StarChartNode, "id" | "planetId" | "nodeType" | "missionType" | "name"> & { tileset?: string },
): SteelPathModifierSummary {
    const scope = classifySteelPathScope(node);
    switch (scope) {
        case "not_applicable":
            return {
                scope,
                levelDelta: 0,
                healthMultiplier: 1,
                shieldMultiplier: 1,
                resourceDropChanceBonusPct: 0,
                modDropChanceBonusPct: 0,
                miniBossLabel: "None",
                steelEssenceRule: "No Steel Path variant for this location.",
                notes: [],
            };
        case "archwing_space":
            return {
                scope,
                levelDelta: 50,
                healthMultiplier: 2.5,
                shieldMultiplier: 2.5,
                resourceDropChanceBonusPct: 100,
                modDropChanceBonusPct: 100,
                miniBossLabel: "No Acolytes (Archwing)",
                steelEssenceRule: "No Acolyte spawns in space Archwing missions.",
                notes: ["Archwing Steel Path adds +50 enemy levels instead of +100."],
            };
        case "railjack":
            return {
                scope,
                levelDelta: 50,
                healthMultiplier: 2.5,
                shieldMultiplier: 2.5,
                resourceDropChanceBonusPct: 100,
                modDropChanceBonusPct: 0,
                miniBossLabel: "No Acolytes — Eximus Steel Essence",
                steelEssenceRule: "2 Steel Essence per mission clear + Steel Essence drops from Eximus units.",
                notes: [
                    "Railjack Steel Path adds +50 enemy levels and excludes the +100% Mod Drop Chance bonus.",
                    "Drops Mk IV Lavan, Vidar, and Zetki Railjack armaments (Update 43).",
                ],
            };
        case "duviri_landscape":
            return {
                scope,
                levelDelta: 20,
                healthMultiplier: 1,
                shieldMultiplier: 1,
                resourceDropChanceBonusPct: 100,
                modDropChanceBonusPct: 100,
                miniBossLabel: "Enhanced Orowyrm (no Acolytes)",
                steelEssenceRule: "5 Steel Essence, 15 Pathos Clamps (vs. 10), and 22 Drifter Intrinsics (vs. 15) on completion.",
                notes: [
                    "Duviri open-world enemies gain +20 levels without Health/Shield multipliers.",
                    "Undercroft portals inside the run use full +100 / 2.5× Steel Path modifiers.",
                    "Kullervo drops 6–8 Kullervo's Bane (up from 4–6).",
                ],
            };
        case "duviri_undercroft":
            return {
                scope,
                levelDelta: 100,
                healthMultiplier: 2.5,
                shieldMultiplier: 2.5,
                resourceDropChanceBonusPct: 100,
                modDropChanceBonusPct: 100,
                miniBossLabel: "No Acolytes",
                steelEssenceRule:
                    node.id === "node:duviri/isleweaver"
                        ? "5 Steel Essence, 15 Pathos Clamps, 20–24 Scuttler Husks, and up to 25 Temporal Dust."
                        : "Unlocks weekly Incarnon Genesis Adapter reward track in Steel Path Circuit.",
                notes: ["Uses full +100 enemy level and 2.5× Health/Shield scaling."],
            };
        case "tau":
            return {
                scope,
                levelDelta: 100,
                healthMultiplier: 2.5,
                shieldMultiplier: 2.5,
                resourceDropChanceBonusPct: 100,
                modDropChanceBonusPct: 100,
                miniBossLabel: "Hokra Brothers (replaces Acolytes)",
                steelEssenceRule: "Hokra Brothers in eligible missions drop 2 Steel Essence and one Tau Steel Path Arcane.",
                notes: [
                    "All Tau endless missions scale at Void Cascade speed.",
                    "Unlocks a 7th daily Steel Path Incursion in the Tau System.",
                ],
            };
        case "standard":
        default: {
            const noAcolytes = /\b(assassination|ascension)\b/i.test(String(node.missionType ?? ""));
            return {
                scope: "standard",
                levelDelta: 100,
                healthMultiplier: 2.5,
                shieldMultiplier: 2.5,
                resourceDropChanceBonusPct: 100,
                modDropChanceBonusPct: 100,
                miniBossLabel: noAcolytes ? "No Acolytes in this mission type" : "Acolytes (~3–7 min)",
                steelEssenceRule: noAcolytes
                    ? "No Acolytes spawn; Steel Essence available via Incursions, Fissures, or mode-specific drops."
                    : "Acolytes drop 2 Steel Essence (booster-affected) + a Primary/Secondary Steel Path Arcane.",
                notes: [
                    "Endless missions use full-squad spawn density even when solo.",
                    "Team Bonus Consumables have a 60-second cooldown.",
                ],
            };
        }
    }
}

/**
 * Returns the effective enemy level band for a Star Chart node in Normal or Steel Path mode.
 */
export function getSteelPathEnemyLevels(
    node: Pick<StarChartNode, "id" | "planetId" | "nodeType" | "missionType" | "name" | "minEnemyLevel" | "maxEnemyLevel"> & {
        tileset?: string;
    },
    steelPathMode: boolean,
): EnemyLevelBand | null {
    if (node.minEnemyLevel === undefined || node.maxEnemyLevel === undefined) return null;
    if (node.minEnemyLevel === 0 && node.maxEnemyLevel === 0) return null;
    const summary = getSteelPathModifierSummary(node);
    const delta = steelPathMode ? summary.levelDelta : 0;
    return {
        min: node.minEnemyLevel + delta,
        max: node.maxEnemyLevel + delta,
        levelDelta: delta,
        scope: summary.scope,
    };
}

/**
 * Source-backed Steel Path shop-currency boosts for specific special Star Chart modes.
 * Source: https://wiki.warframe.com/w/The_Steel_Path (reviewed 2026-12-25)
 */
export const STEEL_PATH_CURRENCY_BOOSTS_BY_NODE_ID: Readonly<Record<string, string>> = {
    "node:mr/mars/tyana-pass": "7 Belric & Rania Crystal Fragments per 50 remnants (vs. 5) and 15 per rotation (vs. 10).",
    "node:mr/lua/yuvarium": "5 Lua Thrax Plasm per rotation (vs. 3).",
    "node:mr/lua/circulus": "6 Lua Thrax Plasm per rotation (vs. 5).",
    "node:mr/ceres/abyssal-zone": "8, 11, or 12 Vainthorn per run (vs. 6–8).",
    "node:mr/deimos/armatus": "5–7 Vessel Capillaries per Demolisher Necramech (vs. 2–4).",
    "node:mr/uranus/brutus": "16–18 Vestigial Motes (vs. 11–13); Sister drops 8–10 Motes, 2 Steel Essence, and 100% Arcane (vs. 33%).",
    "node:mr/earth/sayas-visions": "20–24 Fate Pearls per run (vs. 14–18); SP access also unlocks Higasa Serration & Amanata Pressure.",
    "node:mr/hollvania/solstice-square": "8–12 Beating Heartstrings per rotation (vs. 4–9).",
    "node:mr/venus/deepmines": "15–19 Fergolyte per bounty (vs. 11–15), +1 Mushroom Harvest spot, and 1 Steel Essence.",
    "node:duviri/experience": "15 Pathos Clamps (vs. 10), 22 Drifter Intrinsics (vs. 15), 5 Steel Essence; Kullervo drops 6–8 Kullervo's Bane.",
    "node:duviri/lone_story": "15 Pathos Clamps (vs. 10), 22 Drifter Intrinsics (vs. 15), and 5 Steel Essence.",
    "node:duviri/isleweaver": "20–24 Scuttler Husks (vs. 16–20), up to 25 Temporal Dust (vs. 20), 15 Pathos Clamps, and 5 Steel Essence.",
    "node:mr/dark-refractory-deimos/recall-hunhullus": "Hunhullus drops 3 Steel Essence; Commandeered Primes drop 1 Tektolyst Arcane + 1 Steel Essence.",
    "node:mr/dark-refractory-deimos/recall-dactolyst": "Dactolyst drops 3 Steel Essence; Commandeered Primes drop 1 Tektolyst Arcane + 1 Steel Essence.",
    "node:mr/dark-refractory-deimos/recall-vanguard": "Prime Vanguard drops 3 Steel Essence; Commandeered Primes drop 1 Tektolyst Arcane + 1 Steel Essence.",
};
