import { isAdversaryBlueprintWrapperId } from "../catalog/adversaryBlueprintWrappers";

/** Mission keys, Nightwave challenge definitions, and adversary Foundry delivery wrappers are internal game records. */
export function isInternalFarmingRecord(id: string, displayName?: string | null, sources: readonly string[] = []): boolean {
    return id === "items:/Lotus/Types/Keys/FairyQuest/FairyQuestKeyChain"
        || id === "items:/Lotus/Types/Keys/FairyQuestKeyBlueprint"
        || /^\[HC\]/i.test(displayName?.trim() ?? "")
        || id === "items:/Lotus/Powersuits/PowersuitAbilities/Helminth"
        || id === "items:/Lotus/Types/Keys/1999Quest/1999QuestBaseKey"
        || /^items:\/Lotus\/Types\/Challenges\/Seasons\//.test(id)
        || isAdversaryBlueprintWrapperId(id)
        || sources.some((source) => source === "data:system/set-bonus-record" || source === "data:unobtainable/dev-only");
}

/** Orion is the alternate primary form of the same Sirius & Orion Warframe.
 * The two form IDs are retained for identity fidelity. Update 43 describes one
 * shared Warframe slot and a selectable primary son.
 * https://www.warframe.com/en/patch-notes/pc/43-0-0
 */
export function isInherentFarmingRecord(id: string): boolean {
    return id === "items:/Lotus/Powersuits/SiriusOrion/OrionSuit";
}

/** Ability override recipes target ability definitions, not inventory items. */
export function getAbilityOverrideResult(id: string, raw: unknown): string | null {
    if (!id.startsWith("items:/Lotus/Types/Recipes/AbilityOverrides/") || !raw || typeof raw !== "object") return null;
    const data = (raw as { data?: unknown }).data;
    if (!data || typeof data !== "object") return null;
    const { ProductCategory, resultItemType } = data as { ProductCategory?: unknown; resultItemType?: unknown };
    return ProductCategory === "Recipes" && typeof resultItemType === "string"
        && /^\/Lotus\/Powersuits\/(?:[^/]+\/Abilities\/[^/]+|PowersuitAbilities\/[^/]+)Ability$/.test(resultItemType)
        ? resultItemType : null;
}

/** LevelKeys identify mission launches. Quest stages, tests and alerts are not inventory rewards. */
export function isMissionLaunchDescriptor(id: string, categories: readonly string[]): boolean {
    if (!categories.includes("LevelKeys") || !id.startsWith("items:/Lotus/Types/Keys/")) return false;
    const path = id.slice("items:/Lotus/Types/Keys/".length);
    return /Quest|TestKey|TacAlert|^WeeklyMissions\/|^1999Missions\/|^JadeShadowsPart2Constellations\/|^TauPrequel\//i.test(path);
}

/** The Tower Void Keys were replaced by Relics in Specters of the Rail. */
export function isRetiredTowerKey(id: string, categories: readonly string[]): boolean {
    return categories.includes("LevelKeys") && /^items:\/Lotus\/Types\/Keys\/(?:OrokinTowerKeys\/|OrokinTowerSurvivalT3Key$)/.test(id);
}
