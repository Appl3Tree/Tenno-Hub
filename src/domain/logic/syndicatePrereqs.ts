import { FACTION_INITIATIONS, FACTION_SIGIL_RANKS } from "../catalog/syndicates/factionAugmentRanks";
// ===== FILE: src/domain/logic/syndicatePrereqs.ts =====
//
// Derives automatic prereq completions from syndicate rank state.
// Call deriveCompletedMap() instead of reading state.prereqs.completed directly
// anywhere the planner, graph, or prereq engine is invoked.
//
// This keeps the engine layer pure (no syndicate awareness) while ensuring
// syndicate-gated prereqs are automatically marked complete when the player's
// Syndicates tracker already reflects the required rank.

import { ARCHWING_CATALOG_IDS, PREREQ_REGISTRY } from "../../catalog/prereqs/prereqRegistry";
import { DERIVED_PREREQUISITE_COMPLETIONS } from "../../catalog/prereqs/externalPrerequisiteConsumers";
import { PR } from "../ids/prereqIds";
import { PERITA_GARNET_PRECEDING_NODES } from "../catalog/starChart/peritaAccess";
import { SY } from "../ids/syndicateIds";
import type { SyndicateState } from "../types";
import type { AccountObservations } from "../account/profileObservations";
import { STAR_CHART_NODES } from "../catalog/starChart/nodes";
import { isNightmareUnlockedFromNodeCompletion, isSteelPathUnlockedFromNodeCompletion } from "./starChartProgression";

const PROXIMA_NODE_IDS = new Set(
    STAR_CHART_NODES
        .filter((node) => String(node.planetId).endsWith("_proxima"))
        .map((node) => node.id),
);

const SANCTUM_ANATOMICA_NODE_IDS: Record<string, true> = {
    "node:mr/deimos/armatus": true,
    "node:mr/deimos/cambire": true,
    "node:mr/deimos/effervo": true,
    "node:mr/deimos/munio": true,
    "node:mr/deimos/nex": true,
    "node:mr/deimos/persto": true,
    "node:mr/deimos/testudo": true,
    "node:hub/hollvania/sanctum-anatomica": true,
    "node:hub/deimos/sanctum-anatomica": true,
};

/**
 * Returns a merged completedMap that includes auto-derived completions
 * for any prereq whose `validatedBySyndicate` or `validatedByAnySyndicate`
 * condition is satisfied by
 * the player's current syndicate ranks.
 *
 * Manual completions in the base map are always preserved.
 */
export function deriveCompletedMap(
    baseCompletedMap: Record<string, boolean>,
    syndicates: SyndicateState[],
    masteryRank?: number | null,
    nodeCompletedMap: Record<string, boolean> = {},
    railjackIntrinsics: Record<string, number> = {},
    inventoryCounts: Record<string, number> = {},
    accountObservations?: AccountObservations,
    steelPathNodeCompleted: Record<string, boolean> = {},
    profileIntrinsics: Record<string, number> = {},
    masteredItems: Record<string, boolean> = {},
): Record<string, boolean> {
    // Build a fast rank lookup: syndicateId -> current rank
    const rankBySyndicateId: Record<string, number> = {};
    for (const syn of syndicates) {
        if (syn?.id) {
            rankBySyndicateId[syn.id] = typeof syn.rank === "number" ? syn.rank : -1;
        }
    }

    const merged: Record<string, boolean> = { ...baseCompletedMap };

    // Profile proofs are deliberately additive: a manual true or false value
    // is authoritative, while an absent value may be filled from imported data.
    const markFromProfile = (id: string): void => {
        if (baseCompletedMap[id] === undefined) merged[id] = true;
    };
    const observed = accountObservations?.metadata;
    if (observed?.unlockedOperator === true) markFromProfile(PR.SECOND_DREAM);
    if (observed?.unlockedAlignment === true) markFromProfile(PR.WAR_WITHIN);
    if (Object.keys(steelPathNodeCompleted).some((id) => steelPathNodeCompleted[id] === true)) {
        markFromProfile(PR.ACTIVITY_STEEL_PATH);
    }

    const completedProfileNodes = [
        ...new Set([
            ...Object.entries(nodeCompletedMap).filter(([, complete]) => complete === true).map(([id]) => id),
            ...Object.entries(steelPathNodeCompleted).filter(([, complete]) => complete === true).map(([id]) => id),
        ]),
    ];
    const hasNodeIn = (prefixes: string[]): boolean => completedProfileNodes.some((id) => prefixes.some((prefix) => id.startsWith(prefix)));
    if (hasNodeIn(["node:mr/zariman/", "node:hub/zariman/"])) {
        markFromProfile(PR.ANGELS_ZARIMAN);
        markFromProfile(PR.HUB_ZARIMAN);
    }
    if (completedProfileNodes.some((id) => SANCTUM_ANATOMICA_NODE_IDS[id])) {
        markFromProfile(PR.WHISPERS_WALL);
        markFromProfile(PR.HUB_SANCTUM);
    }
    if (hasNodeIn(["node:mr/dark-refractory-deimos/", "node:hub/dark-refractory-deimos/"])) {
        markFromProfile(PR.THE_OLD_PEACE);
        markFromProfile(PR.WHISPERS_WALL);
        markFromProfile(PR.HUB_SANCTUM);
    }
    if (hasNodeIn(["node:mr/hollvania/"])) {
        markFromProfile(PR.THE_HEX);
        markFromProfile(PR.HUB_HOLLVANIA);
    }
    if (hasNodeIn(["node:mr/duviri/", "node:duviri/"])) markFromProfile(PR.DUVIRI_PARADOX);
    if (completedProfileNodes.some((id) => PROXIMA_NODE_IDS.has(id))) {
        markFromProfile(PR.ARCHWING);
        markFromProfile(PR.SYSTEM_PROXIMA_ACCESS);
        markFromProfile(PR.RAILJACK_INTRINSICS);
    }
    if (hasNodeIn(["node:mr/lua/"])) {
        markFromProfile(PR.SECOND_DREAM);
        markFromProfile(PR.JUNCTION_EARTH_LUA);
    }
    if (hasNodeIn(["node:mr/kuva-fortress/"])) {
        markFromProfile(PR.WAR_WITHIN);
        markFromProfile(PR.KUVA_FORTRESS_ACCESS);
    }

    const profileDuviriIntrinsics = Object.entries(profileIntrinsics)
        .filter(([key, value]) => /duviri|drift/i.test(key) && Number(value) > 0);
    if (profileDuviriIntrinsics.length > 0 || Number(accountObservations?.intrinsicPools?.LPP_DRIFTER ?? 0) > 0) {
        markFromProfile(PR.DUVIRI_PARADOX);
    }

    const mastered = new Set(Object.entries(masteredItems).filter(([, value]) => value === true).map(([id]) => id.replace(/^items:/, "")));
    const hasMastered = (paths: string[]): boolean => paths.some((path) => mastered.has(path) || masteredItems[`items:${path}`] === true);
    if (hasMastered(["/Lotus/Powersuits/Excalibur/ExcaliburUmbra"])) markFromProfile(PR.SACRIFICE);
    if (hasMastered(["/Lotus/Weapons/Tenno/Bows/Omicrus/OmicrusPlayerWep", "/Lotus/Weapons/Operator/Pistols/DrifterPistol/DrifterPistolPlayerWeapon"])) markFromProfile(PR.NEW_WAR);
    if (hasMastered(["/Lotus/Weapons/Tenno/Grimoire/TnGrimoire", "/Lotus/Weapons/Tenno/Grimoire/TnDoppelgangerGrimoire"])) markFromProfile(PR.WHISPERS_WALL);
    if (hasMastered(["/Lotus/Weapons/Corpus/Melee/Glaive/CrpGhostCatcherGlaive/CrpGhostCatcherGlaive"])) markFromProfile(PR.DEADLOCK_PROTOCOL);
    if (hasMastered(["/Lotus/Weapons/Tenno/Melee/Swords/StalkerTwo/StalkerTwoSmallSword"])) markFromProfile(PR.SECOND_DREAM);
    if (hasMastered(["/Lotus/Weapons/Orokin/BallasSword/BallasSwordWeapon"])) markFromProfile(PR.CHIMERA_PROLOGUE);
    // Faction rank is maintained on the Syndicates page. Preserve unknown ranks
    // when a profile has no record for a faction.
    for (const faction of FACTION_INITIATIONS) {
        const state = syndicates.find(s => s.id === faction.syndicateId);
        if (!state) continue;
        merged[faction.disfavorId] = state.rank < 0;
        if (state.rank < 0) {
            merged[faction.initiationId] = false;
            merged[faction.firstInitiationId] = false;
        } else if (state.rank > 0 || state.pledged === true || state.initiated === true) {
            merged[faction.initiationId] = true;
            merged[faction.firstInitiationId] = false;
        } else if (state.initiated === false) {
            merged[faction.initiationId] = false;
            merged[faction.firstInitiationId] = true;
        }
    }
    for (const faction of FACTION_SIGIL_RANKS) {
        const rank = rankBySyndicateId[faction.syndicateId];
        if (rank !== undefined) merged[faction.rankId] = rank >= faction.rank;
    }
    const normalizedMasteryRank = typeof masteryRank === "number" && Number.isFinite(masteryRank)
        ? Math.max(0, Math.floor(masteryRank))
        : -1;

    if (merged[PR.RAILJACK_CONSTRUCTED] === true || merged[PR.RAILJACK_MARKET_ACQUIRED] === true) {
        merged[PR.SYSTEM_RAILJACK_OWNED] = true;
    }

    // Helminth segments can be bought from Son or as a built segment in the
    // Market bundle. Model Son's rank + mastery purchase eligibility as an
    // auto-derived alternative; it is not a separate user-completed milestone.
    const entratiRank = rankBySyndicateId[SY.ENTRATI] ?? -1;
    if (normalizedMasteryRank >= 8 && entratiRank >= 3) {
        merged[PR.SEGMENT_HELMINTH_SON_ACCESS] = true;
    }
    if (normalizedMasteryRank >= 8 && entratiRank >= 5) {
        merged[PR.SEGMENT_HELMINTH_INVIGORATION_SON_ACCESS] = true;
    }

    for (const def of PREREQ_REGISTRY) {
        if (def.validatedBySyndicate) {
            const { syndicateId, rank: requiredRank } = def.validatedBySyndicate;
            const currentRank = rankBySyndicateId[syndicateId] ?? -1;

            if (currentRank >= requiredRank) {
                merged[def.id] = true;
            }
        }

        if (def.validatedByAnySyndicate) {
            const { syndicateIds, rank: requiredRank } = def.validatedByAnySyndicate;
            if (syndicateIds.some((syndicateId) => (rankBySyndicateId[syndicateId] ?? -1) >= requiredRank)) {
                merged[def.id] = true;
            }
        }

        if (typeof def.validatedByMasteryRank === "number" && normalizedMasteryRank >= def.validatedByMasteryRank) {
            merged[def.id] = true;
        }
        // Note: we never set merged[def.id] = false here — if the player manually
        // marked it complete but their rank dropped, we trust the manual mark.
        // The Syndicates page is the canonical source for rank going forward.
    }

    for (const id of PERITA_GARNET_PRECEDING_NODES) {
        if (typeof nodeCompletedMap[id] === "boolean") merged[id] = nodeCompletedMap[id]!;
    }

    // Junction checkmarks are imported and edited in the Star Chart tracker.
    // Keep the prerequisite graph in sync with that canonical completion source
    // instead of making users maintain a second checkbox for every Junction.
    for (const def of PREREQ_REGISTRY) {
        if (def.id.startsWith("junction_") && nodeCompletedMap[`node:${def.id}`] === true) {
            merged[def.id] = true;
        }
    }

    if (normalizedMasteryRank >= 5 && isSteelPathUnlockedFromNodeCompletion(nodeCompletedMap)) {
        merged[PR.ACTIVITY_STEEL_PATH] = true;
    }

    if (isNightmareUnlockedFromNodeCompletion(nodeCompletedMap)) {
        merged[PR.ACTIVITY_NIGHTMARE] = true;
    }

    if (ARCHWING_CATALOG_IDS.some((catalogId) => Number(inventoryCounts[catalogId] ?? 0) > 0)) {
        merged[PR.SYSTEM_ARCHWING_OWNED] = true;
    }

    // Completing Pluto → Eris necessarily completes its Focus Lens task,
    // which unlocks Arbitrations even when that task was not tracked separately.
    if (nodeCompletedMap["node:junction_pluto_sedna"] === true) {
        merged[PR.SYSTEM_ERIS_FOCUS_LENS] = true;
    }

    // The old Star Chart model represented Kuva Fortress as an Eris Junction.
    // Preserve existing checkmarks while using the current direct War Within unlock.
    if (merged[PR.WAR_WITHIN] === true || nodeCompletedMap["node:junction_eris_kuva_fortress"] === true) {
        merged[PR.KUVA_FORTRESS_ACCESS] = true;
    }

    // Lua is opened by The Second Dream. Preserve completion imported under the
    // former (incorrect) Earth → Lua Junction node identifier.
    if (merged[PR.SECOND_DREAM] === true || nodeCompletedMap["node:junction_earth_lua"] === true) {
        merged[PR.JUNCTION_EARTH_LUA] = true;
    }

    // Deimos is reached through the War node on Mars, not a Junction. Preserve
    // the old profile import key that stored a Mars-to-Deimos pseudo-Junction.
    if (nodeCompletedMap["node:mr/mars/war"] === true || nodeCompletedMap["node:junction_mars_deimos"] === true) {
        merged[PR.DEIMOS_ACCESS] = true;
    }

    // Railjack Intrinsics are already imported and manually editable. Derive
    // the Proxima region milestones from those ranks so the Star Chart and
    // source availability do not require a duplicate checkbox.
    if (merged[PR.ARCHWING] === true) {
        merged[PR.SYSTEM_PROXIMA_ACCESS] = true;
        const highestIntrinsicRank = Object.values(railjackIntrinsics)
            .reduce((highest, value) => Math.max(highest, Number.isFinite(value) ? Math.floor(value) : 0), 0);
        if (highestIntrinsicRank >= 3) {
            merged[PR.SYSTEM_PROXIMA_SATURN_ACCESS] = true;
            merged[PR.SYSTEM_PROXIMA_NEPTUNE_ACCESS] = true;
        }
        if (highestIntrinsicRank >= 5) merged[PR.SYSTEM_PROXIMA_PLUTO_ACCESS] = true;
        if (highestIntrinsicRank >= 7) merged[PR.SYSTEM_PROXIMA_VEIL_ACCESS] = true;
    }
    if (merged[PR.CLAN_DRY_DOCK] === true || merged[PR.SYSTEM_PROXIMA_ACCESS] === true) {
        merged[PR.SYSTEM_RAILJACK_ARMAMENTS_ACCESS] = true;
    }

    // Preserve valid specific-to-generic completion routes used by access gates.
    for (const { prerequisiteId, dependentPrerequisiteId } of DERIVED_PREREQUISITE_COMPLETIONS) {
        if (merged[prerequisiteId] === true) merged[dependentPrerequisiteId] = true;
    }

    return merged;
}

/**
 * Returns true if this prereq's completion is driven by syndicate rank,
 * not by a manual checkbox.
 */
export function isValidatedBySyndicate(prereqId: string): boolean {
    return PREREQ_REGISTRY.some(
        (d) => d.id === prereqId && (!!d.validatedBySyndicate || !!d.validatedByAnySyndicate)
    );
}

const COMPLETION_DERIVED_FROM_PROGRESS = new Set<string>([
    PR.DEIMOS_ACCESS,
    PR.SYSTEM_ARCHWING_OWNED,
    PR.SEGMENT_HELMINTH_SON_ACCESS,
    PR.SEGMENT_HELMINTH_INVIGORATION_SON_ACCESS,
    PR.SYSTEM_PROXIMA_ACCESS,
    PR.SYSTEM_RAILJACK_ARMAMENTS_ACCESS,
    PR.JUNCTION_EARTH_LUA,
    PR.KUVA_FORTRESS_ACCESS,
    PR.SYSTEM_ERIS_FOCUS_LENS,
]);

export function isAutoTrackedPrereq(prereqId: string): boolean {
    const def = PREREQ_REGISTRY.find((entry) => entry.id === prereqId);
    if (!def) return false;
    return !!def.validatedBySyndicate
        || !!def.validatedByAnySyndicate
        || typeof def.validatedByMasteryRank === "number"
        || def.conditions?.some((condition) => condition.type === "star_chart_access") === true
        || def.conditions?.some((condition) => condition.type === "railjack_intrinsic_rank") === true
        || def.label.startsWith("Junction:")
        || COMPLETION_DERIVED_FROM_PROGRESS.has(def.id);
}
