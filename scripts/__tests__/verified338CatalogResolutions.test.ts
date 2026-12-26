import { readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { SOURCE_INDEX } from "../../src/catalog/sources/sourceCatalog";
import { CURATED_SOURCES } from "../../src/catalog/sources/curatedSources";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { isDeclaredQuarantinedHoldPath, resolveVerifiedTradability } from "../../src/domain/catalog/unreleasedCatalogRecords";
import { AcquisitionRouteSchema, type AcquisitionRoute, type NormalizedAcquisitionRouteDataset } from "../../src/domain/items/normalizedFarmingData";
import { wikiVendorListingLocator, wikiVendorTableId } from "../../src/domain/items/wikiVendorOfferFacts";
import type { OpportunityRecord } from "../buildAcquisitionVerificationLedgers";
import { PR } from "../../src/domain/ids/prereqIds";
import {
    appendAcquiredEquipmentUnlocks,
    appendFalseProfitBlueprintOffers,
    appendPatchDocumentedPayouts,
    appendPrimeLegendsExtractorBlueprintOffers,
    appendSentinelDefaultWeapons,
    readPinnedPatchLogs,
    type IndependentOpportunityOccurrence,
    type OccurrenceCost,
} from "../buildIndependentSourcesToItemsInventory";
import { loadOnlineAcquisitionCorpus, OnlineAcquisitionCorpus } from "../lib/onlineAcquisitionCorpus";
import { buildDeimosSurfaceResourceRoutes } from "../lib/deimosSurfaceResources";
import { buildKahlStockRoutes } from "../lib/kahlStockRoutes";
import { buildNetracellLanthorn } from "../lib/netracellLanthorn";
import { resolvePassBHistoricalEvidence, ST_JUDE_2026_TILTIFY_CLOSURE } from "../lib/passBRetiredAndExcerpts";
import { buildMilestone4AcquisitionRoutes, buildMilestone4IngredientRoutes } from "../lib/milestone4AcquisitionRoutes";
import { reconcileVerifiedPrimaryPayoutRoutes } from "../lib/verifiedPrimaryPayoutRoutes";
import { FERGOLYTE } from "../lib/nokkoBlueprints";
import { bindPassBRouteOpportunities, passBOpportunitySourceKey } from "../lib/passBRouteOpportunityBridge";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import type { OfficialRow } from "../lib/officialDropTables";
import { buildRuntimeAcquisitionDispositions } from "../lib/reconcileCatalogAcquisitionCoverage";
import { buildVerifiedCatalogSupplementRoutes, enrichPrimaryVendorAndBaroRouteCosts } from "../lib/verified338CatalogResolutions";

const ROOT = process.cwd();

function readJson<T>(relPath: string): T {
    const abs = path.join(ROOT, relPath);
    const raw = abs.endsWith(".gz")
        ? gunzipSync(readFileSync(abs)).toString("utf8")
        : readFileSync(abs, "utf8");
    return JSON.parse(raw) as T;
}

const BANNED_PLACEHOLDER_RE =
    /(?:verified-unproven|\bgameplay-unverified\b|\brecent-update\b|\bspecial gameplay\b|\bspecial acquisition\b|\bno direct drop(?: table route)? verified\b|\bpossibly from events\b|\bassumed\b)/i;
const BANNED_URL_RE =
    /(?:github\.com\/Appl3Tree\/Tenno-Hub|github\.com\/WFCD\/|warplantool\.com|^https?:\/\/(?:wiki\.warframe\.com|warframe\.fandom\.com|www\.warframe\.com)\/?$)/i;

describe("verified338CatalogResolutions & buildRuntimeAcquisitionDispositions", () => {
    const allItemsBytes = readFileSync(path.join(ROOT, "external/warframe-items/raw/All.json"));
    const allItemsRaw = JSON.parse(allItemsBytes.toString("utf8")) as unknown[];
    const exportSyndicatesRaw = readJson<Record<string, unknown>>(
        "external/warframe-public-export-plus/raw/ExportSyndicates.json",
    );
    const exportRecipesRaw = readJson<Record<string, unknown>>(
        "external/warframe-public-export-plus/raw/ExportRecipes.json",
    );
    const official = readJson<{ sha256: string; rows: OfficialRow[] }>(
        "scripts/data/official-drop-rows.v1.json.gz",
    );
    const remainingLedger = readJson<{
        entries: Array<{ itemId: string; name: string; disposition: string; reason: string; evidenceUrl: string }>;
    }>("scripts/data/acquisition-overhaul/baseline-338-reopened-ids.v1.json");
    const relicVaultStatus = readJson<{ vaulted: string[]; baro: string[] }>(
        "src/data/_generated/relic-vault-status.v1.auto.json",
    );
    const prodDataset = readJson<NormalizedAcquisitionRouteDataset>(
        "public/data/acquisition-routes.v2.auto.json.gz",
    );
    function baseRoutes() {
        return prodDataset.acquisitionRoutes.filter((r) => !r.id.startsWith("route:verified-")
            && !r.id.startsWith("route:supplement/") && !r.id.startsWith("route:syndicate-vendor/"))
            .map(r => r.sourceKind === "vendor" || r.sourceKind === "nightwave" ? { ...r } : r);
    }
    const baseProdRoutes = baseRoutes();
    const knownSourceIds = new Set([...Object.keys(SOURCE_INDEX), ...CURATED_SOURCES.map(source => source.id)]);

    const supplementFromEmpty = buildVerifiedCatalogSupplementRoutes({
        knownSourceIds,
        existingRoutes: [],
        catalogById: FULL_CATALOG.recordsById,
        allItemsRaw,
        exportSyndicatesRaw,
        exportRecipesRaw,
        officialRows: official.rows,
        officialSha256: official.sha256,
    });

    const supplementOnProd = buildVerifiedCatalogSupplementRoutes({
        knownSourceIds,
        existingRoutes: baseProdRoutes,
        catalogById: FULL_CATALOG.recordsById,
        allItemsRaw,
        exportSyndicatesRaw,
        exportRecipesRaw,
        officialRows: official.rows,
        officialSha256: official.sha256,
    });

    const idempotentOnRebuiltProd = buildVerifiedCatalogSupplementRoutes({
        knownSourceIds,
        existingRoutes: [...baseProdRoutes, ...supplementOnProd].map(r => ({ ...r })),
        catalogById: FULL_CATALOG.recordsById,
        allItemsRaw,
        exportSyndicatesRaw,
        exportRecipesRaw,
        officialRows: official.rows,
        officialSha256: official.sha256,
    });

    it("binds all 19 independent landscape, trade, Market, chest and Honors opportunities exactly once", () => {
        const { occurrences } = readJson<{ occurrences: IndependentOpportunityOccurrence[] }>("scripts/data/acquisition-verification/independent-sources-to-items.v1.json.gz");
        const { opportunities } = readJson<{ opportunities: OpportunityRecord[] }>("scripts/data/acquisition-verification/opportunities.v1.json.gz");
        const select: Readonly<Record<string, (occurrence: IndependentOpportunityOccurrence) => boolean>> = {
            LandscapeContainerPickups: () => true,
            EntratiTokenTrades: () => true,
            GreaterLensMarket: () => true,
            AcrithisFixedOffers: occ => occ.rawReward === "Kuva",
            AspirantZorbaOffers: occ => occ.rawReward === "Kuva",
            IcebindCrestedChestGrant: () => true,
            NamedEquipmentOffers: occ => occ.rawReward === "Umbra Forma Blueprint",
        };
        const observed = occurrences.filter(occ => select[occ.section]?.(occ) && occ.resolutionStatus === "resolved_exact" && !occ.duplicateOfOccurrenceId);
        expect(observed).toHaveLength(19);
        const rows = new Map(observed.map(occ => [occ.occurrenceId, occ]));
        const expected = new Map(opportunities.filter(opp => rows.has(opp.opportunityId.slice(4))).map(opp => [opp.opportunityId, opp]));
        const catalog = Object.fromEntries(observed.map(occ => [occ.canonicalId!, FULL_CATALOG.recordsById[occ.canonicalId as keyof typeof FULL_CATALOG.recordsById]]));
        const sameSourceProjections = prodDataset.acquisitionRoutes.filter(route => route.sourceId === "data:container/fortuna/resource-containers"
            || route.id === "route:wiki/greater-focus-lens-market" || route.rewardAlias.value === "Riven Splicer" && route.sourceId === "data:activity/the-icebind");
        const generated = [
            ...structuredClone(sameSourceProjections),
            ...buildDeimosSurfaceResourceRoutes(catalog),
            ...buildMilestone4IngredientRoutes(catalog),
            ...buildMilestone4AcquisitionRoutes(catalog),
            ...supplementFromEmpty.filter(route => route.rewardAlias.value === "Umbra Forma Blueprint" && route.sourceId === "data:vendor/steel-path/teshin"
                || route.rewardAlias.value === "Kuva" && ["data:vendor/duviri/acrithis", "data:vendor/relay/aspirant-zorba"].includes(route.sourceId)),
        ];
        reconcileVerifiedPrimaryPayoutRoutes(generated, loadOnlineAcquisitionCorpus());
        for (const occ of observed) {
            const key = `opp:${occ.occurrenceId}`;
            const opportunity = expected.get(key)!;
            const matching = generated.filter(route => route.rewardItemId === occ.canonicalId && route.sourceId === occ.sourceId);
            // Acrithis also sells a different Kuva pack for Pathos Clamps; do
            // not conflate it with the exchange at The Hex progression gate.
            const exact = matching.filter(route => occ.section !== "AcrithisFixedOffers" || route.quantityMin === 14_000);
            expect(exact, key).toHaveLength(1);
            expect(exact[0]?.evidence.some(ev => ev.sourceUrl?.includes("?oldid=") && ev.locator), key).toBe(true);
            expect(bindPassBRouteOpportunities(occ.canonicalId!, [{ ...opportunity, matchedProductionRouteIds: [] }], rows, matching, id => id), key)
                .toEqual([{ routeId: exact[0]!.id, opportunityIds: [key], kind: "single" }]);
        }
    });

    it("binds the named activities, equipment grants and archived payouts to one route per exact slot", () => {
        const { occurrences } = readJson<{ occurrences: IndependentOpportunityOccurrence[] }>("scripts/data/acquisition-verification/independent-sources-to-items.v1.json.gz");
        const { opportunities } = readJson<{ opportunities: OpportunityRecord[] }>("scripts/data/acquisition-verification/opportunities.v1.json.gz");
        const sections: Readonly<Record<string, true>> = {
            FassResidueDeposits: true, EternaAdversaryDrops: true, EternaMarketPack: true, QuinnBountyQuills: true, MelicaCachePayouts: true,
            NetracellCofferGrants: true, BreakNarmerChallengeStock: true, KuvaHarvestRewards: true, ShrineDefensePearls: true,
            DogDaysMissionPearls: true, AmirFablesOffers: true, DailyTributeFirstBlueprints: true, EquipmentUnlockGrants: true,
            LandingCraftAirSupportUnlocks: true, CommunityCampaignPayouts: true,
        };
        const selected = occurrences.filter(occ => occ.resolutionStatus === "resolved_exact" && !occ.duplicateOfOccurrenceId
            && (sections[occ.section] || occ.section === "DocumentedActivityPayouts" && occ.rawReward !== "Hive-Drowned Core"
                || occ.section === "SteelEssenceActivities" && occ.sourceId === "data:activity/steel-path/perita-commandeered"
                || occ.section === "JunctionTaskRewards" && (occ.sourceId === "data:junction/task/phobos/refine-relic" || occ.sourceId === "data:junction/task/mars/complete-quest")
                || occ.section === "InvasionBattlePay" && occ.rawReward === "Snipetron Vandal Blueprint"
                || occ.section === "HunhowTalentOffers" && occ.rawReward === "Pride Blade Blueprint"
                || occ.section === "SentinelDefaultWeapons" && occ.rawReward === "Prisma Burst Laser"
                || occ.section === "ArchivedPersonalPayouts" && (occ.sourceId === "data:events/pyrus-project" || occ.rawReward === "Nezha Blueprint")
                || occ.section === "ArchivedOperationPayouts" && (occ.rawReward === "Nitain Extract" || occ.rawReward === "OpLink")));
        const rows = new Map(selected.map(occ => [occ.occurrenceId, occ.section === "CommunityCampaignPayouts"
            ? { ...occ, availability: "retired" as const, patchSource: ST_JUDE_2026_TILTIFY_CLOSURE } : occ]));
        const audited = opportunities.filter(opp => rows.has(opp.opportunityId.slice(4)));
        const routes = [...baseProdRoutes.filter(route => route.sourceId !== "data:additionalitembyavatar/entrati-netracell-coffer"
                && route.sourceId !== "data:activity/kahl-garrison/break-narmer"), ...supplementOnProd,
            ...buildKahlStockRoutes(FULL_CATALOG.recordsById), buildNetracellLanthorn(official.rows, FULL_CATALOG.recordsById, SOURCE_INDEX).route];
        expect(audited).toHaveLength(55);
        const missing: string[] = [];
        for (const [item, opps] of Map.groupBy(audited, opp => opp.entryId)) {
            const itemRoutes = routes.filter(route => route.rewardItemId === item);
            const projected = opps.map(opp => ({ ...opp, matchedProductionRouteIds: [],
                availability: rows.get(opp.opportunityId.slice(4))!.section === "CommunityCampaignPayouts" ? "retired" as const : opp.availability }));
            const bindings = bindPassBRouteOpportunities(item, projected, rows, itemRoutes, id => id);
            for (const opp of projected) if (bindings.filter(binding => binding.opportunityIds.includes(opp.opportunityId)).length !== 1) {
                missing.push(`${opp.opportunityId}: ${opp.rewardLabel} (${opp.sourceId})`);
            }
        }
        expect(missing).toEqual([]);
    });

    it("ships separate, pinned Dog Days missions, difficulty tiers, and one-time Junction tasks", () => {
        const routes = [...baseProdRoutes, ...supplementOnProd];
        const forReward = (leaf: string, sourceId: string) => routes.filter(r => r.rewardItemId.endsWith(`/${leaf}`) && r.sourceId === sourceId);
        const pearls = forReward("WaterFightBucks", "data:events/dog-days");
        expect(pearls.map(r => [r.context.stageLabel, r.quantityMin, r.quantityMax]).sort()).toEqual([
            ["Assisted kill in Dog Days mission 4", 1, 1],
            ["Complete Dog Days mission 1", 10, 10], ["Complete Dog Days mission 2", 20, 20],
            ["Complete Dog Days mission 3", 30, 30], ["Complete Dog Days mission 4", 30, 30],
            ["Personal kill in Dog Days mission 4", 2, 2],
        ]);
        for (const route of pearls) {
            expect(route).toMatchObject({ sourceKind: "event", costs: [], context: { isEvent: true },
                chance: { kind: "known", value: 1, semantics: "guaranteed" },
                evidence: expect.arrayContaining([expect.objectContaining({ locator: "Dog Days#Offerings", sourceRevision: "revid:2827167" })]) });
        }
        for (const [leaf, sourceId, normal, steel] of [
            ["ZarimanDogTagBounty", "data:zariman/quinn-bounties", [1, 5], [2, 8]],
            ["ShrineFragment", "data:activity/cetus/shrine-defense", [14, 18], [20, 24]],
        ] as const) {
            const payouts = forReward(leaf, sourceId).sort((a, b) => a.quantityMin! - b.quantityMin!);
            expect(payouts.map(r => [r.context.variant, r.quantityMin, r.quantityMax])).toEqual([["Normal", ...normal], ["Steel Path", ...steel]]);
            expect(payouts[0]?.prerequisites.some(p => p.id === PR.ACTIVITY_STEEL_PATH)).toBe(false);
            expect(payouts[1]?.prerequisites).toContainEqual({ kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH });
        }
        for (const [leaf, sourceId, count, task] of [
            ["Salvage", "data:junction/task/phobos/refine-relic", 1_000, "ExportRegions.json#MarsToPhobosJunction.challenges[0]"],
            ["VoidProjectionFeatureItem", "data:junction/task/mars/complete-quest", 1, "ExportRegions.json#EarthToMarsJunction.challenges[0]"],
        ] as const) {
            expect(forReward(leaf, sourceId)).toEqual([expect.objectContaining({
                sourceKind: "other", repeatability: "one-time", quantityMin: count, quantityMax: count,
                evidence: expect.arrayContaining([expect.objectContaining({ source: "public-export", locator: task })]),
            })]);
        }
    });

    it("grants each sentinel weapon with its exact parent, and keeps the canonical Macak Cred offer", () => {
        const routes = [...baseProdRoutes, ...supplementOnProd];
        for (const [itemId, parent] of [
            ["items:/Lotus/Types/Sentinels/SentinelWeapons/PrismaBurstLaserPistol", "PrismaShadePowerSuit"],
            ["items:/Lotus/Types/Friendly/Pets/MoaPets/MoaPetComponents/HextraWeapon", "RadarPowerSuit"],
        ] as const) {
            const path = `/Lotus/Types/Sentinels/SentinelPowersuits/${parent}`;
            expect(routes.filter(route => route.rewardItemId === itemId && route.sourceId === "data:sentinel/inherent")).toEqual([
                expect.objectContaining({ sourceKind: "other", inputs: [], quantityMin: 1,
                    prerequisites: [{ kind: "item-balance", id: `items:${path}`, minimum: 1 }],
                    evidence: expect.arrayContaining([expect.objectContaining({ source: "public-export", recordPath: path,
                        locator: `ExportSentinels.json#${path}.defaultWeapon`, field: `defaultWeapon: ${itemId.slice("items:".length)}` })]),
                }),
            ]);
        }
        const helmet = routes.find(route => route.rewardItemId === "items:/Lotus/Types/Recipes/Helmets/MonkeyKingAltBHelmetBlueprint"
            && route.sourceId === "data:nightwave/cred-offerings");
        expect(helmet).toMatchObject({ costs: [{ currencyId: "currency:nightwave-cred", amount: 35 }],
            evidence: expect.arrayContaining([expect.objectContaining({ locator: "Nightwave/Offerings#Alternate_Helmets_Blueprints_(35_each)",
                sourceRevision: "revid:2827162" })]) });
    });

    it("ships the Omni only as the one-time Archwing gear grant", () => {
        const rewardItemId = "items:/Lotus/Types/Restoratives/Consumable/RepairTool";
        expect([...baseProdRoutes, ...supplementOnProd].filter(route => route.rewardItemId === rewardItemId)).toEqual([
            expect.objectContaining({ sourceId: "data:quest/the-archwing", sourceKind: "quest", repeatability: "one-time", availability: "available",
                quantityMin: 1, quantityMax: 1, inputs: [], costs: [], prerequisites: [{ kind: "quest", id: PR.ARCHWING }],
                evidence: expect.arrayContaining([expect.objectContaining({ sourceRevision: "revid:2675252", field: expect.stringContaining("Archwing Quest completion required") })]),
            }),
        ]);
    });

    it.each([
        ["AdvancedResourceDrone", "Titan Extractor Prime Blueprint", "Ember Prime", "Frost Prime"],
        ["AdvancedUcResourceDrone", "Distilling Extractor Prime Blueprint", "Mag Prime", "Rhino Prime"],
    ])("preserves %s blueprint delivery in exact Prime Legends packs", (drone, reward, first, second) => {
        const path = `/Lotus/Types/Recipes/Drones/${drone}Blueprint`;
        const routes = [...baseProdRoutes, ...supplementOnProd].filter(route => route.rewardItemId === `items:${path}`);
        expect(routes.map(route => route.context.stageLabel).sort()).toEqual([
            `${first} Accessories Pack`, `${first} Complete Pack`, `${second} Accessories Pack`, `${second} Complete Pack`,
        ]);
        for (const route of routes) {
            expect(route).toMatchObject({
                sourceId: "data:vendor/relay/varzia", sourceKind: "vendor", availability: "available",
                quantityMin: 1, quantityMax: 1, costsDisposition: "unknown", costs: [], rewardAlias: { value: reward }, context: { variant: "Prime Legends" },
                evidence: expect.arrayContaining([expect.objectContaining({ locator: "Prime Legends#Varzia", sourceRevision: "revid:2835000" }),
                    expect.objectContaining({ source: "public-export", locator: `ExportRecipes.json#${path}.resultType` })]),
            });
            expect(classifyRouteAvailability(route)).toBe("permanent");
        }
    });

    it.each([["Small", "Humble", 1_000], ["Medium", "Faithful", 10_000], ["Large", "Passionate", 100_000]])(
        "ships one independently corroborated retired %s blueprint offer, not a current sale or a crafting price", (tier, name, amount) => {
            const gamePath = `/Lotus/Types/StoreItems/Consumables/Restoratives/CreditChip${tier}Blueprint`;
            const canonicalId = `items:${gamePath}`;
            const displayName = `${name} Void Offering Blueprint`;
            const routes = [...baseProdRoutes, ...supplementOnProd].filter(route => route.rewardItemId === canonicalId);
            expect(routes).toEqual([expect.objectContaining({ sourceId: "data:market/credits", sourceKind: "market", availability: "retired",
                rewardAlias: expect.objectContaining({ value: displayName }), quantityMin: 1, quantityMax: 1,
                costs: [{ currencyId: "currency:credits", amount }],
                context: expect.objectContaining({ availabilityWindow: "Operation: False Profit (retired)" }),
            })]);
            const proof = resolvePassBHistoricalEvidence({ canonicalId, gamePath, displayName }, routes[0]!, loadOnlineAcquisitionCorpus());
            expect(proof?.distribution).toMatchObject({ permanentUrl: "https://www.warframe.com/en/news/operation-false-profit-0" });
            expect(proof?.retirement?.excerpt).toContain("rather than individual charges");
        },
    );

    it("binds every recovered source occurrence to exactly one shipped route and no extras", () => {
        const corpus = loadOnlineAcquisitionCorpus();
        const exportData = <T>(name: string) => readJson<T>(`external/warframe-public-export-plus/raw/${name}.json`);
        const dict = exportData<Record<string, string>>("dict.en");
        const gear = exportData<Parameters<typeof appendFalseProfitBlueprintOffers>[3]>("ExportGear");
        const resolvePath = (path: string) => {
            const canonicalId = `items:${path}`;
            return { canonicalId, candidateIds: [canonicalId], resolutionStatus: "resolved_exact" as const, resolutionNote: "Exact Lotus path" };
        };
        const resolver = { resolvePath };
        const recipes = exportRecipesRaw as Parameters<typeof appendPrimeLegendsExtractorBlueprintOffers>[3];
        const occurrences: IndependentOpportunityOccurrence[] = [];
        appendPrimeLegendsExtractorBlueprintOffers(occurrences, corpus, readPinnedPatchLogs(ROOT), recipes,
            exportData<Parameters<typeof appendPrimeLegendsExtractorBlueprintOffers>[4]>("ExportDrones"), dict, resolver);
        appendFalseProfitBlueprintOffers(occurrences, corpus, recipes, gear, dict, resolver);
        appendAcquiredEquipmentUnlocks(occurrences, corpus, gear, dict, resolver);
        appendSentinelDefaultWeapons(occurrences, corpus,
            exportData<Parameters<typeof appendSentinelDefaultWeapons>[2]>("ExportSentinels"),
            exportData<Parameters<typeof appendSentinelDefaultWeapons>[3]>("ExportWeapons"), recipes, dict,
            resolver as Parameters<typeof appendSentinelDefaultWeapons>[6]);
        const exact = occurrences.filter(occ => occ.section === "FalseProfitBlueprintOffers" || occ.sourceVariant === "Prime Legends"
            || occ.rawReward === "Omni" && occ.sourceId === "data:quest/the-archwing" || occ.rawReward === "Multron" && occ.section === "SentinelDefaultWeapons");
        expect(exact).toHaveLength(13);
        const rows = new Map(exact.map(occ => [occ.occurrenceId, occ]));
        for (const [itemId, slots] of Map.groupBy(exact, occ => occ.canonicalId!)) {
            const routes = baseProdRoutes.filter(route => route.rewardItemId === itemId)
                .concat(supplementOnProd.filter(route => route.rewardItemId === itemId));
            const opportunities = slots.map((occ): OpportunityRecord => {
                const prerequisites: OpportunityRecord["prerequisites"] = (occ.prerequisiteIds ?? []).map(targetId => ({
                    kind: "quest_or_unlock", targetId, minimum: 1, consumed: false, note: "Source access",
                }));
                if (occ.acquisitionParentId) prerequisites.push({ kind: "item_balance_nonconsumed", targetId: occ.acquisitionParentId,
                    minimum: 1, consumed: false, note: "Default weapon included with parent" });
                return { opportunityId: `opp:${occ.occurrenceId}`, entryId: itemId, rewardLabel: occ.rawReward, dataset: occ.dataset,
                    sourceId: passBOpportunitySourceKey(occ), sourceLabel: occ.sourceLabel ?? occ.sourceId, sourceFamily: "specialist_systems",
                    discoveryOrigin: "sources_to_items", context: occ, quantityMin: occ.parsed.quantity, quantityMax: occ.parsed.quantity,
                    chance: occ.chance, chanceSemantics: occ.chanceSemantics, triggerChance: null, effectiveChance: occ.chance,
                    costs: occ.costs ?? [], prerequisites, availability: occ.availability!, matchedProductionRouteIds: [], sourceConflictIds: [],
                    evidenceRefsByField: { identity: [], sourceAndContext: [] }, derivedFromProduction: false,
                };
            });
            const bindings = bindPassBRouteOpportunities(itemId, opportunities, rows, routes, id => id);
            expect(bindings.map(binding => binding.routeId).sort(), itemId).toEqual(routes.map(route => route.id).sort());
            expect(bindings.flatMap(binding => binding.opportunityIds).sort(), itemId).toEqual(opportunities.map(opp => opp.opportunityId).sort());
        }
    });

    it("explains the Citadel, Wakeup Call gear and Mote Prism without standalone routes", () => {
        const cases = [
            ["/Lotus/Types/Items/DangerRoom/DangerRoomTileDefault", "Default Simulacrum Arena", "Simulacrum#Patch_History", "default"],
            ["/Lotus/Types/Restoratives/ThermianRPGSummon", "Wakeup Call Gear", "Temporal Archimedea#Peely_Pix", "not the launcher"],
            ["/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/SentAmpTrainingBarrel", "Built-In Mote Amp Part", "Mote Amp#Notes", "pre-built Amp"],
        ] as const;
        const ids = cases.map(([path]) => `items:${path}` as const);
        const routes = [...baseProdRoutes, ...supplementOnProd];
        const routedCatalogIds = new Set(routes.map(route => route.rewardItemId));
        const dispositions = buildRuntimeAcquisitionDispositions({
            catalog: Object.fromEntries(ids.map(id => [id, FULL_CATALOG.recordsById[id]!])), searchableCatalogIds: ids,
            routedCatalogIds, recipeOutputIds: new Set(), remainingDispositions: [], vaultedRelicKeys: [], baroRelicKeys: [],
            marketMetaByPath: new Map(), exportCustomsPaths: new Set(), exportFlavourPaths: new Set(),
        }).byCatalogId;
        for (const [path, label, locator, reason] of cases) {
            const id = `items:${path}`;
            expect(routedCatalogIds.has(id)).toBe(false);
            expect(dispositions[id]).toMatchObject({ status: "inherent", label, reason: expect.stringContaining(reason),
                evidenceLinks: [expect.objectContaining({ locator, url: expect.stringContaining("?oldid=") })],
            });
        }
    });

    it("publishes the first Wolf Hunt payout as an ended one-time grant without a Twitch route", () => {
        const archivedNitain = [...baseProdRoutes, ...supplementOnProd].filter(route => route.rewardAlias.value === "Nitain Extract"
            && (route.sourceId === "data:alert/wolf-hunt-2019-1" || route.sourceId === "data:promotion/twitch-december-2018"));
        expect(archivedNitain.filter(route => route.sourceId === "data:alert/wolf-hunt-2019-1")).toEqual([expect.objectContaining({
            quantityMin: 10, quantityMax: 10, availability: "retired", repeatability: "one-time",
            context: expect.objectContaining({ stageLabel: "First mission completion inbox", availabilityWindow: "2019-05-10 – 2019-05-13" }),
            prerequisites: [expect.objectContaining({ id: "nightwave_rank_5" })],
            evidence: expect.arrayContaining([expect.objectContaining({ locator: "Tactical Alert/Archive#Lead[tacalert_alert_WolfHunt2019]", sourceRevision: "revid:2815585" })]),
        })]);
        expect(supplementFromEmpty.some(route => route.sourceId === "data:promotion/twitch-december-2018")).toBe(false);
    });

    it("keeps Hunhow's exact blade prices and both named Grandmother offers without speculative alternatives", () => {
        const routes = [...baseProdRoutes, ...supplementOnProd];
        for (const [leaf, currency, title] of [
            ["SiriusScytheBladeBlueprint", "AshFavor", "Emerald Talent"],
            ["OrionScytheBladeBlueprint", "GarudaFavor", "Crimson Talent"],
        ] as const) {
            const offers = routes.filter(r => r.rewardItemId.endsWith(`/${leaf}`) && r.sourceId === "data:vendor/uranus-proxima/hunhow");
            expect(offers).toEqual([expect.objectContaining({
                costs: [{ currencyId: `items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/${currency}`, amount: 45 }],
                evidence: expect.arrayContaining([expect.objectContaining({ locator: expect.stringContaining(`${title}#Item_Checklist`), recordKey: expect.stringMatching(/^[0-9a-f]{64}$/) })]),
            })]);
        }
        for (const leaf of ["LisetPropOrbStone", "LisetPropOroPlanterSmallNoTree"]) {
            const offers = routes.filter(r => r.rewardItemId.endsWith(`/${leaf}`) && r.sourceId === "data:vendor/deimos/grandmother");
            expect(offers).toEqual([expect.objectContaining({ quantityMin: null, quantityMax: null, costsDisposition: "unknown",
                context: { vendorId: "data:vendor/deimos/grandmother", locationLabel: "Necralisk" },
                evidence: expect.arrayContaining([expect.objectContaining({ locator: "Update 40: The Vallis Undermind#Decoration Vendors" })]),
            })]);
        }
    });

    it("does not infer five individual Platinum purchases from prices on explicitly excluded export rows", () => {
        for (const path of [
            "/Lotus/Types/Friendly/PlayerControllable/Weapons/DuviriDualSwordsWeapon",
            "/Lotus/Weapons/Grineer/Melee/Tonfa/GrnChainSawTonfa/GrnChainSawTonfaWeapon",
            "/Lotus/Weapons/Tenno/Melee/Staff/SingleStaff",
            "/Lotus/Weapons/Tenno/Melee/Swords/TennoSai/TennoSais",
            "/Lotus/Weapons/Tenno/Melee/SwordsAndBoards/MortiforShieldAndSword/MortiforShieldAndSword",
        ]) {
            expect(supplementFromEmpty.find(route => route.rewardItemId === `items:${path}` && route.sourceId === "data:market/platinum"), path).toBeUndefined();
        }
    });

    it("awards the Deep Roots blueprint for interacting with the entrance Sprodling, not from Nightcap", () => {
        const itemId = "items:/Lotus/Types/Recipes/SolarisRecipes/Nokko/NokkoMushroomScrawlABlueprint";
        const routes = supplementFromEmpty.filter(route => route.rewardItemId === itemId);
        expect(routes).toEqual([expect.objectContaining({ sourceId: "data:deepmines/gathering", sourceKind: "other", costs: [],
            context: expect.objectContaining({ stageLabel: "Interact with the Sprodling", locationLabel: "Deepmines Entrance" }),
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
        })]);
    });

    it("emits Hok's 6 Zaw Strike Blueprints, Plague Strikes, Conclave Warframes, Elemental Vice, 6x Abyssal Beacon, and Umbra Forma", () => {
        const hokStrikeIds = [
            "items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipOneBlueprint",
            "items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipTwoBlueprint",
            "items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipThreeBlueprint",
            "items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipFourBlueprint",
            "items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipFiveBlueprint",
            "items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipSixBlueprint",
        ];
        for (const strikeId of hokStrikeIds) {
            const route = supplementFromEmpty.find(
                (r) => r.rewardItemId === strikeId && r.sourceId === "data:vendor/syndicate/ostron",
            );
            expect(route, `Expected Hok Ostron route for ${strikeId}`).toBeDefined();
            expect(route?.costs).toEqual([{ currencyId: "currency:standing/ostron", amount: 1000 }]);
        }

        for (const plagueId of [
            "items:/Lotus/Weapons/Ostron/Melee/ModularMeleeInfested/Tips/InfestedTipOneBlueprint",
            "items:/Lotus/Weapons/Ostron/Melee/ModularMeleeInfested/Tips/InfestedTipTwoBlueprint",
        ]) {
            const route = supplementFromEmpty.find(
                (r) => r.rewardItemId === plagueId && r.sourceId === "data:vendor/syndicate/operational-supply",
            );
            expect(route).toBeDefined();
            expect(route?.repeatability).toBe("event-limited");
            expect(route?.costs.toSorted((a, b) => String(a.currencyId).localeCompare(String(b.currencyId)))).toEqual([
                { currencyId: "currency:credits", amount: 3500 },
                { currencyId: "currency:standing/operational-supply", amount: 2000 },
            ]);
        }

        for (const frameId of [
            "items:/Lotus/Powersuits/Excalibur/Excalibur",
            "items:/Lotus/Powersuits/Mag/Mag",
            "items:/Lotus/Powersuits/Volt/Volt",
        ]) {
            const route = supplementOnProd.find(
                (r) => r.rewardItemId === frameId && r.sourceId === "data:vendor/syndicate/conclave",
            );
            expect(route, `Expected Conclave Rank 5 route for ${frameId}`).toBeDefined();
            expect(route?.costs).toEqual([{ currencyId: "currency:standing/conclave", amount: 60000 }]);
        }

        const vice = supplementOnProd.find(
            (r) =>
                r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/ValenceAdapter" &&
                r.sourceId === "data:vendor/syndicate/the-hex",
        );
        expect(vice).toBeDefined();
        expect(vice?.costs).toEqual([{ currencyId: "currency:standing/the-hex", amount: 50000 }]);

        const beaconRoutes = [
            ...prodDataset.acquisitionRoutes,
            ...supplementOnProd,
        ].filter(
            (r) =>
                r.rewardItemId === "items:/Lotus/Types/Keys/SyndicateCacheHuntBaseKeyItem" &&
                r.sourceId.startsWith("data:vendor/syndicate/"),
        );
        expect([...new Set(beaconRoutes.map((r) => r.sourceId))].sort()).toEqual([
            "data:vendor/syndicate/arbiters-of-hexis",
            "data:vendor/syndicate/cephalon-suda",
            "data:vendor/syndicate/new-loka",
            "data:vendor/syndicate/red-veil",
            "data:vendor/syndicate/steel-meridian",
            "data:vendor/syndicate/the-perrin-sequence",
        ]);

        const umbra = supplementFromEmpty.find(
            (r) =>
                r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/FormaUmbra" &&
                r.sourceId === "data:vendor/syndicate/operational-supply",
        );
        expect(umbra).toBeDefined();
        expect(umbra?.repeatability).toBe("event-limited");
        expect(umbra?.costs.toSorted((a, b) => String(a.currencyId).localeCompare(String(b.currencyId)))).toEqual([
            { currencyId: "currency:credits", amount: 50000 },
            { currencyId: "currency:standing/operational-supply", amount: 20000 },
        ]);
    });

    it("preserves exact Lua storefronts, gates and composite prices in supplements", () => {
        const listing = (tableId: string) => supplementFromEmpty.find(r => r.context.tableId === tableId);
        expect(listing("wiki-vendors/Chief%20Neressh/1")).toMatchObject({
            sourceId: "data:vendor/tau/chief-neressh", context: { variant: "Rank 1: Ancient Foe" },
            costs: [{ currencyId: "currency:standing/cleaving-glaive", amount: 7500 }],
            prerequisites: [{ kind: "syndicate-rank", id: "syndicate_cleaving_glaive", minimum: 1 }],
            evidence: expect.arrayContaining([expect.objectContaining({
                locator: "Module:Vendors/data#Vendors[Chief Neressh].Offerings[1]", sourceRevision: "revid:2834596",
            })]),
        });
        expect(listing("wiki-vendors/Hombask/1")).toMatchObject({ prerequisites: [], prerequisitesDisposition: "none" });
        expect(listing("wiki-vendors/Kaya/4")).toMatchObject({
            costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/1999ConquestBucks", amount: 5 }],
            prerequisites: [{ kind: "syndicate-rank", id: "syndicate_hex_1999", minimum: 5 }], repeatability: "weekly",
        });
        expect(listing("wiki-vendors/Roathe/59")).toMatchObject({ costsDisposition: "known", costs: expect.arrayContaining([
            { currencyId: "items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal", amount: 200 },
            { currencyId: "items:/Lotus/Types/Items/MiscItems/LastWishItems/RedCrystal", amount: 200 },
        ]) });
        const sheath = supplementFromEmpty.filter(route => route.rewardItemId === "items:/Lotus/Types/Items/ShipDecos/LisetPropBallasSwordSheath");
        expect(sheath).toEqual([expect.objectContaining({ costsDisposition: "known",
            costs: [{ currencyId: "currency:standing/cephalon-simaris", amount: 20_000 }],
            prerequisites: [{ kind: "other", id: PR.HUB_RELAY }, { kind: "quest", id: "quest_chimera_prologue" }],
            evidence: expect.arrayContaining([expect.objectContaining({ locator: "Cephalon Simaris#Offerings",
                field: expect.stringContaining("Paracesis Sheath|20,000|Complete Chimera Prologue") })]),
        })]);
        const iceStorm = listing("wiki-vendors/Release%20Vestigial%20Motes/8");
        expect(iceStorm).toMatchObject({ costs: [{ currencyId: "items:/Lotus/Types/Gameplay/JadeShadows/Resources/AscensionResourceItem", amount: 10 }],
            quantityMin: 1, quantityMax: 1, context: { availabilityWindow: "Drifter’s Camp, or Larunda Relay during Operation: Belly of the Beast" } });
        expect(classifyRouteAvailability(iceStorm!)).toBe("permanent");
    });

    it.each([
        { itemId: "items:/Lotus/Powersuits/Excalibur/Excalibur", label: "Excalibur", sourceId: "data:vendor/syndicate/conclave", vendor: "Conclave", row: 175,
            costs: [{ currencyId: "currency:standing/conclave", amount: 60000 }], rank: ["syndicate_conclave", 5], access: { kind: "other", id: "hub_relay" } },
        { itemId: "items:/Lotus/Types/Items/MiscItems/Alertium", label: "Nitain Extract", sourceId: "data:nightwave/cred-offerings", vendor: "Nightwave", row: 1,
            costs: [{ currencyId: "currency:nightwave-cred", amount: 15 }], qty: 5, access: { kind: "other", id: "activity_nightwave" } },
        { itemId: "items:/Lotus/Types/Recipes/Components/FormaBlueprint", label: "Forma Blueprint", sourceId: "data:vendor/duviri/acrithis", vendor: "Acrithis", row: 6,
            costs: [{ currencyId: "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriDragonDropItem", amount: 10 }],
            availability: "rotating", access: { kind: "quest", id: "quest_the_duviri_paradox" } },
        { itemId: "items:/Lotus/Types/Game/Projections/T5VoidProjectionImmortalABronze", label: "Requiem I Relic", sourceId: "data:vendor/iron-wake/palladino", vendor: "Palladino", row: 4,
            costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/RivenFragment", amount: 10 }], access: { kind: "quest", id: "quest_chains_of_harrow" } },
        { itemId: "items:/Lotus/Types/Items/FusionTreasures/OroFusexI", label: "Ayatan Chattraka Sculpture", sourceId: "data:vendor/fortuna/nightcap", vendor: "Nightcap", row: 6,
            costs: [{ currencyId: FERGOLYTE, amount: 75 }], rank: ["syndicate_nightcap", 3], access: { kind: "quest", id: "quest_the_new_war" } },
        { itemId: "items:/Lotus/Types/Items/ShipDecos/Hollvania/LASxArcadeAirHockeyA", label: "Air Hockey Table", sourceId: "data:vendor/hollvania/the-hex", vendor: "Velimir", row: 1,
            costs: [{ currencyId: "currency:standing/the-hex", amount: 5000 }], rank: ["syndicate_hex_1999", 5], access: { kind: "quest", id: "quest_the_hex" } },
        { itemId: "items:/Lotus/Types/Restoratives/Consumable/AssassinBait", label: "Stalker Beacon", sourceId: "data:baro/void-trader", vendor: "Baro Ki'Teer", row: undefined,
            costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/PrimeBucks", amount: 200 }, { currencyId: "currency:credits", amount: 125000 }],
            availability: "rotating", access: { kind: "other", id: "hub_relay" } },
    ] as const)("upgrades the $vendor legacy route to the exact independently replayable listing", (spec) => {
        const { itemId, sourceId, vendor, row, costs, access, label: rawReward } = spec;
        const legacy = structuredClone(prodDataset.acquisitionRoutes.find(r => r.rewardItemId === itemId && r.sourceId === sourceId)!);
        const qty = "qty" in spec ? spec.qty : 1;
        const availability = "availability" in spec ? spec.availability : "current";
        const gate = "rank" in spec ? { kind: "syndicate-rank" as const, id: spec.rank[0], minimum: spec.rank[1] } : undefined;
        legacy.context.tableId = undefined;
        legacy.context.stageLabel = undefined;
        legacy.quantityMin = legacy.quantityMax = null;
        legacy.availability = "unknown";
        legacy.chance = { kind: "unknown", reason: "Legacy source mapping did not include payout facts." };
        legacy.prerequisites = [access];
        legacy.evidence = legacy.evidence.filter(e => !e.locator?.startsWith("Module:Vendors/data#Vendors[") && !e.locator?.startsWith("Module:Baro/data#Items["));
        legacy.inputs = vendor === "Nightcap" ? [{ itemId: FERGOLYTE, count: 75 }] : [];
        legacy.inputDisposition = legacy.inputs.length ? "known" : "none";
        legacy.costs = vendor === "Nightcap" ? [] : costs.map(cost => ({ ...cost }));
        legacy.costsDisposition = legacy.costs.length ? "known" : "none";
        const routes = [legacy];
        const supplements = buildVerifiedCatalogSupplementRoutes({ existingRoutes: routes,
            catalogById: Object.fromEntries([itemId, ...costs.map(c => c.currencyId).filter(c => c.startsWith("items:"))]
                .map(id => [id, FULL_CATALOG.recordsById[id]!])),
            allItemsRaw: [], exportSyndicatesRaw, exportRecipesRaw, officialRows: [], officialSha256: official.sha256,
        });
        const tableId = row ? wikiVendorTableId(vendor, row) : "wiki-baro/Stalker%20Beacon";
        const locator = row ? wikiVendorListingLocator(vendor, row) : "Module:Baro/data#Items[Stalker Beacon]";
        const revision = row ? 2834596 : 2829606;
        const url = `https://wiki.warframe.com/w/Module:${row ? "Vendors" : "Baro"}/data?oldid=${revision}`;
        const sha256 = row ? "a04874d2bd3414effaddfd37361baa84986f39d5c714331ed0f2473328747181"
            : "d238cdc0fd8a876c497b823e42a0d2f7a0b74d73453deae590291e158143ac67";
        const retrievedAtUtc = row ? "2026-12-22T23:42:57.910Z" : "2026-12-22T23:42:57.405Z";
        expect([...routes, ...supplements].filter(r => r.rewardItemId === itemId && r.sourceId === sourceId)).toEqual([legacy]);
        expect(legacy).toMatchObject({ context: { tableId }, ...(vendor === "Nightcap"
            ? { costs: [], costsDisposition: "none", inputs: [{ itemId: FERGOLYTE, count: 75 }], inputDisposition: "known" }
            : { costs, costsDisposition: "known", inputs: [], inputDisposition: "none" }),
            quantityMin: qty, quantityMax: qty, availability: "available", chance: { kind: "known", value: 1, semantics: "guaranteed" },
            prerequisites: gate ? [access, gate] : [access],
            evidence: expect.arrayContaining([expect.objectContaining({ source: "warframe-wiki", confidence: "verified", sourceUrl: url,
                sourceRevision: `revid:${revision}`, locator })]),
        });

        // Replay the pinned source observation; its identity, gate, payment and
        // pack size are independent of whichever legacy route was upgraded.
        const observedCosts: OccurrenceCost[] = costs.map(({ currencyId, amount }) => ({ kind: currencyId.includes("standing") ? "standing"
            : currencyId === "currency:credits" ? "credits" : currencyId.startsWith("items:") ? "item" : "currency",
            currencyOrItemId: currencyId, rawLabel: currencyId, amount, consumed: true }));
        const occ: IndependentOpportunityOccurrence = {
            occurrenceId: `vendor-row:${tableId}`, dataset: "syndicate_vendor_catalog", section: row ? "SyndicateVendorOfferings" : "BaroVoidTrader",
            rawSection: locator, rowIndex: row ?? 0, sourceId, sourceLabel: vendor, rawReward,
            parsed: { quantity: qty, baseLabel: rawReward }, chance: null, chanceSemantics: "vendor_offer", costs: observedCosts,
            poolKey: tableId, slotIndex: 0, slotCount: 1, candidateIds: [itemId], canonicalId: itemId, resolutionStatus: "resolved_exact",
            resolutionNote: "Exact catalog identity and pinned module row",
            ...(gate ? { rankRequired: gate.minimum } : {}),
            ...(row ? { sourceTableId: tableId, wikiVendorOffer: { vendorKey: vendor, listingIndex: row, revision, url, sha256, retrievedAtUtc, gate } } : {}),
        };
        const ref = { provider: "warframe_wiki" as const, url, locator, revision: `revid:${revision}`, sha256, retrievedAtUtc };
        const opp: OpportunityRecord = {
            opportunityId: `opp:${occ.occurrenceId}`, entryId: itemId, rewardLabel: rawReward, dataset: occ.dataset,
            sourceId: passBOpportunitySourceKey(occ), sourceLabel: vendor, sourceFamily: "shops_vendors_syndicates", discoveryOrigin: "sources_to_items",
            context: occ, quantityMin: qty, quantityMax: qty, chance: null, chanceSemantics: "vendor_offer", triggerChance: null, effectiveChance: null,
            costs: observedCosts, prerequisites: gate ? [{ kind: "syndicate_rank", targetId: sourceId, minimum: gate.minimum, consumed: false, note: "Published vendor rank" }] : [],
            availability, matchedProductionRouteIds: [], sourceConflictIds: [], derivedFromProduction: false,
            evidenceRefsByField: { identity: [ref], sourceAndContext: [ref] },
        };
        expect(bindPassBRouteOpportunities(itemId, [opp], new Map([[occ.occurrenceId, occ]]), routes, id => id))
            .toEqual([{ routeId: legacy.id, opportunityIds: [opp.opportunityId], kind: "single" }]);
    });

    it("consolidates the Conclave rank alias only with matching ExportSyndicates and Lua facts", () => {
        const itemId = "items:/Lotus/Upgrades/Skins/Sigils/SyndicateSigilConclaveB";
        const purchase = structuredClone(prodDataset.acquisitionRoutes.find(r => r.rewardItemId === itemId && r.sourceId === "data:vendor/syndicate/conclave")!);
        const stub: AcquisitionRoute = { ...purchase, id: "local-route:conclave-test", sourceId: "data:conclave/mistral",
            context: { tableId: "json/Sigils.json", vendorId: "data:conclave/mistral" }, quantityMin: null, quantityMax: null,
            availability: "unknown", chance: { kind: "unknown", reason: "Local source mapping" },
            costs: [], costsDisposition: "unknown", prerequisites: [], prerequisitesDisposition: "unknown" };
        const conflictingTier = { ...stub, id: "local-route:wrong-conclave-tier", sourceId: "data:conclave/whirlwind",
            context: { ...stub.context, vendorId: "data:conclave/whirlwind" } };
        const routes = [stub, conflictingTier, purchase];
        enrichPrimaryVendorAndBaroRouteCosts(routes, { [itemId]: FULL_CATALOG.recordsById[itemId] }, {}, new Set());
        expect(routes.map(route => route.id)).toEqual([conflictingTier.id, purchase.id]);
        expect(purchase).toMatchObject({ context: { tableId: "wiki-vendors/Conclave/1" }, quantityMin: 1, quantityMax: 1,
            costs: [{ currencyId: "currency:standing/conclave", amount: 5000 }], prerequisites: expect.arrayContaining([
                { kind: "syndicate-rank", id: "syndicate_conclave", minimum: 1 },
            ]), evidence: expect.arrayContaining([expect.objectContaining({ source: "public-export",
                locator: "ExportSyndicates.json#ConclaveSyndicate.favours[/Lotus/StoreItems/Upgrades/Skins/Sigils/SyndicateSigilConclaveB]" })]),
        });
        expect(conflictingTier).toMatchObject({ availability: "unknown", quantityMin: null, costs: [] });
    });

    it("consolidates a Daughter price stub into the exact named Entrati storefront", () => {
        const itemId = "items:/Lotus/Types/Game/FishBait/Infested/InfestedFishBaitB";
        const parent = structuredClone(prodDataset.acquisitionRoutes.find(r => r.rewardItemId === itemId && r.sourceId === "data:vendor/syndicate/entrati")!);
        parent.context = { tableId: "syndicates/Entrati/Entrati (Daughter), Associate", vendorId: parent.sourceId };
        const stub: AcquisitionRoute = { ...parent, id: "local-route:daughter-test", sourceId: "data:vendor/deimos/daughter",
            context: { tableId: "json/Misc.json", vendorId: "data:vendor/deimos/daughter" }, quantityMin: null, quantityMax: null,
            availability: "unknown", chance: { kind: "unknown", reason: "Local source mapping" }, prerequisites: [], prerequisitesDisposition: "unknown" };
        const routes = [stub, parent];
        enrichPrimaryVendorAndBaroRouteCosts(routes, { [itemId]: FULL_CATALOG.recordsById[itemId] }, {}, new Set());
        expect(routes).toEqual([parent]);
        expect(parent).toMatchObject({ sourceId: "data:vendor/syndicate/entrati", availability: "available", quantityMin: 1, quantityMax: 1,
            costs: [{ currencyId: "currency:standing/entrati", amount: 300 }],
            prerequisites: expect.arrayContaining([{ kind: "syndicate-rank", id: "syndicate_entrati", minimum: 3 }]),
            context: { tableId: "wiki-vendors/Daughter/13", vendorId: "data:vendor/deimos/daughter", stageLabel: "Entrati (Daughter), Associate" },
        });
    });

    it("recovers a legacy Exilus offer from its exact faction tier, not from equal prices", () => {
        const legacy = structuredClone(prodDataset.acquisitionRoutes.find(r => r.rewardItemId === "items:/Lotus/Types/Recipes/Components/WeaponUtilityUnlockerBlueprint"
            && r.sourceId === "data:vendor/syndicate/cephalon-suda")!);
        legacy.context = { ...legacy.context, tableId: "syndicates/Cephalon Suda/Cephalon Suda, Genius", stageLabel: undefined };
        legacy.availability = "unknown";
        legacy.chance = { kind: "unknown", reason: "Vendor listing availability is not an acquisition probability." };
        legacy.quantityMin = legacy.quantityMax = null;
        legacy.prerequisites = [];
        legacy.prerequisitesDisposition = "unknown";
        const conflictingTier = structuredClone(legacy);
        conflictingTier.context.tableId = "syndicates/Cephalon Suda/Cephalon Suda, Wise";
        enrichPrimaryVendorAndBaroRouteCosts([legacy, conflictingTier], FULL_CATALOG.recordsById, exportRecipesRaw, new Set());
        expect(legacy).toMatchObject({ availability: "available", chance: { kind: "known", value: 1, semantics: "guaranteed" },
            quantityMin: 1, quantityMax: 1, prerequisites: [{ kind: "syndicate-rank", id: "syndicate_cephalon_suda", minimum: 5 }] });
        expect(conflictingTier).toMatchObject({ availability: "unknown", prerequisites: [], quantityMin: null });
    });

    it("corroborates the exact Simaris offer and Tenno Lab blueprint without transferring evidence to differently priced rows", () => {
        const simaris = structuredClone(prodDataset.acquisitionRoutes.find(route =>
            route.rewardItemId === "items:/Lotus/Types/Items/Arcade/FlappyArcadeItem" && route.sourceId === "data:vendor/syndicate/cephalon-simaris")!);
        const dojo = structuredClone(prodDataset.acquisitionRoutes.find(route =>
            route.rewardItemId === "items:/Lotus/Types/Recipes/Weapons/TnSMGWeaponBlueprint" && route.sourceId === "data:clan/tenno-lab")!);
        simaris.evidence = simaris.evidence.filter(evidence => evidence.dataset !== "Warframe Wiki: Module:Vendors/data");
        dojo.sourceId = "data:dojo/research";
        dojo.context = { ...dojo.context, locationLabel: "Clan Dojo", vendorId: undefined };
        const changedOffer = { ...simaris, costs: [{ ...simaris.costs[0]!, amount: 30_000 }] };
        const changedDojo = { ...dojo, costs: [{ ...dojo.costs[0]!, amount: 25_000 }] };
        enrichPrimaryVendorAndBaroRouteCosts([simaris, changedOffer, dojo, changedDojo], FULL_CATALOG.recordsById, exportRecipesRaw, new Set());
        expect(simaris.evidence).toContainEqual(expect.objectContaining({ locator: expect.stringMatching(/^Module:Vendors\/data#Vendors\[Cephalon Simaris\]\.Offerings\[\d+\]$/) }));
        expect(changedOffer.evidence.some(evidence => evidence.dataset === "Warframe Wiki: Module:Vendors/data")).toBe(false);
        expect(dojo.context).toMatchObject({ vendorId: "data:clan/tenno-lab", locationLabel: "Tenno Lab, Clan Dojo" });
        expect(changedDojo.context.vendorId).toBeUndefined();
    });

    it("does not turn vaulted or retired relic status into an acquisition or a Varzia price", () => {
        const lithE2 = "items:/Lotus/Types/Game/Projections/T1VoidProjectionCalibanPrimeDBronze";
        const vanguardC1 = "items:/Lotus/Types/Game/Projections/T4VanguardVaultABronze";
        for (const id of [lithE2, vanguardC1]) {
            expect(supplementFromEmpty.filter(route => route.rewardItemId === id).map(route => route.sourceId))
                .not.toContain("data:vendor/relay/varzia");
        }
        expect(supplementFromEmpty.some(route => route.sourceId === "data:activity/void-fissure"
            && route.rewardItemId.startsWith("items:/Lotus/Types/Game/Projections/"))).toBe(false);
        expect(supplementFromEmpty).toContainEqual(expect.objectContaining({
            rewardItemId: "items:/Lotus/Types/Game/Projections/T4VoidProjectionIvaraPrimeABronze",
            sourceId: "data:baro/void-trader",
            evidence: expect.arrayContaining([expect.objectContaining({ locator: "Module:Baro/data#Items[Axi A8 Relic]" })]),
        }));
    });

    it("does not ship old vaulted-relic stock or Fissure acquisition placeholders", () => {
        const lithS1 = "items:/Lotus/Types/Game/Projections/T1VoidProjectionABronze";
        expect(prodDataset.acquisitionRoutes.some((route) => route.id.startsWith("route:verified-relic/")
            || (route.rewardItemId === lithS1 && route.sourceId === "data:activity/void-fissure"))).toBe(false);
    });

    it("does not publish stale Machete, Kuva, or 150-Mote rows when the exact store contradicts them", () => {
        const listings = supplementFromEmpty.filter(route => route.context.tableId?.startsWith("wiki-"));
        expect(listings.filter(route => route.rewardItemId.endsWith("/Machete")
            || route.context.tableId?.startsWith("wiki-vendors/Release%20Vestigial%20Motes/")
                && /^items:\/Lotus\/Types\/Recipes\/Weapons\/TnChoir(?:Bow|Kunai|Scythe)Blueprint$/.test(route.rewardItemId))).toEqual([]);
        expect(listings.filter(route => route.rewardItemId.endsWith("/MacheteBlueprint"))).toEqual([expect.objectContaining({
            sourceId: "data:vendor/simaris", costs: [{ currencyId: "currency:standing/cephalon-simaris", amount: 100_000 }],
            prerequisites: [{ kind: "other", id: "previously_obtained_machete" }],
        })]);
        const kuva = listings.filter(route => route.rewardItemId === "items:/Lotus/Types/Items/MiscItems/Kuva");
        expect(kuva.map(route => [route.sourceId, route.quantityMin, route.costs[0]?.amount]).sort()).toEqual([
            ["data:nightwave/cred-offerings", 10_000, 50],
            ["data:vendor/arbitrations/galatea", 10_000, 25],
            ["data:vendor/duviri/acrithis", 10_000, 10],
            ["data:vendor/fortuna/nightcap", 14_000, 75],
            ["data:vendor/hollvania/flare", 14_000, 100],
            ["data:vendor/iron-wake/palladino", 35_000, 10],
            ["data:vendor/steel-path/teshin", 10_000, 15],
            ["data:vendor/zariman/yonta", 35_000, 5],
        ]);
        expect(kuva.find(route => route.sourceId === "data:vendor/hollvania/flare")).toMatchObject({
            prerequisites: [{ kind: "syndicate-rank", id: "syndicate_hex_1999", minimum: 4 }],
            evidence: expect.arrayContaining([expect.objectContaining({ locator: "Module:Vendors/data#Vendors[Flare].Offerings[21]" }),
                expect.objectContaining({ field: expect.stringContaining("Rank 4 - Hot & Fresh") })]),
        });
        expect(listings.find(route => route.context.tableId === "wiki-vendors/Star%20Days/11")).toMatchObject({
            costs: [{ currencyId: "items:/Lotus/Types/Items/Solaris/DebtTokenD", amount: 8 }],
            context: { isEvent: true }, evidence: expect.arrayContaining([expect.objectContaining({ locator: "Snipetron#Acquisition" })]),
        });
    });

    it("reconciles only proved Kuva offers inside the bounded resource scope", () => {
        const rewardItemId = "items:/Lotus/Types/Items/MiscItems/Kuva";
        const routes = buildVerifiedCatalogSupplementRoutes({
            existingRoutes: [], catalogById: FULL_CATALOG.recordsById, allItemsRaw, exportSyndicatesRaw, exportRecipesRaw,
            officialRows: [], officialSha256: official.sha256, protectedItemIds: new Set([rewardItemId]),
        }).filter(route => route.rewardItemId === rewardItemId && ["vendor", "nightwave"].includes(route.sourceKind));
        const offer = (sourceId: string, quantity: number, payment: number) => routes.find(route => route.sourceId === sourceId
            && route.quantityMin === quantity && route.quantityMax === quantity && route.costs.length === 1 && route.costs[0]!.amount === payment);
        expect(offer("data:vendor/arbitrations/galatea", 10_000, 25)?.prerequisites).toContainEqual({ kind: "other", id: PR.ACTIVITY_ARBITRATIONS });
        expect(offer("data:vendor/zariman/yonta", 35_000, 5)).toMatchObject({ repeatability: "weekly", context: { variant: "Purchase limit: 1 per week" } });
        expect(offer("data:vendor/iron-wake/palladino", 35_000, 10)).toMatchObject({ repeatability: "weekly", prerequisites: expect.arrayContaining([
            { kind: "quest", id: PR.CHAINS_HARROW },
        ]) });
        expect(offer("data:vendor/hollvania/flare", 14_000, 100)).toMatchObject({ repeatability: "weekly", context: { variant: "Rank 4: Hot & Fresh · Purchase limit: 3 per week" } });
        expect(offer("data:vendor/steel-path/teshin", 10_000, 15)).toMatchObject({ repeatability: "weekly", context: { variant: "Purchase limit: 25 per week" } });
        expect(offer("data:nightwave/cred-offerings", 10_000, 50)).toMatchObject({ costs: [{ currencyId: "currency:nightwave-cred", amount: 50 }],
            context: { availabilityWindow: "Weekly Cred Offerings rotation" } });
        expect(offer("data:vendor/duviri/acrithis", 14_000, 25)).toMatchObject({ repeatability: "weekly",
            context: { locationLabel: "Dormizone", availabilityWindow: "Weekly limit 3" },
            prerequisites: expect.arrayContaining([{ kind: "quest", id: PR.THE_HEX }]) });
        expect(offer("data:vendor/relay/aspirant-zorba", 6_000, 500)).toMatchObject({ repeatability: "weekly",
            context: { locationLabel: "Relay", availabilityWindow: "Weekly limit 7" } });
        expect(routes.some(route => route.quantityMin === 6_000 && route.sourceId === "data:vendor/hollvania/flare")).toBe(false);
    });

    it("keeps the Nightmare Tatters Vosfor offer historical", () => {
        const route = supplementFromEmpty.find(r => r.context.tableId === "wiki-vendors/Atramentum/13");
        expect(route).toMatchObject({ rewardItemId: "items:/Lotus/Types/Items/MiscItems/DistillPoints", quantityMin: 200, quantityMax: 200,
            costs: [{ currencyId: "items:/Lotus/Types/Gameplay/Shadowgrapher/Resources/ShadowgrapherEventResource", amount: 20 }],
            availability: "temporarily-unavailable", repeatability: "event-limited", context: { isEvent: true, availabilityWindow: "Operation: Atramentum (ended)" } });
        expect(classifyRouteAvailability(route!)).toBe("currently-inaccessible");
    });

    it("counts the pinned Simaris export and Wiki pack as one Relay purchase", () => {
        const rewardItemId = "items:/Lotus/Types/Restoratives/Consumable/LibraryScanner";
        const wiki = supplementFromEmpty.find(route => route.rewardItemId === rewardItemId && route.context.tableId === "wiki-vendors/Cephalon%20Simaris/1")!;
        const exportRow = wiki.evidence.find(evidence => evidence.locator?.startsWith("ExportSyndicates.json#LibrarySyndicate.favours["))!;
        const existingRoutes: AcquisitionRoute[] = [{ ...wiki, id: "route:legacy-simaris-export-pack", quantityMin: 1, quantityMax: 1,
            sourceId: "data:vendor/syndicate/cephalon-simaris", context: { tableId: `syndicates/LibrarySyndicate/${exportRow.recordPath}` },
            prerequisites: [{ kind: "other", id: PR.HUB_RELAY }], evidence: [exportRow] }];
        const routes = buildVerifiedCatalogSupplementRoutes({ existingRoutes, catalogById: { [rewardItemId]: FULL_CATALOG.recordsById[rewardItemId]! },
            allItemsRaw: [], exportSyndicatesRaw, exportRecipesRaw, officialRows: [], officialSha256: official.sha256 });
        const offers = [...existingRoutes, ...routes].filter(route => route.rewardItemId === rewardItemId && route.sourceKind === "vendor");
        expect(offers).toEqual([expect.objectContaining({ quantityMin: 25, quantityMax: 25,
            costs: [{ currencyId: "currency:credits", amount: 5000 }], prerequisites: [{ kind: "other", id: PR.HUB_RELAY }],
            evidence: expect.arrayContaining([exportRow, expect.objectContaining({ locator: "Module:Vendors/data#Vendors[Cephalon Simaris].Offerings[1]" })]),
        })]);
    });

    it("keeps Deimos container and quest scenes out of Grandmother's stock and preserves Little Duck's exact prices", () => {
        for (const leaf of ["BurialChamber", "Calamity", "Cenote", "Forsaken", "Heart", "Schism", "Spawn"]) {
            const id = `items:/Lotus/Types/Items/MiscItems/PhotoboothTileDeimos${leaf}`;
            const routes = supplementFromEmpty.filter(route => route.rewardItemId === id);
            expect(routes).toEqual([expect.objectContaining({ sourceId: "data:container/deimos/isolation-vault", sourceKind: "other",
                costsDisposition: "none", chance: expect.objectContaining({ kind: "unknown" }) })]);
        }
        expect(supplementFromEmpty.filter(r => r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDeimosHub"))
            .toEqual([expect.objectContaining({ sourceId: "data:quest/heart-of-deimos", sourceKind: "quest", repeatability: "one-time" })]);
        for (const leaf of ["ConTallJunctionOne", "ConTransitionPlusOne", "IntCaveDescent", "IntDescent", "IntReverence"]) {
            const id = `items:/Lotus/Types/Items/PhotoBooth/PhotoboothTileSentient${leaf}`;
            const routes = supplementFromEmpty.filter(route => route.rewardItemId === id);
            expect(routes).toEqual([expect.objectContaining({ sourceId: "data:vendor/fortuna/vox-solaris", sourceKind: "vendor",
                costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/SentientFragmentLootItem", amount: 10 }],
                prerequisites: expect.arrayContaining([{ kind: "quest", id: PR.WAR_WITHIN }, { kind: "quest", id: PR.RISING_TIDE },
                    { kind: "other", id: PR.SYSTEM_PROXIMA_VEIL_ACCESS }]) })]);
        }
    });
    it("does not interpret a Kuva resource sale as acquisition of the same-named enemy", () => {
        const kuvaAvatar = "items:/Lotus/Types/Enemies/Grineer/GhostTower/GhostAvatar";
        const kuvaResource = "items:/Lotus/Types/Items/MiscItems/Kuva";
        expect(supplementFromEmpty.some((route) => route.rewardItemId === kuvaAvatar)).toBe(false);
        expect(prodDataset.acquisitionRoutes.some((route) => route.rewardItemId === kuvaAvatar)).toBe(false);
        expect(prodDataset.acquisitionRoutes.some((route) => route.rewardItemId === kuvaResource
            && route.sourceId === "data:vendor/fortuna/nightcap")).toBe(true);
    });

    it("keeps vault status separate from unknown acquisition and does not promise Varzia stock", () => {
        const vaultedId = "items:/Lotus/Types/Game/Projections/T1VoidProjectionCalibanPrimeDBronze";
        const unknownId = "items:/Lotus/Types/Game/Projections/T1VoidProjectionQA1Bronze";
        const unknownBase = "relic:lith/qa1";
        const dispositions = buildRuntimeAcquisitionDispositions({
            catalog: {
                [vaultedId]: FULL_CATALOG.recordsById[vaultedId]!,
                [unknownId]: { path: unknownId.slice(6), displayName: "Lith QA1 Intact", categories: ["Relics"] },
            },
            searchableCatalogIds: [vaultedId, unknownId, unknownBase],
            routedCatalogIds: new Set(),
            recipeOutputIds: new Set(),
            remainingDispositions: [],
            vaultedRelicKeys: ["lith e2"],
            baroRelicKeys: [],
            marketMetaByPath: new Map(),
            exportCustomsPaths: new Set(),
            exportFlavourPaths: new Set(),
        }).byCatalogId;
        expect(dispositions[vaultedId]).toMatchObject({ status: "vaulted", reason: expect.stringContaining("Owned copies") });
        expect(dispositions[vaultedId]?.reason).not.toMatch(/Varzia|Aya/);
        for (const id of [unknownId, unknownBase]) {
            expect(dispositions[id]).toMatchObject({ status: "unresolved" });
            expect(dispositions[id]?.reason).not.toMatch(/\b(?:vaulted|tradable|Varzia|Aya)\b/i);
        }
    });

    it("validates supplemental route identities, pricing provenance and schema", () => {
        expect(supplementOnProd.length).toBeGreaterThan(1500);
        const marketSupplements = supplementOnProd.filter((r) => r.id.startsWith("route:verified-catalog-market/"));
        expect(marketSupplements.length).toBeGreaterThan(1500);

        const catalogIds = new Set(Object.keys(FULL_CATALOG.recordsById));
        const routeIds = new Set<string>();

        for (const route of supplementOnProd) {
            expect(AcquisitionRouteSchema.safeParse(route).success).toBe(true);
            expect(routeIds.has(route.id)).toBe(false);
            routeIds.add(route.id);
            expect(catalogIds.has(route.rewardItemId)).toBe(true);
            expect(knownSourceIds.has(route.sourceId), `Unknown sourceId: ${route.sourceId}`).toBe(true);

            for (const ev of route.evidence) {
                if (ev.sourceUrl) {
                    expect(BANNED_URL_RE.test(ev.sourceUrl), `Banned URL ${ev.sourceUrl}`).toBe(false);
                    if (ev.source === "warframe-wiki" || ev.source === "fandom-wiki") {
                        expect(ev.sourceUrl.includes("oldid="), `Missing oldid on ${ev.sourceUrl}`).toBe(true);
                    }
                }
                expect(ev.authorityLabel?.toLowerCase()).not.toBe("wiki");
            }
        }

        const exports = readJson<Record<string, { platinumCost?: number }>>("external/warframe-public-export-plus/raw/ExportWeapons.json");
        for (const route of baseProdRoutes.filter(r => r.sourceId === "data:market/platinum" && r.costs.length === 1)) {
            const proof = route.evidence.find(e => e.locator === `ExportWeapons.json#${route.rewardItemId.slice("items:".length)}.platinumCost`);
            if (proof) expect(route.costs[0]?.amount, route.rewardAlias.value).toBe(exports[route.rewardItemId.slice("items:".length)]?.platinumCost);
        }
        const repeated = Map.groupBy(idempotentOnRebuiltProd, route => `${route.id.split("/")[0]} | ${route.sourceId}`);
        expect([...repeated].map(([scope, routes]) => `${scope}: ${routes.length} (${routes[0]?.rewardAlias.value})`)).toEqual([]);

        // Verify deterministic output and complete Intact Void Relic coverage
        const secondPass = buildVerifiedCatalogSupplementRoutes({
            knownSourceIds,
            existingRoutes: baseRoutes(),
            catalogById: FULL_CATALOG.recordsById,
            allItemsRaw,
            exportSyndicatesRaw,
            exportRecipesRaw,
            officialRows: official.rows,
            officialSha256: official.sha256,
        });
        expect(secondPass).toEqual(supplementOnProd);

        expect(supplementOnProd.some(route => route.id.startsWith("route:verified-relic/"))).toBe(false);
    });

    it("accounts for each of the 338 baseline IDs with an exact route, a sourced disposition, or an independently reopened hold", () => {
        expect(remainingLedger.entries).toHaveLength(338);
        const mergedRoutes = [...prodDataset.acquisitionRoutes, ...supplementOnProd];
        const routedSet = new Set(mergedRoutes.map((r) => r.rewardItemId));

        const marketMetaByPath = new Map<string, { uniqueName?: string; name?: string; marketCost?: number; tradable?: boolean; category?: string }>();
        for (const raw of allItemsRaw as Array<{ uniqueName?: string; name?: string; marketCost?: number; tradable?: boolean; category?: string }>) {
            if (raw.uniqueName && !marketMetaByPath.has(raw.uniqueName)) marketMetaByPath.set(raw.uniqueName, raw);
        }
        const productionCrafting = readJson<Record<string, unknown>>(
            "src/data/_generated/farming-crafting-recipes.v1.auto.json",
        );
        const recipeOutputIds = new Set<string>(Object.keys(productionCrafting));
        const report = readJson<{ reopenedCanonicalIds: string[]; unresolvedCanonicalIds: string[] }>(
            "scripts/data/acquisition-reaudit/reaudit-report.v2.json",
        );
        const independentlyReopened = new Set(report.reopenedCanonicalIds);
        const unresolvedRelease = new Set(report.unresolvedCanonicalIds);
        for (const rec of Object.values(exportRecipesRaw) as Array<{ resultType?: string }>) {
            if (rec?.resultType) recipeOutputIds.add(`items:${rec.resultType}`);
        }
        const exportCustomsRaw = readJson<Record<string, unknown>>(
            "external/warframe-public-export-plus/raw/ExportCustoms.json",
        );
        const exportFlavourRaw = readJson<Record<string, unknown>>(
            "external/warframe-public-export-plus/raw/ExportFlavour.json",
        );

        const dispSnapshot = buildRuntimeAcquisitionDispositions({
            catalog: FULL_CATALOG.recordsById,
            searchableCatalogIds: Object.keys(FULL_CATALOG.recordsById),
            routedCatalogIds: routedSet,
            recipeOutputIds,
            remainingDispositions: remainingLedger.entries,
            vaultedRelicKeys: relicVaultStatus.vaulted,
            baroRelicKeys: relicVaultStatus.baro,
            marketMetaByPath,
            exportCustomsPaths: new Set(Object.keys(exportCustomsRaw)),
            exportFlavourPaths: new Set(Object.keys(exportFlavourRaw)),
        });

        let routed338Count = 0;
        let disposed338Count = 0;
        let reopened338Count = 0;

        for (const entry of remainingLedger.entries) {
            const hasRoute = routedSet.has(entry.itemId);
            const disp = dispSnapshot.byCatalogId[entry.itemId];
            if (isDeclaredQuarantinedHoldPath(entry.itemId)) {
                expect(independentlyReopened.has(entry.itemId), entry.itemId).toBe(true);
                expect(unresolvedRelease.has(entry.itemId), entry.itemId).toBe(true);
                expect(hasRoute, entry.itemId).toBe(false);
                expect(disp, entry.itemId).toBeUndefined();
                expect(productionCrafting[entry.itemId] ?? [], entry.itemId).toEqual([]);
                expect(resolveVerifiedTradability(entry.itemId, true), entry.itemId).toBe(false);
                reopened338Count++;
                continue;
            }
            expect(hasRoute || Boolean(disp), `Unresolved 338 item: ${entry.itemId} (${entry.name})`).toBe(true);
            if (hasRoute) {
                routed338Count++;
            } else if (disp) {
                disposed338Count++;
                expect(disp.status).not.toBe("gameplay-unverified");
                expect(disp.status).not.toBe("recent-update");
                expect(BANNED_PLACEHOLDER_RE.test(disp.label)).toBe(false);
                expect(BANNED_PLACEHOLDER_RE.test(disp.reason)).toBe(false);
                expect(BANNED_URL_RE.test(disp.wikiUrl)).toBe(false);
                expect(disp.evidenceLinks && disp.evidenceLinks.length > 0).toBe(true);
                for (const link of disp.evidenceLinks ?? []) {
                    expect(BANNED_URL_RE.test(link.url)).toBe(false);
                    expect(link.label.toLowerCase()).not.toBe("wiki");
                }
            }
        }

        expect(routed338Count + disposed338Count + reopened338Count).toBe(338);
        expect(routed338Count).toBeGreaterThan(100);

        for (const [id, disp] of Object.entries(dispSnapshot.byCatalogId)) {
            expect(disp.status, id).not.toBe("unresolved");
            expect(disp.status).not.toBe("gameplay-unverified");
            expect(disp.status).not.toBe("recent-update");
            expect(BANNED_PLACEHOLDER_RE.test(disp.label)).toBe(false);
            expect(BANNED_PLACEHOLDER_RE.test(disp.reason)).toBe(false);
            expect(BANNED_URL_RE.test(disp.wikiUrl)).toBe(false);
            if (disp.wikiUrl.includes("wiki.warframe.com") || disp.wikiUrl.includes("warframe.fandom.com")) {
                expect(disp.wikiUrl.includes("oldid=")).toBe(true);
            }
        }
    });

    it("emits exact Melica Classroom Supplies scene offers with distinct IDs, Pass B bindings, honest unpinned cost disclosure, and zero false Icebind cache routes", () => {
        const expectedScenes = [
            {
                itemId: "items:/Lotus/Types/Items/PhotoBooth/Zariman/PhotoboothTileZarMelicaLab",
                label: "Melica's Laboratory Scene",
                patchUrl: "https://forums.warframe.com/topic/1523956-update-44-iceblade-of-narin/",
                patchRev: "patch-notes/pc/44-0-0",
            },
            {
                itemId: "items:/Lotus/Types/Items/PhotoBooth/Zariman/PhotoboothTileZarMelicaLabTreasureRoom",
                label: "Glacial Laboratory Scene",
                patchUrl: "https://forums.warframe.com/topic/1527298-update-4410-iceblade-of-narin-the-icebind/",
                patchRev: "patch-notes/pc/44-1-0",
            },
            {
                itemId: "items:/Lotus/Types/Items/MiscItems/PhotoboothTileTWWMountainPeakHub",
                label: "Yuvan Peak Scene",
                patchUrl: "https://forums.warframe.com/topic/1523956-update-44-iceblade-of-narin/",
                patchRev: "patch-notes/pc/44-0-0",
            },
        ] as const;

        const merged = [...baseProdRoutes, ...supplementOnProd];
        const corpus = new OnlineAcquisitionCorpus(path.join(ROOT, ".cache/online-acquisition-corpus"));
        const patches = readPinnedPatchLogs(ROOT);
        expect(patches).not.toBeNull();
        const pinnedOccs: IndependentOpportunityOccurrence[] = [];
        const stubResolver = {
            resolvePath: (p: string) => ({
                canonicalId: `items:${p}`,
                candidateIds: [`items:${p}`],
                resolutionStatus: "resolved_exact" as const,
                resolutionNote: "exact",
            }),
            resolveLabel: (label: string) => ({
                parsed: { quantity: 1, baseLabel: label },
                resolution: label === "Entropic Kuva"
                    ? {
                        canonicalId: "items:/Lotus/Types/Gameplay/Zariman/Resources/EntropicKuvaItem",
                        candidateIds: ["items:/Lotus/Types/Gameplay/Zariman/Resources/EntropicKuvaItem"],
                        resolutionStatus: "resolved_exact" as const,
                        resolutionNote: "exact",
                    }
                    : { canonicalId: null, candidateIds: [], resolutionStatus: "unmatched_label" as const, resolutionNote: "unmatched" },
            }),
        } as Parameters<typeof appendPatchDocumentedPayouts>[1];
        appendPatchDocumentedPayouts(pinnedOccs, stubResolver, patches!.patchLogs, patches!.sha256, {}, {}, corpus);
        const sceneOccs = pinnedOccs.filter(o => o.section === "MelicaSceneOffers");
        expect(sceneOccs.map(o => o.canonicalId).sort()).toEqual(expectedScenes.map(s => s.itemId).sort());

        for (const scene of expectedScenes) {
            const routes = merged.filter(r => r.rewardItemId === scene.itemId);
            expect(routes, `Expected exactly one route for ${scene.itemId}`).toHaveLength(1);
            const route = routes[0]!;
            expect(route).toMatchObject({
                sourceId: "data:vendor/zariman/cephalon-melica",
                sourceKind: "vendor",
                costsDisposition: "unknown",
                costs: [],
                availability: "available",
                context: {
                    vendorId: "data:vendor/zariman/cephalon-melica",
                    locationLabel: "Yuvan Peak, Earth or Chrysalith, Zariman Ten Zero",
                    variant: "Classroom Supplies",
                },
            });
            expect(route.prerequisites.map(p => p.id).sort()).toEqual([PR.ANGELS_ZARIMAN, PR.WHISPERS_WALL].sort());
            expect(route.evidence.some(e => e.locator === "The Icebind#Rewards" || /cache/i.test(e.field ?? ""))).toBe(false);
            expect(route.evidence).toEqual(expect.arrayContaining([
                expect.objectContaining({ source: "official", sourceUrl: scene.patchUrl, sourceRevision: scene.patchRev }),
            ]));

            const occ = sceneOccs.find(o => o.canonicalId === scene.itemId)!;
            const opp: OpportunityRecord = {
                opportunityId: `opp:${occ.occurrenceId}`,
                entryId: scene.itemId,
                rewardLabel: occ.rawReward,
                dataset: occ.dataset,
                sourceId: passBOpportunitySourceKey(occ),
                sourceLabel: occ.sourceLabel ?? "Cephalon Melica",
                sourceFamily: "shops_vendors_syndicates",
                discoveryOrigin: "sources_to_items",
                context: occ,
                quantityMin: null,
                quantityMax: null,
                chance: 1,
                chanceSemantics: "vendor_offer",
                triggerChance: null,
                effectiveChance: 1,
                costs: [],
                prerequisites: [PR.ANGELS_ZARIMAN, PR.WHISPERS_WALL].map(targetId => ({
                    kind: "quest_or_unlock" as const, targetId, minimum: 1, consumed: false, note: "Vendor access",
                })),
                availability: "current",
                matchedProductionRouteIds: [],
                sourceConflictIds: [],
                derivedFromProduction: false,
                evidenceRefsByField: { identity: [], sourceAndContext: [] },
            };
            expect(bindPassBRouteOpportunities(scene.itemId, [opp], new Map([[occ.occurrenceId, occ]]), routes, id => id))
                .toEqual([{ routeId: route.id, opportunityIds: [opp.opportunityId], kind: "single" }]);
        }

        // When a pinned Cephalon Melica#Classroom Supplies section supplies exact raw vendor rows, prices bind cleanly.
        const syntheticCorpus = {
            getPageObservation: (provider: string, title: string) => {
                if (provider === "warframe_wiki" && title === "Cephalon Melica") {
                    return {
                        resolvedTitle: "Cephalon Melica",
                        missing: false,
                        isExternalOrInterwikiRedirect: false,
                        permanentUrl: "https://wiki.warframe.com/w/Cephalon_Melica?oldid=2999999",
                        revid: 2999999,
                        sha256: "a".repeat(64),
                        retrievedAtUtc: "2026-12-25T00:00:00Z",
                        fullAcquisitionSections: [{
                            headingPath: "Classroom Supplies",
                            locator: "Cephalon Melica#Classroom Supplies",
                            wikitext: [
                                "{{OfferingsBox|Narin_Thumb.png|Narin|Narin Blueprint|Entropic Kuva|400|blueprint=t}}",
                                "{{OfferingsBox|YuvanPeakScene.png|Captura|Yuvan Peak Scene|Entropic Kuva|500}}",
                                "{{OfferingsBox|Melica'sLaboratoryScene.png|Captura|Melica's Laboratory Scene|Entropic Kuva|500}}",
                                "{{OfferingsBox|GlacialLaboratoryScene.png|Captura|Glacial Laboratory Scene|Entropic Kuva|500}}",
                                "{{OfferingsBox|Kuva.png|Kuva|10,500 Kuva|Entropic Kuva|150}}</div>",
                            ].join("\n"),
                        }],
                    };
                }
                return corpus.getPageObservation(provider as "warframe_wiki", title);
            },
        } as unknown as OnlineAcquisitionCorpus;
        const pricedOccs: IndependentOpportunityOccurrence[] = [];
        appendPatchDocumentedPayouts(pricedOccs, stubResolver, patches!.patchLogs, patches!.sha256, {}, {}, syntheticCorpus);
        const pricedScenes = pricedOccs.filter(o => o.section === "MelicaSceneOffers");
        expect(pricedScenes).toHaveLength(3);
        for (const occ of pricedScenes) {
            expect(occ.costsDisposition).toBe("known");
            expect(occ.unknownQuantity).toBeUndefined();
            expect(occ.costs).toEqual([expect.objectContaining({
                currencyOrItemId: "items:/Lotus/Types/Gameplay/Zariman/Resources/EntropicKuvaItem",
                amount: 500,
                consumed: true,
            })]);
        }

        // Seed stale evidence on the same exact vendor/scene identity. Do not require an obsolete route in the current snapshot.
        const glacial = merged.find(r => r.rewardItemId === expectedScenes[1].itemId)!;
        const staleGlacial: AcquisitionRoute = {
            ...glacial, id: "route:verified-338/7b7e64c65f28727f10414106", prerequisites: [], prerequisitesDisposition: "unknown",
            evidence: [{ source: "warframe-wiki", confidence: "verified", dataset: "The Icebind", locator: "The Icebind#Rewards", field: "Frozen cache reward" }],
        };
        const staleRoutes = [staleGlacial];
        buildVerifiedCatalogSupplementRoutes({
            existingRoutes: staleRoutes,
            catalogById: {
                [staleGlacial.rewardItemId]: FULL_CATALOG.recordsById[staleGlacial.rewardItemId]!,
            },
            allItemsRaw,
            exportSyndicatesRaw,
            exportRecipesRaw,
            officialRows: [],
            officialSha256: official.sha256,
        });
        expect(staleGlacial).toMatchObject({
            sourceId: "data:vendor/zariman/cephalon-melica",
            sourceKind: "vendor",
            costsDisposition: "unknown",
            costs: [],
            context: {
                vendorId: "data:vendor/zariman/cephalon-melica",
                locationLabel: "Yuvan Peak, Earth or Chrysalith, Zariman Ten Zero",
                variant: "Classroom Supplies",
            },
        });
        expect(staleGlacial.prerequisites.map(p => p.id).sort()).toEqual([PR.ANGELS_ZARIMAN, PR.WHISPERS_WALL].sort());
        expect(staleGlacial.evidence.some(e => e.locator === "The Icebind#Rewards" || /cache/i.test(e.field ?? ""))).toBe(false);
    });

    it("emits Skiajati built grant via QuestRewards bridge for The Sacrifice penultimate mission", () => {
        const skiajatiId = "items:/Lotus/Weapons/Tenno/Melee/Swords/UmbraKatana/UmbraKatana";
        const routes = [...baseProdRoutes, ...supplementOnProd].filter(r => r.rewardItemId === skiajatiId);
        const questRoute = routes.find(r => r.sourceId === "data:quest/the-sacrifice" && r.sourceKind === "quest");
        expect(questRoute).toBeDefined();
        expect(questRoute).toMatchObject({
            sourceId: "data:quest/the-sacrifice",
            sourceKind: "quest",
            repeatability: "one-time",
            quantityMin: 1,
            quantityMax: 1,
            costsDisposition: "none",
            costs: [],
        });
        expect(questRoute?.context.stageLabel).toMatch(/penultimate mission/i);
        expect(questRoute?.prerequisites).toEqual(expect.arrayContaining([{ kind: "quest", id: PR.APOSTASY }]));
        expect(questRoute?.evidence).toEqual(expect.arrayContaining([
            expect.objectContaining({
                source: "warframe-wiki",
                locator: "Skiajati#Acquisition",
                sourceUrl: "https://wiki.warframe.com/w/Skiajati?oldid=2821344",
            }),
        ]));
    });
});
