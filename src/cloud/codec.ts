import type { PageKey, SavedBuildPlannerConfig, UserStateV2, WorldStateCategoryKey } from "../domain/models/userState";
import { getAccountIdentity } from "../store/accountIdentity";
import { migrateToUserStateV2 } from "../store/migrations";
import { ProgressPackSchemaV2 } from "../store/progressPack";

export const MAX_CLOUD_BYTES = 6 * 1024 * 1024;
export const CHUNK_CHARACTERS = 100_000;
export const MAX_CHUNKS = 64;

const ALLOWED_ACTIVE_PAGES: Record<PageKey | "systems", true> = {
    dashboard: true,
    account_profile: true,
    world_state: true,
    search_detail: true,
    prereqs: true,
    syndicates: true,
    goals: true,
    mastery: true,
    requirements: true,
    handbook: true,
    imports: true,
    settings: true,
    diagnostics: true,
    codex: true,
    inventory: true,
    starchart: true,
    mods: true,
    arcanes: true,
    challenges: true,
    intrinsics: true,
    build_planner: true,
    portau_solver: true,
    komi_solver: true,
    relic_planner: true,
    relics: true,
    systems: true,
};

const ALLOWED_WORLD_STATE_CATEGORIES: Record<WorldStateCategoryKey, true> = {
    baro: true,
    varzia: true,
    sentient: true,
    alerts: true,
    invasions: true,
    nightwave: true,
    events: true,
};

const ALLOWED_PLANNER_GOALS: Record<NonNullable<SavedBuildPlannerConfig["goal"]>, true> = {
    burst: true,
    scaling: true,
    timeToKill: true,
    windowDps: true,
    meleeDps: true,
    tennokaiDps: true,
    vileDischargeDps: true,
};

const ALLOWED_INCARNON_TIERS: Record<string, true> = {
    "1": true,
    "2": true,
    "3": true,
    "4": true,
    "5": true,
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeLegacyV1Inventory(rawInventory: unknown): Record<string, unknown> | undefined {
    if (rawInventory === undefined) return undefined;
    if (!isPlainObject(rawInventory)) {
        throw new Error("Cloud progress failed schema validation. Your local data has been preserved.");
    }
    if (rawInventory.counts !== undefined) return rawInventory;
    if (rawInventory.items === undefined) {
        if (Object.keys(rawInventory).some(k => k !== "credits" && k !== "platinum")) {
            throw new Error("Cloud progress failed schema validation. Your local data has been preserved.");
        }
        return {
            credits: rawInventory.credits ?? 0,
            platinum: rawInventory.platinum ?? 0,
            counts: {},
        };
    }
    if (!isPlainObject(rawInventory.items)) {
        throw new Error("Cloud progress failed schema validation. Your local data has been preserved.");
    }
    for (const key of Object.keys(rawInventory)) {
        if (key !== "items" && key !== "credits" && key !== "platinum") {
            throw new Error("Cloud progress failed schema validation. Your local data has been preserved.");
        }
    }
    const items = rawInventory.items;
    const counts: Record<string, number> = {};
    for (const [key, value] of Object.entries(items)) {
        if (!key || typeof value !== "number" || !Number.isFinite(value) || value < 0) {
            throw new Error("Cloud progress failed schema validation. Your local data has been preserved.");
        }
        if (key === "credits" || key === "Credits" || key === "platinum" || key === "Platinum") continue;
        counts[key] = value;
    }
    const rawCredits = rawInventory.credits ?? items.credits ?? items.Credits ?? 0;
    const rawPlatinum = rawInventory.platinum ?? items.platinum ?? items.Platinum ?? 0;
    if (
        typeof rawCredits !== "number" || !Number.isInteger(rawCredits) || rawCredits < 0 ||
        typeof rawPlatinum !== "number" || !Number.isInteger(rawPlatinum) || rawPlatinum < 0
    ) {
        throw new Error("Cloud progress failed schema validation. Your local data has been preserved.");
    }
    return {
        credits: rawCredits,
        platinum: rawPlatinum,
        counts,
    };
}

function assertCloudEssentialsAndAllowedNestedValues(
    record: Record<string, unknown>,
    schemaVersion: 1 | 2,
): void {
    const meta = record.meta as Record<string, unknown>;
    if (
        typeof meta.createdAtIso !== "string" || meta.createdAtIso.trim().length === 0 ||
        typeof meta.updatedAtIso !== "string" || meta.updatedAtIso.trim().length === 0
    ) {
        throw new Error("Cloud progress failed schema validation. Your local data has been preserved.");
    }

    if (!isPlainObject(record.player)) {
        throw new Error("Cloud progress failed schema validation. Your local data has been preserved.");
    }
    const { platform, displayName, masteryRank, clanTier, clanClass, clanXp } = record.player;
    if (
        typeof platform !== "string" ||
        typeof displayName !== "string" ||
        !(masteryRank === null || (typeof masteryRank === "number" && Number.isInteger(masteryRank) && masteryRank >= 0 && masteryRank <= 60))
    ) {
        throw new Error("Cloud progress failed schema validation. Your local data has been preserved.");
    }
    for (const optionalInt of [clanTier, clanClass, clanXp]) {
        if (optionalInt !== undefined && !(typeof optionalInt === "number" && Number.isSafeInteger(optionalInt) && optionalInt >= 0)) {
            throw new Error("Cloud progress failed schema validation. Your local data has been preserved.");
        }
    }

    if (
        !isPlainObject(record.ui) ||
        typeof record.ui.activePage !== "string" ||
        !Object.hasOwn(ALLOWED_ACTIVE_PAGES, record.ui.activePage)
    ) {
        throw new Error("Cloud progress failed schema validation. Your local data has been preserved.");
    }
    if (record.ui.hiddenWorldStateCategories !== undefined) {
        if (
            !Array.isArray(record.ui.hiddenWorldStateCategories) ||
            record.ui.hiddenWorldStateCategories.some(
                cat => typeof cat !== "string" || !Object.hasOwn(ALLOWED_WORLD_STATE_CATEGORIES, cat),
            )
        ) {
            throw new Error("Cloud progress failed schema validation. Your local data has been preserved.");
        }
    }

    if (!isPlainObject(record.prereqs) || !isPlainObject(record.prereqs.completed)) {
        throw new Error("Cloud progress failed schema validation. Your local data has been preserved.");
    }

    if (schemaVersion === 2) {
        if (
            !isPlainObject(record.inventory) ||
            !isPlainObject(record.inventory.counts) ||
            !Array.isArray(record.syndicates) ||
            !(Array.isArray(record.dailyTasks) || isPlainObject(record.dailyTasks)) ||
            !Array.isArray(record.goals) ||
            !isPlainObject(record.mastery) ||
            !isPlainObject(record.mastery.xpByItem) ||
            !isPlainObject(record.mastery.mastered) ||
            !isPlainObject(record.missions) ||
            !isPlainObject(record.missions.completesByTag)
        ) {
            throw new Error("Cloud progress failed schema validation. Your local data has been preserved.");
        }
    }

    if (isPlainObject(record.inventory) && isPlainObject(record.inventory.counts)) {
        if (Object.keys(record.inventory.counts).some(key => key.length === 0)) {
            throw new Error("Cloud progress failed schema validation. Your local data has been preserved.");
        }
    }

    if (isPlainObject(record.modBuilder) && Array.isArray(record.modBuilder.savedBuilds)) {
        for (const build of record.modBuilder.savedBuilds) {
            if (!isPlainObject(build)) continue;
            if (isPlainObject(build.plannerConfig) && build.plannerConfig.goal !== undefined) {
                if (typeof build.plannerConfig.goal !== "string" || !Object.hasOwn(ALLOWED_PLANNER_GOALS, build.plannerConfig.goal)) {
                    throw new Error("Cloud progress failed schema validation. Your local data has been preserved.");
                }
            }
            if (build.incarnonSelectedOptionsByTier !== undefined) {
                if (
                    !isPlainObject(build.incarnonSelectedOptionsByTier) ||
                    Object.keys(build.incarnonSelectedOptionsByTier).some(tier => !Object.hasOwn(ALLOWED_INCARNON_TIERS, tier))
                ) {
                    throw new Error("Cloud progress failed schema validation. Your local data has been preserved.");
                }
            }
        }
    }
}

export function encodeCloudState(state: UserStateV2): string[] {
    const json = JSON.stringify(state);
    if (new TextEncoder().encode(json).byteLength > MAX_CLOUD_BYTES) throw new Error("Progress exceeds the 6 MiB cloud limit. Export a Progress Pack to retain a backup.");
    const chunks: string[] = [];
    for (let start = 0; start < json.length;) {
        let end = Math.min(start + CHUNK_CHARACTERS, json.length);
        if (end < json.length && /[\uD800-\uDBFF]/.test(json[end - 1])) end--;
        chunks.push(json.slice(start, end));
        start = end;
    }
    if (chunks.length > MAX_CHUNKS) throw new Error("Progress exceeds the cloud chunk limit.");
    return chunks;
}

export function decodeCloudState(chunks: string[]): UserStateV2 {
    if (!chunks.length || chunks.length > MAX_CHUNKS || chunks.some(c => typeof c !== "string" || c.length > CHUNK_CHARACTERS)) throw new Error("Invalid cloud data chunks.");
    const json = chunks.join("");
    if (new TextEncoder().encode(json).byteLength > MAX_CLOUD_BYTES) throw new Error("Cloud data exceeds the supported size.");
    const parsed: unknown = JSON.parse(json);
    if (!isPlainObject(parsed)) {
        throw new Error("Cloud progress payload is invalid. Your local data has been preserved.");
    }
    if (!isPlainObject(parsed.meta)) {
        throw new Error("Unsupported cloud progress schema. Your local data has been preserved.");
    }
    const rawSchemaVersion = parsed.meta.schemaVersion;
    if (rawSchemaVersion !== 1 && rawSchemaVersion !== 2) {
        throw new Error("Unsupported cloud progress schema. Your local data has been preserved.");
    }

    assertCloudEssentialsAndAllowedNestedValues(parsed, rawSchemaVersion);

    const candidateRecord: Record<string, unknown> = rawSchemaVersion === 1
        ? { ...parsed, inventory: normalizeLegacyV1Inventory(parsed.inventory) }
        : parsed;

    const validated = ProgressPackSchemaV2.safeParse(candidateRecord);
    if (!validated.success) {
        throw new Error("Cloud progress failed schema validation. Your local data has been preserved.");
    }

    const approved = validated.data;
    try {
        getAccountIdentity(approved);
    } catch {
        throw new Error("Cloud progress failed account identity validation. Your local data has been preserved.");
    }

    const normalizedActivePage: PageKey = approved.ui!.activePage === "systems"
        ? "handbook"
        : approved.ui!.activePage === "relics"
            ? "relic_planner"
            : approved.ui!.activePage as PageKey;

    const projectionForMigration = {
        ...approved,
        ui: {
            ...approved.ui!,
            activePage: normalizedActivePage,
            expandedGoalNodes: approved.ui!.expandedGoalNodes ?? {},
        },
    };

    const state = migrateToUserStateV2(projectionForMigration);
    if (!state) throw new Error("Cloud progress could not be read. Your local data has been preserved.");
    return state;
}
