import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createHash } from "node:crypto";
import { FULL_CATALOG } from "../src/domain/catalog/loadFullCatalog";
import { SOURCE_INDEX } from "../src/catalog/sources/sourceCatalog";
import { resolveItemRequirementGraph } from "../src/catalog/items/itemRequirements";
import { getAcquisitionByCatalogId } from "../src/catalog/items/itemAcquisition";
import { getAllRelics, getRelicByKey, scoreRelicsForItems } from "../src/domain/catalog/relicCatalog";
import { getRelicAvailabilityStatus } from "../src/domain/catalog/relicAvailability";
import { getProductionCraftingUses } from "../src/domain/items/productionFarmingRecipes";
import { buildCatalogSharedRequirementPlan, getWfcdRequirementRecipes } from "../src/domain/logic/sharedRequirementCatalog";
import { buildFarmingSnapshot, buildRequirementsSnapshot } from "../src/domain/logic/requirementEngine";
import { buildRelicGoalItemIds } from "../src/domain/logic/relicGoalExpansion";
import { decryptAlecaFrameDat, parseAlecaFrameInventory } from "../src/utils/alecaFrameImport";
import { exactAlecaFrameCatalogMatch } from "../src/utils/alecaFrameCatalogMatch";
import { parseAlecaFrameRiven } from "../src/domain/rivenFingerprint";
import type { NormalizedAcquisitionRouteDataset } from "../src/domain/items/normalizedFarmingData";
import { getCompactFarmingRouteAccess, type CompactFarmingRouteAccess } from "../src/domain/items/compactFarmingRouteAccess";
import { buildFarmingRouteAccess } from "./lib/buildFarmingRouteAccess";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
function assert(condition: unknown, message: string): asserts condition {
    if (!condition) throw new Error(message);
}
const goal = (id: string, catalogId: string) => ({ id, type: "item", catalogId, qty: 1, isActive: true });
const RHINO = "items:/Lotus/Powersuits/Rhino/Rhino";
const PRIME = "items:/Lotus/Powersuits/Rhino/RhinoPrime";
const CHASSIS = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeChassisComponent";
const CHASSIS_BP = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeChassisBlueprint";
const AKLEX = "items:/Lotus/Weapons/Tenno/Akimbo/AkLexPistols";
const LEX = "items:/Lotus/Weapons/Tenno/Pistol/HeavyPistol";

function checkPlan(goals: ReturnType<typeof goal>[], counts: Record<string, number>) {
    const plan = buildCatalogSharedRequirementPlan({ goals, inventory: { counts }, completedPrereqs: {}, spoilerProtection: false });
    const requirements = buildRequirementsSnapshot({ goals, syndicates: [], inventory: { counts }, completedPrereqs: {}, spoilerProtection: false });
    const farming = buildFarmingSnapshot({ requirements, completedPrereqs: {}, spoilerProtection: false });
    const needs = new Map(plan.itemNeeds.map((need) => [need.itemId, need]));
    const lines = new Map(requirements.itemLines.map((line) => [String(line.key), line]));
    assert(plan.goals.length === goals.length, "A goal was lost.");
    for (const need of plan.itemNeeds) {
        assert(need.ownedAllocated <= (counts[need.itemId] ?? 0), "An owned item was allocated twice.");
        assert(need.remaining >= 0 && need.remainingToPlan >= 0, "Negative requirement.");
        if (need.remaining > 0) assert(lines.get(need.itemId)?.remainingToPlan === need.remainingToPlan, "Requirements disagree with the shared plan.");
    }
    for (const line of farming.targeted) assert(needs.get(String(line.key))?.remainingToPlan === line.remaining, "Farming disagrees with the shared plan.");
    for (const id of buildRelicGoalItemIds({ goals, inventory: { counts }, completedPrereqs: {} })) {
        assert((needs.get(id)?.remainingToPlan ?? 0) > 0, "Relic goal is not outstanding.");
    }
    return plan;
}

async function main() {
    const compressed = await readFile(path.join(root, "public/data/acquisition-routes.v2.auto.json.gz"));
    const data = JSON.parse(gunzipSync(compressed).toString("utf8")) as NormalizedAcquisitionRouteDataset;
    const access = JSON.parse(await readFile(path.join(root, "src/data/_generated/farming-route-access.v2.auto.json"), "utf8")) as CompactFarmingRouteAccess;
    assert(access.schemaVersion === 2, "Invalid compact access schema.");
    const expandedAccess = buildFarmingRouteAccess(data.acquisitionRoutes, SOURCE_INDEX);
    assert(Object.keys(access.byItem).length === Object.keys(expandedAccess).length, "Compact access item coverage differs.");
    for (const [item, rows] of Object.entries(expandedAccess)) {
        assert(JSON.stringify(getCompactFarmingRouteAccess(access, item)) === JSON.stringify(rows), `Compact access differs from production routes for ${item}.`);
    }
    const metadata = JSON.parse(await readFile(path.join(root, "scripts/data/alecaframe-approved.v1.json.gz.meta.json"), "utf8")) as { snapshotSha256: string };
    const snapshot = await readFile(path.join(root, "scripts/data/alecaframe-approved.v1.json.gz"));
    assert(createHash("sha256").update(snapshot).digest("hex") === metadata.snapshotSha256, "Approved snapshot checksum mismatch.");
    const ids = new Set<string>();
    const bySource: Record<string, Set<string>> = {};
    for (const route of data.acquisitionRoutes) {
        assert(!ids.has(route.id), "Duplicate production route ID.");
        ids.add(route.id);
        assert(FULL_CATALOG.recordsById[route.rewardItemId], "Missing reward identity.");
        assert(SOURCE_INDEX[route.sourceId as keyof typeof SOURCE_INDEX], "Missing source identity.");
        for (const input of route.inputs) assert(FULL_CATALOG.recordsById[input.itemId], "Missing route input.");
        if (route.sourceKind !== "unknown" && route.sourceKind !== "crafting" && route.availability !== "retired") {
            (bySource[route.sourceKind] ??= new Set()).add(route.rewardItemId);
        }
    }
    const recipes = getWfcdRequirementRecipes();
    for (const [output, rows] of Object.entries(recipes)) {
        assert(FULL_CATALOG.recordsById[output as keyof typeof FULL_CATALOG.recordsById], "Missing recipe output.");
        for (const recipe of rows) for (const part of [...recipe.ingredients, ...recipe.blueprints]) {
            assert(FULL_CATALOG.recordsById[part.itemId as keyof typeof FULL_CATALOG.recordsById], "Missing recipe input.");
        }
    }
    const scenarios = [[goal("normal", RHINO)], [goal("prime", PRIME)], [goal("weapon", AKLEX)],
        [goal("part", CHASSIS), goal("blueprint", CHASSIS_BP)], [goal("prime", PRIME), goal("weapon", AKLEX), goal("normal", RHINO)]];
    for (const goals of scenarios) checkPlan(goals, {});
    const partial = checkPlan([goal("prime", PRIME), goal("blueprint", CHASSIS_BP)], { [CHASSIS]: 1 });
    assert(!partial.itemNeeds.some((need) => need.itemId === CHASSIS && need.remainingToPlan > 0), "Owned component was requested again.");
    assert(partial.itemNeeds.some((need) => need.itemId === CHASSIS_BP && need.remainingToPlan > 0), "Blueprint goal was incorrectly satisfied by a component.");
    assert(checkPlan([goal("part", CHASSIS)], { [CHASSIS_BP]: 1 }).itemNeeds.some((need) => need.itemId === CHASSIS_BP && need.ownedAllocated === 1), "Owned blueprint was not allocated.");
    assert(resolveItemRequirementGraph(CHASSIS as never).edges.some((edge) => edge.catalogId === CHASSIS_BP), "Crafting tree has the wrong blueprint.");
    assert(recipes[AKLEX]?.some((recipe) => recipe.ingredients.some((entry) => entry.itemId === LEX && entry.count === 2)), "Aklex recipe is missing its two Lex inputs.");
    assert(getProductionCraftingUses(LEX).some((use) => use.outputItemId === AKLEX && use.count === 2), "Reverse crafting dependency is missing.");
    const vendor = "items:/Lotus/Types/Recipes/Components/WeaponUtilityUnlockerBlueprint";
    assert(getAcquisitionByCatalogId(vendor as never)?.sources.some((id) => id.includes("steel-meridian")), "Vendor route is missing.");
    const reusable = Object.values(recipes).flat().find((recipe) => recipe.blueprints.some((bp) => bp.consumption === "reusable"));
    assert(reusable, "No reusable blueprint found.");
    const reusableBlueprint = reusable.blueprints.find((bp) => bp.consumption === "reusable")!;
    const reusablePlan = checkPlan([{ ...goal("reusable", reusable.outputItemId), qty: 2 }], { [reusableBlueprint.itemId]: reusableBlueprint.count });
    assert(reusablePlan.itemNeeds.some((need) => need.itemId === reusableBlueprint.itemId && need.ownedAllocated > 0), "Reusable blueprint was not allocated.");
    const resource = FULL_CATALOG.nameIndex["orokin cell"]?.[0];
    assert(resource && (getAcquisitionByCatalogId(resource)?.sources.length ?? 0) > 1, "Resource alternatives are missing.");
    const relic = getRelicByKey("lith a1");
    if (relic?.rewards[0]?.catalogId) assert(scoreRelicsForItems(new Set([relic.rewards[0].catalogId])).some((row) => row.relic.key === relic.key), "Relic reward cannot be scored.");
    const vaulted = getAllRelics().find((entry) => entry.rewards.some((reward) => reward.catalogId)
        && getRelicAvailabilityStatus(entry.key, entry.isActive, null, entry.availabilityUnknown) === "vaulted");
    assert(vaulted, "No vaulted relic with an exact reward found.");
    const vaultedReward = vaulted.rewards.find((reward) => reward.catalogId)!.catalogId!;
    assert(scoreRelicsForItems(new Set([vaultedReward])).some((row) => row.relic.key === vaulted.key), "Vaulted relic cannot be scored.");
    const snapshotArg = process.argv.indexOf("--snapshot");
    let accountScenarios = 0;
    if (snapshotArg >= 0) {
        const filename = process.argv[snapshotArg + 1];
        assert(filename, "--snapshot requires a lastData.dat path.");
        const raw = await readFile(filename);
        const bytes = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
        const decrypted = await decryptAlecaFrameDat(bytes);
        const inventory = await parseAlecaFrameInventory(decrypted, exactAlecaFrameCatalogMatch, async (entry, p, id, index) => {
            const result = await parseAlecaFrameRiven(entry, p, id, index);
            return { record: result.record, warnings: result.warnings };
        });
        assert(inventory.importable, "Personal inventory could not be parsed.");
        const counts: Record<string, number> = {};
        for (const row of inventory.records) counts[row.catalogId] = (counts[row.catalogId] ?? 0) + row.quantity;
        for (const goals of scenarios) { checkPlan(goals, counts); accountScenarios++; }
        const partialPrime = Object.values(recipes).flat().find((recipe) => {
            const name = FULL_CATALOG.recordsById[recipe.outputItemId as keyof typeof FULL_CATALOG.recordsById]?.displayName;
            return name?.endsWith(" Prime") && !counts[recipe.outputItemId] && recipe.ingredients.some((part) =>
                (counts[part.itemId] ?? 0) > 0 && (recipes[part.itemId] ?? []).some((nested) =>
                    nested.blueprints.some((bp) => (counts[bp.itemId] ?? 0) !== (counts[part.itemId] ?? 0))));
        });
        if (partialPrime) { checkPlan([goal("account-partial", partialPrime.outputItemId)], counts); accountScenarios++; }
    }
    const report = JSON.parse(await readFile(path.join(root, "src/data/_generated/farming-acquisition-gaps.v1.auto.json"), "utf8")) as { totals: unknown; bySourceKind: unknown };
    console.log(JSON.stringify({ routes: ids.size, recipes: Object.values(recipes).flat().length,
        coverage: report.totals, bySourceKind: report.bySourceKind, scenarios: scenarios.length, accountScenarios }, null, 2));
}
void main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
});
