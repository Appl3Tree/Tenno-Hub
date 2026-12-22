import { FULL_CATALOG, type CatalogId, type CatalogRecordBase } from "../catalog/loadFullCatalog";
import { getEquipmentMasteryScale } from "../catalog/masteryEquipment";
import { isOverLevelWeapon } from "../catalog/overLevelWeapons";
import { getPrimeAvailabilityStatus } from "../catalog/primeAvailability";
import { getWfcdRequirementRecipes } from "./sharedRequirementCatalog";
import { STAR_CHART_NODES } from "../catalog/starChart/nodes";
import {
    computeMasteryResult,
    formatMasteryRankLabel,
    MASTERY_XP_BY_CATEGORY,
    type MasteryResult,
} from "./masteryEngine";
import type { RequirementRecipe } from "./sharedRequirementEngine";

export const MASTERY_PLANNER_CATEGORIES = [
    "Warframes", "Primary", "Secondary", "Melee", "Companions", "Archwing",
    "Arch-Gun", "Arch-Melee", "Necramechs", "Vehicles",
] as const;
export type MasteryPlannerCategory = (typeof MASTERY_PLANNER_CATEGORIES)[number];

export type MasteryPlannerState = {
    player?: { masteryRank?: number | null };
    mastery?: { mastered?: Record<string, boolean>; xpByItem?: Record<string, number>; overLevelMastered?: Record<string, boolean> };
    inventory?: { counts?: Record<string, number> };
    goals?: ReadonlyArray<{ catalogId: string; type?: string; isActive?: boolean }>;
    starChart?: {
        completedNodes?: Record<string, boolean>;
        steelPathCompletedNodes?: Record<string, boolean>;
        junctions?: Record<string, boolean>;
        steelPathJunctions?: Record<string, boolean>;
    };
    missions?: {
        nodeCompleted?: Record<string, boolean>;
        steelPathNodeCompleted?: Record<string, boolean>;
    };
    intrinsics?: {
        railjack?: Record<string, number>;
        duviri?: Record<string, number>;
    };
    accountSnapshot?: {
        intrinsics?: Record<string, number>;
    };
};

export type MasteryPlannerFilters = {
    category?: MasteryPlannerCategory | "All";
    mrEligibleOnly?: boolean;
    search?: string;
    hideVaulted?: boolean;
};

export type MasteryPlannerRecipe = {
    id: string;
    blueprintOwned: boolean;
    ingredientsOwned: boolean;
    missing: ReadonlyArray<{ itemId: string; name: string; quantity: number }>;
};

export type MasteryPlannerItem = {
    catalogId: string;
    name: string;
    category: MasteryPlannerCategory;
    xp: number;
    masteryReq: number;
    ownedCount: number;
    mastered: boolean;
    isOverleveled: boolean;
    isVaulted: boolean;
    isUnobtainable: boolean;
    recipe?: MasteryPlannerRecipe;
};

export type MasteryPlannerCategorySummary = {
    category: MasteryPlannerCategory;
    masteredCount: number;
    totalMasterableCount: number;
    earnedXp: number;
    remainingXp: number;
};

export type MasteryPlannerSummary = {
    mastery: MasteryResult;
    masteryRankLabel: string;
    categories: MasteryPlannerCategorySummary[];
    allUnmastered: MasteryPlannerItem[];
    levelUpNow: MasteryPlannerItem[];
    craftRightNow: MasteryPlannerItem[];
    almostReady: MasteryPlannerItem[];
    ownedUnmasteredCount: number;
    craftRightNowCount: number;
};

type RecordData = Record<string, unknown>;
const CATEGORY_SET = new Set<string>(MASTERY_PLANNER_CATEGORIES);

function asRecord(value: unknown): RecordData | null {
    return value && typeof value === "object" && !Array.isArray(value) ? value as RecordData : null;
}
function text(value: unknown): string { return typeof value === "string" ? value : ""; }
function nestedRaw(record: CatalogRecordBase): RecordData {
    return asRecord(record.raw) ?? {};
}
function rawValue(record: CatalogRecordBase, key: string): unknown {
    const raw = nestedRaw(record);
    const direct = raw[key];
    if (direct !== undefined) return direct;
    return asRecord(raw.rawWfcd)?.[key] ?? asRecord(raw.rawLotus)?.[key];
}
function countFor(id: string, counts: Record<string, number>): number {
    const path = id.startsWith("items:") ? id.slice("items:".length) : id;
    const value = counts[id] ?? counts[path] ?? 0;
    return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}
function itemName(id: string): string {
    return FULL_CATALOG.recordsById[id as CatalogId]?.displayName ?? id.split("/").at(-1) ?? id;
}
function categoryFor(record: CatalogRecordBase): MasteryPlannerCategory | null {
    if (/^\/Lotus\/Types\/Keys\//i.test(record.path)) return null;
    const values = [...record.categories, text(rawValue(record, "category")), text(rawValue(record, "productCategory")), record.path].join(" ").toLowerCase();
    if (/(?:blueprint|component|recipe|weaponparts|warframerecipes)/i.test(values)) return null;
    if (values.includes("arch-gun") || values.includes("archgun")) return "Arch-Gun";
    if (values.includes("arch-melee") || values.includes("archmelee")) return "Arch-Melee";
    if (values.includes("necramech")) return "Necramechs";
    if (values.includes("k-drive") || values.includes("kdrive")) return "Vehicles";
    if (values.includes("warframe") || values.includes("powersuit")) return "Warframes";
    if (values.includes("archwing")) return "Archwing";
    if (values.includes("companion") || values.includes("sentinel") || values.includes("pet-") || values.includes("pets/") || values.includes("kubrow") || values.includes("kavat") || values.includes("hound") || values.includes("moa")) return "Companions";
    if (values.includes("primary")) return "Primary";
    if (values.includes("secondary")) return "Secondary";
    if (values.includes("melee")) return "Melee";
    return null;
}
function xpFor(category: MasteryPlannerCategory, overleveled: boolean): number {
    if (overleveled) return MASTERY_XP_BY_CATEGORY.overleveledWeapon;
    if (category === "Warframes") return MASTERY_XP_BY_CATEGORY.warframe;
    if (category === "Companions") return MASTERY_XP_BY_CATEGORY.companion;
    if (category === "Archwing") return MASTERY_XP_BY_CATEGORY.archwing;
    if (category === "Necramechs") return MASTERY_XP_BY_CATEGORY.necramech;
    if (category === "Vehicles") return MASTERY_XP_BY_CATEGORY.kdrive;
    return MASTERY_XP_BY_CATEGORY.weapon;
}
function isOverleveled(record: CatalogRecordBase): boolean {
    return isOverLevelWeapon(record.path);
}
function masteryKeyPresent(map: Record<string, boolean>, id: string, path: string): boolean { return map[id] === true || map[path] === true; }
function recordIsMasterable(record: CatalogRecordBase): boolean {
    const raw = rawValue(record, "masterable");
    if (raw === false || raw === 0) return false;
    return raw === true || raw === 1 || categoryFor(record) !== null;
}
function masteryRequirement(record: CatalogRecordBase): number {
    const value = Number(rawValue(record, "masteryReq") ?? 0);
    return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}
function recipeFor(id: string): RequirementRecipe | undefined {
    const recipes = getWfcdRequirementRecipes()[id];
    return recipes?.find((recipe) => recipe.outputItemId === id) ?? recipes?.[0];
}
function buildRecipe(recipe: RequirementRecipe | undefined, counts: Record<string, number>): MasteryPlannerRecipe | undefined {
    if (!recipe) return undefined;
    const missing = recipe.ingredients.flatMap((part) => {
        const deficit = Math.max(0, part.count - countFor(part.itemId, counts));
        return deficit > 0 ? [{ itemId: part.itemId, name: itemName(part.itemId), quantity: deficit }] : [];
    });
    const blueprintOwned = recipe.blueprints.length === 0 || recipe.blueprints.every((part) => countFor(part.itemId, counts) >= part.count);
    const ingredientsOwned = missing.length === 0;
    return { id: recipe.id, blueprintOwned, ingredientsOwned, missing };
}
function sortItems(items: MasteryPlannerItem[]): MasteryPlannerItem[] {
    return [...items].sort((a, b) => b.xp - a.xp || a.masteryReq - b.masteryReq || a.name.localeCompare(b.name));
}
function applyFilters(items: MasteryPlannerItem[], filters: MasteryPlannerFilters, rank: number): MasteryPlannerItem[] {
    const query = filters.search?.trim().toLowerCase() ?? "";
    return items.filter((item) =>
        (!filters.category || filters.category === "All" || item.category === filters.category) &&
        (!filters.mrEligibleOnly || item.masteryReq <= rank) &&
        (!filters.hideVaulted || (!item.isVaulted && !item.isUnobtainable)) &&
        (!query || `${item.name} ${item.catalogId}`.toLowerCase().includes(query))
    );
}

export function computeMasteryPlannerSummary(state: MasteryPlannerState, filters: MasteryPlannerFilters = {}): MasteryPlannerSummary {
    const counts = state.inventory?.counts ?? {};
    const mastered = state.mastery?.mastered ?? {};
    const overLevelMastered = state.mastery?.overLevelMastered ?? {};
    const xpByItem = state.mastery?.xpByItem ?? {};
    const reportRank = typeof state.player?.masteryRank === "number" && Number.isFinite(state.player.masteryRank) ? Math.max(0, Math.floor(state.player.masteryRank)) : null;
    const rows: MasteryPlannerItem[] = [];
    const categoryRows = new Map<MasteryPlannerCategory, MasteryPlannerItem[]>();
    for (const id of FULL_CATALOG.displayableInventoryItemIds) {
        const record = FULL_CATALOG.recordsById[id];
        if (!record || !recordIsMasterable(record)) continue;
        const category = categoryFor(record);
        if (!category || !CATEGORY_SET.has(category)) continue;
        const path = record.path;
        const overleveled = isOverleveled(record);
        const isMastered = masteryKeyPresent(mastered, String(id), path) || masteryKeyPresent(overLevelMastered, String(id), path);
        const xp = xpFor(category, overleveled);
        const row: MasteryPlannerItem = {
            catalogId: String(id), name: record.displayName, category, xp, masteryReq: masteryRequirement(record), ownedCount: countFor(String(id), counts),
            mastered: isMastered, isOverleveled: overleveled, isVaulted: getPrimeAvailabilityStatus(String(id)) === "vaulted", isUnobtainable: false,
            recipe: buildRecipe(recipeFor(String(id)), counts),
        };
        rows.push(row);
        const bucket = categoryRows.get(category) ?? [];
        bucket.push(row);
        categoryRows.set(category, bucket);
    }
    // Compute Equipment Mastery Points:
    // - Mastered items earn their exact category Mastery Points.
    // - Unmastered items with partial affinity in xpByItem earn floor(sqrt(xp / base)) * mpPerRank.
    const equipmentMpByItem: Record<string, number> = {};
    for (const row of rows) {
        if (row.mastered) {
            equipmentMpByItem[row.catalogId] = row.xp;
            continue;
        }
        const path = row.catalogId.startsWith("items:") ? row.catalogId.slice("items:".length) : row.catalogId;
        const rawAffinity = xpByItem[row.catalogId] ?? xpByItem[path] ?? 0;
        if (rawAffinity > 0) {
            const scale = getEquipmentMasteryScale(path);
            if (!scale) continue;
            const earnedRank = Math.min(scale.maxRank, Math.floor(Math.sqrt(rawAffinity / scale.affinityBase)));
            if (earnedRank > 0) {
                equipmentMpByItem[row.catalogId] = earnedRank * scale.masteryPointsPerRank;
            }
        }
    }
    const equipmentMp = Object.values(equipmentMpByItem).reduce((sum, v) => sum + v, 0);

    // Star Chart Normal & Steel Path use exact DE masteryExp values. Legacy
    // junction keys remain valid profile inputs and retain their 1,000 XP award.
    const masteryByNodeId = new Map(STAR_CHART_NODES.map((node) => [node.id, node.masteryExp ?? 0] as const));
    const exactStarChartXp = (completed: Record<string, boolean>, junctions: Record<string, boolean> = {}): number => {
        let total = 0;
        for (const [id, complete] of Object.entries(completed)) {
            if (!complete) continue;
            total += masteryByNodeId.get(id) ?? (id.includes("junction") ? 1_000 : 0);
        }
        for (const [id, complete] of Object.entries(junctions)) {
            if (complete) total += masteryByNodeId.get(id) ?? 1_000;
        }
        return total;
    };
    const normalCompleted = state.starChart?.completedNodes ?? state.missions?.nodeCompleted ?? {};
    const starChartNormal = exactStarChartXp(normalCompleted, state.starChart?.junctions);
    const steelPathCompleted = state.starChart?.steelPathCompletedNodes ?? state.missions?.steelPathNodeCompleted ?? {};
    const starChartSteelPath = exactStarChartXp(steelPathCompleted, state.starChart?.steelPathJunctions);

    // Railjack Intrinsics (1,500 MP/rank) & Duviri Intrinsics (1,500 MP/rank)
    const profileIntrinsics = state.accountSnapshot?.intrinsics ?? {};
    const railjackIntrinsicsByKey = state.intrinsics?.railjack ?? profileIntrinsics;
    const duviriIntrinsicsByKey = state.intrinsics?.duviri ?? profileIntrinsics;
    const railjackSkills = [["LPS_PILOTING", "STYPE_PILOTING", "piloting"], ["LPS_GUNNERY", "STYPE_GUNNERY", "gunnery"], ["LPS_ENGINEERING", "STYPE_ENGINEERING", "engineering"], ["LPS_TACTICAL", "STYPE_TACTICAL", "tactical"], ["LPS_COMMAND", "STYPE_COMMAND", "command"]];
    const duviriSkills = [["LPS_DRIFT_RIDING", "STYPE_DUVIRI_DRIFT_RIDING", "riding"], ["LPS_DRIFT_COMBAT", "STYPE_DUVIRI_DRIFT_COMBAT", "combat"], ["LPS_DRIFT_OPPORTUNITY", "STYPE_DUVIRI_DRIFT_OPPORTUNITY", "opportunity"], ["LPS_DRIFT_ENDURANCE", "STYPE_DUVIRI_DRIFT_ENDURANCE", "endurance"]];
    const intrinsicTotal = (values: Record<string, number>, skills: string[][]): number => skills.reduce((sum, aliases) => {
        const rank = aliases.map(key => values[key]).find(value => typeof value === "number");
        return sum + (rank === undefined ? 0 : Math.max(0, Math.floor(rank)));
    }, 0);
    const railjackIntrinsics = intrinsicTotal(railjackIntrinsicsByKey, railjackSkills) * 1_500;
    const duviriIntrinsics = intrinsicTotal(duviriIntrinsicsByKey, duviriSkills) * 1_500;

    const mastery = computeMasteryResult({
        xpByItem: equipmentMpByItem,
        masteryRank: reportRank,
        breakdown: {
            equipment: equipmentMp,
            starChartNormal,
            starChartSteelPath,
            railjackIntrinsics,
            duviriIntrinsics,
        },
    });
    const categorySummaries = MASTERY_PLANNER_CATEGORIES.map((category) => {
        const bucket = categoryRows.get(category) ?? [];
        const masteredRows = bucket.filter((row) => row.mastered);
        return { category, masteredCount: masteredRows.length, totalMasterableCount: bucket.length, earnedXp: masteredRows.reduce((sum, row) => sum + row.xp, 0), remainingXp: bucket.filter((row) => !row.mastered).reduce((sum, row) => sum + row.xp, 0) };
    });
    const unmastered = rows.filter((row) => !row.mastered);
    const levelUpNow = unmastered.filter((row) => row.ownedCount > 0);
    const craftRightNow = unmastered.filter((row) => row.ownedCount <= 0 && row.recipe?.blueprintOwned && row.recipe.ingredientsOwned);
    const almostReady = unmastered.filter((row) => row.ownedCount <= 0 && row.recipe && row.recipe.blueprintOwned && row.recipe.missing.length === 1 && !row.recipe.ingredientsOwned);
    return {
        mastery, masteryRankLabel: formatMasteryRankLabel(mastery.effectiveMr), categories: categorySummaries,
        allUnmastered: sortItems(applyFilters(unmastered, filters, mastery.effectiveMr)),
        levelUpNow: sortItems(applyFilters(levelUpNow, filters, mastery.effectiveMr)),
        craftRightNow: sortItems(applyFilters(craftRightNow, filters, mastery.effectiveMr)),
        almostReady: sortItems(applyFilters(almostReady, filters, mastery.effectiveMr)),
        ownedUnmasteredCount: levelUpNow.length, craftRightNowCount: craftRightNow.length,
    };
}

export const buildMasteryPlannerSummary = computeMasteryPlannerSummary;
