import { strict as assert } from "node:assert";
import { PR } from "../src/domain/ids/prereqIds";
import { buildCatalogSharedRequirementPlan } from "../src/domain/logic/sharedRequirementCatalog";
import { buildFarmingSnapshot, buildRequirementsSnapshot, isUsefulUnverifiedFarmingSource } from "../src/domain/logic/requirementEngine";
import { buildRelicGoalItemIds } from "../src/domain/logic/relicGoalExpansion";
import { scoreRelicsForItems } from "../src/domain/catalog/relicCatalog";
import { getReconciledRelicAvailabilityStatus } from "../src/domain/logic/acquisitionAvailability";
import { readFile } from "node:fs/promises";
import { decryptAlecaFrameDat, parseAlecaFrameInventory } from "../src/utils/alecaFrameImport";
import { exactAlecaFrameCatalogMatch } from "../src/utils/alecaFrameCatalogMatch";
import { parseAlecaFrameRiven } from "../src/domain/rivenFingerprint";
import { readAlecaFrameProgression } from "../src/utils/alecaFrameProgression";
import { deriveCompletedMap } from "../src/domain/logic/syndicatePrereqs";

const ids = {
    rhino: "items:/Lotus/Powersuits/Rhino/RhinoPrime",
    ember: "items:/Lotus/Powersuits/Ember/EmberPrime",
    mag: "items:/Lotus/Powersuits/Mag/MagPrime",
    chassis: "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeChassisComponent",
    chassisBlueprint: "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeChassisBlueprint",
    aklex: "items:/Lotus/Weapons/Tenno/Akimbo/AkLexPistols",
    lex: "items:/Lotus/Weapons/Tenno/Pistol/HeavyPistol",
};
const goal = (id: string, catalogId: string) => ({ id, type: "item", catalogId, qty: 1, isActive: true });
const completedPrereqs = Object.fromEntries(Object.values(PR).map((id) => [id, true]));
const goals = [goal("rhino", ids.rhino), goal("ember", ids.ember), goal("mag", ids.mag), goal("aklex", ids.aklex),
    goal("blueprint", ids.chassisBlueprint)];
const inventory = { counts: { [ids.chassis]: 1, [ids.lex]: 1 }, credits: 10_000_000 };
const args = { goals, inventory, completedPrereqs, spoilerProtection: false };
const plan = buildCatalogSharedRequirementPlan(args);
const need = (id: string) => plan.itemNeeds.find((row) => row.itemId === id);
assert.equal(need(ids.chassis)?.remainingToPlan ?? 0, 0, "Owned crafted chassis must satisfy the frame.");
assert.equal(need(ids.chassisBlueprint)?.remainingToPlan, 1, "The separate blueprint goal remains outstanding.");
assert.equal(need(ids.lex)?.totalDemand, 2, "Aklex requires two exact Lex inputs.");
assert.equal(need(ids.lex)?.ownedAllocated, 1, "Only one owned Lex can be allocated.");
const requirements = buildRequirementsSnapshot({ ...args, syndicates: [] });
const farming = buildFarmingSnapshot({ requirements, completedPrereqs, spoilerProtection: false });
for (const line of farming.targeted) assert.equal(need(String(line.key))?.remainingToPlan, line.remaining);
const relicGoals = buildRelicGoalItemIds(args);
assert(!relicGoals.has(ids.chassisBlueprint) || need(ids.chassisBlueprint)?.remainingToPlan === 1);
const shared = scoreRelicsForItems(relicGoals).filter((row) => row.matchedItems.length > 1);
assert(shared.length > 0, "The three Prime goals should share at least one relic reward table.");
assert(shared.some(row => getReconciledRelicAvailabilityStatus(row.relic.key) === "available"),
    "At least one shared Prime relic should have a verified farming route.");

// Relic openings are tracked separately. Exercise direct mission overlap with
// two documented Armatus rewards.
const missionGoals = [
    goal("ruvox-blade", "items:/Lotus/Types/Recipes/Weapons/WeaponParts/EntFistIncarnonBladeBlueprint"),
    goal("ruvox-glove", "items:/Lotus/Types/Recipes/Weapons/WeaponParts/EntFistIncarnonGloveBlueprint"),
];
const missionRequirements = buildRequirementsSnapshot({ goals: missionGoals, inventory: { counts: {} },
    completedPrereqs, spoilerProtection: false, syndicates: [] });
const missionFarming = buildFarmingSnapshot({ requirements: missionRequirements, completedPrereqs, spoilerProtection: false });
const overlap = missionFarming.overlap.filter(row => row.sourceId === "data:node/deimos/armatus"
    && row.accessibleItemCount === 2 && row.goalCount === 2);
assert(overlap.length > 0, "Unlocked direct mission rewards should identify shared farming opportunities.");
console.log(JSON.stringify({ goals: plan.goals.length, outstandingItems: plan.itemNeeds.filter(row => row.remainingToPlan > 0).length,
    sharedRelicTables: shared.length, sharedFarmingSources: overlap.length, targetedItems: farming.targeted.length,
    examples: overlap.slice(0, 5).map(row => ({ source: row.sourceLabel, goals: row.goalCount, items: row.accessibleItemCount })) }, null, 2));

const snapshotIndex = process.argv.indexOf("--snapshot");
if (snapshotIndex >= 0) {
    const filename = process.argv[snapshotIndex + 1];
    assert(filename, "A local snapshot path is required.");
    const raw = await readFile(filename);
    const decrypted = await decryptAlecaFrameDat(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
    const inventory = await parseAlecaFrameInventory(decrypted, exactAlecaFrameCatalogMatch, async (entry, p, id, index) => {
        const result = await parseAlecaFrameRiven(entry, p, id, index);
        return { record: result.record, warnings: result.warnings };
    });
    assert(inventory.importable);
    const counts: Record<string, number> = {};
    for (const row of inventory.records) counts[row.catalogId] = (counts[row.catalogId] ?? 0) + row.quantity;
    const progression = readAlecaFrameProgression(decrypted);
    const explicit = {
        completedQuestIds: progression.completedQuestIds ?? [],
        syndicateRanks: (progression.parsed?.syndicates ?? []).map(({ id, rank }) => ({ id, rank }))
    };
    const completed = Object.fromEntries(explicit.completedQuestIds.map((id) => [id, true]));
    const effective = deriveCompletedMap(completed, explicit.syndicateRanks, inventory.playerLevel, {}, {}, counts);
    const modes = ["accessible-only", "prioritize-accessible", "ignore-prerequisites"] as const;
    const progressionResults = modes.map((accessibilityMode) => {
        const requirements = buildRequirementsSnapshot({ goals, inventory: { counts }, syndicates: explicit.syndicateRanks,
            completedPrereqs: effective, explicitCompletedPrereqs: completed, spoilerProtection: true, accessibilityMode });
        const farming = buildFarmingSnapshot({ requirements, completedPrereqs: effective, explicitCompletedPrereqs: completed,
            spoilerProtection: true, accessibilityMode });
        return { mode: accessibilityMode, targeted: farming.targeted.length,
            overlap: farming.overlap.length, unverified: farming.hidden.filter((item) => (item.unverifiedSources?.length ?? 0) > 0).length };
    });
    assert(progressionResults[1]!.targeted > 0 || progressionResults[1]!.unverified > 0);
    // Keep a separate unknown progression baseline for comparison.
    const account = { goals, inventory: { counts }, completedPrereqs: {}, spoilerProtection: true,
        accessibilityMode: "prioritize-accessible" as const };
    const accountPlan = buildCatalogSharedRequirementPlan(account);
    const accountRequirements = buildRequirementsSnapshot({ ...account, syndicates: [] });
    const accountFarming = buildFarmingSnapshot({ requirements: accountRequirements, completedPrereqs: {}, spoilerProtection: true,
        accessibilityMode: "prioritize-accessible" });
    const needs = new Map(accountPlan.itemNeeds.map((row) => [row.itemId, row.remainingToPlan]));
    for (const line of accountFarming.targeted) assert.equal(needs.get(String(line.key)), line.remaining);
    const unverifiedSources = new Set(accountFarming.hidden.flatMap((item) => (item.unverifiedSources ?? [])
        .filter((source) => isUsefulUnverifiedFarmingSource(source.sourceId, source.label)).map((source) => source.sourceId)));
    assert(unverifiedSources.size > 0, "Unknown progression must retain useful sources to verify.");
    console.log(JSON.stringify({ localAccountGoals: accountPlan.goals.length, outstandingItems: accountPlan.itemNeeds.filter((row) => row.remainingToPlan > 0).length,
        targetedItems: accountFarming.targeted.length, unverifiedSources: unverifiedSources.size,
        unverifiedRelicSources: [...unverifiedSources].filter((id) => id.startsWith("data:relic/")).length,
        inventoryIdentities: Object.keys(counts).length, explicitQuests: explicit.completedQuestIds.length,
        explicitSyndicateRanks: explicit.syndicateRanks.length, progressionResults,
        baselineProgression: "unknown" }, null, 2));
}
