import { gzipSync } from "node:zlib";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const INPUT = path.join(ROOT, "src/data/_generated/warframe-items-all-lean.auto.json");
const GENERATED = path.join(ROOT, "src/data/_generated");
const PUBLIC_META = path.join(ROOT, "public/data/inventory-item-meta.v1.auto.json.gz");
const DETAILS = path.join(ROOT, "public/data/entity-details/v1");
const BUCKETS = 128;

const WEAPON_FIELDS = [
    "uniqueName", "name", "category", "type", "compatName", "masterable", "wikiaUrl", "omegaAttenuation",
    "damage", "totalDamage", "criticalChance", "criticalMultiplier", "procChance", "statusChance", "fireRate",
    "magazineSize", "reloadTime", "accuracy", "multishot", "noise", "trigger", "slot", "polarities",
    "stancePolarity", "range", "followThrough", "comboDuration", "heavyAttackDamage", "slamAttack", "slideAttack",
    "attacks", "tags", "forcedProcs", "ammoCost", "description", "exalted", "masteryReq",
] as const;
const MOD_FIELDS = [
    "uniqueName", "name", "category", "compatName", "type", "rarity", "baseDrain", "fusionLimit", "isExilus",
    "isAugment", "isUtility", "isPrime", "imageName", "introduced", "releaseDate", "tradable", "transmutable",
    "description", "modSet", "modSetValues", "polarity", "wikiaThumbnail", "wikiaUrl", "masteryReq", "levelStats",
    "data", "catalogId", "tags", "ducats", "marketCost",
] as const;
// Fields consumed synchronously by global search and inventory source/detail helpers.
// Heavy combat/build fields are retained in the lazy entity-detail shards below.
const META_FIELDS = [
    "uniqueName", "name", "category", "type", "compatName", "rarity", "modSet", "tags",
    "description", "imageName", "wikiaThumbnail", "wikiaUrl", "masteryReq", "releaseDate", "tradable", "isPrime",
    "marketCost", "required", "components",
] as const;
const DETAIL_EXTRA_FIELDS = [
    "passiveDescription", "buildPrice", "buildQuantity", "buildTime", "bpCost", "consumeOnBuild", "introduced",
    "vaulted", "vaultDate", "health", "shield", "armor", "power", "sprintSpeed", "polarities", "aura", "abilities",
    "exalted", "damage", "totalDamage", "criticalChance", "criticalMultiplier", "procChance", "fireRate",
    "magazineSize", "reloadTime", "accuracy", "multishot", "noise", "trigger", "slot", "range", "followThrough",
    "comboDuration", "heavyAttackDamage", "slamAttack", "slideAttack", "stancePolarity", "stamina", "drops",
    "levelStats", "attacks",
] as const;

function pick(item: Record<string, unknown>, fields: readonly string[], omit: readonly string[] = []): Record<string, unknown> {
    const excluded = new Set(omit);
    const out: Record<string, unknown> = {};
    for (const field of fields) {
        if (excluded.has(field) || !(field in item)) continue;
        out[field] = item[field];
    }
    return out;
}
function fnvBucket(id: string): number {
    let hash = 2166136261;
    for (let i = 0; i < id.length; i += 1) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
    return (hash >>> 0) % BUCKETS;
}
function sortedObject<T>(record: Record<string, T>): Record<string, T> {
    return Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));
}
function json(value: unknown): string { return `${JSON.stringify(value)}\n`; }

async function main(): Promise<void> {
    const raw = JSON.parse(await readFile(INPUT, "utf8")) as unknown;
    if (!Array.isArray(raw)) throw new Error("Expected All.json lean array.");
    const items = raw.filter((value): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value));
    const weapons: Record<string, unknown>[] = [];
    const mods: Record<string, unknown>[] = [];
    const components: Record<string, unknown>[] = [];
    const names: Record<string, string> = {};
    const meta: Record<string, unknown>[] = [];
    const details: Record<string, Record<string, unknown>>[] = Array.from({ length: BUCKETS }, () => ({}));
    const weaponCategories = new Set(["Primary", "Secondary", "Melee", "Arch-Gun", "Arch-Melee", "Pets"]);
    const detailFields = [...new Set([...META_FIELDS, ...WEAPON_FIELDS, ...MOD_FIELDS, ...DETAIL_EXTRA_FIELDS])]
        .filter((field) => field !== "components");

    for (const item of items) {
        const uniqueName = typeof item.uniqueName === "string" ? item.uniqueName : "";
        if (!uniqueName) continue;
        const name = typeof item.name === "string" ? item.name : "";
        if (name) names[uniqueName] = name;
        const category = typeof item.category === "string" ? item.category : "";
        const isKitgun = category === "Misc" && Number(item.omegaAttenuation ?? 0) > 0;
        const isWeapon = weaponCategories.has(category) || item.type === "Exalted Weapon" || isKitgun;
        if (isWeapon) weapons.push(pick(item, WEAPON_FIELDS));
        if (category === "Mods") {
            const modEntry = pick(item, MOD_FIELDS);
            if (uniqueName.includes("/PvPMods/")) {
                const drops = Array.isArray(item.drops) ? item.drops : [];
                modEntry.isPveEligible = drops.some((drop) => {
                    if (!drop || typeof drop !== "object" || Array.isArray(drop)) return false;
                    const location = (drop as { location?: unknown }).location;
                    return typeof location === "string" && !/\bConclave\b/i.test(location);
                });
            }
            mods.push(modEntry);
        }
        const itemComponents = Array.isArray(item.components) ? item.components : [];
        if (itemComponents.length > 0) {
            components.push({
                uniqueName,
                components: itemComponents.map((component) => {
                    if (!component || typeof component !== "object" || Array.isArray(component)) return null;
                    const c = component as Record<string, unknown>;
                    return Object.fromEntries(["uniqueName", "itemCount", "count"].filter((key) => key in c).map((key) => [key, c[key]]));
                }).filter((component): component is Record<string, unknown> => component !== null && typeof component.uniqueName === "string"),
            });
        }
        const metadata = pick(item, META_FIELDS);
        if (Array.isArray(metadata.components)) {
            metadata.components = metadata.components.map((component) => {
                if (!component || typeof component !== "object" || Array.isArray(component)) return component;
                const c = component as Record<string, unknown>;
                return Object.fromEntries(["uniqueName", "name", "itemCount", "count"].filter((key) => key in c).map((key) => [key, c[key]]));
            });
        }
        // Direct drops are consumed synchronously by inventory source helpers; retain them
        // in the external snapshot while combat/build fields remain in lazy detail shards.
        if (["Components", "Resources", "Misc"].includes(category) && Array.isArray(item.drops)) metadata.drops = item.drops;
        meta.push(metadata);
        details[fnvBucket(uniqueName)][uniqueName] = pick(item, detailFields);
    }

    await mkdir(GENERATED, { recursive: true });
    await mkdir(DETAILS, { recursive: true });
    await writeFile(path.join(GENERATED, "weapons-lean.auto.json"), json(weapons));
    await writeFile(path.join(GENERATED, "wfcd-mods-catalog.auto.json"), json(mods));
    await writeFile(path.join(GENERATED, "item-components-lean.auto.json"), json(components));
    await writeFile(path.join(GENERATED, "wfitems-names.auto.json"), json(sortedObject(names)));
    const metaJson = json(meta);
    await writeFile(path.join(GENERATED, "inventory-item-meta.auto.json"), metaJson);
    await writeFile(PUBLIC_META, gzipSync(metaJson, { level: 9, mtime: 0 }));
    // Keep only the 15 WFCD categories actually read by loadFullCatalog.ts; Skins/Relics/Components/Glyphs/etc.
    // are never accessed via WFCD_BY_CATEGORY and come from wfcd-items.byCatalogId / items-lean.
    const foundryCategories = new Set([
        "Warframes", "Primary", "Secondary", "Melee", "Archwing", "Arch-Gun", "Arch-Melee",
        "Sentinels", "Pets", "Resources", "Misc", "Gear", "Railjack",
    ]);
    const full = items.flatMap((item) => {
        const category = typeof item.category === "string" ? item.category : "";
        if (foundryCategories.has(category)) {
            const value = pick(item, ["uniqueName", "name", "category", "components"]);
            if (Array.isArray(value.components)) value.components = value.components.map((component) => {
                if (!component || typeof component !== "object" || Array.isArray(component)) return component;
                const c = component as Record<string, unknown>;
                return Object.fromEntries(["uniqueName", "name"].filter((key) => key in c).map((key) => [key, c[key]]));
            });
            return [value];
        }
        if (category === "Mods" || category === "Arcanes") {
            return [pick(item, ["uniqueName", "name", "category", "categories", "type", "modSet", "data"])];
        }
        return [];
    });
    await writeFile(path.join(GENERATED, "full-catalog-wfcd-lean.auto.json"), json(full));
    for (let bucket = 0; bucket < BUCKETS; bucket += 1) {
        const payload = { schemaVersion: 1, bucket, entities: sortedObject(details[bucket]) };
        const compressed = gzipSync(json(payload), { level: 9, mtime: 0 });
        await writeFile(path.join(DETAILS, `${String(bucket).padStart(3, "0")}.json.gz`), compressed);
    }
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
