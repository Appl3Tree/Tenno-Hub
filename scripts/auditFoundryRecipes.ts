import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { FULL_CATALOG } from "../src/domain/catalog/loadFullCatalog";
import { getNonPlayableRecordInfo } from "../src/domain/catalog/unreleasedCatalogRecords";
import { ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS } from "../src/domain/catalog/adversaryBlueprintWrappers";
import { ALL_EXCLUDED_BLUEPRINT_RECORDS, classifyHiddenWorkbenchExportRecipe, isExcludedFoundryBlueprintId, isNonFoundryOutputCatalogId, type FoundryCandidateClassification } from "../src/domain/items/foundryRecipePolicy";
import { validateFoundryRecipeGraphInvariants, type ReverseCraftingDependency } from "../src/domain/items/foundryRecipeValidation";
import type { RequirementRecipe } from "../src/domain/logic/sharedRequirementEngine";
import {
    differingFoundryFields, exportFoundryFields, foundryFields, foundryTupleKey, isBoundedFoundryConflict,
    ORBITER, parseFoundryReceipts, verifyFoundryEvidence, verifyOfficialFoundryProjection, type FoundryTuple,
} from "./lib/foundryAuditEvidence";
import { loadFoundryRecipeExports, type ExportRecipe } from "./lib/foundryRecipeExports";
import { getFoundryDispositionEvidence } from "./lib/foundryDispositionEvidence";

const ROOT = new URL("../", import.meta.url);
const GENERATED = "src/data/_generated/";
const BASELINE = "0f69ac0d405a25f905c0da81c19a963501abd180";
const FORWARD = "farming-crafting-recipes.v1.auto.json";
const REVERSE = "farming-crafting-dependencies.v1.auto.json";
const LEGACY_REQUIREMENTS = "wfcd-requirements.byCatalogId.auto.json";
const WFCD_CRAFTING = "wfcd-crafting-products.v1.auto.json";
const APPROVED = "farming-recipes.v1.auto.json";
const WIKI = "wiki-blueprints.auto.json";
const RECEIPTS = "scripts/data/foundry-independent-receipts.v1.json";
const PLUS = "external/warframe-public-export-plus/raw/";
const WFCD = "external/warframe-items/raw/";
const LEDGER = "src/dev/tracker/foundry-recipe-ledger/";
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const bytes = (relative: string) => readFileSync(new URL(relative, ROOT));
const json = <T>(relative: string) => JSON.parse(bytes(relative).toString("utf8")) as T;
const generated = <T>(name: string) => json<T>(GENERATED + name);
const digest = (relative: string) => sha256(bytes(relative));
const baselineBytes = (name: string) => execFileSync("git", ["show", `${BASELINE}:${GENERATED}${name}`], {
    cwd: fileURLToPath(ROOT), maxBuffer: 32 * 1024 * 1024,
});
const baseline = <T>(name: string) => JSON.parse(baselineBytes(name).toString("utf8")) as T;
const exactId = (value: unknown): string | null => typeof value === "string" && /^\/Lotus\//.test(value) ? `items:${value}` : null;
const idIsBlueprint = (id: string) => /(?:Blueprint|(?:^|\/)Recipes?\/[^/]+Recipe)$/i.test(id);
const pairKey = (blueprintId: string, outputItemId: string) => JSON.stringify([blueprintId, outputItemId]);
const CATALOG_SCOPE = /^(?:arch(?:wing|[- ]?(?:gun|melee))|blueprints?|components?|crewshipweapons|gear|kitguns?|levelkeys|mech|melee(?:-.+)?|misc(?:items)?|moapets|pets?|primary(?:-.+)?|quests?|railjack|recipes?|resources?|secondary(?:-.+)?|sentinels?|skins|warframes?|weaponskins)$/i;

type RecipeStore = Record<string, RequirementRecipe[]>;
type LegacyRequirements = Record<string, { outputCatalogId: string; components: { catalogId: string; count: number }[] }>;
type LegacyProducts = { recipes: Array<{ id: string; outputItemId: string; components: { itemId: string; count: number }[] }> };
type ApprovedRecipes = Array<{ id: string; outputItemId: string; blueprintRequirements: Array<{ itemId: string }> }>;
type WfcdItem = { uniqueName: string; buildPrice?: number; buildTime?: number; buildQuantity?: number; consumeOnBuild?: boolean; components?: Array<{ uniqueName: string; itemCount: number }> };
type WikiRow = { Name?: string; Result?: string; InternalName?: string; Credits?: number; Time?: number; Parts?: Array<{ Name?: string; Count?: number; Type?: string; Cost?: WikiRow }> };
type Proposal = { context: string; classification: FoundryCandidateClassification; rationale?: string; url?: string };
type Candidate = { tuple: FoundryTuple; proposal: Proposal; sources: Array<{ dataset: string; locator: string }>; official?: ExportRecipe & { uniqueName: string }; plus?: ExportRecipe; wfcd?: WfcdItem; recipe?: RequirementRecipe };
type Lead = { blueprintId: string | null; outputItemId: string | null; dataset: string; locator: string; observation?: unknown };

const exclusions = new Map(ALL_EXCLUDED_BLUEPRINT_RECORDS.map((entry) => [pairKey(entry.blueprintId, entry.outputItemId), entry]));
const excludedContexts = {
    non_foundry_delivery_wrapper: "adversary-delivery", verified_retired_historical_recipe: "foundry-historical",
    direct_purchase_or_grant_no_recipe: "market-prebuilt", dry_dock_quest_repair: "dry-dock-quest-repair",
    unreleased_or_internal: "internal", modular_vendor_assembly: "modular-vendor-assembly",
} as const;

function propose(blueprintId: string, outputItemId: string): Proposal {
    const excluded = exclusions.get(pairKey(blueprintId, outputItemId));
    if (excluded) return { context: excludedContexts[excluded.classification], classification: excluded.classification, rationale: excluded.rationale, url: excluded.evidenceUrl };
    const wrapper = ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS.get(blueprintId);
    if (wrapper?.parentWeaponId === outputItemId) {
        if (wrapper.deliveryKind === "ergo-glast") {
            return { context: "vendor-prebuilt", classification: "direct_purchase_or_grant_no_recipe", url: wrapper.wikiUrl };
        }
        return { context: "adversary-delivery", classification: "non_foundry_delivery_wrapper", url: wrapper.wikiUrl };
    }
    const nonPlayable = getNonPlayableRecordInfo(blueprintId) ?? getNonPlayableRecordInfo(outputItemId);
    if (nonPlayable) return { context: "internal", classification: "unreleased_or_internal", rationale: nonPlayable.reason, url: nonPlayable.evidenceUrl };
    const system = classifyHiddenWorkbenchExportRecipe(blueprintId.slice("items:".length));
    if (system) return { context: system === "modular_vendor_assembly" ? "modular-vendor-assembly" : "system-workbench", classification: system };
    return { context: ORBITER, classification: "unresolved" };
}

/** Keep every legacy row in the diff, including the ones with no recipe blueprint. */
function compareBaseline(previous: RecipeStore, current: RecipeStore) {
    function index(store: RecipeStore) {
        const rows = new Map<string, Array<{ recipeId: string; fields: ReturnType<typeof foundryFields>; blueprints: RequirementRecipe["blueprints"] }>>();
        for (const recipes of Object.values(store)) for (const recipe of recipes) {
            for (const bp of recipe.blueprints.length ? recipe.blueprints : [{ itemId: null }]) {
                const key = JSON.stringify([bp.itemId, recipe.outputItemId, ORBITER]);
                const list = rows.get(key) ?? [];
                list.push({ recipeId: recipe.id, fields: foundryFields(bp.itemId ?? "", recipe), blueprints: recipe.blueprints });
                rows.set(key, list);
            }
        }
        return rows;
    }
    const before = index(previous), after = index(current);
    return Array.from(new Set([...before.keys(), ...after.keys()])).sort().flatMap(key => {
        const old = before.get(key) ?? [], next = after.get(key) ?? [];
        const fields = old.length === 1 && next.length === 1 ? differingFoundryFields(old[0]!.fields, next[0]!.fields) : [];
        if (old.length === 1 && next.length === 1 && fields.length === 0 && JSON.stringify(old[0]!.blueprints) === JSON.stringify(next[0]!.blueprints)) return [];
        return [{ key, change: old.length === 0 ? "added" : next.length === 0 ? "removed" : "changed", fields, before: old, after: next }];
    });
}

function validateProjections(store: RecipeStore, requirements: LegacyRequirements, products: LegacyProducts) {
    const issues: string[] = [];
    for (const [id, recipes] of Object.entries(store)) {
        const primary = [...recipes].sort((a, b) => (a.outputQuantity ?? Infinity) - (b.outputQuantity ?? Infinity) || a.id.localeCompare(b.id))[0];
        const parts = new Map<string, number>();
        if (primary) for (const part of [...primary.blueprints, ...primary.ingredients]) parts.set(part.itemId, (parts.get(part.itemId) ?? 0) + part.count);
        const actual = requirements[id];
        if (!actual || actual.outputCatalogId !== id || actual.components.length !== parts.size
            || new Set(actual.components.map(part => part.catalogId)).size !== parts.size
            || actual.components.some(part => parts.get(part.catalogId) !== part.count)) issues.push(`Legacy requirements drift: ${id}`);
    }
    for (const id of Object.keys(requirements)) if (!store[id]) issues.push(`Legacy requirements contain an extra output: ${id}`);
    for (const row of products.recipes) if (isNonFoundryOutputCatalogId(row.outputItemId) || row.components.some(part => isExcludedFoundryBlueprintId(part.itemId))) {
        issues.push(`WFCD input retained an excluded recipe: ${row.id}`);
    }
    return issues;
}

function main() {
    const current = generated<RecipeStore>(FORWARD);
    const before = baseline<RecipeStore>(FORWARD);
    const runtimeReverse = generated<Record<string, ReverseCraftingDependency[]>>(REVERSE);
    const requirements = generated<LegacyRequirements>(LEGACY_REQUIREMENTS);
    const products = generated<LegacyProducts>(WFCD_CRAFTING);
    const exports = loadFoundryRecipeExports();
    const mirrorRevision = json<{ sourceCommitSha: string }>(PLUS + ".last-sync.json").sourceCommitSha;
    const receipts = parseFoundryReceipts(json(RECEIPTS));
    const graphIssues = validateFoundryRecipeGraphInvariants({ recipesByOutput: current, catalog: FULL_CATALOG.recordsById, reverseDependencies: runtimeReverse });
    const storeIssues = validateProjections(current, requirements, products);
    const candidates = new Map<string, Candidate>();
    const knownBlueprints = new Set<string>();
    const knownOutputs = new Set<string>();
    const unresolvedRecipeLeads: Lead[] = [];
    const informationalObservations: Lead[] = [];
    function add(blueprintId: string, outputItemId: string, dataset: string, locator: string, explicit?: Proposal) {
        const proposal = explicit ?? propose(blueprintId, outputItemId);
        const tuple = { blueprintId, outputItemId, context: proposal.context };
        const key = foundryTupleKey(tuple);
        let row = candidates.get(key);
        if (!row) {
            row = { tuple, proposal, sources: [] };
            candidates.set(key, row);
            knownBlueprints.add(blueprintId);
            knownOutputs.add(outputItemId);
        }
        if (explicit && proposal.classification !== "unresolved") row.proposal = proposal;
        row.sources.push({ dataset, locator });
        return row;
    }
    for (const [path, row] of exports.official) add(`items:${path}`, `items:${row.resultType}`, "de-official", path).official = row;
    for (const [path, row] of Object.entries(exports.plus)) add(`items:${path}`, `items:${row.resultType}`, "public-export-plus", path).plus = row;
    for (const record of ALL_EXCLUDED_BLUEPRINT_RECORDS) add(record.blueprintId, record.outputItemId, "recipe-exclusion-policy", record.evidenceLocator);
    for (const [id, wrapper] of ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS) add(id, wrapper.parentWeaponId, "adversary-wrapper-registry", id);
    for (const [store, dataset] of [[before, `${BASELINE}:${FORWARD}`], [current, FORWARD]] as const) {
        for (const rows of Object.values(store)) for (const recipe of rows) {
            if (!recipe.blueprints.length) {
                if (store === current) unresolvedRecipeLeads.push({ blueprintId: null, outputItemId: recipe.outputItemId, dataset, locator: recipe.id, observation: recipe });
                else informationalObservations.push({ blueprintId: null, outputItemId: recipe.outputItemId, dataset, locator: recipe.id, observation: recipe });
            }
            for (const blueprint of recipe.blueprints) {
                if (store === current) add(blueprint.itemId, recipe.outputItemId, dataset, recipe.id, { context: ORBITER, classification: "verified_foundry_recipe" }).recipe = recipe;
                else add(blueprint.itemId, recipe.outputItemId, dataset, recipe.id);
            }
        }
    }
    function observeInputs(outputItemId: string, inputs: Iterable<string>, dataset: string, locator: string, wfcd?: WfcdItem) {
        let found = false;
        for (const id of inputs) {
            if (!knownBlueprints.has(id) && !idIsBlueprint(id)) continue;
            const candidate = add(id, outputItemId, dataset, locator);
            if (wfcd) candidate.wfcd = wfcd;
            found = true;
        }
        if (!found) {
            if (dataset === FORWARD || dataset === APPROVED) unresolvedRecipeLeads.push({ blueprintId: null, outputItemId, dataset, locator });
            else informationalObservations.push({ blueprintId: null, outputItemId, dataset, locator });
        }
    }
    for (const [source, dataset] of [[products, WFCD_CRAFTING], [baseline<LegacyProducts>(WFCD_CRAFTING), `${BASELINE}:${WFCD_CRAFTING}`]] as const) {
        for (const row of source.recipes) observeInputs(row.outputItemId, row.components.map(part => part.itemId), dataset, row.id);
    }
    for (const [source, dataset] of [[requirements, LEGACY_REQUIREMENTS], [baseline<LegacyRequirements>(LEGACY_REQUIREMENTS), `${BASELINE}:${LEGACY_REQUIREMENTS}`]] as const) {
        for (const [key, row] of Object.entries(source)) observeInputs(row.outputCatalogId, row.components.map(part => part.catalogId), dataset, key);
    }
    for (const row of generated<ApprovedRecipes>(APPROVED)) observeInputs(row.outputItemId, row.blueprintRequirements.map(bp => bp.itemId), APPROVED, row.id);
    const allItems = json<WfcdItem[]>(WFCD + "All.json");
    for (const item of allItems) {
        const id = exactId(item.uniqueName);
        if (!id || !(item.components?.length || item.buildPrice !== undefined || item.buildTime !== undefined || item.buildQuantity !== undefined || item.consumeOnBuild !== undefined || idIsBlueprint(id))) continue;
        if (knownBlueprints.has(id) && !item.components?.length && item.buildPrice === undefined && item.buildTime === undefined) continue;
        observeInputs(id, (item.components ?? []).flatMap(part => exactId(part.uniqueName) ?? []), "wfcd:All.json", item.uniqueName, item);
    }
    for (const [section, entries] of Object.entries(generated<Record<string, Record<string, WikiRow>>>(WIKI))) {
        function observeWiki(row: WikiRow, locator: string) {
            const blueprintId = exactId(row.InternalName);
            const outputItemId = exactId(row.Result);
            if (blueprintId && outputItemId) add(blueprintId, outputItemId, WIKI, locator);
            else informationalObservations.push({ blueprintId, outputItemId, dataset: WIKI, locator, observation: row });
            for (const [index, part] of (row.Parts ?? []).entries()) if (part.Cost) observeWiki(part.Cost, `${locator}.Parts[${index + 1}].Cost`);
        }
        for (const [label, row] of Object.entries(entries)) observeWiki(row, `${section}[${JSON.stringify(label)}]`);
    }
    for (const record of Object.values(FULL_CATALOG.recordsById)) {
        if (record.source !== "items" || !(record.categories.some(category => CATALOG_SCOPE.test(category)) || /\/ShipFeatureItems\/|\/Restoratives\/|\/Keys\/|\/ShipDecos\/|Blueprint$/i.test(record.path))) continue;
        if (knownBlueprints.has(record.id) || knownOutputs.has(record.id)) continue;
        const blueprint = idIsBlueprint(record.id) || / Blueprint$/i.test(record.displayName) || record.categories.some(category => /^blueprints?$/i.test(category));
        informationalObservations.push({ blueprintId: blueprint ? record.id : null, outputItemId: blueprint ? null : record.id, dataset: "FULL_CATALOG", locator: record.id });
    }
    for (const receipt of receipts.values()) {
        if (!candidates.has(foundryTupleKey(receipt))) {
            // A distinct supplied context is never accepted by borrowing another context's data.
            add(receipt.blueprintId, receipt.outputItemId, "independent-receipts", receipt.reviewer, { context: receipt.context, classification: "unresolved" });
        }
    }

    const counts: Partial<Record<FoundryCandidateClassification, number>> = {};
    const proposed: Partial<Record<FoundryCandidateClassification, number>> = {};
    const statuses: Record<string, number> = {};
    const provenanceTiers: Record<string, number> = {};
    const sourceDisagreements: Record<string, number> = {};
    let materialMismatches = 0;
    const entries = Array.from(candidates).sort(([a], [b]) => a.localeCompare(b)).map(([key, { tuple, proposal, sources, official, plus, wfcd, recipe }]) => {
        const viewExport = (row: ExportRecipe | undefined) => row?.ingredients?.length && typeof row.consumeOnUse === "boolean"
            ? exportFoundryFields(tuple.blueprintId, row) : undefined;
        const primary = viewExport(official), mirror = viewExport(plus);
        const actual = recipe ? foundryFields(tuple.blueprintId, recipe) : undefined;
        const passB = verifyFoundryEvidence({ tuple, proposal: proposal.classification, recipe, exportFields: primary ?? mirror, receipts });
        const approvedPlusCephalon = Boolean(
            recipe && actual && !official && plus && passB.status === "reviewed"
            && tuple.blueprintId === "items:/Lotus/Types/Recipes/Railjack/RailjackCephalonBlueprint"
            && tuple.outputItemId === "items:/Lotus/Types/Items/ShipFeatureItems/RailjackCephalonShipFeatureItem"
            && tuple.context === ORBITER
            && differingFoundryFields(actual, exportFoundryFields(tuple.blueprintId, plus)).length === 0,
        );
        const againstOfficial = recipe
            ? (approvedPlusCephalon ? [] : verifyOfficialFoundryProjection(tuple, recipe, official))
            : null;
        if (againstOfficial?.length) materialMismatches++;
        const mirrorDifferences = primary && mirror ? differingFoundryFields(primary, mirror) : null;
        const wfcdDifferences: string[] = [];
        if (wfcd && actual) {
            const wfcdQuantity = wfcd.buildQuantity;
            if (wfcdQuantity !== undefined && wfcdQuantity !== actual.outputQuantity) wfcdDifferences.push("outputQuantity");
            if (wfcd.buildPrice !== undefined && wfcd.buildPrice !== actual.buildCredits) wfcdDifferences.push("buildCredits");
            if (wfcd.buildTime !== undefined && wfcd.buildTime !== actual.buildTimeSeconds) wfcdDifferences.push("buildTimeSeconds");
            if (typeof wfcd.consumeOnBuild === "boolean" && (wfcd.consumeOnBuild ? "consumed" : "reusable") !== actual.consumption) wfcdDifferences.push("consumption");
            const summed = new Map<string, number>();
            for (const part of wfcd.components ?? []) {
                const id = `items:${part.uniqueName}`;
                summed.set(id, (summed.get(id) ?? 0) + part.itemCount);
            }
            if (summed.get(tuple.blueprintId) !== actual.blueprintCount) wfcdDifferences.push("blueprintCount");
            summed.delete(tuple.blueprintId);
            if (summed.size !== actual.ingredients.length || actual.ingredients.some(part => summed.get(part.itemId) !== part.count)) wfcdDifferences.push("ingredients");
        }
        for (const [source, fields] of [["Plus", mirrorDifferences], ["WFCD", wfcdDifferences]] as const) {
            if (fields?.length) sourceDisagreements[source] = (sourceDisagreements[source] ?? 0) + 1;
        }
        const receipt = receipts.get(key);
        const manifestVerified = !receipt && proposal.classification === "verified_foundry_recipe" && againstOfficial?.length === 0;
        const dispositionEvidence = !receipt && !recipe ? getFoundryDispositionEvidence({
            tuple, classification: proposal.classification, official, mirror: plus, officialSource: exports.pin, mirrorRevision,
        }) : null;
        const bounded = !recipe && !official && proposal.classification === "unresolved" && isBoundedFoundryConflict(tuple, receipt);
        const tier = approvedPlusCephalon ? "published-plus-disputed-credits"
            : passB.status === "reviewed" ? "independent-corroborated"
            : manifestVerified ? "de-official-manifest-verified"
            : dispositionEvidence ? "source-backed-disposition"
            : bounded ? "bounded-quest-conflict" : "unreviewed";
        const classification = manifestVerified || dispositionEvidence ? proposal.classification : passB.classification;
        counts[classification] = (counts[classification] ?? 0) + 1;
        proposed[proposal.classification] = (proposed[proposal.classification] ?? 0) + 1;
        statuses[passB.status] = (statuses[passB.status] ?? 0) + 1;
        provenanceTiers[tier] = (provenanceTiers[tier] ?? 0) + 1;
        return {
            key, ...tuple, sources, proposal, classification, provenanceTier: tier,
            passA: { recipeId: recipe?.id ?? null, actual, againstOfficial, mirrorDifferences, wfcdDifferences },
            passB, ...(receipt ? { receipt } : {}), ...(dispositionEvidence ? { dispositionEvidence } : {}),
        };
    });

    const compactRoutes = generated<{ sourcePool: string[]; byCatalogId: Record<string, number[]> }>("acquisition-route-sources.v2.auto.json");
    const routeSources = (id: string) => (compactRoutes.byCatalogId[id] ?? []).map(index => compactRoutes.sourcePool[index]);
    const airSupportSources = routeSources("items:/Lotus/Types/StoreItems/Consumables/LisetAirSupportHundredBlueprint");
    if (!airSupportSources.includes("data:clan/tenno-lab") || airSupportSources.includes("data:foundry/air-support-blueprint")) storeIssues.push("100× Air Support blueprint has the wrong acquisition route.");
    for (const entry of ALL_EXCLUDED_BLUEPRINT_RECORDS) if (entry.classification === "unreleased_or_internal" && entry.blueprintId.includes("/HundredTeam") && routeSources(entry.blueprintId).length) {
        storeIssues.push(`Unreleased 50× restore still has an acquisition route: ${entry.blueprintId}`);
    }

    const changes = compareBaseline(before, current);
    const sync = (dir: string, file: string) => ({ ...json<{ sourceCommitSha: string; syncedAt: string }>(dir + ".last-sync.json"), sha256: digest(dir + file) });
    const summary = {
        schemaVersion: 5,
        baseline: { commit: BASELINE, deployedBuildId: BASELINE.slice(0, 7), sha256: sha256(baselineBytes(FORWARD)) },
        sources: {
            official: exports.pin,
            plus: sync(PLUS, "ExportRecipes.json"),
            wfcd: sync(WFCD, "All.json"),
            legacyWiki: { dataset: WIKI, sha256: digest(GENERATED + WIKI), interpretation: "Raw leads only: label equality is not an exact identity." },
            receipts: { path: RECEIPTS, sha256: digest(RECEIPTS), count: receipts.size },
        },
        candidateGraph: {
            outputs: Object.keys(current).length,
            recipes: Object.values(current).reduce((sum, rows) => sum + rows.length, 0),
            reverseIdentities: Object.keys(runtimeReverse).length,
            recipeSha256: digest(GENERATED + FORWARD),
            reverseSha256: digest(GENERATED + REVERSE),
        },
        exactTuples: candidates.size,
        unresolvedRecipeLeads: unresolvedRecipeLeads.length,
        informationalSourceObservations: informationalObservations.length,
        proposedClassifications: proposed,
        classifications: counts,
        passB: statuses,
        provenanceTiers,
        prerequisites: "Recipe-specific evidence is recorded only where sourced. Manifest material parity does not attest prerequisites.",
        graphIssues: graphIssues.length,
        storeIssues: storeIssues.length,
        materialMismatches,
        sourceDisagreements,
        baselineDiff: Object.fromEntries(["added", "removed", "changed"].map(change => [change, changes.filter(row => row.change === change).length])),
        blockingUnresolved: provenanceTiers.unreviewed ?? 0,
        boundedExceptions: entries.filter(entry => entry.provenanceTier === "bounded-quest-conflict")
            .map(entry => ({ key: entry.key, note: entry.receipt?.note })),
        unresolvedReceipts: entries.filter(entry => entry.provenanceTier === "unreviewed")
            .map(entry => ({ key: entry.key, issues: entry.passB.issues })),
    };
    if (!process.argv.includes("--no-ledger")) {
        mkdirSync(new URL(LEDGER, ROOT), { recursive: true });
        writeFileSync(new URL(LEDGER + "summary.v1.json", ROOT), JSON.stringify(summary, null, 2) + "\n");
        writeFileSync(new URL(LEDGER + "baseline-material-diff.v1.json", ROOT), JSON.stringify({ baseline: summary.baseline, entries: changes }, null, 2) + "\n");
        writeFileSync(new URL(LEDGER + "universe-verification-ledger.v1.json.gz", ROOT), gzipSync(JSON.stringify({ summary, entries, unresolvedRecipeLeads, informationalSourceObservations: informationalObservations, graphIssues, storeIssues })));
    }
    console.log(JSON.stringify(summary, null, 2));
    if (storeIssues.length) console.error(storeIssues.join("\n"));
    if (graphIssues.length || storeIssues.length || materialMismatches || summary.blockingUnresolved || unresolvedRecipeLeads.length) {
        console.error("Foundry release blocked. See unresolved exact tuples, manifest differences, and source leads in the ledger.");
        process.exitCode = 1;
    }
}

main();
