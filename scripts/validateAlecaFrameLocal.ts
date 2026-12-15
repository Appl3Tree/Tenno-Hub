// Local only: reads the two paths supplied on the command line and never writes their contents.
import "fake-indexeddb/auto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { decodeAlecaFrameArchive } from "../src/domain/items/alecaFrameArchiveDecoder";
import { activateAlecaFrameSupplement, removeAlecaFrameSupplementAndDeactivate } from "../src/domain/items/alecaFrameLocalRuntime";
import { loadAlecaFrameSupplementForValidation, persistAlecaFrameSupplement } from "../src/domain/items/alecaFrameLocalSupplement";
import { auditNormalizedFarmingData, FARMING_DATA_SCHEMA_VERSION } from "../src/domain/items/normalizedFarmingData";
import { FULL_CATALOG } from "../src/domain/catalog/loadFullCatalog";
import { getRelicByKey, scoreRelicsForItems } from "../src/domain/catalog/relicCatalog";
import { getRelicAvailabilityStatus } from "../src/domain/catalog/relicAvailability";
import { resolveItemRequirementGraph } from "../src/catalog/items/itemRequirements";
import { buildCatalogSharedRequirementPlan, getWfcdRequirementRecipes } from "../src/domain/logic/sharedRequirementCatalog";
import { buildFarmingSnapshot, buildRequirementsSnapshot } from "../src/domain/logic/requirementEngine";
import { getOwnedCountForCatalogId } from "../src/domain/goals/catalogGoals";
import { buildRelicGoalItemIds } from "../src/domain/logic/relicGoalExpansion";
import { decryptAlecaFrameDat, parseAlecaFrameInventory } from "../src/utils/alecaFrameImport";
import { exactAlecaFrameCatalogMatch } from "../src/utils/alecaFrameCatalogMatch";
import { parseAlecaFrameRiven } from "../src/domain/rivenFingerprint";
import { gunzipSync } from "node:zlib";
import { getAcquisitionByCatalogId } from "../src/catalog/items/itemAcquisition";
import type { NormalizedAcquisitionRouteDataset } from "../src/domain/items/normalizedFarmingData";

const args = process.argv.slice(2);
function argument(name: string): string {
    const value = args[args.indexOf(name) + 1];
    if (!args.includes(name) || !value || value.startsWith("--")) throw new Error(`Missing ${name} path.`);
    return value;
}
function bytes(buffer: Buffer): ArrayBuffer {
    return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
}
function assert(condition: unknown, message: string): asserts condition {
    if (!condition) throw new Error(message);
}
function goal(id: string, catalogId: string) { return { id, type: "item", catalogId, qty: 1, isActive: true }; }

const RHINO = "items:/Lotus/Powersuits/Rhino/Rhino";
const RHINO_PRIME = "items:/Lotus/Powersuits/Rhino/RhinoPrime";
const CHASSIS = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeChassisComponent";
const CHASSIS_BP = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeChassisBlueprint";
const AKLEX = "items:/Lotus/Weapons/Tenno/Akimbo/AkLexPistols";
const LEX = "items:/Lotus/Weapons/Tenno/Pistol/HeavyPistol";
const LAVOS = "items:/Lotus/Powersuits/Alchemist/Alchemist";
const VENDOR_BLUEPRINT = "items:/Lotus/Types/Recipes/Components/WeaponUtilityUnlockerBlueprint";

function checkPlan(goals: ReturnType<typeof goal>[], counts: Record<string, number>) {
    const plan = buildCatalogSharedRequirementPlan({ goals, inventory: { counts }, completedPrereqs: {}, spoilerProtection: false });
    const requirements = buildRequirementsSnapshot({
        goals, syndicates: [], inventory: { counts }, completedPrereqs: {}, spoilerProtection: false,
    });
    const farming = buildFarmingSnapshot({ requirements, completedPrereqs: {}, spoilerProtection: false });
    const requirementById = new Map(requirements.itemLines.map((line) => [String(line.key), line]));
    const needsById = new Map(plan.itemNeeds.map((need) => [need.itemId, need]));
    assert(plan.goals.length === goals.length, "A goal was lost in the shared plan.");
    for (const need of plan.itemNeeds) {
        assert(need.ownedAllocated <= (counts[need.itemId] ?? 0), "An inventory item was allocated more than once.");
        assert(need.remaining >= 0 && need.remainingToPlan >= 0, "A requirement has a negative remainder.");
        assert(need.ownedAllocated <= getOwnedCountForCatalogId(need.itemId as never, { counts }), "Inventory and plan disagree on ownership.");
        const line = requirementById.get(need.itemId);
        if (need.remaining > 0) assert(line && line.remainingToPlan === need.remainingToPlan, "Requirements and shared plan disagree.");
    }
    for (const line of farming.targeted) {
        const need = needsById.get(String(line.key));
        assert(need && line.remaining === need.remainingToPlan, "Farming and shared plan disagree.");
    }
    const relicTargets = buildRelicGoalItemIds({ goals, inventory: { counts }, completedPrereqs: {} });
    const outstanding = new Set(plan.itemNeeds.filter((need) => need.remainingToPlan > 0).map((need) => need.itemId));
    assert([...relicTargets].every((id) => outstanding.has(id)), "Relic targets disagree with the shared plan.");
    return plan;
}

async function main() {
    const archive = await readFile(argument("--archive"));
    const snapshotBytes = await readFile(argument("--snapshot"));
    const wasm = createRequire(import.meta.url).resolve("7z-wasm/7zz.wasm");
    const publicPlan = checkPlan([goal("prime", RHINO_PRIME), goal("weapon", AKLEX)], {});
    const decoded = await decodeAlecaFrameArchive(bytes(archive), wasm);
    const manifest = await persistAlecaFrameSupplement({
        ...decoded, archiveBytes: archive.byteLength, archiveLastModifiedMs: null,
    });
    const runtime = await activateAlecaFrameSupplement();
    const stored = await loadAlecaFrameSupplementForValidation();
    assert(stored.manifest?.sourceSha256 === manifest.sourceSha256, "Stored manifest did not round trip.");
    const issues = auditNormalizedFarmingData({
        schemaVersion: FARMING_DATA_SCHEMA_VERSION, sources: decoded.data.sources,
        items: stored.items, recipes: stored.recipes, acquisitionRoutes: stored.routes,
    });
    assert(!issues.some((issue) => issue.severity === "error"), "Stored data failed integrity validation.");
    assert(runtime.recipesByOutput.size > 0 && runtime.routesByCatalogId.size > 0 && runtime.relics.length > 0, "Runtime indexes were not installed.");

    const decrypted = await decryptAlecaFrameDat(bytes(snapshotBytes));
    const snapshot = await parseAlecaFrameInventory(decrypted, exactAlecaFrameCatalogMatch, async (entry, path, id, index) => {
        const result = await parseAlecaFrameRiven(entry, path, id, index);
        return { record: result.record, warnings: result.warnings };
    });
    assert(snapshot.importable, "The local inventory snapshot is not importable.");
    const counts = Object.fromEntries(snapshot.records.map((record) => [record.catalogId, record.quantity]));
    const scenarios = [
        [goal("normal", RHINO)], [goal("prime", RHINO_PRIME)],
        [goal("weapon", AKLEX)], [goal("market", LAVOS)], [goal("vendor", VENDOR_BLUEPRINT)],
        [goal("part", CHASSIS), goal("blueprint", CHASSIS_BP), goal("weapon", LEX)],
        [goal("prime", RHINO_PRIME), goal("weapon", AKLEX), goal("normal", RHINO)],
    ];
    for (const scenario of scenarios) checkPlan(scenario, counts);
    const partial = checkPlan([goal("prime", RHINO_PRIME), goal("blueprint", CHASSIS_BP)], { [CHASSIS]: 1 });
    assert(!partial.itemNeeds.some((need) => need.itemId === CHASSIS && need.remainingToPlan > 0), "Owned crafted component was requested again.");
    assert(partial.itemNeeds.some((need) => need.itemId === CHASSIS_BP && need.remainingToPlan > 0), "Separate blueprint goal was incorrectly satisfied by a crafted component.");
    const ownedBlueprint = checkPlan([goal("part", CHASSIS)], { [CHASSIS_BP]: 1 });
    assert(ownedBlueprint.itemNeeds.some((need) => need.itemId === CHASSIS_BP && need.ownedAllocated === 1), "Owned blueprint was not allocated to the component.");
    const tree = resolveItemRequirementGraph(CHASSIS as never);
    assert(tree.edges.some((edge) => edge.catalogId === CHASSIS_BP), "Crafting tree does not use the exact component blueprint.");
    const weaponRecipes = getWfcdRequirementRecipes()[AKLEX] ?? [];
    assert(weaponRecipes.some((recipe) => recipe.ingredients.some((entry) => entry.itemId === LEX && entry.count === 2)), "Aklex does not require two Lex weapons.");
    assert(getAcquisitionByCatalogId(VENDOR_BLUEPRINT as never)?.sources.some((id) => id.includes("steel-meridian")), "Vendor blueprint source is missing.");
    const reusable = Object.values(getWfcdRequirementRecipes()).flat().find((recipe) => recipe.blueprints.some((bp) => bp.consumption === "reusable"));
    assert(reusable, "No reusable blueprint scenario was found.");
    {
        const bp = reusable.blueprints.find((entry) => entry.consumption === "reusable")!;
        const plan = checkPlan([{ ...goal("reusable", reusable.outputItemId), qty: 2 }], { [bp.itemId]: bp.count });
        assert(plan.itemNeeds.some((need) => need.itemId === bp.itemId && need.ownedAllocated > 0), "Reusable blueprint was not allocated.");
    }
    const resource = FULL_CATALOG.nameIndex["orokin cell"]?.find((id) => FULL_CATALOG.recordsById[id]?.displayName === "Orokin Cell");
    assert(resource, "Resource scenario is missing.");
    assert((getAcquisitionByCatalogId(resource)?.sources.length ?? 0) > 1, "Resource alternative routes are missing.");
    checkPlan([goal("resource", resource), goal("vendor", VENDOR_BLUEPRINT)], counts);
    const recipes = getWfcdRequirementRecipes();
    const accountPartialPrime = Object.values(recipes).flat().find((recipe) => {
        const record = FULL_CATALOG.recordsById[recipe.outputItemId as keyof typeof FULL_CATALOG.recordsById];
        return recipe.outputItemId.startsWith("items:/Lotus/Powersuits/") && record?.displayName.endsWith(" Prime")
            && !counts[recipe.outputItemId] && recipe.ingredients.some((part) => {
                const nested = recipes[part.itemId] ?? [];
                return (counts[part.itemId] ?? 0) > 0 && nested.some((r) => r.blueprints.some((bp) => (counts[bp.itemId] ?? 0) !== (counts[part.itemId] ?? 0)));
            });
    });
    if (accountPartialPrime) checkPlan([goal("account-partial", accountPartialPrime.outputItemId)], counts);
    const publicRoutes = JSON.parse(gunzipSync(await readFile(new URL("../public/data/acquisition-routes.v2.auto.json.gz", import.meta.url))).toString()) as NormalizedAcquisitionRouteDataset;
    const directIds = (routes: NormalizedAcquisitionRouteDataset["acquisitionRoutes"]) => new Set(routes.filter((r) => r.sourceKind !== "unknown" && r.sourceKind !== "crafting" && r.availability !== "retired").map((r) => r.rewardItemId));
    const publicIds = directIds(publicRoutes.acquisitionRoutes);
    const localIds = directIds(stored.routes);
    const denominator = FULL_CATALOG.displayableInventoryItemIds;
    const coverage = { displayable: denominator.length, public: denominator.filter((id) => publicIds.has(id)).length, enriched: denominator.filter((id) => publicIds.has(id) || localIds.has(id)).length };
    const coverageReport = JSON.parse(await readFile(new URL("../src/data/_generated/farming-acquisition-gaps.v1.auto.json", import.meta.url), "utf8")) as {
        totals: { legacyItemsWithHints: number; direct: number };
        gaps: Array<{ id: string; cause: string }>;
    };
    const excluded = new Set(coverageReport.gaps.filter((gap) => gap.cause === "internal" || gap.cause === "inherent").map((gap) => gap.id));
    const eligible = new Set(denominator.filter((id) => !excluded.has(id)));
    const sourceCoverage = (routes: NormalizedAcquisitionRouteDataset["acquisitionRoutes"]) => {
        const byKind = new Map<string, Set<string>>();
        for (const route of routes) {
            if (!eligible.has(route.rewardItemId) || route.sourceKind === "unknown" || route.sourceKind === "crafting" || route.availability === "retired") continue;
            const ids = byKind.get(route.sourceKind) ?? new Set<string>();
            ids.add(route.rewardItemId); byKind.set(route.sourceKind, ids);
        }
        return Object.fromEntries([...byKind].sort(([a], [b]) => a.localeCompare(b)).map(([kind, ids]) => [kind, ids.size]));
    };
    const classifiedPublic = [...eligible].filter((id) => publicIds.has(id)).length;
    const classifiedEnriched = [...eligible].filter((id) => publicIds.has(id) || localIds.has(id)).length;
    assert(classifiedPublic === coverageReport.totals.direct, "Public coverage methods disagree.");
    const vaulted = runtime.relics.find((relic) => {
        const entry = getRelicByKey(relic.key);
        return entry && getRelicAvailabilityStatus(entry.key, entry.isActive, null, entry.availabilityUnknown) === "vaulted" && entry.rewards.length > 0;
    });
    if (vaulted) {
        const target = vaulted.rewards[0]!.catalogId;
        assert(scoreRelicsForItems(new Set([target])).some((row) => row.relic.key === vaulted.key), "An owned vaulted relic cannot be scored.");
    }
    const enrichedPlan = checkPlan([goal("prime", RHINO_PRIME), goal("weapon", AKLEX)], {});
    console.log(JSON.stringify({
        archive: { items: manifest.itemCount, recipes: manifest.recipeCount, routes: manifest.routeCount, relicTables: runtime.relics.length, integrityErrors: 0 },
        snapshot: { parsed: true, importable: true },
        coverage: { ...coverage, comparison: { originalUnverifiedHints: coverageReport.totals.legacyItemsWithHints,
            publicDirect: classifiedPublic, enrichedDirect: classifiedEnriched }, publicBySource: sourceCoverage(publicRoutes.acquisitionRoutes),
            enrichedBySource: sourceCoverage([...publicRoutes.acquisitionRoutes, ...stored.routes]) },
        checks: { accountScenarios: scenarios.length, partialPrime: true, snapshotPartialPrime: Boolean(accountPartialPrime), exactBlueprintTree: true, weaponInputs: true, vendor: true, reusableBlueprint: Boolean(reusable), resource: true, vaultedRelicScorable: Boolean(vaulted), publicAndEnrichedGoals: [publicPlan.goals.length, enrichedPlan.goals.length] },
    }, null, 2));
    await removeAlecaFrameSupplementAndDeactivate(false);
}

void main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Local validation failed.");
    process.exitCode = 1;
});
