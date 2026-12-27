import { FULL_CATALOG, type CatalogId, type CatalogRecordBase } from "../catalog/loadFullCatalog";
import { getEquipmentMasteryScale } from "../catalog/masteryEquipment";
import { isOverLevelWeapon } from "../catalog/overLevelWeapons";
import { getPrimeAvailabilityStatus } from "../catalog/primeAvailability";
import { getWfcdRequirementRecipes } from "./sharedRequirementCatalog";
import { STAR_CHART_NODES } from "../catalog/starChart/nodes";
import {
    computeIntrinsicsMasteryXp,
    computeMasteryResult,
    formatMasteryRankLabel,
    MASTERY_XP_BY_CATEGORY,
    type MasteryResult,
} from "./masteryEngine";
import type { RequirementRecipe } from "./sharedRequirementEngine";

export const MASTERY_PLANNER_CATEGORIES = [
    "Warframes", "Primary", "Secondary", "Melee", "Companions", "Archwing",
    "Arch-Gun", "Arch-Melee", "Necramechs", "Vehicles", "Amps",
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
    maxRank: 30 | 40;
    usesOverLevelMastery: boolean;
    requiresGilding: boolean;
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
const MASTERY_BY_NODE_ID = new Map(STAR_CHART_NODES.map((node) => [node.id, node.masteryExp ?? 0] as const));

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
function modularCategoryFor(type: string): MasteryPlannerCategory | undefined {
    if (type === "Zaw Component") return "Melee";
    if (type === "Kitgun Component") return "Secondary";
    if (type === "K-Drive Component") return "Vehicles";
    if (type === "Amp") return "Amps";
}

function categoryFor(record: CatalogRecordBase, type: string): MasteryPlannerCategory | null {
    if (/^\/Lotus\/Types\/Keys\//i.test(record.path)) return null;
    const productCategory = text(rawValue(record, "productCategory"));
    if (productCategory === "OperatorAmps") return "Amps";
    const values = `${record.categories.join(" ")} ${type} ${text(rawValue(record, "category"))} ${productCategory} ${record.path}`.toLowerCase();
    if (/(?:blueprint|component|recipe|weaponparts|warframerecipes)/i.test(values)) return null;
    if (values.includes("arch-gun") || values.includes("archgun")) return "Arch-Gun";
    if (values.includes("arch-melee") || values.includes("archmelee")) return "Arch-Melee";
    if (values.includes("necramech")) return "Necramechs";
    if (values.includes("k-drive") || values.includes("kdrive")) return "Vehicles";
    if (values.includes("archwing")) return "Archwing";
    if (values.includes("companion") || values.includes("sentinel") || values.includes("pet-") || values.includes("pets/") || values.includes("kubrow") || values.includes("kavat") || values.includes("hound") || values.includes("moa")) return "Companions";
    if (values.includes("warframe") || values.includes("powersuit")) return "Warframes";
    if (values.includes("primary")) return "Primary";
    if (values.includes("secondary")) return "Secondary";
    if (values.includes("melee")) return "Melee";
    return null;
}
function estimatedCategoryXp(category: MasteryPlannerCategory): number {
    if (category === "Warframes") return MASTERY_XP_BY_CATEGORY.warframe;
    if (category === "Companions") return MASTERY_XP_BY_CATEGORY.companion;
    if (category === "Archwing") return MASTERY_XP_BY_CATEGORY.archwing;
    if (category === "Necramechs") return MASTERY_XP_BY_CATEGORY.necramech;
    if (category === "Vehicles") return MASTERY_XP_BY_CATEGORY.kdrive;
    return MASTERY_XP_BY_CATEGORY.weapon;
}
function masteryKeyPresent(map: Record<string, boolean>, id: string, path: string): boolean { return map[id] === true || map[path] === true; }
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
    return items.sort((a, b) => b.xp - a.xp || a.masteryReq - b.masteryReq || a.name.localeCompare(b.name));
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

export type MasteryOverrideCounts = { unowned: number; mrLocked: number };

export function countMasteryOverrides(items: readonly Pick<MasteryPlannerItem, "ownedCount" | "masteryReq">[], effectiveMr: number): MasteryOverrideCounts {
    let unowned = 0;
    let mrLocked = 0;
    for (const item of items) {
        if (item.ownedCount <= 0) unowned++;
        if (item.masteryReq > effectiveMr) mrLocked++;
    }
    return { unowned, mrLocked };
}

// Legacy junction keys remain valid inputs and retain their 1,000 XP award.
function starChartXp(completed: Record<string, boolean> | undefined, junctions: Record<string, boolean> | undefined): number {
    let total = 0;
    if (completed) {
        for (const [id, complete] of Object.entries(completed)) {
            if (complete) total += MASTERY_BY_NODE_ID.get(id) ?? (id.includes("junction") ? 1_000 : 0);
        }
    }
    if (junctions) {
        for (const [id, complete] of Object.entries(junctions)) {
            if (complete && !completed?.[id]) total += MASTERY_BY_NODE_ID.get(id) ?? 1_000;
        }
    }
    return total;
}

export function computeMasteryPlannerSummary(state: MasteryPlannerState, filters: MasteryPlannerFilters = {}): MasteryPlannerSummary {
    const counts = state.inventory?.counts ?? {};
    const mastered = state.mastery?.mastered ?? {};
    const overLevelMastered = state.mastery?.overLevelMastered ?? {};
    const xpByItem = state.mastery?.xpByItem ?? {};
    const rows: MasteryPlannerItem[] = [];
    const categoryRows = new Map<MasteryPlannerCategory, MasteryPlannerItem[]>();
    const equipmentMpByItem: Record<string, number> = {};
    let equipmentMp = 0;
    for (const id of FULL_CATALOG.displayableInventoryItemIds) {
        const record = FULL_CATALOG.recordsById[id];
        if (!record) continue;
        const path = record.path;
        const type = text(rawValue(record, "type"));
        const scale = getEquipmentMasteryScale(path);
        // The scale identifies mastery-bearing modular parts, not their other components.
        const modularCategory = scale ? modularCategoryFor(type) : undefined;
        const masterable = rawValue(record, "masterable");
        if (!modularCategory && (masterable === false || masterable === 0)) continue;
        const category = modularCategory ?? categoryFor(record, type);
        if (!category) continue;
        // Necramechs can reach R40 but use the standard mastery flag.
        const maxRank = scale?.maxRank ?? 30;
        const usesOverLevelMastery = maxRank === 40 && isOverLevelWeapon(path);
        const isMastered = masteryKeyPresent(mastered, id, path) || (usesOverLevelMastery && masteryKeyPresent(overLevelMastered, id, path));
        const xp = scale ? scale.masteryPointsPerRank * scale.maxRank : estimatedCategoryXp(category);
        const requiresGilding = Boolean(modularCategory && modularCategory !== "Vehicles") || (category === "Companions" && (
            record.categories.includes("pet-moa") || record.categories.includes("pet-hound") || /\b(?:Vulpaphyla|Predasite)\b/i.test(record.displayName)
        ));
        const row: MasteryPlannerItem = {
            catalogId: id, name: record.displayName, category, xp, masteryReq: masteryRequirement(record), ownedCount: countFor(id, counts),
            mastered: isMastered, maxRank, usesOverLevelMastery, requiresGilding, isVaulted: getPrimeAvailabilityStatus(id) === "vaulted", isUnobtainable: false,
            recipe: buildRecipe(recipeFor(id), counts),
        };
        rows.push(row);
        const bucket = categoryRows.get(category) ?? [];
        bucket.push(row);
        categoryRows.set(category, bucket);

        const rawAffinity = xpByItem[id] ?? xpByItem[path] ?? 0;
        const earnedXp = isMastered ? xp : scale && rawAffinity > 0
            ? Math.min(scale.maxRank, Math.floor(Math.sqrt(rawAffinity / scale.affinityBase))) * scale.masteryPointsPerRank
            : 0;
        if (earnedXp > 0) {
            equipmentMpByItem[id] = earnedXp;
            equipmentMp += earnedXp;
        }
    }

    const profileIntrinsics = state.accountSnapshot?.intrinsics;
    const mastery = computeMasteryResult({
        xpByItem: equipmentMpByItem,
        masteryRank: state.player?.masteryRank ?? null,
        breakdown: {
            equipment: equipmentMp,
            starChartNormal: starChartXp(state.starChart?.completedNodes ?? state.missions?.nodeCompleted, state.starChart?.junctions),
            starChartSteelPath: starChartXp(state.starChart?.steelPathCompletedNodes ?? state.missions?.steelPathNodeCompleted, state.starChart?.steelPathJunctions),
            ...computeIntrinsicsMasteryXp(state.intrinsics?.railjack ?? profileIntrinsics, state.intrinsics?.duviri ?? profileIntrinsics),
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
