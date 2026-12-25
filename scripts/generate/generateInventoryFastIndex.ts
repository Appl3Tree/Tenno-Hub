import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

import { FULL_CATALOG, type CatalogId } from "../../src/domain/catalog/loadFullCatalog";
import { PRIME_INHERITED_PARENT_PATH_BY_CHILD_PATH } from "../../src/domain/catalog/primeInheritedParents";
import { getAcquisitionByCatalogId } from "../../src/catalog/items/itemAcquisition";
import {
    createCatalogSourceAccessEvaluator,
    getWfcdRequirementRecipes,
    type CatalogSourceAccessState,
    type CatalogSourceAccessSummary,
} from "../../src/domain/logic/sharedRequirementCatalog";
import {
    seedLoadedItemAcquisitionDispositions,
    type ItemAcquisitionDisposition,
} from "../../src/domain/items/itemAcquisitionDispositions";
import {
    buildWeaponIngredientIndex,
    getSafeToSellProtectionKeys,
    type SafeToSellProtectionKey,
    type WeaponIngredientUse,
} from "../../src/domain/logic/safeToSell";
import { getProductionRecipesForBlueprint, getProductionRecipesForOutput } from "../../src/domain/items/productionFarmingRecipes";
import {
    EXCLUDED_INVENTORY_PATHS,
    classifyFromRecord,
    isBaseTemplateCompanion,
    isBaseTemplateRelic,
    isIncarnonCatalogRecord,
    isOverLevelWeaponPath,
    resolveRecordPath,
} from "../../src/pages/inventory/inventoryClassification";
import {
    getSiblingBlueprintCatalogId,
    inventoryRowSourceSpecificityScore,
    isSafeToSellSlotBearingRow,
    preferInventoryRow,
    type Row,
} from "../../src/pages/inventory/inventoryRows";
import { isStarChartCollectionSource } from "../../src/pages/inventory/inventorySourceHelpers";
import { normalize } from "../../src/pages/inventory/inventoryHelpers";
import { isInternalFarmingRecord, isMissionLaunchDescriptor } from "../../src/domain/items/internalFarmingRecord";
import { resolvePrimeResurgenceRelicKey } from "../../src/domain/catalog/primeResurgence";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUTPUT = path.join(ROOT, "src/data/_generated/inventory-fast-index.v1.auto.json");

const RELIC_NAME_RE = /\b(Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+([A-Za-z0-9]+)\s+Relic\b/i;
const RELIC_DISPLAY_RE = /^(Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+([A-Za-z0-9]+)\s+(?:Relic|Intact|Exceptional|Flawless|Radiant)$/i;

function sortedRecord<T>(entries: Iterable<[string, T]>): Record<string, T> {
    return Object.fromEntries([...entries].sort(([a], [b]) => a.localeCompare(b)));
}

interface RawPrimeEntry {
    name?: string;
    vaulted?: boolean;
    isPrime?: boolean;
    components?: string[];
}

interface RawRelicEntry {
    tier?: string;
    relicName?: string;
    rewards?: Array<{ itemName?: string }>;
}

interface RawMissionIndexEntry {
    relicKey?: string;
}

interface RawProjectionDisplayEntry {
    uniqueName?: string;
    name?: string;
}

async function buildCompactPrimeGraph() {
    const [primeRawText, relicsRawText, missionIndexText, projectionsText] = await Promise.all([
        readFile(path.join(ROOT, "src/data/_generated/prime-availability.auto.json"), "utf8"),
        readFile(path.join(ROOT, "src/data/_generated/relics-lean.auto.json"), "utf8"),
        readFile(path.join(ROOT, "src/data/_generated/relic-missionRewards-index.auto.json"), "utf8"),
        readFile(path.join(ROOT, "src/data/_generated/projection-display-names.auto.json"), "utf8"),
    ]);

    const primeRaw = JSON.parse(primeRawText) as Record<string, RawPrimeEntry>;
    const relicsRaw = JSON.parse(relicsRawText) as RawRelicEntry[];
    const missionIndexRaw = JSON.parse(missionIndexText) as RawMissionIndexEntry[];
    const projectionsRaw = JSON.parse(projectionsText) as RawProjectionDisplayEntry[];

    const allByPath = new Map<string, RawPrimeEntry>();
    const vaultedPaths: string[] = [];
    const primePaths: string[] = [];
    const nameToPath = new Map<string, string>();

    const primeModPathRe = /^(?:\/Lotus\/Upgrades\/Mods\/|\/Lotus\/Types\/Sentinels\/SentinelPrecepts\/Primed)/i;
    const permanentNonRelicPrimePaths = new Set<string>([
        "/Lotus/Weapons/Grineer/Melee/Scythe/GrnDrillScythe/GrnDrillScythe",
        "/Lotus/Weapons/Grineer/Pistols/GrnOrokinPistol/GrnOrokinPistol",
        "/Lotus/Weapons/Tenno/Melee/Swords/PrimeWar/PrimeWarWeapon",
    ]);
    for (const [itemPath, item] of Object.entries(primeRaw)) {
        if (!itemPath) continue;
        allByPath.set(itemPath, item);
        if (item.vaulted) vaultedPaths.push(itemPath);
        if ((item.isPrime && !primeModPathRe.test(itemPath)) || permanentNonRelicPrimePaths.has(itemPath)) {
            primePaths.push(itemPath);
        }
        if (item.name) nameToPath.set(item.name, itemPath);
    }
    for (const childPath of Object.keys(PRIME_INHERITED_PARENT_PATH_BY_CHILD_PATH)) {
        if (!primePaths.includes(childPath)) primePaths.push(childPath);
    }

    const isPrimeSet = new Set(primePaths);
    const primeRootAliases = [...allByPath.entries()]
        .filter(([itemPath, item]) => isPrimeSet.has(itemPath) && item.name?.endsWith(" Prime"))
        .map(([itemPath, item]) => ({ path: itemPath, name: item.name! }))
        .sort((a, b) => b.name.length - a.name.length);

    const resolveRelicRewardPath = (itemName: string): string | undefined => {
        const exact = nameToPath.get(itemName);
        if (exact) return exact;
        return primeRootAliases.find(({ name }) => itemName.startsWith(`${name} `))?.path;
    };

    const activeMissionRelicKeys = new Set<string>();
    for (const row of missionIndexRaw) {
        if (row.relicKey) activeMissionRelicKeys.add(row.relicKey.toLowerCase());
    }

    const normalizeRelicKey = (input: string): string | null => {
        const match = input.match(RELIC_NAME_RE);
        if (match) return `${match[1].toLowerCase()} ${match[2].toLowerCase()}`;
        return resolvePrimeResurgenceRelicKey(input);
    };

    const relicKeysByPathMap = new Map<string, Set<string>>();
    const nonStandardActivePaths = new Set<string>();
    for (const relic of relicsRaw) {
        if (!relic.tier || !relic.relicName) continue;
        const sourceLabel = `${relic.tier} ${relic.relicName} Relic`;
        const relicKey = normalizeRelicKey(sourceLabel);
        for (const reward of relic.rewards ?? []) {
            if (!reward.itemName) continue;
            const resolvedPath = resolveRelicRewardPath(reward.itemName);
            if (!resolvedPath) continue;
            if (!relicKey) {
                nonStandardActivePaths.add(resolvedPath);
                continue;
            }
            let set = relicKeysByPathMap.get(resolvedPath);
            if (!set) {
                set = new Set<string>();
                relicKeysByPathMap.set(resolvedPath, set);
            }
            set.add(relicKey);
        }
    }

    const activeRelicPathSet = new Set<string>(nonStandardActivePaths);
    const vaultedRelicKeysByPathEntries: Array<[string, string[]]> = [];
    for (const [itemPath, keysSet] of relicKeysByPathMap.entries()) {
        if (activeRelicPathSet.has(itemPath)) continue;
        const keys = [...keysSet].sort((a, b) => a.localeCompare(b));
        if (keys.some((k) => activeMissionRelicKeys.has(k))) {
            activeRelicPathSet.add(itemPath);
        } else {
            vaultedRelicKeysByPathEntries.push([itemPath, keys]);
        }
    }
    const activeRelicPaths = [...activeRelicPathSet];

    const relevantComponentParents = new Set<string>();
    const relevanceMemo = new Map<string, boolean>();
    const checkHasRelevantSubtree = (itemPath: string, visiting = new Set<string>()): boolean => {
        if (relevanceMemo.has(itemPath)) return relevanceMemo.get(itemPath)!;
        if (visiting.has(itemPath)) return false;
        const entry = allByPath.get(itemPath);
        if (!entry) {
            relevanceMemo.set(itemPath, false);
            return false;
        }
        const nextVisiting = new Set(visiting);
        nextVisiting.add(itemPath);
        let relevant = Boolean(
            entry.isPrime ||
                entry.vaulted ||
                relicKeysByPathMap.has(itemPath) ||
                nonStandardActivePaths.has(itemPath),
        );
        for (const comp of entry.components ?? []) {
            if (comp && checkHasRelevantSubtree(comp, nextVisiting)) {
                relevant = true;
            }
        }
        if (relevant && entry.components?.length) {
            relevantComponentParents.add(itemPath);
        }
        relevanceMemo.set(itemPath, relevant);
        return relevant;
    };
    for (const itemPath of allByPath.keys()) {
        checkHasRelevantSubtree(itemPath);
    }

    const componentsByPathEntries: Array<[string, string[]]> = [];
    for (const itemPath of relevantComponentParents) {
        const comps = (allByPath.get(itemPath)?.components ?? []).map(String).filter(Boolean);
        if (comps.length > 0) {
            componentsByPathEntries.push([itemPath, comps]);
        }
    }

    const projectionRelicKeyByStemEntries = new Map<string, string>();
    for (const item of projectionsRaw) {
        const p = item.uniqueName;
        if (!p || !/\/Lotus\/Types\/Game\/Projections\//i.test(p)) continue;
        const match = String(item.name ?? "").match(RELIC_DISPLAY_RE);
        if (!match) continue;
        const relicKey = `${match[1].toLowerCase()} ${match[2].toLowerCase()}`;
        const shortId = p.split("/").pop() ?? p;
        const stem = shortId.replace(/(?:Bronze|Silver|Gold|Platinum)$/, "");
        projectionRelicKeyByStemEntries.set(stem, relicKey);
    }

    const nonProjectionVaultedPaths = vaultedPaths.filter(
        (p) => !p.startsWith("/Lotus/Types/Game/Projections/"),
    );
    const vaultedProjectionStems = [
        ...new Set(
            vaultedPaths
                .filter((p) => p.startsWith("/Lotus/Types/Game/Projections/"))
                .map((p) => (p.split("/").pop() ?? p).replace(/(?:Bronze|Silver|Gold|Platinum)$/, "")),
        ),
    ].sort((a, b) => a.localeCompare(b));

    return {
        primePaths: primePaths.sort((a, b) => a.localeCompare(b)),
        vaultedPaths: nonProjectionVaultedPaths.sort((a, b) => a.localeCompare(b)),
        vaultedProjectionStems,
        activeRelicPaths: activeRelicPaths.sort((a, b) => a.localeCompare(b)),
        activeMissionRelicKeys: [...activeMissionRelicKeys].sort((a, b) => a.localeCompare(b)),
        vaultedRelicKeysByPath: sortedRecord(vaultedRelicKeysByPathEntries),
        componentsByPath: sortedRecord(componentsByPathEntries),
        projectionRelicKeyByStem: sortedRecord(projectionRelicKeyByStemEntries.entries()),
    };
}

async function main(): Promise<void> {
    const dispGz = await readFile(
        path.join(ROOT, "public/data/acquisition-dispositions.v1.auto.json.gz"),
    );
    const dispSnapshot = JSON.parse(gunzipSync(dispGz).toString("utf8")) as {
        byCatalogId: Record<string, ItemAcquisitionDisposition>;
    };
    seedLoadedItemAcquisitionDispositions(dispSnapshot.byCatalogId);

    const seen = new Set<string>(FULL_CATALOG.displayableInventoryItemIds as CatalogId[]);
    const supplementalCatalogIds: string[] = [];

    for (const id of FULL_CATALOG.displayableItemIds as CatalogId[]) {
        if (seen.has(id)) continue;
        const rec = FULL_CATALOG.recordsById[id];
        if (!rec?.displayName) continue;
        const cls = classifyFromRecord(String(id), rec);
        const collectionRelevant =
            cls.groups.has("warframesVehicles") ||
            cls.groups.has("companions") ||
            cls.groups.has("weapons") ||
            cls.groups.has("resources") ||
            cls.groups.has("components");
        if (!collectionRelevant) continue;
        const sources = getAcquisitionByCatalogId(id)?.sources ?? [];
        if (!sources.some(isStarChartCollectionSource)) continue;
        seen.add(id);
        supplementalCatalogIds.push(String(id));
    }

    const mergedSupplementalCatalogIds = [...supplementalCatalogIds];
    const allInventoryCatalogIds = [
        ...(FULL_CATALOG.displayableInventoryItemIds as string[]),
        ...mergedSupplementalCatalogIds,
    ] as CatalogId[];

    // 1. Specificity scores ONLY for duplicate-label collisions (used by preferInventoryRow)
    const labelBucketByNorm = new Map<string, CatalogId[]>();
    for (const id of allInventoryCatalogIds) {
        const rec = FULL_CATALOG.recordsById[id];
        if (!rec?.displayName) continue;
        const key = normalize(rec.displayName);
        const list = labelBucketByNorm.get(key);
        if (list) list.push(id);
        else labelBucketByNorm.set(key, [id]);
    }
    const specificityEntries: Array<[string, number]> = [];
    for (const bucket of labelBucketByNorm.values()) {
        if (bucket.length < 2) continue;
        for (const id of bucket) {
            const score = inventoryRowSourceSpecificityScore({ id }, getAcquisitionByCatalogId);
            if (score !== 0) {
                specificityEntries.push([String(id), score]);
            }
        }
    }

    // 2. Weapon ingredient index
    const recipesByOutput = getWfcdRequirementRecipes();
    const weaponIngredientMap = buildWeaponIngredientIndex({
        outputCatalogIds: Object.keys(recipesByOutput),
        getRequirements: () => [],
        getRequirementAlternatives: (outputCatalogId) =>
            (recipesByOutput[outputCatalogId] ?? []).map((recipe) => [
                ...recipe.ingredients.map((ingredient) => ({
                    catalogId: ingredient.itemId,
                    count: ingredient.count,
                })),
                ...recipe.blueprints
                    .filter((blueprint) => blueprint.consumption !== "reusable")
                    .map((blueprint) => ({
                        catalogId: blueprint.itemId,
                        count: blueprint.count,
                    })),
            ]),
        isWeaponCatalogId: (catalogId) => {
            const rec = FULL_CATALOG.recordsById[catalogId as CatalogId];
            if (!rec) return false;
            const cls = classifyFromRecord(catalogId, rec);
            return cls.groups.has("weapons") && !cls.groups.has("components");
        },
        getDisplayName: (catalogId) =>
            FULL_CATALOG.recordsById[catalogId as CatalogId]?.displayName ?? null,
    });
    const weaponIngredientEntries: Array<[string, WeaponIngredientUse[]]> = [];
    for (const [id, uses] of weaponIngredientMap.entries()) {
        if (uses.length > 0) weaponIngredientEntries.push([id, uses]);
    }

    // 3. Deduplicated base rows + SafeToSell static protection keys
    const collator = new Intl.Collator();
    const tempRows: Row[] = [];
    for (const id of allInventoryCatalogIds) {
        const rec = FULL_CATALOG.recordsById[id];
        if (!rec?.displayName) continue;
        const rawPath = resolveRecordPath(rec);
        const categories = rec.categories ?? [];
        if (
            EXCLUDED_INVENTORY_PATHS.has(rawPath) ||
            isInternalFarmingRecord(String(id), rec.displayName) ||
            isMissionLaunchDescriptor(String(id), categories)
        ) {
            continue;
        }
        const cls = classifyFromRecord(String(id), rec);
        if (cls.groups.has("companions") && isBaseTemplateCompanion(String(id), rec)) continue;
        if (isBaseTemplateRelic(String(id), rec)) continue;
        tempRows.push({
            id,
            label: rec.displayName,
            value: 0,
            categories,
            cls,
            path: rawPath,
            isMasterable: false,
            isOverLevel: isOverLevelWeaponPath(rawPath),
            itemType: "",
            masteryReq: 0,
            isPrime: false,
            isVaulted: false,
        });
    }
    const plexusId = "items:/Lotus/Types/Game/CrewShip/RailJack/DefaultHarness" as CatalogId;
    tempRows.push({
        id: plexusId,
        label: "Plexus",
        value: 0,
        categories: ["warframes"],
        cls: {
            groups: new Set(["warframesVehicles", "railjack"]),
            warframesVehiclesSub: new Set(["warframes"]),
            weaponClasses: new Set(),
            weaponTypesByClass: {
                primary: new Set(),
                secondary: new Set(),
                melee: new Set(),
                archgun: new Set(),
                archmelee: new Set(),
            },
            companionsSub: new Set(),
            specialSub: new Set(),
            isResource: false,
            isComponent: false,
        },
        path: "/Lotus/Types/Game/CrewShip/RailJack/DefaultHarness",
        isMasterable: true,
        isOverLevel: false,
        itemType: "Plexus",
        masteryReq: 0,
        isPrime: false,
        isVaulted: false,
    });
    tempRows.sort((a, b) => collator.compare(a.label, b.label));
    const dedupedByLabel = new Map<string, Row>();
    for (const row of tempRows) {
        const key = normalize(row.label);
        const existing = dedupedByLabel.get(key);
        dedupedByLabel.set(
            key,
            existing ? preferInventoryRow(existing, row, getAcquisitionByCatalogId) : row,
        );
    }
    const dedupedRows = [...dedupedByLabel.values()];

    const protectionMemo = new Map<string, SafeToSellProtectionKey[]>();
    const nonInheritable = new Set<SafeToSellProtectionKey>(["weaponIngredients", "incarnonItems", "progenitorWeapons"]);
    const collectProtectionKeys = (
        catalogId: CatalogId,
        seenSet = new Set<string>(),
    ): SafeToSellProtectionKey[] => {
        const key = String(catalogId);
        if (protectionMemo.has(key)) return protectionMemo.get(key)!;
        if (seenSet.has(key)) return [];
        const rec = FULL_CATALOG.recordsById[catalogId];
        if (!rec) return [];
        const nextSeen = new Set(seenSet);
        nextSeen.add(key);
        const cls = classifyFromRecord(key, rec);
        const siblingBp = getSiblingBlueprintCatalogId(catalogId, getWfcdRequirementRecipes);
        const ownProtections = getSafeToSellProtectionKeys({
            acquisitionSources: getAcquisitionByCatalogId(catalogId)?.sources ?? [],
            isIncarnonItem: isIncarnonCatalogRecord(rec),
            isProgenitorWeapon: isOverLevelWeaponPath(resolveRecordPath(rec)),
            hasWeaponRecipeConsumers: (weaponIngredientMap.get(key)?.length ?? 0) > 0,
            rawPath: resolveRecordPath(rec),
            displayName: String(rec.displayName ?? ""),
        });
        const blueprintProtections =
            siblingBp && String(siblingBp) !== key
                ? collectProtectionKeys(siblingBp, nextSeen).filter((k) => !nonInheritable.has(k))
                : [];
        const requirementCatalogId = siblingBp ?? catalogId;
        const canonicalRecipes = [
            ...getProductionRecipesForOutput(String(catalogId)),
            ...getProductionRecipesForBlueprint(String(requirementCatalogId)),
        ];
        const canonicalPartIds = [
            ...new Set(
                canonicalRecipes.flatMap((recipe) => [
                    ...recipe.ingredients.map((part) => part.itemId),
                    ...recipe.blueprintRequirements.map((bp) => bp.itemId),
                ]),
            ),
        ].filter((partId) => partId !== key);
        const inheritedProtections = canonicalPartIds.flatMap(
            (partId) => {
                const reqCatalogId = partId as CatalogId;
                const reqRec = FULL_CATALOG.recordsById[reqCatalogId];
                if (!reqRec) return [];
                const reqCls = classifyFromRecord(partId, reqRec);
                if (reqCls.groups.has("resources")) return [];
                return collectProtectionKeys(reqCatalogId, nextSeen).filter(
                    (k) => !nonInheritable.has(k),
                );
            },
        );
        const combined = [...new Set([...ownProtections, ...blueprintProtections, ...inheritedProtections])].sort(
            (a, b) => a.localeCompare(b),
        );
        if (!cls.groups.has("resources")) {
            protectionMemo.set(key, combined);
        }
        return combined;
    };

    const protectionPool: SafeToSellProtectionKey[] = [];
    const protectionIndexByKey = new Map<SafeToSellProtectionKey, number>();
    const getProtectionIndex = (k: SafeToSellProtectionKey): number => {
        const hit = protectionIndexByKey.get(k);
        if (hit !== undefined) return hit;
        const idx = protectionPool.length;
        protectionPool.push(k);
        protectionIndexByKey.set(k, idx);
        return idx;
    };

    const safeToSellProtectionEntries: Array<[string, number[]]> = [];
    for (const row of dedupedRows) {
        if (!isSafeToSellSlotBearingRow(row)) continue;
        const keys = collectProtectionKeys(row.id);
        if (keys.length > 0) {
            safeToSellProtectionEntries.push([String(row.id), keys.map(getProtectionIndex)]);
        }
    }

    // 4. Default source access summaries (exact unprogressed baseline; every row explicitly recorded with pooled strings)
    const defaultEvaluator = createCatalogSourceAccessEvaluator({
        completedPrereqs: {},
        counts: {},
        vaultTrader: null,
    });

    const reasonPool: string[] = [];
    const reasonIndexByText = new Map<string, number>();
    const getReasonIndex = (text: string): number => {
        const hit = reasonIndexByText.get(text);
        if (hit !== undefined) return hit;
        const idx = reasonPool.length;
        reasonPool.push(text);
        reasonIndexByText.set(text, idx);
        return idx;
    };

    const prereqPool: string[] = [];
    const prereqIndexById = new Map<string, number>();
    const getPrereqIndex = (id: string): number => {
        const hit = prereqIndexById.get(id);
        if (hit !== undefined) return hit;
        const idx = prereqPool.length;
        prereqPool.push(id);
        prereqIndexById.set(id, idx);
        return idx;
    };

    type CompactAccessValue =
        | CatalogSourceAccessState
        | [CatalogSourceAccessState, number | null, number[]?];

    const defaultAccessEntries: Array<[string, CompactAccessValue]> = [];
    const encodeSummary = (summary: CatalogSourceAccessSummary): CompactAccessValue => {
        if (summary.missing.length === 0 && !summary.reason) {
            return summary.state;
        }
        const rIdx = summary.reason ? getReasonIndex(summary.reason) : null;
        if (summary.missing.length === 0) {
            return [summary.state, rIdx];
        }
        return [summary.state, rIdx, summary.missing.map(getPrereqIndex)];
    };

    for (const row of dedupedRows) {
        const key = String(row.id);
        defaultAccessEntries.push([key, encodeSummary(defaultEvaluator(key))]);
    }

    const prime = await buildCompactPrimeGraph();

    const payload = {
        schemaVersion: 1,
        supplementalCatalogIds: mergedSupplementalCatalogIds,
        specificityByCatalogId: sortedRecord(specificityEntries),
        weaponIngredientsByCatalogId: sortedRecord(weaponIngredientEntries),
        protectionPool,
        safeToSellProtectionsByCatalogId: sortedRecord(safeToSellProtectionEntries),
        reasonPool,
        prereqPool,
        defaultAccessByCatalogId: sortedRecord(defaultAccessEntries),
        prime,
    };

    await mkdir(path.dirname(OUTPUT), { recursive: true });
    await writeFile(OUTPUT, `${JSON.stringify(payload)}\n`, "utf8");
    console.log(
        `Generated ${path.relative(ROOT, OUTPUT)} (${dedupedRows.length} rows, ${supplementalCatalogIds.length} supplemental IDs, ${weaponIngredientEntries.length} weapon ingredients, ${safeToSellProtectionEntries.length} protected items).`,
    );
}

main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
});
