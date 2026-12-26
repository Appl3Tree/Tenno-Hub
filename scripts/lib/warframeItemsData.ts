import { readFile, readdir, rename, writeFile, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { isExcludedFoundryBlueprintId, isNonFoundryOutputCatalogId } from "../../src/domain/items/foundryRecipePolicy";

export type WarframeItemRecord = Record<string, unknown> & {
    uniqueName: string;
    name: string;
    components?: unknown[];
};

export type WarframeItemsFileMap = Map<string, unknown[]>;

export const WARFRAME_ITEMS_REQUIRED_FILES = [
    "Arcanes.json",
    "Arch-Gun.json",
    "Arch-Melee.json",
    "Archwing.json",
    "Components.json",
    "Gear.json",
    "Melee.json",
    "Misc.json",
    "Mods.json",
    "Pets.json",
    "Primary.json",
    "Railjack.json",
    "Relics.json",
    "Resources.json",
    "Secondary.json",
    "SentinelWeapons.json",
    "Sentinels.json",
    "Warframes.json",
] as const;

export const WARFRAME_ITEMS_GENERATED_FILE = "All.json";
export const WARFRAME_ITEMS_IGNORED_FILE = "i18n.json";

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
    return typeof value === "string" && value.trim().length > 0;
}

function positiveQuantity(value: unknown, fallback = 1): number {
    const quantity = value === undefined ? fallback : value;
    if (typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0) {
        throw new Error(`component itemCount must be a positive finite number (received ${String(quantity)})`);
    }
    return quantity;
}

export function parseWarframeItemCategory(fileName: string, value: unknown): WarframeItemRecord[] {
    if (!Array.isArray(value)) {
        throw new Error(`${fileName} must contain a JSON array of item records`);
    }
    if (value.length === 0) {
        throw new Error(`${fileName} contains an empty item array`);
    }

    return value.map((raw, index) => {
        if (!isRecord(raw)) {
            throw new Error(`${fileName}[${index}] must be an object`);
        }
        if (!nonEmptyString(raw.uniqueName)) {
            throw new Error(`${fileName}[${index}] is missing a non-empty uniqueName`);
        }
        if (!nonEmptyString(raw.name)) {
            throw new Error(`${fileName}[${index}] (${raw.uniqueName}) is missing a non-empty name`);
        }
        if (raw.components !== undefined && !Array.isArray(raw.components)) {
            throw new Error(`${fileName}[${index}] (${raw.uniqueName}).components must be an array when present`);
        }
        return raw as WarframeItemRecord;
    });
}

export function itemSourceNames(fileNames: Iterable<string>): string[] {
    return [...fileNames]
        .filter((name) => name.endsWith(".json"))
        .filter((name) => name !== WARFRAME_ITEMS_GENERATED_FILE)
        .filter((name) => name !== WARFRAME_ITEMS_IGNORED_FILE)
        .filter((name) => !name.startsWith("."))
        .sort((a, b) => a.localeCompare(b));
}

export async function readWarframeItemsFiles(rawDir: string): Promise<WarframeItemsFileMap> {
    const names = itemSourceNames(await readdir(rawDir));
    const files = new Map<string, unknown[]>();

    for (const name of names) {
        let parsed: unknown;
        try {
            parsed = JSON.parse(await readFile(path.join(rawDir, name), "utf8"));
        } catch (error) {
            throw new Error(`${name} is not valid JSON: ${(error as Error).message}`);
        }
        files.set(name, parseWarframeItemCategory(name, parsed));
    }

    for (const required of WARFRAME_ITEMS_REQUIRED_FILES) {
        if (!files.has(required)) {
            throw new Error(`Required WFCD item source ${required} is missing from ${rawDir}`);
        }
    }
    return files;
}

function entriesSortedByFile(files: WarframeItemsFileMap): Array<{ file: string; record: WarframeItemRecord }> {
    return [...files.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .flatMap(([file, values]) => parseWarframeItemCategory(file, values).map((record) => ({ file, record })));
}

/**
 * Reproduce WFCD's @wfcd/items default aggregation semantics:
 * load every category and Components record, overlay category records on the
 * component catalog, expand one level of lightweight component references,
 * then sort by name and uniqueName.
 */
export function buildResolvedWarframeItemsAll(files: WarframeItemsFileMap): WarframeItemRecord[] {
    for (const required of WARFRAME_ITEMS_REQUIRED_FILES) {
        if (!files.has(required)) {
            throw new Error(`Required WFCD item source ${required} is missing; cannot build All.json`);
        }
    }

    const rows = entriesSortedByFile(files);
    const sourceByUniqueName = new Map<string, string>();
    for (const { file, record } of rows) {
        const priorFile = sourceByUniqueName.get(record.uniqueName);
        if (priorFile) {
            throw new Error(`Duplicate WFCD uniqueName ${record.uniqueName} appears in both ${priorFile} and ${file}`);
        }
        sourceByUniqueName.set(record.uniqueName, file);
    }

    const byUniqueName = new Map<string, WarframeItemRecord>();
    // WFCD starts with Components.json, then lets real category records win.
    for (const { record } of rows.filter(({ file }) => file === "Components.json")) {
        byUniqueName.set(record.uniqueName, record);
    }
    for (const { file, record } of rows) {
        if (file !== "Components.json") byUniqueName.set(record.uniqueName, record);
    }

    const output = rows.map(({ file, record }) => {
        if (!Array.isArray(record.components)) return { ...record };
        const components = record.components.map((rawComponent, index) => {
            if (!isRecord(rawComponent)) {
                throw new Error(`${file} (${record.uniqueName}).components[${index}] must be an object`);
            }
            const componentPath = rawComponent.uniqueName;
            if (!nonEmptyString(componentPath)) {
                throw new Error(`${file} (${record.uniqueName}).components[${index}] is missing uniqueName`);
            }

            let itemCount: number;
            try {
                itemCount = positiveQuantity(rawComponent.itemCount);
            } catch (error) {
                throw new Error(`${file} (${record.uniqueName}) component ${componentPath}: ${(error as Error).message}`);
            }

            const component = byUniqueName.get(componentPath);
            if (!component) {
                throw new Error(`${file} (${record.uniqueName}) references unresolved component ${componentPath}`);
            }

            // This matches WFCD's resolver: already expanded references keep
            // their payload; refs-only records are looked up and copied.
            if (rawComponent.name || rawComponent.imageName || rawComponent.drops) {
                return { ...rawComponent, itemCount };
            }

            const resolved: Record<string, unknown> = { ...component };
            delete resolved.parentUniqueNames;
            resolved.itemCount = itemCount;
            return resolved;
        });
        return { ...record, components };
    });

    output.sort((a, b) => a.name.localeCompare(b.name) || a.uniqueName.localeCompare(b.uniqueName));

    const outputIds = new Set<string>();
    for (const item of output) {
        if (outputIds.has(item.uniqueName)) {
            throw new Error(`All.json would contain duplicate uniqueName ${item.uniqueName}`);
        }
        outputIds.add(item.uniqueName);
    }
    return output;
}

export function buildWfcdRequirements(files: WarframeItemsFileMap): Record<string, {
    outputCatalogId: string;
    components: Array<{ catalogId: string; count: number }>;
    note: string;
}> {
    // Building All also provides strict source and component-reference checks.
    buildResolvedWarframeItemsAll(files);
    const allIds = new Set(entriesSortedByFile(files).map(({ record }) => record.uniqueName));
    const output: Record<string, {
        outputCatalogId: string;
        components: Array<{ catalogId: string; count: number }>;
        note: string;
    }> = {};

    for (const { file, record } of entriesSortedByFile(files)) {
        if (!Array.isArray(record.components) || record.components.length === 0) continue;
        const outputCatalogId = `items:${record.uniqueName}`;
        if (isNonFoundryOutputCatalogId(outputCatalogId)) continue;
        const components = record.components.map((rawComponent, index) => {
            if (!isRecord(rawComponent) || !nonEmptyString(rawComponent.uniqueName)) {
                throw new Error(`${file} (${record.uniqueName}).components[${index}] has no valid uniqueName`);
            }
            let count: number;
            try {
                count = positiveQuantity(rawComponent.itemCount);
            } catch (error) {
                throw new Error(`${file} (${record.uniqueName}) component ${rawComponent.uniqueName}: ${(error as Error).message}`);
            }
            if (!allIds.has(rawComponent.uniqueName)) {
                throw new Error(`${file} (${record.uniqueName}) requires ${rawComponent.uniqueName}, which is absent from all item sources`);
            }
            return { catalogId: `items:${rawComponent.uniqueName}`, count };
        });
        if (components.some((c) => isExcludedFoundryBlueprintId(c.catalogId))) continue;
        const catalogId = `items:${record.uniqueName}`;
        if (output[catalogId]) throw new Error(`Duplicate requirements output ${catalogId} (${file})`);
        output[catalogId] = {
            outputCatalogId: catalogId,
            components,
            note: `WFCD recipe (${file})`,
        };
    }
    return output;
}

export type WfcdCraftingProduct = {
    id: string;
    outputItemId: string;
    outputQuantity: number | null;
    components: Array<{ itemId: string; count: number }>;
    buildCredits: number | null;
    buildTimeSeconds: number | null;
    blueprintConsumed: boolean | null;
    sourceCategory: string;
};

function nullableNonnegativeNumber(value: unknown, label: string): number | null {
    if (value === undefined || value === null) return null;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
        throw new Error(`${label} must be a nonnegative finite number or null (received ${String(value)})`);
    }
    return value;
}

function nullablePositiveInteger(value: unknown, label: string): number | null {
    if (value === undefined || value === null) return null;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
        throw new Error(`${label} must be a positive integer or null (received ${String(value)})`);
    }
    return value;
}

/**
 * Preserve public WFCD Foundry product facts without mixing them into the
 * legacy flat requirements index. Exact component paths, output yield, price,
 * time and blueprint consumption are retained; missing source facts stay null.
 */
export function buildWfcdCraftingProducts(files: WarframeItemsFileMap): WfcdCraftingProduct[] {
    const resolved = buildResolvedWarframeItemsAll(files);
    const resolvedIds = new Set(resolved.map((item) => item.uniqueName));
    const records = entriesSortedByFile(files);
    const output: WfcdCraftingProduct[] = [];

    for (const { file, record } of records) {
        if (!Array.isArray(record.components) || record.components.length === 0) continue;
        const outputItemId = `items:${record.uniqueName}`;
        if (isNonFoundryOutputCatalogId(outputItemId)) continue;
        const componentCounts = new Map<string, number>();

        for (const [index, rawComponent] of record.components.entries()) {
            if (!isRecord(rawComponent) || !nonEmptyString(rawComponent.uniqueName)) {
                throw new Error(`${file} (${record.uniqueName}).components[${index}] has no valid uniqueName`);
            }
            const itemPath = rawComponent.uniqueName;
            let count: number;
            try {
                count = positiveQuantity(rawComponent.itemCount);
            } catch (error) {
                throw new Error(`${file} (${record.uniqueName}) component ${itemPath}: ${(error as Error).message}`);
            }
            if (!Number.isSafeInteger(count)) {
                throw new Error(`${file} (${record.uniqueName}) component ${itemPath}: count must be an integer`);
            }
            if (!resolvedIds.has(itemPath)) {
                throw new Error(`${file} (${record.uniqueName}) references unresolved component ${itemPath}`);
            }
            componentCounts.set(itemPath, (componentCounts.get(itemPath) ?? 0) + count);
        }

        const components = Array.from(componentCounts, ([itemPath, count]) => ({
            itemId: `items:${itemPath}`,
            count,
        })).sort((a, b) => a.itemId.localeCompare(b.itemId));
        if (components.some((c) => isExcludedFoundryBlueprintId(c.itemId))) continue;

        const outputQuantity = nullablePositiveInteger(record.buildQuantity, `${file} (${record.uniqueName}).buildQuantity`);
        const buildCredits = nullableNonnegativeNumber(record.buildPrice, `${file} (${record.uniqueName}).buildPrice`);
        const buildTimeSeconds = nullableNonnegativeNumber(record.buildTime, `${file} (${record.uniqueName}).buildTime`);
        const blueprintConsumed = typeof record.consumeOnBuild === "boolean" ? record.consumeOnBuild : null;

        output.push({
            id: `wfcd:${record.uniqueName}`,
            outputItemId: `items:${record.uniqueName}`,
            outputQuantity,
            components,
            buildCredits,
            buildTimeSeconds,
            blueprintConsumed,
            sourceCategory: file,
        });
    }

    output.sort((a, b) => a.outputItemId.localeCompare(b.outputItemId));
    return output;
}

export async function writeFileAtomically(targetPath: string, contents: string | Uint8Array): Promise<void> {
    try {
        const unchanged = typeof contents === "string" ? (await readFile(targetPath, "utf8")) === contents
            : (await readFile(targetPath)).equals(contents);
        if (unchanged) return;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    await mkdir(path.dirname(targetPath), { recursive: true });
    const tempPath = `${targetPath}.${process.pid}.${randomUUID()}.tmp`;
    try {
        await writeFile(tempPath, contents, { ...(typeof contents === "string" ? { encoding: "utf8" as const } : {}), flag: "wx" });
        await rename(tempPath, targetPath);
    } finally {
        await rm(tempPath, { force: true });
    }
}

export async function generateWarframeItemsAll(rawDir: string): Promise<{ count: number; bytes: number }> {
    const files = await readWarframeItemsFiles(rawDir);
    const all = buildResolvedWarframeItemsAll(files);
    const json = JSON.stringify(all);
    const outputPath = path.join(rawDir, WARFRAME_ITEMS_GENERATED_FILE);
    await writeFileAtomically(outputPath, json);
    return { count: all.length, bytes: Buffer.byteLength(json) };
}
