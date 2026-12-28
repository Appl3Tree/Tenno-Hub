/**
 * generateOverframeSupplements.ts
 *
 * Extracts minimal runtime supplements from large raw/generated catalogs so
 * browser bundles do not embed full Overframe exports or All.json solely for
 * small lookup subsets.
 *
 * Outputs:
 *   - src/data/_generated/overframe-weapon-supplements.auto.json
 *   - src/data/_generated/overframe-builtin-stances.auto.json
 *   - src/data/_generated/projection-display-names.auto.json
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeFileAtomically } from "../lib/warframeItemsData";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");

const OVERFRAME_ITEMS_INPUT = path.join(ROOT, "external/overframe-gg/items.json");
const OVERFRAME_MODS_INPUT = path.join(ROOT, "external/overframe-gg/mods.json");
const WARFRAME_ALL_LEAN_INPUT = path.join(ROOT, "src/data/_generated/warframe-items-all-lean.auto.json");

const WEAPON_SUPPLEMENTS_OUTPUT = path.join(ROOT, "src/data/_generated/overframe-weapon-supplements.auto.json");
const BUILTIN_STANCES_OUTPUT = path.join(ROOT, "src/data/_generated/overframe-builtin-stances.auto.json");
const PROJECTION_DISPLAY_NAMES_OUTPUT = path.join(ROOT, "src/data/_generated/projection-display-names.auto.json");

const LOTUS_MELEE_TREE_PARENT = "/Lotus/Types/LotusMeleeTree/LotusMeleeTree";
const PLAYER_MELEE_WEAPON_COMPAT = "/Lotus/Weapons/Tenno/Melee/PlayerMeleeWeapon";
const BEAST_STANCES_PREFIX = "/Lotus/Types/Friendly/Pets/BeastWeapons/Stances/";
const PVP_MODS_SEGMENT = "/PvPMods/";
const PROJECTION_PATH_RE = /\/Lotus\/Types\/Game\/Projections\//i;

function compareCodeUnits(a: string, b: string): number {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
}

function sortJsonDeep(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map(sortJsonDeep);
    }
    if (value !== null && typeof value === "object") {
        const record = value as Record<string, unknown>;
        const sorted: Record<string, unknown> = {};
        for (const key of Object.keys(record).sort(compareCodeUnits)) {
            const v = record[key];
            if (v !== undefined) {
                sorted[key] = sortJsonDeep(v);
            }
        }
        return sorted;
    }
    return value;
}

interface RawOverframeBehavior {
    "state:Type"?: unknown;
    "state:WeaponBurstStateBehavior"?: {
        NumShots?: unknown;
        BurstCount?: unknown;
        BurstDelay?: unknown;
    };
    "impact:WeaponImpactBehavior"?: {
        AttackData?: Record<string, unknown>;
        criticalHitChance?: unknown;
        criticalHitDamageMultiplier?: unknown;
    };
    "state:WeaponMeleeStateBehavior"?: {
        fireRate?: unknown;
    };
}

interface RawOverframeItem {
    name?: unknown;
    description?: unknown;
    data?: {
        CompatibilityTags?: unknown[];
        Behaviors?: RawOverframeBehavior[];
    };
}

interface BurstBehaviorRecord {
    NumShots?: number;
    BurstCount?: number;
    BurstDelay?: number;
}

interface BeastWeaponSupplement {
    name: string;
    description?: string;
    data: {
        CompatibilityTags: string[];
        Behaviors: Array<{
            "impact:WeaponImpactBehavior"?: {
                AttackData?: Record<string, unknown>;
                criticalHitChance?: unknown;
                criticalHitDamageMultiplier?: unknown;
            };
            "state:WeaponMeleeStateBehavior"?: {
                fireRate?: unknown;
            };
        }>;
    };
}

function buildWeaponSupplements(overframeItems: Record<string, RawOverframeItem>): {
    burstByPath: Record<string, BurstBehaviorRecord>;
    beastWeapons: Record<string, BeastWeaponSupplement>;
} {
    const burstByPath: Record<string, BurstBehaviorRecord> = {};
    const beastWeapons: Record<string, BeastWeaponSupplement> = {};

    for (const [uniqueName, rawEntry] of Object.entries(overframeItems)) {
        const data = rawEntry?.data;
        if (!data || typeof data !== "object") continue;

        const behaviors = Array.isArray(data.Behaviors) ? data.Behaviors : [];
        const burstBehavior = behaviors.find(
            (b) => b && typeof b === "object" && String(b["state:Type"] ?? "").endsWith("WeaponBurstStateBehavior"),
        );
        const burstState = burstBehavior?.["state:WeaponBurstStateBehavior"];
        if (burstState && typeof burstState === "object") {
            const count = Number(burstState.NumShots ?? burstState.BurstCount);
            if (Number.isInteger(count) && count > 1) {
                const record: BurstBehaviorRecord = {};
                if (typeof burstState.NumShots === "number") record.NumShots = burstState.NumShots;
                if (typeof burstState.BurstCount === "number") record.BurstCount = burstState.BurstCount;
                if (typeof burstState.BurstDelay === "number") record.BurstDelay = burstState.BurstDelay;
                burstByPath[uniqueName] = record;
            }
        }

        if (uniqueName.includes("/BeastWeapons/")) {
            const name = String(rawEntry.name ?? "");
            const tags = Array.isArray(data.CompatibilityTags)
                ? data.CompatibilityTags.map((tag) => String(tag ?? ""))
                : [];
            if (name && tags.includes("BEAST_WEAPON")) {
                const behavior0 = behaviors[0];
                const impactRaw = behavior0?.["impact:WeaponImpactBehavior"];
                const stateRaw = behavior0?.["state:WeaponMeleeStateBehavior"];

                const trimmedBehavior0: BeastWeaponSupplement["data"]["Behaviors"][number] = {};
                if (impactRaw && typeof impactRaw === "object") {
                    const impactOut: NonNullable<BeastWeaponSupplement["data"]["Behaviors"][number]["impact:WeaponImpactBehavior"]> = {};
                    if (impactRaw.AttackData && typeof impactRaw.AttackData === "object") {
                        impactOut.AttackData = impactRaw.AttackData;
                    }
                    if ("criticalHitChance" in impactRaw) impactOut.criticalHitChance = impactRaw.criticalHitChance;
                    if ("criticalHitDamageMultiplier" in impactRaw) {
                        impactOut.criticalHitDamageMultiplier = impactRaw.criticalHitDamageMultiplier;
                    }
                    trimmedBehavior0["impact:WeaponImpactBehavior"] = impactOut;
                }
                if (stateRaw && typeof stateRaw === "object") {
                    const stateOut: NonNullable<BeastWeaponSupplement["data"]["Behaviors"][number]["state:WeaponMeleeStateBehavior"]> = {};
                    if ("fireRate" in stateRaw) stateOut.fireRate = stateRaw.fireRate;
                    trimmedBehavior0["state:WeaponMeleeStateBehavior"] = stateOut;
                }

                beastWeapons[uniqueName] = {
                    name,
                    ...(typeof rawEntry.description === "string" ? { description: rawEntry.description } : {}),
                    data: {
                        CompatibilityTags: tags,
                        Behaviors: behavior0 ? [trimmedBehavior0] : [],
                    },
                };
            }
        }
    }

    return { burstByPath, beastWeapons };
}

interface RawOverframeMod {
    name?: unknown;
    path?: unknown;
    parent?: unknown;
    data?: {
        ArtifactPolarity?: unknown;
        ItemCompatibility?: unknown;
    };
}

interface BuiltInStanceSupplement {
    name?: string;
    path: string;
    data: {
        ArtifactPolarity?: string;
        ItemCompatibility: string;
    };
}

function buildBuiltInStances(overframeMods: Record<string, RawOverframeMod>): Record<string, BuiltInStanceSupplement> {
    const out: Record<string, BuiltInStanceSupplement> = {};

    for (const [lotusPath, rawEntry] of Object.entries(overframeMods)) {
        if (!rawEntry || typeof rawEntry !== "object") continue;
        const entryPath = typeof rawEntry.path === "string" ? rawEntry.path : lotusPath;
        const parent = typeof rawEntry.parent === "string" ? rawEntry.parent : "";
        const data = rawEntry.data;
        const itemCompatibility = typeof data?.ItemCompatibility === "string" ? data.ItemCompatibility : undefined;

        if (parent !== LOTUS_MELEE_TREE_PARENT) continue;
        if (!itemCompatibility) continue;
        if (itemCompatibility === PLAYER_MELEE_WEAPON_COMPAT) continue;
        if (entryPath.startsWith(BEAST_STANCES_PREFIX)) continue;
        if (entryPath.includes(PVP_MODS_SEGMENT)) continue;

        const dataOut: BuiltInStanceSupplement["data"] = {
            ItemCompatibility: itemCompatibility,
        };
        if (typeof data?.ArtifactPolarity === "string") {
            dataOut.ArtifactPolarity = data.ArtifactPolarity;
        }

        out[entryPath] = {
            ...(typeof rawEntry.name === "string" ? { name: rawEntry.name } : {}),
            path: entryPath,
            data: dataOut,
        };
    }

    return out;
}

interface RawWarframeAllItem {
    uniqueName?: unknown;
    name?: unknown;
}

interface ProjectionDisplayNameEntry {
    uniqueName: string;
    name: string;
}

function buildProjectionDisplayNames(allLean: RawWarframeAllItem[]): ProjectionDisplayNameEntry[] {
    const out: ProjectionDisplayNameEntry[] = [];
    for (const rawEntry of allLean) {
        if (!rawEntry || typeof rawEntry !== "object") continue;
        const uniqueName = typeof rawEntry.uniqueName === "string" ? rawEntry.uniqueName : "";
        if (!uniqueName || !PROJECTION_PATH_RE.test(uniqueName)) continue;
        const name = typeof rawEntry.name === "string" ? rawEntry.name : "";
        out.push({ uniqueName, name });
    }
    out.sort((a, b) => compareCodeUnits(a.uniqueName, b.uniqueName));
    return out;
}

async function main(): Promise<void> {
    const [overframeItemsRaw, overframeModsRaw, warframeAllLeanRaw] = await Promise.all([
        readFile(OVERFRAME_ITEMS_INPUT, "utf8"),
        readFile(OVERFRAME_MODS_INPUT, "utf8"),
        readFile(WARFRAME_ALL_LEAN_INPUT, "utf8"),
    ]);

    const overframeItems = JSON.parse(overframeItemsRaw) as Record<string, RawOverframeItem>;
    const overframeMods = JSON.parse(overframeModsRaw) as Record<string, RawOverframeMod>;
    const warframeAllLean = JSON.parse(warframeAllLeanRaw) as RawWarframeAllItem[];

    const weaponSupplements = buildWeaponSupplements(overframeItems);
    const builtInStances = buildBuiltInStances(overframeMods);
    const projectionDisplayNames = buildProjectionDisplayNames(warframeAllLean);

    const weaponJson = JSON.stringify(sortJsonDeep(weaponSupplements), null, 2);
    const stancesJson = JSON.stringify(sortJsonDeep(builtInStances), null, 2);
    const projectionsJson = JSON.stringify(sortJsonDeep(projectionDisplayNames), null, 2);

    await Promise.all([
        writeFileAtomically(WEAPON_SUPPLEMENTS_OUTPUT, weaponJson),
        writeFileAtomically(BUILTIN_STANCES_OUTPUT, stancesJson),
        writeFileAtomically(PROJECTION_DISPLAY_NAMES_OUTPUT, projectionsJson),
    ]);

    console.log(
        `Generated bundle supplements: ${Object.keys(weaponSupplements.burstByPath).length} burst entries, ` +
        `${Object.keys(weaponSupplements.beastWeapons).length} beast weapons, ` +
        `${Object.keys(builtInStances).length} built-in stances, ` +
        `${projectionDisplayNames.length} projection display names.`,
    );
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
