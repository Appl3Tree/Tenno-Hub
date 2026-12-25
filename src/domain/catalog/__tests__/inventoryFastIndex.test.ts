import { readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";

import PRIME_RAW from "../../../data/_generated/prime-availability.auto.json";
import { FULL_CATALOG, type CatalogId } from "../loadFullCatalog";
import {
    FAST_SUPPLEMENTAL_CATALOG_IDS,
    createPendingProgressionAccessEvaluator,
    evaluateFastDefaultSourceAccess,
    getFastPrimeAvailabilityStatus,
    getFastSafeToSellProtectionKeys,
    getFastSourceSpecificityScore,
    getFastWeaponIngredientIndex,
} from "../inventoryFastIndex";
import { getPrimeAvailabilityStatus } from "../primeAvailability";
import { getAcquisitionByCatalogId } from "../../../catalog/items/itemAcquisition";
import {
    createCatalogSourceAccessEvaluator,
    getWfcdRequirementRecipes,
} from "../../logic/sharedRequirementCatalog";
import {
    seedLoadedItemAcquisitionDispositions,
    type ItemAcquisitionDisposition,
} from "../../items/itemAcquisitionDispositions";
import {
    buildWeaponIngredientIndex,
    getSafeToSellProtectionKeys,
    type SafeToSellProtectionKey,
} from "../../logic/safeToSell";
import { getProductionRecipesForBlueprint, getProductionRecipesForOutput } from "../../items/productionFarmingRecipes";
import {
    EXCLUDED_INVENTORY_PATHS,
    classifyFromRecord,
    isBaseTemplateCompanion,
    isBaseTemplateRelic,
    isIncarnonCatalogRecord,
    isOverLevelWeaponPath,
    resolveRecordPath,
} from "../../../pages/inventory/inventoryClassification";
import {
    getSiblingBlueprintCatalogId,
    isSafeToSellSlotBearingRow,
    preferInventoryRow,
    type Row,
} from "../../../pages/inventory/inventoryRows";
import { isStarChartCollectionSource } from "../../../pages/inventory/inventorySourceHelpers";
import { normalize } from "../../../pages/inventory/inventoryHelpers";
import { isInternalFarmingRecord, isMissionLaunchDescriptor } from "../../items/internalFarmingRecord";
import { createRetryableHeavyLoader } from "../../../pages/inventory/inventoryHeavyModules";

describe("inventoryFastIndex synchronous parity & fail-closed guarantees", () => {
    beforeAll(() => {
        const gz = readFileSync(
            path.resolve(process.cwd(), "public/data/acquisition-dispositions.v1.auto.json.gz"),
        );
        const parsed = JSON.parse(gunzipSync(gz).toString("utf8")) as {
            byCatalogId: Record<string, ItemAcquisitionDisposition>;
        };
        seedLoadedItemAcquisitionDispositions(parsed.byCatalogId);
    });

    it("matches getPrimeAvailabilityStatus across all 20,743 catalog paths with and without Varzia inventory", () => {
        const allPaths = Object.keys(PRIME_RAW as Record<string, unknown>);
        expect(allPaths.length).toBeGreaterThan(20_000);

        for (const p of allPaths) {
            const id = `items:${p}`;
            expect(getFastPrimeAvailabilityStatus(id, null), id).toBe(
                getPrimeAvailabilityStatus(id, null),
            );
        }

        const mockVarziaWorldState = {
            vaultTrader: {
                id: "varzia-test",
                character: "Varzia",
                location: "Maroo's Bazaar",
                active: true,
                inventory: [
                    {
                        uniqueName: "/Lotus/StoreItems/Types/Game/Projections/T3VoidProjectionFrostEmberVaultABronze",
                        item: "Neo F1 Relic",
                    },
                    {
                        uniqueName: "/Lotus/StoreItems/Powersuits/Frost/FrostPrime",
                        item: "Frost Prime",
                    },
                    {
                        uniqueName: "/Lotus/StoreItems/Powersuits/Alchemist/LavosPrime",
                        item: "Lavos Prime",
                    },
                ],
            },
        };

        for (const p of allPaths) {
            const id = `items:${p}`;
            expect(getFastPrimeAvailabilityStatus(id, mockVarziaWorldState as never), id).toBe(
                getPrimeAvailabilityStatus(id, mockVarziaWorldState as never),
            );
        }
    });

    it("matches full supplemental catalog IDs, weapon ingredient index, default source access, and SafeToSell protections", () => {
        // 1. Supplemental IDs
        const seen = new Set<string>(FULL_CATALOG.displayableInventoryItemIds as CatalogId[]);
        const expectedSupplemental: string[] = [];
        for (const id of FULL_CATALOG.displayableItemIds as CatalogId[]) {
            if (seen.has(id)) continue;
            const rec = FULL_CATALOG.recordsById[id];
            if (!rec?.displayName) continue;
            const cls = classifyFromRecord(String(id), rec);
            const relevant =
                cls.groups.has("warframesVehicles") ||
                cls.groups.has("companions") ||
                cls.groups.has("weapons") ||
                cls.groups.has("resources") ||
                cls.groups.has("components");
            if (!relevant) continue;
            const sources = getAcquisitionByCatalogId(id)?.sources ?? [];
            if (!sources.some(isStarChartCollectionSource)) continue;
            seen.add(id);
            expectedSupplemental.push(String(id));
        }
        expect([...FAST_SUPPLEMENTAL_CATALOG_IDS]).toEqual(expectedSupplemental);

        // 2. Weapon ingredients (including Boltor)
        const recipesByOutput = getWfcdRequirementRecipes();
        const fullIngredientMap = buildWeaponIngredientIndex({
            outputCatalogIds: Object.keys(recipesByOutput),
            getRequirements: () => [],
            getRequirementAlternatives: (outputId) =>
                (recipesByOutput[outputId] ?? []).map((recipe) => [
                    ...recipe.ingredients.map((i) => ({ catalogId: i.itemId, count: i.count })),
                    ...recipe.blueprints
                        .filter((b) => b.consumption !== "reusable")
                        .map((b) => ({ catalogId: b.itemId, count: b.count })),
                ]),
            isWeaponCatalogId: (cid) => {
                const rec = FULL_CATALOG.recordsById[cid as CatalogId];
                if (!rec) return false;
                const cls = classifyFromRecord(cid, rec);
                return cls.groups.has("weapons") && !cls.groups.has("components");
            },
            getDisplayName: (cid) => FULL_CATALOG.recordsById[cid as CatalogId]?.displayName ?? null,
        });
        const fastIngredientMap = getFastWeaponIngredientIndex();
        expect(fastIngredientMap.get("items:/Lotus/Weapons/Tenno/Rifle/BoltoRifle")?.length).toBeGreaterThan(0);
        expect(Object.fromEntries(fastIngredientMap.entries())).toEqual(
            Object.fromEntries([...fullIngredientMap.entries()].filter(([, uses]) => uses.length > 0)),
        );

        // 3. Deduplicated rows, default source access, and SafeToSell protections
        const allIds = [
            ...(FULL_CATALOG.displayableInventoryItemIds as CatalogId[]),
            ...FAST_SUPPLEMENTAL_CATALOG_IDS,
        ];
        const collator = new Intl.Collator();
        const base: Row[] = [];
        for (const id of allIds) {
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
            base.push({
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
        base.sort((a, b) => collator.compare(a.label, b.label));

        const byFull = new Map<string, Row>();
        const byFast = new Map<string, Row>();
        for (const r of base) {
            const k = normalize(r.label);
            byFull.set(k, byFull.has(k) ? preferInventoryRow(byFull.get(k)!, r, getAcquisitionByCatalogId) : r);
            byFast.set(
                k,
                byFast.has(k) ? preferInventoryRow(byFast.get(k)!, r, undefined, getFastSourceSpecificityScore) : r,
            );
        }
        expect([...byFast.values()].map((r) => r.id)).toEqual([...byFull.values()].map((r) => r.id));

        const fullAccessEval = createCatalogSourceAccessEvaluator({
            completedPrereqs: {},
            counts: {},
            vaultTrader: null,
        });

        const protectionMemo = new Map<string, SafeToSellProtectionKey[]>();
        const nonInheritable = new Set<SafeToSellProtectionKey>(["weaponIngredients", "incarnonItems", "progenitorWeapons"]);
        const collectFullProtections = (
            cid: CatalogId,
            seenSet = new Set<string>(),
        ): SafeToSellProtectionKey[] => {
            const key = String(cid);
            if (protectionMemo.has(key)) return protectionMemo.get(key)!;
            if (seenSet.has(key)) return [];
            const rec = FULL_CATALOG.recordsById[cid];
            if (!rec) return [];
            const nextSeen = new Set(seenSet);
            nextSeen.add(key);
            const cls = classifyFromRecord(key, rec);
            const siblingBp = getSiblingBlueprintCatalogId(cid, getWfcdRequirementRecipes);
            const own = getSafeToSellProtectionKeys({
                acquisitionSources: getAcquisitionByCatalogId(cid)?.sources ?? [],
                isIncarnonItem: isIncarnonCatalogRecord(rec),
                isProgenitorWeapon: isOverLevelWeaponPath(resolveRecordPath(rec)),
                hasWeaponRecipeConsumers: (fullIngredientMap.get(key)?.length ?? 0) > 0,
                rawPath: resolveRecordPath(rec),
                displayName: String(rec.displayName ?? ""),
            });
            const bpProtections =
                siblingBp && String(siblingBp) !== key
                    ? collectFullProtections(siblingBp, nextSeen).filter((k) => !nonInheritable.has(k))
                    : [];
            const reqCid = siblingBp ?? cid;
            const canonicalRecipes = [
                ...getProductionRecipesForOutput(String(cid)),
                ...getProductionRecipesForBlueprint(String(reqCid)),
            ];
            const canonicalPartIds = [
                ...new Set(
                    canonicalRecipes.flatMap((recipe) => [
                        ...recipe.ingredients.map((part) => part.itemId),
                        ...recipe.blueprintRequirements.map((bp) => bp.itemId),
                    ]),
                ),
            ].filter((partId) => partId !== key);
            const inherited = canonicalPartIds.flatMap((partId) => {
                const reqCatalogId = partId as CatalogId;
                const reqRec = FULL_CATALOG.recordsById[reqCatalogId];
                if (!reqRec) return [];
                const reqCls = classifyFromRecord(partId, reqRec);
                if (reqCls.groups.has("resources")) return [];
                return collectFullProtections(reqCatalogId, nextSeen).filter((k) => !nonInheritable.has(k));
            });
            const combined = [...new Set([...own, ...bpProtections, ...inherited])].sort((a, b) =>
                a.localeCompare(b),
            );
            if (!cls.groups.has("resources")) protectionMemo.set(key, combined);
            return combined;
        };

        for (const row of byFull.values()) {
            const key = String(row.id);
            expect(evaluateFastDefaultSourceAccess(key), `access:${key}`).toEqual(fullAccessEval(key));
            if (isSafeToSellSlotBearingRow(row)) {
                expect(getFastSafeToSellProtectionKeys(row.id), `protections:${key}`).toEqual(
                    collectFullProtections(row.id),
                );
            }
        }
    });

    it("fails closed (never returns available or partial) for unknown IDs and pending progression states", () => {
        expect(evaluateFastDefaultSourceAccess("items:/Lotus/NonExistentItem")).toEqual({
            state: "unknown",
            missing: [],
        });

        const pendingEval = createPendingProgressionAccessEvaluator({
            worldState: null,
            hasOwnedRelics: false,
            errorReason: null,
        });

        for (const id of FULL_CATALOG.displayableInventoryItemIds.slice(0, 500)) {
            const res = pendingEval(String(id));
            expect(res.state).not.toBe("available");
            expect(res.state).not.toBe("partial");
        }
    });

    it("clears rejected dynamic module promises so subsequent retry attempts succeed", async () => {
        let attempts = 0;
        const loader = createRetryableHeavyLoader(async () => {
            attempts += 1;
            if (attempts === 1) {
                throw new Error("Simulated transient network chunk failure");
            }
            return { ready: true };
        });

        await expect(loader.load()).rejects.toThrow("Simulated transient network chunk failure");
        expect(loader.getLoaded()).toBeNull();

        await expect(loader.load()).resolves.toEqual({ ready: true });
        expect(loader.getLoaded()).toEqual({ ready: true });
        expect(attempts).toBe(2);
    });
});
