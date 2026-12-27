import { z } from "zod";
import type { EquippedHeavyObservation, EquippedObservation } from "../account/equippedObservations";
import { isRecordOwnable } from "../catalog/acquisitionEligibility";
import { getCanonicalCatalogId } from "../catalog/catalogIdentity";
import { resolveCatalogMediaEntry } from "../catalog/catalogMedia";
import { FULL_CATALOG, type CatalogId, type CatalogRecordBase } from "../catalog/loadFullCatalog";
import { isOverLevelWeapon } from "../catalog/overLevelWeapons";
import { getWeaponCatalog } from "../catalog/weaponCatalog";
import { isInherentFarmingRecord, isInternalFarmingRecord } from "../items/internalFarmingRecord";
import type { SavedBuild, SavedBuildPlannerConfig } from "../models/userState";
import { getSpoilerSafeEntityCopy, type SpoilerSafeLabel } from "./spoilerVisibility";

const MAX_FORMA_TO_RANK_40 = 5;
const RANK_30_WEAPON_AFFINITY = 450_000;
const RANK_40_BONUS_MASTERY_XP = 1_000;

export const VETERAN_OVERLAY_STORAGE_KEY = "tnh.veteranOverlay.v1";
export const SHARD_NOTE_MAX_LENGTH = 1_000;
export const ARCHON_SHARD_TYPES = ["Crimson", "Amber", "Azure", "Topaz", "Emerald", "Violet"] as const;

type ShardType = (typeof ARCHON_SHARD_TYPES)[number];
type ShardStock = { regular: number; tauforged: number };
type InventoryCounts = Readonly<Record<string, number>>;
type VeteranMasteryInput = {
    mastered?: Readonly<Record<string, boolean>>;
    overLevelMastered?: Readonly<Record<string, boolean>>;
    xpByItem?: Readonly<Record<string, number>>;
};

export type VeteranOverlayLocalState = {
    version: 1;
    subsumedWarframeIds: CatalogId[];
    archonShards: Record<ShardType, ShardStock>;
    shardNotesByWarframe: Partial<Record<CatalogId, string>>;
};

const { overLevelWeapons, warframes } = (() => {
    const overLevelWeapons: CatalogRecordBase[] = [];
    const warframes: CatalogRecordBase[] = [];
    for (const id of FULL_CATALOG.displayableInventoryItemIds) {
        const record = FULL_CATALOG.recordsById[id];
        if (isOverLevelWeapon(record.path)) {
            if (getCanonicalCatalogId(id) === id && isRecordOwnable(id)) overLevelWeapons.push(record);
        } else if (
            record.categories.includes("Warframes") && !record.categories.includes("mech") &&
            record.path.startsWith("/Lotus/Powersuits/") && getCanonicalCatalogId(id) === id &&
            !isInternalFarmingRecord(id, record.displayName) && !isInherentFarmingRecord(id) && isRecordOwnable(id)
        ) {
            warframes.push(record);
        }
    }
    overLevelWeapons.sort((a, b) => a.displayName.localeCompare(b.displayName));
    warframes.sort((a, b) => a.displayName.localeCompare(b.displayName));
    return { overLevelWeapons, warframes };
})();

export const SHARD_NOTE_WARFRAMES: readonly Pick<CatalogRecordBase, "id" | "displayName">[] = warframes;
const baseWarframes = warframes.filter((record) => !/\b(?:Prime|Umbra)\b/i.test(record.displayName));
const baseWarframeIds = new Set(baseWarframes.map((record) => record.id));
const shardNoteWarframeIds = new Set(warframes.map((record) => record.id));

export type VeteranSpoilerContext = {
    spoilerProtection: boolean;
    completedPrereqs: Readonly<Record<string, boolean>> | null | undefined;
};

export function getVeteranSpoilerSafeCopy(
    catalogId: string,
    displayName: string,
    kindLabel: string,
    spoiler: VeteranSpoilerContext,
): SpoilerSafeLabel {
    if (!spoiler.spoilerProtection) {
        return { concealed: false, label: displayName, subtitle: "" };
    }
    const media = resolveCatalogMediaEntry({
        id: catalogId,
        name: displayName,
        kind: "item",
        spoilerProtection: true,
        completedPrereqs: spoiler.completedPrereqs,
    });
    if (media.status === "loading") {
        return {
            concealed: true,
            label: `Protected ${kindLabel}`,
            subtitle: "Spoiler-protected progression entry",
        };
    }
    return getSpoilerSafeEntityCopy({
        displayName,
        kindLabel,
        spoilerPrereq: media.spoilerPrereq,
        catalogId,
        spoilerProtection: true,
        completedPrereqs: spoiler.completedPrereqs,
    });
}

function recordedInventoryCopies(counts: InventoryCounts, id: string, path: string): number | undefined {
    const raw = Object.hasOwn(counts, id) ? counts[id] : Object.hasOwn(counts, path) ? counts[path] : undefined;
    if (raw === undefined) return undefined;
    return Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
}

function ownedCopies(counts: InventoryCounts, id: string, path: string): number {
    return recordedInventoryCopies(counts, id, path) ?? 0;
}

function mastered(flags: VeteranMasteryInput["mastered"], id: string, path: string): boolean {
    return flags?.[id] === true || flags?.[path] === true;
}

export type AdversaryStage = "mastered-40" | "mastered-30" | "owned-unmastered" | "observed-equipped" | "unowned";

export type AdversaryWorkloadItem = {
    catalogId: CatalogId;
    name: string;
    stage: AdversaryStage;
    /** Recorded quantity from inventory.counts; undefined when inventory has no entry for this weapon. */
    inventoryCount: number | undefined;
    /** True when the imported profile snapshot observed this weapon equipped, independent of inventory.counts. */
    observedAtSnapshot: boolean;
    /** Value explicitly observed on an equipped copy; absence is not zero. */
    formaCount: number | undefined;
    /** Additional Forma that the observed copy needs to unlock Rank 40. */
    remainingForma: number | undefined;
};

export type AdversaryWorkloadSummary = {
    totalOverLevel: number;
    mastered30Count: number;
    mastered40Count: number;
    rank30MayNeedFormaCount: number;
    pendingOverLevelItems: AdversaryWorkloadItem[];
    allItems: AdversaryWorkloadItem[];
    remainingOverLevelXp: number;
};

export function buildAdversaryWorkloadSummary(
    mastery: VeteranMasteryInput,
    inventoryCounts: InventoryCounts,
    equippedObservations?: readonly (EquippedObservation | EquippedHeavyObservation)[],
): AdversaryWorkloadSummary {
    let observedEquipped: Set<string> | undefined;
    let observedForma: Map<string, number> | undefined;
    for (const { itemType, polarized } of equippedObservations ?? []) {
        if (!itemType) continue;
        observedEquipped ??= new Set();
        observedEquipped.add(itemType);
        if (polarized === undefined || !Number.isSafeInteger(polarized) || polarized < 0) continue;
        observedForma ??= new Map();
        const previous = observedForma.get(itemType);
        // If several copies are observed, report the count from the most polarized equipped copy.
        if (previous === undefined || polarized > previous) observedForma.set(itemType, polarized);
    }

    const allItems: AdversaryWorkloadItem[] = [];
    const pendingOverLevelItems: AdversaryWorkloadItem[] = [];
    let mastered30Count = 0;
    let mastered40Count = 0;
    let rank30MayNeedFormaCount = 0;
    for (const { id, path, displayName } of overLevelWeapons) {
        // Affinity can evidence Rank 30, but repeat Forma cycles cannot confirm Rank 40.
        const affinity = mastery.xpByItem?.[id] ?? mastery.xpByItem?.[path] ?? 0;
        const rank40 = mastered(mastery.overLevelMastered, id, path);
        const rank30 = !rank40 && (mastered(mastery.mastered, id, path) || affinity >= RANK_30_WEAPON_AFFINITY);
        const inventoryCount = recordedInventoryCopies(inventoryCounts, id, path);
        const owned = (inventoryCount ?? 0) > 0;
        const observedAtSnapshot = observedEquipped?.has(path) ?? false;
        const stage: AdversaryStage = rank40
            ? "mastered-40"
            : rank30
              ? "mastered-30"
              : owned
                ? "owned-unmastered"
                : observedAtSnapshot
                  ? "observed-equipped"
                  : "unowned";
        const formaCount = observedForma?.get(path);
        const remainingForma = formaCount === undefined ? undefined : Math.max(0, MAX_FORMA_TO_RANK_40 - formaCount);
        const item: AdversaryWorkloadItem = {
            catalogId: id,
            name: displayName,
            stage,
            inventoryCount,
            observedAtSnapshot,
            formaCount,
            remainingForma,
        };
        allItems.push(item);
        if (rank40) mastered40Count++;
        else if (rank30 || owned || observedAtSnapshot) pendingOverLevelItems.push(item);
        if (rank30) {
            mastered30Count++;
            if (remainingForma === undefined || remainingForma > 0) rank30MayNeedFormaCount++;
        }
    }

    const totalOverLevel = overLevelWeapons.length;
    return {
        totalOverLevel,
        mastered30Count,
        mastered40Count,
        rank30MayNeedFormaCount,
        pendingOverLevelItems,
        allItems,
        remainingOverLevelXp: (totalOverLevel - mastered40Count) * RANK_40_BONUS_MASTERY_XP,
    };
}

export type HelminthSubsumeStatus = "subsumed" | "ready-to-subsume" | "master-first" | "not-owned";

export type HelminthSubsumeSummary = {
    totalBaseFrames: number;
    counts: Record<HelminthSubsumeStatus, number>;
    items: { catalogId: CatalogId; name: string; status: HelminthSubsumeStatus }[];
};

export function buildHelminthSubsumeSummary(
    mastery: VeteranMasteryInput,
    inventoryCounts: InventoryCounts,
    subsumedIds: readonly string[],
): HelminthSubsumeSummary {
    const subsumed = new Set(subsumedIds);
    const counts: Record<HelminthSubsumeStatus, number> = {
        subsumed: 0, "ready-to-subsume": 0, "master-first": 0, "not-owned": 0,
    };
    const items = baseWarframes.map(({ id, path, displayName }) => {
        const owned = ownedCopies(inventoryCounts, id, path) > 0;
        const status: HelminthSubsumeStatus = subsumed.has(id) || subsumed.has(path) ? "subsumed" : !owned ? "not-owned"
            : mastered(mastery.mastered, id, path) ? "ready-to-subsume" : "master-first";
        counts[status]++;
        return { catalogId: id, name: displayName, status };
    });
    return { totalBaseFrames: baseWarframes.length, counts, items };
}

const OBJECTIVE_LABEL: Record<NonNullable<SavedBuildPlannerConfig["goal"]>, string> = {
    burst: "Burst",
    scaling: "Scaling",
    timeToKill: "Time to Kill",
    windowDps: "Window DPS",
    meleeDps: "Melee DPS",
    tennokaiDps: "Tennokai DPS",
    vileDischargeDps: "Vile Discharge DPS",
};

type SavedBuildEntry = Pick<SavedBuild, "weaponUniqueName" | "weaponName" | "name"> & {
    plannerConfig?: Pick<SavedBuildPlannerConfig, "goal">;
};

export type SavedBuildVariantSummary = {
    name: string;
    objective: string;
    variantLabel?: string;
};

export type SavedLoadoutWeaponCoverage = {
    catalogId: string;
    path: string;
    name: string;
    builds: SavedBuildVariantSummary[];
    buildNames: string[];
    buildCount: number;
    isMultiBuild: boolean;
    objectives: { label: string; count: number }[];
    ownedCount: number;
    isMastered: boolean;
};

export type SavedLoadoutCoverageSummary = {
    totalBuilds: number;
    distinctWeapons: number;
    multiBuildWeaponCount: number;
    weapons: SavedLoadoutWeaponCoverage[];
};

let weaponVariantIndex: Map<string, { sourcePath: string; variantLabel?: string }> | null = null;

function resolveSavedBuildWeaponKey(storedKey: string): { basePath: string; variantLabel?: string } {
    const storedPath = storedKey.startsWith("items:") ? storedKey.slice("items:".length) : storedKey;
    if (!weaponVariantIndex) {
        weaponVariantIndex = new Map();
        for (const entry of getWeaponCatalog()) {
            if (entry.sourceUniqueName || entry.variantLabel) {
                const rawSource = entry.sourceUniqueName ?? entry.uniqueName;
                const sepIdx = rawSource.indexOf("::");
                const sourcePath = sepIdx >= 0 ? rawSource.slice(0, sepIdx) : rawSource;
                weaponVariantIndex.set(entry.uniqueName, {
                    sourcePath,
                    variantLabel: entry.variantLabel,
                });
            }
        }
    }
    const catalogHit = weaponVariantIndex.get(storedPath);
    if (catalogHit) {
        return { basePath: catalogHit.sourcePath, variantLabel: catalogHit.variantLabel };
    }
    const sepIdx = storedPath.indexOf("::");
    if (sepIdx >= 0) {
        return {
            basePath: storedPath.slice(0, sepIdx),
            variantLabel: storedPath.slice(sepIdx + 2) || undefined,
        };
    }
    return { basePath: storedPath };
}

export function buildSavedLoadoutCoverage(
    savedBuilds: readonly SavedBuildEntry[] | undefined,
    inventoryCounts: InventoryCounts,
    mastery: VeteranMasteryInput,
): SavedLoadoutCoverageSummary {
    const byWeapon = new Map<
        string,
        { catalogId: string; name: string; builds: SavedBuildVariantSummary[]; objectives: Map<string, number> }
    >();
    for (const build of savedBuilds ?? []) {
        const { basePath, variantLabel } = resolveSavedBuildWeaponKey(build.weaponUniqueName);
        const catalogId = getCanonicalCatalogId(`items:${basePath}`);
        const record = FULL_CATALOG.recordsById[catalogId as CatalogId];
        const path = record?.path ?? basePath;
        let weapon = byWeapon.get(path);
        if (!weapon) {
            weapon = {
                catalogId: record?.id ?? catalogId,
                name: record?.displayName ?? build.weaponName,
                builds: [],
                objectives: new Map(),
            };
            byWeapon.set(path, weapon);
        }
        const goal = build.plannerConfig?.goal;
        const objective = (goal && OBJECTIVE_LABEL[goal]) || "Objective not saved";
        weapon.builds.push({ name: build.name, objective, ...(variantLabel ? { variantLabel } : {}) });
        weapon.objectives.set(objective, (weapon.objectives.get(objective) ?? 0) + 1);
    }

    let multiBuildWeaponCount = 0;
    const weapons: SavedLoadoutWeaponCoverage[] = Array.from(byWeapon, ([path, { catalogId, name, builds, objectives }]) => {
        const isMultiBuild = builds.length > 1;
        if (isMultiBuild) multiBuildWeaponCount++;
        const buildNames = builds.map((b) => (b.variantLabel ? `${b.name} (${b.variantLabel})` : b.name));
        return {
            catalogId,
            path,
            name,
            builds,
            buildNames,
            buildCount: builds.length,
            isMultiBuild,
            objectives: Array.from(objectives, ([label, count]) => ({ label, count })),
            ownedCount: ownedCopies(inventoryCounts, catalogId, path),
            isMastered: mastered(isOverLevelWeapon(path) ? mastery.overLevelMastered : mastery.mastered, catalogId, path),
        };
    });
    weapons.sort((a, b) => b.buildCount - a.buildCount || a.name.localeCompare(b.name));
    return { totalBuilds: savedBuilds?.length ?? 0, distinctWeapons: weapons.length, multiBuildWeaponCount, weapons };
}

export function createDefaultVeteranOverlayState(): VeteranOverlayLocalState {
    const archonShards = {} as VeteranOverlayLocalState["archonShards"];
    for (const type of ARCHON_SHARD_TYPES) archonShards[type] = { regular: 0, tauforged: 0 };
    return { version: 1, subsumedWarframeIds: [], archonShards, shardNotesByWarframe: {} };
}

const shardCountSchema = z.number().int().nonnegative().catch(0);
const shardStockSchema = z.object({ regular: shardCountSchema, tauforged: shardCountSchema });
const localStateSchema = z.object({
    version: z.literal(1),
    subsumedWarframeIds: z.array(z.unknown()).optional().catch(undefined),
    archonShards: z.record(z.string(), z.unknown()).optional().catch(undefined),
    shardNotesByWarframe: z.record(z.string(), z.unknown()).optional().catch(undefined),
});

function parseVeteranOverlayState(raw: unknown): VeteranOverlayLocalState {
    const state = createDefaultVeteranOverlayState();
    const parsed = localStateSchema.safeParse(raw);
    if (!parsed.success) return state;
    const { subsumedWarframeIds, archonShards, shardNotesByWarframe } = parsed.data;

    if (subsumedWarframeIds) {
        state.subsumedWarframeIds = [...new Set(subsumedWarframeIds.filter(
            (id): id is CatalogId => typeof id === "string" && baseWarframeIds.has(id as CatalogId),
        ))];
    }
    if (archonShards) {
        for (const type of ARCHON_SHARD_TYPES) {
            const stock = shardStockSchema.safeParse(archonShards[type]);
            if (stock.success) state.archonShards[type] = stock.data;
        }
    }
    if (shardNotesByWarframe) {
        for (const [id, note] of Object.entries(shardNotesByWarframe)) {
            if (typeof note === "string" && note && shardNoteWarframeIds.has(id as CatalogId)) {
                state.shardNotesByWarframe[id as CatalogId] = note.slice(0, SHARD_NOTE_MAX_LENGTH);
            }
        }
    }
    return state;
}

function browserStorage(): Storage | undefined {
    return typeof window === "undefined" ? undefined : window.localStorage;
}

export function loadVeteranOverlayState(storage?: Pick<Storage, "getItem">): VeteranOverlayLocalState {
    try {
        const text = (storage ?? browserStorage())?.getItem(VETERAN_OVERLAY_STORAGE_KEY);
        if (text) return parseVeteranOverlayState(JSON.parse(text));
    } catch {
        // Invalid JSON or blocked storage must not prevent use of the checklist.
    }
    return createDefaultVeteranOverlayState();
}

export function saveVeteranOverlayState(state: VeteranOverlayLocalState, storage?: Pick<Storage, "setItem">): boolean {
    try {
        const target = storage ?? browserStorage();
        if (!target) return false;
        target.setItem(VETERAN_OVERLAY_STORAGE_KEY, JSON.stringify(state));
        return true;
    } catch {
        return false;
    }
}

export function resetVeteranOverlayState(storage?: Pick<Storage, "removeItem">): boolean {
    try {
        const target = storage ?? browserStorage();
        if (!target) return false;
        target.removeItem(VETERAN_OVERLAY_STORAGE_KEY);
        return true;
    } catch {
        return false;
    }
}

export function exportVeteranOverlayJson(state: VeteranOverlayLocalState): string {
    return JSON.stringify(state, null, 2);
}
