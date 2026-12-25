import { getCanonicalCatalogId, getCatalogIdentityIds } from "../catalog/catalogIdentity";
import type { Inventory } from "../types";
import type { InvasionReward } from "../../lib/worldStateCache";

export interface InvasionRewardInventoryLike {
    counts?: Record<string, number>;
    quantitySources?: Record<string, "profile" | "alecaframe" | "manual">;
}

export interface InvasionRewardMasteryLike {
    mastered?: Record<string, boolean>;
    overLevelMastered?: Record<string, boolean>;
}

export interface InvasionRewardEntry {
    /** Display label for this reward piece, e.g. "3x Fieldron" or "Forma Blueprint". */
    label: string;
    /** Quantity granted by the invasion (e.g. 3 for "3x Fieldron", 1 for "Forma Blueprint"). */
    rewardCount: number;
    /** Clean item name without leading/trailing quantity markers. */
    itemName: string;
    /** Raw Lotus uniqueName from the API when available. */
    uniqueName?: string;
    /** Canonical catalog ID (e.g. "items:/Lotus/...") when resolved. */
    catalogId?: string;
    /** True when the entry is a currency (Credits, Endo, etc.) rather than an inventory item. */
    isCurrency: boolean;
}

export type InvasionParentWeaponStatus = "mastered" | "owned" | null;

export interface InvasionRewardInventoryStatus {
    catalogId: string | null;
    /**
     * Owned count of the exact reward item, or null when the item is not tracked
     * (so UI should omit the count pill rather than showing a misleading 0).
     */
    ownedCount: number | null;
    /** True when counts explicitly has an entry for this catalog ID (or canonical alias). */
    isExplicitRecord: boolean;
    /** For consumable blueprints (Forma/Catalyst/Reactor/Exilus), owned count of the built item when tracked. */
    builtCount: number | null;
    builtItemName?: string;
    /** For invasion weapon parts & blueprints, whether the finished weapon is mastered or owned. */
    parentWeaponStatus: InvasionParentWeaponStatus;
    parentWeaponName?: string;
    /** True if this reward is a Vandal / Wraith / Sheev invasion weapon part or blueprint. */
    isInvasionWeaponPart: boolean;
    /** Human-readable tooltip explaining inventory count, built count, and finished-weapon status. */
    tooltip: string;
}

interface ConsumableBlueprintMeta {
    builtCatalogId: string;
    builtName: string;
}

interface InvasionWeaponPartMeta {
    parentWeaponId: string;
    parentWeaponName: string;
}

const KNOWN_REWARD_CATALOG_ID_BY_NAME: Readonly<Record<string, string>> = {
    // Lab resources & coordinates
    "fieldron": "items:/Lotus/Types/Items/Research/EnergyComponent",
    "detonite injector": "items:/Lotus/Types/Items/Research/ChemComponent",
    "mutagen mass": "items:/Lotus/Types/Items/Research/BioComponent",
    "mutalist alad v nav coordinate": "items:/Lotus/Types/Items/MiscItems/InfestedAladCoordinate",

    // Consumable blueprints
    "forma blueprint": "items:/Lotus/Types/Recipes/Components/FormaBlueprint",
    "orokin catalyst blueprint": "items:/Lotus/Types/Recipes/Components/OrokinCatalystBlueprint",
    "orokin reactor blueprint": "items:/Lotus/Types/Recipes/Components/OrokinReactorBlueprint",
    "exilus warframe adapter blueprint": "items:/Lotus/Types/Recipes/Components/UtilityUnlockerBlueprint",
    "exilus adapter blueprint": "items:/Lotus/Types/Recipes/Components/UtilityUnlockerBlueprint",
    "exilus weapon adapter blueprint": "items:/Lotus/Types/Recipes/Components/WeaponUtilityUnlockerBlueprint",

    // Built consumables (in case an invasion/alert ever awards built directly)
    "forma": "items:/Lotus/Types/Items/MiscItems/Forma",
    "orokin catalyst": "items:/Lotus/Types/Items/MiscItems/OrokinCatalyst",
    "orokin reactor": "items:/Lotus/Types/Items/MiscItems/OrokinReactor",
    "exilus warframe adapter": "items:/Lotus/Types/Items/MiscItems/UtilityUnlocker",
    "exilus adapter": "items:/Lotus/Types/Items/MiscItems/UtilityUnlocker",
    "exilus weapon adapter": "items:/Lotus/Types/Items/MiscItems/WeaponUtilityUnlocker",

    // Karak Wraith
    "karak wraith blueprint": "items:/Lotus/Types/Recipes/Weapons/KarakWraithBlueprint",
    "karak wraith barrel": "items:/Lotus/Types/Recipes/Weapons/WeaponParts/KarakWraithBarrel",
    "karak wraith receiver": "items:/Lotus/Types/Recipes/Weapons/WeaponParts/KarakWraithReceiver",
    "karak wraith stock": "items:/Lotus/Types/Recipes/Weapons/WeaponParts/KarakWraithStock",

    // Latron Wraith
    "latron wraith blueprint": "items:/Lotus/Types/Recipes/Weapons/LatronWraithBlueprint",
    "latron wraith barrel": "items:/Lotus/Types/Recipes/Weapons/WeaponParts/LatronWraithBarrel",
    "latron wraith receiver": "items:/Lotus/Types/Recipes/Weapons/WeaponParts/LatronWraithReceiver",
    "latron wraith stock": "items:/Lotus/Types/Recipes/Weapons/WeaponParts/LatronWraithStock",

    // Strun Wraith
    "strun wraith blueprint": "items:/Lotus/Types/Recipes/Weapons/StrunWraithBlueprint",
    "strun wraith barrel": "items:/Lotus/Types/Recipes/Weapons/WeaponParts/StrunWraithBarrel",
    "strun wraith receiver": "items:/Lotus/Types/Recipes/Weapons/WeaponParts/StrunWraithReceiver",
    "strun wraith stock": "items:/Lotus/Types/Recipes/Weapons/WeaponParts/StrunWraithStock",

    // Twin Vipers Wraith
    "twin vipers wraith blueprint": "items:/Lotus/Types/Recipes/Weapons/TwinVipersWraithBlueprint",
    "twin vipers wraith barrel": "items:/Lotus/Types/Recipes/Weapons/WeaponParts/TwinVipersWraithBarrel",
    "twin vipers wraith receiver": "items:/Lotus/Types/Recipes/Weapons/WeaponParts/TwinVipersWraithReceiver",
    "twin vipers wraith link": "items:/Lotus/Types/Recipes/Weapons/WeaponParts/TwinVipersWraithLink",

    // Snipetron Vandal
    "snipetron vandal blueprint": "items:/Lotus/Types/Recipes/Weapons/SnipetronVandalBlueprint",
    "snipetron vandal barrel": "items:/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronVandalBarrel",
    "snipetron vandal receiver": "items:/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronVandalReceiver",
    "snipetron vandal stock": "items:/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronVandalStock",

    // Dera Vandal
    "dera vandal blueprint": "items:/Lotus/Types/Recipes/Weapons/DeraVandalBlueprint",
    "dera vandal barrel": "items:/Lotus/Types/Recipes/Weapons/WeaponParts/DeraVandalBarrel",
    "dera vandal receiver": "items:/Lotus/Types/Recipes/Weapons/WeaponParts/DeraVandalReceiver",
    "dera vandal stock": "items:/Lotus/Types/Recipes/Weapons/WeaponParts/DeraVandalStock",

    // Sheev
    "sheev blueprint": "items:/Lotus/Types/Recipes/Weapons/GrineerCombatKnifeSortieBlueprint",
    "sheev blade": "items:/Lotus/Types/Recipes/Weapons/WeaponParts/GrineerCombatKnifeBlade",
    "sheev hilt": "items:/Lotus/Types/Recipes/Weapons/WeaponParts/GrineerCombatKnifeHilt",
    "sheev heatsink": "items:/Lotus/Types/Recipes/Weapons/WeaponParts/GrineerCombatKnifeHeatsink",
};

const CONSUMABLE_BLUEPRINT_META_BY_ID: Readonly<Record<string, ConsumableBlueprintMeta>> = {
    "items:/Lotus/Types/Recipes/Components/FormaBlueprint": {
        builtCatalogId: "items:/Lotus/Types/Items/MiscItems/Forma",
        builtName: "Forma",
    },
    "items:/Lotus/Types/Recipes/Components/OrokinCatalystBlueprint": {
        builtCatalogId: "items:/Lotus/Types/Items/MiscItems/OrokinCatalyst",
        builtName: "Orokin Catalyst",
    },
    "items:/Lotus/Types/Recipes/Components/OrokinReactorBlueprint": {
        builtCatalogId: "items:/Lotus/Types/Items/MiscItems/OrokinReactor",
        builtName: "Orokin Reactor",
    },
    "items:/Lotus/Types/Recipes/Components/UtilityUnlockerBlueprint": {
        builtCatalogId: "items:/Lotus/Types/Items/MiscItems/UtilityUnlocker",
        builtName: "Exilus Warframe Adapter",
    },
    "items:/Lotus/Types/Recipes/Components/WeaponUtilityUnlockerBlueprint": {
        builtCatalogId: "items:/Lotus/Types/Items/MiscItems/WeaponUtilityUnlocker",
        builtName: "Exilus Weapon Adapter",
    },
};

const INVASION_WEAPON_PART_META_BY_ID: Readonly<Record<string, InvasionWeaponPartMeta>> = {
    // Karak Wraith
    "items:/Lotus/Types/Recipes/Weapons/KarakWraithBlueprint": {
        parentWeaponId: "items:/Lotus/Weapons/Grineer/LongGuns/GrineerM16Homage/KarakWraith",
        parentWeaponName: "Karak Wraith",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/KarakWraithBarrel": {
        parentWeaponId: "items:/Lotus/Weapons/Grineer/LongGuns/GrineerM16Homage/KarakWraith",
        parentWeaponName: "Karak Wraith",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/KarakWraithReceiver": {
        parentWeaponId: "items:/Lotus/Weapons/Grineer/LongGuns/GrineerM16Homage/KarakWraith",
        parentWeaponName: "Karak Wraith",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/KarakWraithStock": {
        parentWeaponId: "items:/Lotus/Weapons/Grineer/LongGuns/GrineerM16Homage/KarakWraith",
        parentWeaponName: "Karak Wraith",
    },

    // Latron Wraith
    "items:/Lotus/Types/Recipes/Weapons/LatronWraithBlueprint": {
        parentWeaponId: "items:/Lotus/Weapons/Tenno/LongGuns/WraithLatron/WraithLatron",
        parentWeaponName: "Latron Wraith",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/LatronWraithBarrel": {
        parentWeaponId: "items:/Lotus/Weapons/Tenno/LongGuns/WraithLatron/WraithLatron",
        parentWeaponName: "Latron Wraith",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/LatronWraithReceiver": {
        parentWeaponId: "items:/Lotus/Weapons/Tenno/LongGuns/WraithLatron/WraithLatron",
        parentWeaponName: "Latron Wraith",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/LatronWraithStock": {
        parentWeaponId: "items:/Lotus/Weapons/Tenno/LongGuns/WraithLatron/WraithLatron",
        parentWeaponName: "Latron Wraith",
    },

    // Strun Wraith
    "items:/Lotus/Types/Recipes/Weapons/StrunWraithBlueprint": {
        parentWeaponId: "items:/Lotus/Weapons/Tenno/Shotgun/ShotgunVandal",
        parentWeaponName: "Strun Wraith",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/StrunWraithBarrel": {
        parentWeaponId: "items:/Lotus/Weapons/Tenno/Shotgun/ShotgunVandal",
        parentWeaponName: "Strun Wraith",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/StrunWraithReceiver": {
        parentWeaponId: "items:/Lotus/Weapons/Tenno/Shotgun/ShotgunVandal",
        parentWeaponName: "Strun Wraith",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/StrunWraithStock": {
        parentWeaponId: "items:/Lotus/Weapons/Tenno/Shotgun/ShotgunVandal",
        parentWeaponName: "Strun Wraith",
    },

    // Twin Vipers Wraith
    "items:/Lotus/Types/Recipes/Weapons/TwinVipersWraithBlueprint": {
        parentWeaponId: "items:/Lotus/Weapons/Grineer/Pistols/WraithTwinVipers/WraithTwinVipers",
        parentWeaponName: "Twin Vipers Wraith",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/TwinVipersWraithBarrel": {
        parentWeaponId: "items:/Lotus/Weapons/Grineer/Pistols/WraithTwinVipers/WraithTwinVipers",
        parentWeaponName: "Twin Vipers Wraith",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/TwinVipersWraithReceiver": {
        parentWeaponId: "items:/Lotus/Weapons/Grineer/Pistols/WraithTwinVipers/WraithTwinVipers",
        parentWeaponName: "Twin Vipers Wraith",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/TwinVipersWraithLink": {
        parentWeaponId: "items:/Lotus/Weapons/Grineer/Pistols/WraithTwinVipers/WraithTwinVipers",
        parentWeaponName: "Twin Vipers Wraith",
    },

    // Snipetron Vandal
    "items:/Lotus/Types/Recipes/Weapons/SnipetronVandalBlueprint": {
        parentWeaponId: "items:/Lotus/Weapons/Tenno/Rifle/VandalSniperRifle",
        parentWeaponName: "Snipetron Vandal",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronVandalBarrel": {
        parentWeaponId: "items:/Lotus/Weapons/Tenno/Rifle/VandalSniperRifle",
        parentWeaponName: "Snipetron Vandal",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronVandalReceiver": {
        parentWeaponId: "items:/Lotus/Weapons/Tenno/Rifle/VandalSniperRifle",
        parentWeaponName: "Snipetron Vandal",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronVandalStock": {
        parentWeaponId: "items:/Lotus/Weapons/Tenno/Rifle/VandalSniperRifle",
        parentWeaponName: "Snipetron Vandal",
    },

    // Dera Vandal
    "items:/Lotus/Types/Recipes/Weapons/DeraVandalBlueprint": {
        parentWeaponId: "items:/Lotus/Weapons/ClanTech/Energy/DeraVandal",
        parentWeaponName: "Dera Vandal",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/DeraVandalBarrel": {
        parentWeaponId: "items:/Lotus/Weapons/ClanTech/Energy/DeraVandal",
        parentWeaponName: "Dera Vandal",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/DeraVandalReceiver": {
        parentWeaponId: "items:/Lotus/Weapons/ClanTech/Energy/DeraVandal",
        parentWeaponName: "Dera Vandal",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/DeraVandalStock": {
        parentWeaponId: "items:/Lotus/Weapons/ClanTech/Energy/DeraVandal",
        parentWeaponName: "Dera Vandal",
    },

    // Sheev
    "items:/Lotus/Types/Recipes/Weapons/GrineerCombatKnifeSortieBlueprint": {
        parentWeaponId: "items:/Lotus/Weapons/Grineer/Melee/GrineerCombatKnife/GrineerCombatKnife",
        parentWeaponName: "Sheev",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/GrineerCombatKnifeBlade": {
        parentWeaponId: "items:/Lotus/Weapons/Grineer/Melee/GrineerCombatKnife/GrineerCombatKnife",
        parentWeaponName: "Sheev",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/GrineerCombatKnifeHilt": {
        parentWeaponId: "items:/Lotus/Weapons/Grineer/Melee/GrineerCombatKnife/GrineerCombatKnife",
        parentWeaponName: "Sheev",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/GrineerCombatKnifeHeatsink": {
        parentWeaponId: "items:/Lotus/Weapons/Grineer/Melee/GrineerCombatKnife/GrineerCombatKnife",
        parentWeaponName: "Sheev",
    },
};

const CURRENCY_PATTERN = /^(?:\d[\d,]*\s*)?(credits?|endo|platinum|ducats|aya|regal aya)$/i;

function normalizeRewardNameKey(raw: string): string {
    return raw
        .normalize("NFKC")
        .toLowerCase()
        .replace(/^\d[\d,]*\s*[×x]\s*/i, "")
        .replace(/\s*[×x]\s*\d[\d,]*$/i, "")
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .replace(/\s+/g, " ");
}

function parseLabelAndCount(rawText: string, explicitCount?: number): { itemName: string; rewardCount: number; label: string } {
    const trimmed = rawText.trim();
    if (!trimmed) return { itemName: "", rewardCount: explicitCount ?? 1, label: "" };

    let count = explicitCount ?? 1;
    let itemName = trimmed;

    const leadingMatch = trimmed.match(/^(\d[\d,]*)\s*[×x]\s+(.+)$/i);
    if (leadingMatch) {
        if (explicitCount === undefined) {
            const parsed = Number.parseInt(leadingMatch[1]!.replace(/,/g, ""), 10);
            if (Number.isFinite(parsed) && parsed > 0) count = parsed;
        }
        itemName = leadingMatch[2]!.trim();
    } else {
        const trailingMatch = trimmed.match(/^(.+?)\s*[×x]\s*(\d[\d,]*)$/i);
        if (trailingMatch) {
            if (explicitCount === undefined) {
                const parsed = Number.parseInt(trailingMatch[2]!.replace(/,/g, ""), 10);
                if (Number.isFinite(parsed) && parsed > 0) count = parsed;
            }
            itemName = trailingMatch[1]!.trim();
        }
    }

    const label = count > 1 && !/^\d[\d,]*\s*[×x]\s+/i.test(trimmed) && !/[×x]\s*\d[\d,]*$/i.test(trimmed)
        ? `${count}x ${itemName}`
        : trimmed;

    return { itemName, rewardCount: count, label };
}

export function normalizeInvasionUniqueNameToCatalogId(uniqueName: string | undefined): string | undefined {
    if (typeof uniqueName !== "string") return undefined;
    const trimmed = uniqueName.trim();
    if (!trimmed) return undefined;
    if (trimmed.includes(":")) {
        return getCanonicalCatalogId(trimmed);
    }
    const normalizedPath = trimmed.startsWith("/Lotus/StoreItems/")
        ? `/Lotus/${trimmed.slice("/Lotus/StoreItems/".length)}`
        : trimmed;
    if (!normalizedPath.startsWith("/Lotus/")) return undefined;
    const prefix = normalizedPath.startsWith("/Lotus/Upgrades/") ? "mods:" : "items:";
    return getCanonicalCatalogId(`${prefix}${normalizedPath}`);
}

export function resolveInvasionRewardCatalogId(itemName: string, uniqueName?: string): string | undefined {
    const byPath = normalizeInvasionUniqueNameToCatalogId(uniqueName);
    if (byPath) return byPath;

    const key = normalizeRewardNameKey(itemName);
    if (!key) return undefined;
    const known = KNOWN_REWARD_CATALOG_ID_BY_NAME[key];
    return known ? getCanonicalCatalogId(known) : undefined;
}

export function extractInvasionRewardEntries(reward: InvasionReward | null | undefined): InvasionRewardEntry[] {
    if (!reward) return [];

    const entries: InvasionRewardEntry[] = [];
    const seenKeys = new Set<string>();

    const pushEntry = (rawText: string, explicitCount?: number, uniqueName?: string) => {
        const { itemName, rewardCount, label } = parseLabelAndCount(rawText, explicitCount);
        if (!itemName) return;
        const isCurrency = CURRENCY_PATTERN.test(itemName) || CURRENCY_PATTERN.test(label);
        const catalogId = isCurrency ? undefined : resolveInvasionRewardCatalogId(itemName, uniqueName);
        const dedupeKey = catalogId ?? normalizeRewardNameKey(itemName);
        if (dedupeKey && seenKeys.has(dedupeKey)) return;
        if (dedupeKey) seenKeys.add(dedupeKey);

        entries.push({
            label,
            rewardCount,
            itemName,
            ...(uniqueName ? { uniqueName } : {}),
            ...(catalogId ? { catalogId } : {}),
            isCurrency,
        });
    };

    if (Array.isArray(reward.countedItems) && reward.countedItems.length > 0) {
        for (const ci of reward.countedItems) {
            if (!ci?.type && !ci?.uniqueName) continue;
            pushEntry(ci.type || "", ci.count ?? 1, ci.uniqueName);
        }
    }

    if (Array.isArray(reward.items) && reward.items.length > 0) {
        for (const item of reward.items) {
            if (typeof item === "string" && item.trim()) {
                pushEntry(item);
            }
        }
    }

    if (entries.length === 0 && typeof reward.asString === "string" && reward.asString.trim()) {
        for (const part of reward.asString.split(/(?:,\s+|·)/)) {
            const cleaned = part.trim();
            if (cleaned) pushEntry(cleaned);
        }
    }

    if (entries.length === 0 && typeof reward.credits === "number" && reward.credits > 0) {
        entries.push({
            label: `${reward.credits.toLocaleString()} Credits`,
            rewardCount: reward.credits,
            itemName: "Credits",
            isCurrency: true,
        });
    }

    return entries;
}

function readCanonicalItemCount(
    catalogId: string,
    counts: Record<string, number> | undefined,
): { hasExplicitRecord: boolean; count: number } {
    if (!counts) return { hasExplicitRecord: false, count: 0 };
    const candidateIds = getCatalogIdentityIds(catalogId);
    let hasExplicitRecord = false;
    let maxCount = 0;

    for (const id of candidateIds) {
        if (Object.prototype.hasOwnProperty.call(counts, id)) {
            hasExplicitRecord = true;
            const raw = counts[id];
            if (typeof raw === "number" && Number.isFinite(raw) && raw > maxCount) {
                maxCount = Math.floor(raw);
            }
        }
        const barePath = id.includes(":") ? id.slice(id.indexOf(":") + 1) : id;
        if (barePath !== id && Object.prototype.hasOwnProperty.call(counts, barePath)) {
            hasExplicitRecord = true;
            const raw = counts[barePath];
            if (typeof raw === "number" && Number.isFinite(raw) && raw > maxCount) {
                maxCount = Math.floor(raw);
            }
        }
    }

    return { hasExplicitRecord, count: maxCount };
}

function isCatalogWeaponMastered(
    weaponCatalogId: string,
    mastery: InvasionRewardMasteryLike | null | undefined,
): boolean {
    if (!mastery) return false;
    const mastered = mastery.mastered;
    const overLevel = mastery.overLevelMastered;
    const candidateIds = getCatalogIdentityIds(weaponCatalogId);
    for (const id of candidateIds) {
        if (mastered?.[id] === true || overLevel?.[id] === true) return true;
        const barePath = id.includes(":") ? id.slice(id.indexOf(":") + 1) : id;
        if (barePath !== id && (mastered?.[barePath] === true || overLevel?.[barePath] === true)) {
            return true;
        }
    }
    return false;
}

export function resolveInvasionRewardInventory(
    entry: InvasionRewardEntry,
    inventory: InvasionRewardInventoryLike | Inventory | null | undefined,
    mastery?: InvasionRewardMasteryLike | null,
): InvasionRewardInventoryStatus {
    const catalogId = entry.isCurrency ? null : (entry.catalogId ?? null);
    if (!catalogId) {
        return {
            catalogId: null,
            ownedCount: null,
            isExplicitRecord: false,
            builtCount: null,
            parentWeaponStatus: null,
            isInvasionWeaponPart: false,
            tooltip: entry.label,
        };
    }

    const counts = inventory?.counts;
    const exact = readCanonicalItemCount(catalogId, counts);
    // Inventory.counts is explicitly sparse and AlecaFrame defaults to merging only
    // matching items; never fabricate 0 for an absent key. Only an explicit entry
    // on the exact catalog ID or a verified alias produces a count (including 0).
    const ownedCount = exact.hasExplicitRecord ? exact.count : null;

    // Consumable blueprint built-item companion count (shown in hover tooltip)
    const bpMeta = CONSUMABLE_BLUEPRINT_META_BY_ID[catalogId];
    let builtCount: number | null = null;
    let builtItemName: string | undefined;
    if (bpMeta) {
        builtItemName = bpMeta.builtName;
        const builtRecord = readCanonicalItemCount(bpMeta.builtCatalogId, counts);
        if (builtRecord.hasExplicitRecord) {
            builtCount = builtRecord.count;
        }
    }

    // Invasion weapon part/BP finished-weapon mastery & ownership check
    const weaponMeta = INVASION_WEAPON_PART_META_BY_ID[catalogId];
    let parentWeaponStatus: InvasionParentWeaponStatus = null;
    let parentWeaponName: string | undefined;
    if (weaponMeta) {
        parentWeaponName = weaponMeta.parentWeaponName;
        if (isCatalogWeaponMastered(weaponMeta.parentWeaponId, mastery)) {
            parentWeaponStatus = "mastered";
        } else {
            const weaponOwned = readCanonicalItemCount(weaponMeta.parentWeaponId, counts);
            if (weaponOwned.hasExplicitRecord && weaponOwned.count > 0) {
                parentWeaponStatus = "owned";
            }
        }
    }

    // Build clear tooltip
    const tooltipParts: string[] = [];
    if (ownedCount !== null) {
        tooltipParts.push(`${ownedCount.toLocaleString()} ${entry.itemName} in inventory`);
    } else {
        tooltipParts.push(entry.itemName);
    }
    if (builtCount !== null && builtItemName) {
        tooltipParts.push(`${builtCount.toLocaleString()} built ${builtItemName}`);
    }
    if (parentWeaponName && parentWeaponStatus === "mastered") {
        tooltipParts.push(`${parentWeaponName} mastered`);
    } else if (parentWeaponName && parentWeaponStatus === "owned") {
        tooltipParts.push(`${parentWeaponName} owned`);
    }

    return {
        catalogId,
        ownedCount,
        isExplicitRecord: exact.hasExplicitRecord,
        builtCount,
        ...(builtItemName ? { builtItemName } : {}),
        parentWeaponStatus,
        ...(parentWeaponName ? { parentWeaponName } : {}),
        isInvasionWeaponPart: Boolean(weaponMeta),
        tooltip: tooltipParts.join(" · "),
    };
}

/**
 * Convenience helper for checking whether an invasion has an unowned, unmastered
 * Vandal/Wraith/Sheev weapon part or blueprint.
 */
export function hasUnownedInvasionWeaponPart(
    rewards: ReadonlyArray<InvasionReward | null | undefined>,
    inventory: InvasionRewardInventoryLike | Inventory | null | undefined,
    mastery?: InvasionRewardMasteryLike | null,
): boolean {
    for (const reward of rewards) {
        for (const entry of extractInvasionRewardEntries(reward)) {
            const status = resolveInvasionRewardInventory(entry, inventory, mastery);
            if (!status.isInvasionWeaponPart) continue;
            if (status.parentWeaponStatus === "mastered") continue;
            if (status.ownedCount !== null && status.ownedCount > 0) continue;
            return true;
        }
    }
    return false;
}
