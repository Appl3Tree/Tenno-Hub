import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";

import { SOURCE_INDEX_BASE } from "../../src/catalog/sources/sourceCatalogBuilder";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { PR } from "../../src/domain/ids/prereqIds";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { bindIndependentRouteClaims, type OpportunityRecord } from "../buildAcquisitionVerificationLedgers";

import {
    buildIndependentSourcesToItemsInventory,
    createCatalogResolverContext,
    enumerateIndependentRegionalBossCellOccurrences,
    enumerateIndependentRegionalEnemyResourceOccurrences,
    enumerateIndependentRegionalMissionPickups,
    enumerateOfficialDropTableOccurrences,
    IRON_WAKE_FLAWED_EVIDENCE_PATH,
    parseIronWakeFlawedPricingEvidence,
    parseRewardQuantity,
    resolveIronWakeFlawedModOfferCost,
    unwrapStoreItemPaths,
    type IndependentOpportunityOccurrence,
    type IndependentSourcesToItemsInventory,
    type IronWakeFlawedEvidenceFile,
} from "../buildIndependentSourcesToItemsInventory";
import { parseOfficialDropTables, type OfficialRow } from "../lib/officialDropTables";
import { loadOnlineAcquisitionCorpus } from "../lib/onlineAcquisitionCorpus";
import { buildRegionalBossResourceRoutes } from "../lib/regionalBossResourceRoutes";
import { buildRegionalEnemyResourceRoutes } from "../lib/regionalEnemyResourceRoutes";
import { reconcileMissingPlayerAcquisitionRoutes } from "../lib/reconcileMissingPlayerAcquisitionRoutes";
import { reconcileWave3And4Obtainability } from "../lib/reconcileWave3And4Obtainability";
import { buildSalvageContainerRoutes } from "../lib/salvageContainers";
import { bindPassBRouteOpportunities } from "../lib/passBRouteOpportunityBridge";
import resourcePools from "../data/region-resource-pools.v1.json";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, "../..");

describe("Independent regional enemy resources", () => {
    let rows: IndependentOpportunityOccurrence[];
    let input: Parameters<typeof enumerateIndependentRegionalEnemyResourceOccurrences>[0];

    beforeAll(() => {
        const corpus = loadOnlineAcquisitionCorpus(path.join(REPO_ROOT, ".cache/online-acquisition-corpus"));
        const official = JSON.parse(gunzipSync(readFileSync(path.join(REPO_ROOT, "scripts/data/official-drop-rows.current.v1.json.gz"))).toString("utf8")) as {
            sha256: string; rows: OfficialRow[];
        };
        const resolver = createCatalogResolverContext({
            catalog: FULL_CATALOG, dict: {}, exportRecipes: {}, exportBoosterPacks: {}, exportCustoms: {}, exportFlavour: {},
            publicExportItemMaps: [], namedMods: new Map(),
        });
        input = { corpus, officialRows: official.rows, officialSha256: official.sha256, resolver };
        rows = enumerateIndependentRegionalEnemyResourceOccurrences(input);
    });

    function bindingFor(occurrence: IndependentOpportunityOccurrence) {
        const canonicalId = occurrence.canonicalId!;
        const quantityMin = occurrence.parsed.quantity;
        const opportunity: OpportunityRecord = {
            opportunityId: `opp:${occurrence.occurrenceId}`, entryId: canonicalId, dataset: occurrence.dataset, context: occurrence,
            sourceFamily: "enemies_containers_gathering", discoveryOrigin: "sources_to_items", sourceId: occurrence.sourceId, sourceLabel: occurrence.sourceLabel!,
            rewardLabel: occurrence.rawReward, quantityMin, quantityMax: occurrence.parsed.quantityMax ?? quantityMin, chance: occurrence.chance,
            triggerChance: occurrence.triggerChance!, effectiveChance: occurrence.effectiveChance!, chanceSemantics: occurrence.chanceSemantics,
            availability: "current", costs: [], prerequisites: [], sourceConflictIds: [], evidenceRefsByField: { identity: [], sourceAndContext: [] },
            derivedFromProduction: false, matchedProductionRouteIds: [],
        };
        const occurrences = new Map([[occurrence.occurrenceId, occurrence]]);
        return { opportunity, bind: (candidate: AcquisitionRoute, slot = opportunity) =>
            bindIndependentRouteClaims(canonicalId, [slot], occurrences, [candidate], (id) => id) };
    }

    it("joins the Arid Lancer's DE trigger to exact non-Survival Mars slots and access", () => {
        const arid = rows.filter(({ sourceId }) => sourceId === "data:resourcebyavatar/arid-lancer");
        expect(arid.map(({ canonicalId }) => canonicalId).sort()).toEqual([
            "items:/Lotus/Types/Items/MiscItems/Gallium", "items:/Lotus/Types/Items/MiscItems/Morphic",
            "items:/Lotus/Types/Items/MiscItems/Salvage", "items:/Lotus/Types/Items/Research/EnergyFragment",
        ]);
        expect(arid.find(({ rawReward }) => rawReward === "Morphics")).toMatchObject({
            dataset: "wiki_primary_mechanics", section: "RegionalEnemyResources",
            sourceLabel: "Arid Lancer (Mars)", stage: "Defeat the enemy in an applicable non-Survival mission",
            poolKey: JSON.stringify(["RegionalEnemyResources", "data:resourcebyavatar/arid-lancer", "planet:mars"]),
            slotIndex: 0, slotCount: 1,
            parsed: { quantity: 1, baseLabel: "Morphics" },
            chance: .1106, triggerChance: .07, effectiveChance: .007742, chanceSemantics: "enemy_trigger_x_conditional_slot",
            regionalResourceEvidence: {
                regionId: "planet:mars", locationLabel: "Mars", excludedGameMode: "Survival",
                prerequisiteIds: [PR.JUNCTION_EARTH_MARS],
                access: { locator: "Mars#Lead", excerpt: expect.stringContaining("Mars Junction]] on [[Earth]]") },
                membership: { locator: "Mars#Enemies", excerpt: expect.stringContaining("*{{E|Arid Lancer}}") },
                selection: { locator: "Region Resource#Calculated_Drop_Chances",
                    excerpt: "| Mars || {{Resource|Morphics}} || 1x || Uncommon || {{Math|22.11% / 2|p=y|round=0.01}}" },
                outerRoll: { locator: "Resource Drops by Source :: Arid Lancer :: row[0]",
                    excerpt: expect.stringContaining("Arid Lancer | Resource Drop Chance: 7.00% | Region Resource — Very Common (100.00%)") },
            },
        });
    });

    it("joins distinct Frontier forest and Plains mission memberships without assigning a region by enemy family", () => {
        const frontier = rows.find(({ sourceId, rawReward }) => sourceId === "data:resourcebyavatar/frontier-lancer" && rawReward === "Neurodes");
        expect(frontier).toMatchObject({ chance: .0201, triggerChance: .07, regionalResourceEvidence: {
            regionId: "planet:earth", locationLabel: "Earth", prerequisiteIds: [],
            membership: { locator: "Module:Enemies/data/grineer :: Frontier Lancer :: General", excerpt: expect.stringContaining("Grineer Forest") },
        } });
        const plains = rows.find(({ sourceId, rawReward }) => sourceId === "data:resourcebyavatar/tusk-hellion" && rawReward === "Ferrite");
        expect(plains).toMatchObject({ chance: .3794, triggerChance: .07, parsed: { quantity: 50, quantityMax: 100 },
            regionalResourceEvidence: {
                locationLabel: "Plains of Eidolon", regionId: "planet:earth",
                membership: { excerpt: expect.stringContaining('"InternalName":"/Lotus/Types/Enemies/Grineer/Eidolon/EidolonJetpackMarine"') },
                mission: { locator: "Module:Missions/data :: MissionDetails (SolNode228) / RegionResources.Earth",
                    excerpt: expect.stringContaining('"Earth":["Ferrite","Rubedo","Neurodes","Detonite Ampule"]') },
                outerRoll: { printedCopies: 2, locator: "Resource Drops by Source :: Tusk Hellion :: row[0]" },
            } });
        expect(rows.some(({ sourceId }) => sourceId === "data:resourcebyavatar/tusk-command-dargyn")).toBe(false);
        const fusionMorphics = rows.filter(({ sourceId, rawReward }) => sourceId === "data:resourcebyavatar/fusion-moa" && rawReward === "Morphics");
        // Phobos and Pluto share an identical 2.01% Morphics slot (vetoed); Europa's 1% slot is distinct.
        expect(fusionMorphics.map(({ chance, regionalResourceEvidence }) => [regionalResourceEvidence?.locationLabel, chance])).toEqual([["Europa", .01]]);
        expect(rows.some(({ sourceId }) => sourceId === "data:resourcebyavatar/leaper")).toBe(false);
    });

    it("retains two distinct regional selection cells for the same avatar and reward", () => {
        const polymer = rows.filter(({ sourceId, rawReward }) => sourceId === "data:resourcebyavatar/butcher" && rawReward === "Polymer Bundle");
        expect(polymer.map(({ chance, parsed, regionalResourceEvidence }) => [regionalResourceEvidence?.locationLabel,
            chance, parsed.quantity, parsed.quantityMax, regionalResourceEvidence?.membership.locator]).sort()).toEqual([
            ["Mercury", .1106, 40, 75, "Mercury#Enemies"], ["Uranus", .3794, 40, 75, "Uranus#Enemies"],
        ]);
    });

    it("vetoes Eris payouts also evidenced in non-emitting Deimos without discarding distinct slots", () => {
        const charger = rows.filter(({ sourceId }) => sourceId === "data:resourcebyavatar/charger");
        // Both regions list Charger with 1× Neurodes at 1% and 150–200 Nano Spores at 75.88%.
        // Deimos's 22.11% Mutagen Sample cell is distinct from Eris's 1% cell.
        expect(charger.map(({ rawReward }) => rawReward).sort()).toEqual(["Mutagen Sample", "Plastids"]);
        expect(charger.find(({ rawReward }) => rawReward === "Mutagen Sample"))
            .toMatchObject({ chance: .01, triggerChance: .07, regionalResourceEvidence: { locationLabel: "Eris" } });
        expect(charger.find(({ rawReward }) => rawReward === "Plastids"))
            .toMatchObject({ chance: .2211, parsed: { quantity: 15, quantityMax: 25 }, regionalResourceEvidence: { locationLabel: "Eris" } });
        expect(rows.find(({ sourceId, rawReward }) => sourceId === "data:resourcebyavatar/boiler" && rawReward === "Neurodes"))
            .toMatchObject({ chance: .01, regionalResourceEvidence: { locationLabel: "Eris" } });
    });

    it("withholds a source with mismatched or repeated DE avatar rolls", () => {
        const sourceId = "data:resourcebyavatar/arid-lancer";
        const published = input.officialRows.find((row) => row.sourceId === sourceId && row.label === "Region Resource")!;
        expect(enumerateIndependentRegionalEnemyResourceOccurrences({ ...input, officialRows: [{ ...published, trigger: .15 }] })).toEqual([]);
        expect(enumerateIndependentRegionalEnemyResourceOccurrences({ ...input, officialRows: [published, { ...published }] })).toEqual([]);
    });

    it("binds both Dargyns and four named Salvage containers as exact current sources", () => {
        const official = JSON.parse(gunzipSync(readFileSync(path.join(REPO_ROOT, "scripts/data/official-drop-rows.v1.json.gz"))).toString("utf8")) as {
            sha256: string; rows: OfficialRow[];
        };
        const catalog = FULL_CATALOG.recordsById;
        const dargyns = ["data:resourcebyavatar/tusk-dargyn", "data:resourcebyavatar/tusk-shield-dargyn"];
        const namedContainers = ["data:resourcebyavatar/dusty-storage-container", "data:resourcebyavatar/dusty-storage-crate",
            "data:resourcebyavatar/polished-storage-container", "data:resourcebyavatar/polished-storage-crate"];
        const enemies = buildRegionalEnemyResourceRoutes(official.rows, catalog, SOURCE_INDEX_BASE, official.sha256);
        const containers = buildSalvageContainerRoutes(official.rows, official.sha256, catalog, SOURCE_INDEX_BASE);
        for (const sourceId of [...dargyns, ...namedContainers]) {
            const routes = (dargyns.includes(sourceId) ? enemies : containers).filter(route => route.sourceId === sourceId);
            expect(routes, sourceId).toHaveLength(dargyns.includes(sourceId) ? 4 : 1);
            for (const route of routes) {
                const occurrence = rows.find(occ => occ.sourceId === route.sourceId && occ.canonicalId === route.rewardItemId);
                expect(occurrence, route.id).toBeDefined();
                const { opportunity } = bindingFor(occurrence!);
                const binding = (candidate: AcquisitionRoute) => bindPassBRouteOpportunities(route.rewardItemId, [opportunity],
                    new Map([[occurrence!.occurrenceId, occurrence!]]), [candidate], id => id);
                expect(binding(route), route.id).toEqual([{ routeId: route.id, opportunityIds: [opportunity.opportunityId], kind: "single" }]);
                const missingAnchor = { ...route, evidence: route.evidence.filter(e => e.locator !==
                    "Module:Missions/data :: MissionDetails (SolNode228) / RegionResources.Earth" && e.dataset !== "Warframe Wiki: Storage Container") };
                expect(binding(missingAnchor), route.id).toEqual([]);
            }
        }
        expect(containers.every(route => namedContainers.includes(route.sourceId))).toBe(true);
    });

    it("binds the three exact Vor payouts without treating the original direct row as another payout", () => {
        const sourceId = "data:resourcebyavatar/captain-vor";
        const slots = enumerateIndependentRegionalBossCellOccurrences(input).filter(slot => slot.sourceId === sourceId);
        const catalog = Object.fromEntries(Object.values(resourcePools.ids).map(path => [`items:/Lotus/Types/${path}`, {}]));
        const routes = buildRegionalBossResourceRoutes(input.officialRows.filter(row => row.sourceId === sourceId), catalog).routes
            .filter(route => route.rewardItemId === "items:/Lotus/Types/Items/MiscItems/OrokinCell");
        const bindings = (candidates: AcquisitionRoute[], occurrences: IndependentOpportunityOccurrence[] = slots) =>
            bindPassBRouteOpportunities(routes[0]!.rewardItemId, occurrences.map(slot => bindingFor(slot).opportunity),
                new Map(occurrences.map(slot => [slot.occurrenceId, slot])), candidates, id => id);
        expect(bindings(routes).map(result => [result.routeId, result.opportunityIds])).toEqual(routes.map(route => [route.id, [
            `opp:regional-boss-cell:${sourceId}:${route.context.nodeId}:${route.id.endsWith("/regional") ? 0 : 1}`,
        ]]).sort(([a], [b]) => String(a).localeCompare(String(b), "en")));
        const direct = routes.find(route => route.context.variant === "Direct Orokin Cell slot")!;
        const directSlot = slots.find(slot => slot.regionalBossCellEvidence?.nodeId === "data:node/ceres/exta" && slot.slotIndex === 1)!;
        expect(bindings([direct], [{ ...directSlot, regionalBossCellEvidence: undefined }])).toEqual([]);
        expect(bindings([{ ...direct, context: { ...direct.context, nodeId: "data:node/mercury/tolstoj" } }])).toEqual([]);
    });

    it("enumerates exact ground regional mission pickups while withholding Venus and Ropalolyst", () => {
        const exportRegions = JSON.parse(readFileSync(path.join(REPO_ROOT, "external/warframe-public-export-plus/raw/ExportRegions.json"), "utf8"));
        const dict = JSON.parse(readFileSync(path.join(REPO_ROOT, "external/warframe-public-export-plus/raw/dict.en.json"), "utf8"));
        const pickups = enumerateIndependentRegionalMissionPickups({ corpus: input.corpus, resolver: input.resolver, exportRegions, dict });

        const cassini = pickups.filter(({ sourceId }) => sourceId === "data:node/saturn/cassini");
        expect(cassini.map(({ rawReward }) => rawReward).sort()).toEqual(["Detonite Ampule", "Nano Spores", "Orokin Cell", "Plastids"]);
        expect(cassini.find(({ rawReward }) => rawReward === "Orokin Cell")).toMatchObject({
            section: "RegionalMissionPickups", gameMode: "Capture",
            stage: "Regional enemy and container pickups", chance: 0.0201, triggerChance: null, effectiveChance: null,
            parsed: { quantity: 1, quantityMax: 1, baseLabel: "Orokin Cell" },
            regionalMissionEvidence: { nodeTag: "SolNode70", locationLabel: "Saturn", prerequisiteIds: [PR.JUNCTION_EUROPA_SATURN] },
        });
        expect(pickups.find(({ sourceId, rawReward }) => sourceId === "data:node/mars/ares" && rawReward === "Salvage")).toMatchObject({
            chance: 0.7588, parsed: { quantity: 75, quantityMax: 150 },
        });
        expect(pickups.some(({ sourceId }) => sourceId === "data:node/eris-mortem/akkad")).toBe(true);
        expect(pickups.find(({ sourceId, rawReward }) => sourceId === "data:node/eris-mortem/kala-azar" && rawReward === "Plastids"))
            .toMatchObject({ regionalMissionEvidence: { nodeTag: "SolNode164" } });
        expect(pickups.some(({ sourceId }) => sourceId === "data:node/eris-mortem/kalaazar")).toBe(false);
        // Venus table sums to 99.54% (conflicts with complete single-selection pool) and Ropalolyst has a distinct quest lock.
        expect(pickups.some(({ sourceId }) => sourceId.startsWith("data:node/venus/"))).toBe(false);
        expect(pickups.some(({ sourceId }) => sourceId === "data:node/jupiter/the-ropalolyst")).toBe(false);
        for (const sourceId of [
            "data:node/earth/erpo", "data:node/mars/syrtis", "data:node/jupiter/galilea", "data:node/neptune/salacia",
            // Uranus Submersible (Tellurium replaces Rare) and node-gated missions must not inherit planet-only proofs.
            "data:node/uranus/puck", "data:node/lua/apollo", "data:node/jupiter/ganymede", "data:node/pluto/hades",
            "data:node/earth/oro", "data:node/void/mot",
        ]) {
            expect(pickups.some(occurrence => occurrence.sourceId === sourceId), sourceId).toBe(false);
        }

        const merrow = pickups.filter(({ sourceId }) => sourceId === "data:node/sedna/merrow");
        expect(merrow.map(({ canonicalId, parsed, chance }) => [canonicalId, parsed.quantity, parsed.quantityMax, chance]).sort()).toEqual([
            ["items:/Lotus/Types/Items/MiscItems/AlloyPlate", 50, 150, 0.1128],
            ["items:/Lotus/Types/Items/MiscItems/Rubedo", 15, 25, 0.3872],
            ["items:/Lotus/Types/Items/MiscItems/Salvage", 75, 150, 0.3872],
            ["items:/Lotus/Types/Items/Research/ChemFragment", 1, 1, 0.1128],
        ]);
        for (const pickup of merrow) {
            expect(pickup).toMatchObject({ gameMode: "Assassination", triggerChance: null, effectiveChance: null,
                regionalMissionEvidence: { nodeTag: "SolNode193", prerequisiteIds: [PR.JUNCTION_SEDNA_ERIS],
                    membership: { revision: 2834962 }, selection: { revision: 2774735 },
                    itemEntry: { itemId: "items:/Lotus/Types/Items/MiscItems/KelaArenaToken", minimumHeld: 25, consumedOnCompletion: 12,
                        evidence: { locator: "Rathuum#Locations", revision: 2697818, excerpt: expect.stringContaining("successfully completing the mission will cost each player 12 points") } },
                },
            });
        }
        // Only the independently proven fee counts, on the exact mission for that fee.
        const changedFee = enumerateIndependentRegionalMissionPickups({ corpus: input.corpus, resolver: input.resolver, dict, exportRegions: {
            SolNode193: { ...exportRegions.SolNode193, miscItemFee: { ...exportRegions.SolNode193.miscItemFee, ItemCount: 12 } },
            SolNode70: { ...exportRegions.SolNode70, miscItemFee: exportRegions.SolNode193.miscItemFee },
        } });
        expect(changedFee).toEqual([]);

        const cellOcc = cassini.find(({ rawReward }) => rawReward === "Orokin Cell")!;
        const { opportunity } = bindingFor(cellOcc);
        const opp = { ...opportunity, sourceFamily: "missions" as const, triggerChance: null, effectiveChance: null, availability: "unknown" as const,
            prerequisites: [{ kind: "quest_or_unlock" as const, targetId: PR.JUNCTION_EUROPA_SATURN, minimum: 1, consumed: false,
                note: "Saturn Junction access" }] };
        const { selection, membership, access } = cellOcc.regionalMissionEvidence!;
        const evidence = [selection, membership, access].map((ref): SourceEvidence => ({
            source: "warframe-wiki", dataset: "Warframe Wiki: Region Resource", confidence: "verified", sourceUrl: ref.permanentUrl,
            sourceRevision: `revid:${ref.revision}`, locator: ref.locator, recordKey: ref.sha256, field: ref.excerpt,
        }));
        const matchedRoute: AcquisitionRoute = {
            id: "route:region-resource/test-cassini-cell", rewardItemId: cellOcc.canonicalId!, sourceId: cellOcc.sourceId, sourceKind: "mission",
            rewardAlias: { value: "Orokin Cell", scope: "exact-source", sourceDataset: "Warframe Wiki: Region Resource", rationale: "Test", evidence: evidence[0]! },
            context: { nodeId: cellOcc.sourceId, gameMode: "Capture", isEvent: false, locationLabel: "Saturn", stageLabel: "Regional enemy and container pickups" },
            quantityMin: 1, quantityMax: 1,
            chance: { kind: "conditional", value: 0.0201, semantics: "table-slot", condition: "Wiki calculated selection", trigger: { kind: "unknown", reason: "Varies by source" } },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "node", id: PR.JUNCTION_EUROPA_SATURN }],
            availability: "unknown", evidence,
        };
        const bind = (candidate: AcquisitionRoute) => bindPassBRouteOpportunities(cellOcc.canonicalId!, [opp],
            new Map([[cellOcc.occurrenceId, cellOcc]]), [candidate], id => id);
        expect(bind(matchedRoute)).toEqual([{ routeId: matchedRoute.id, opportunityIds: [opp.opportunityId], kind: "single" }]);
        // Never bind to a normal mission completion reward or wrong mode/quantity.
        expect(bind({ ...matchedRoute, context: { ...matchedRoute.context, stageLabel: undefined }, chance: { kind: "known", value: 0.0201, semantics: "table-slot" } })).toEqual([]);
        expect(bind({ ...matchedRoute, context: { ...matchedRoute.context, gameMode: "Survival" } })).toEqual([]);
        expect(bind({ ...matchedRoute, quantityMax: 2 })).toEqual([]);
        expect(bind({ ...matchedRoute, evidence: evidence.slice(0, 2) })).toEqual([]);
    });

    it("binds the pinned Mars Gallium range only with both exact endpoints", () => {
        const sourceId = "data:resourcebyavatar/arid-lancer";
        const canonicalId = "items:/Lotus/Types/Items/MiscItems/Gallium";
        const occurrence = rows.find((row) => row.sourceId === sourceId && row.canonicalId === canonicalId)!;
        expect(occurrence).toMatchObject({ chance: .0201, triggerChance: .07, parsed: { quantity: 1, quantityMax: 2 },
            regionalResourceEvidence: { selection: { revision: 2774735, excerpt: "| Mars || {{Resource|Gallium}} || 1-2x || Rare || 2.01%" } } });
        const wiki: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Region Resource", confidence: "inferred" };
        const route: AcquisitionRoute = {
            id: "route:regional-enemy-resource/gallium-control", rewardItemId: canonicalId, sourceId, sourceKind: "enemy",
            rewardAlias: { value: "Gallium", scope: "exact-source", sourceDataset: wiki.dataset, rationale: "Mars selection cell", evidence: wiki },
            context: { enemyId: sourceId, locationLabel: "Mars", stageLabel: "Defeat the enemy in an applicable non-Survival mission" },
            quantityMin: 1, quantityMax: 2, availability: "available",
            chance: { kind: "conditional", value: .0201, semantics: "table-slot", condition: "Regional selection after the enemy resource roll",
                trigger: { kind: "known", value: .07, semantics: "independent-roll" } },
            inputs: [], inputDisposition: "none", costs: [], costsDisposition: "none",
            prerequisites: [{ kind: "node", id: PR.JUNCTION_EARTH_MARS }], prerequisitesDisposition: "partially-known",
            evidence: [wiki, { source: "official", dataset: "Digital Extremes published drop tables", field: "Enemy Region Resource roll", confidence: "verified" },
                { source: "warframe-wiki", dataset: "Warframe Wiki: regional enemy list", field: "Regional enemy list", confidence: "verified" }],
        };
        const { opportunity, bind } = bindingFor(occurrence);
        expect(bind(route)).toEqual([{ routeId: route.id, opportunityIds: [opportunity.opportunityId], kind: "single" }]);
        expect(bind({ ...route, quantityMin: 2 })).toEqual([]);
        expect(bind({ ...route, quantityMin: null })).toEqual([]);
        expect(bind({ ...route, quantityMax: 3 })).toEqual([]);
        expect(bind({ ...route, quantityMax: 1 })).toEqual([]);
        expect(bind({ ...route, quantityMax: null })).toEqual([]);
        expect(bind(route, { ...opportunity, quantityMax: 1 })).toEqual([]);
        expect(bind({ ...route, context: { ...route.context, locationLabel: "Uranus" } })).toEqual([]);
    });

    it("binds an exact level-restricted Void slot but not similar enemy, trigger, slot, or stage", () => {
        const sourceId = "data:resourcebyavatar/corrupted-bombard";
        const canonicalId = "items:/Lotus/Types/Items/MiscItems/ArgonCrystal";
        const occurrence = rows.find((row) => row.sourceId === sourceId && row.canonicalId === canonicalId)!;
        expect(occurrence).toMatchObject({ chance: .0201, triggerChance: .07, regionalResourceEvidence: {
            regionId: "region:void", locationLabel: "Void", minimumMissionLevel: 30,
            prerequisiteIds: [PR.JUNCTION_EARTH_MARS],
            membership: { locator: "Void#Enemies", excerpt: "Level 30+ Only\n*{{E|Corrupted Bombard}}" },
        } });
        const evidence: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Region Resource", confidence: "inferred" };
        const chance = { kind: "conditional", value: .0201, semantics: "table-slot", condition: "Regional selection after the enemy resource roll",
            trigger: { kind: "known", value: .07, semantics: "independent-roll" } } as const;
        const route: AcquisitionRoute = {
            id: "route:regional-enemy-resource/argon-control", rewardItemId: canonicalId, sourceId, sourceKind: "enemy",
            rewardAlias: { value: "Argon Crystal", scope: "exact-source", sourceDataset: evidence.dataset, rationale: "Void selection cell", evidence },
            context: { enemyId: sourceId, locationLabel: "Void", stageLabel: "Defeat the enemy in a level 30+ Void mission" },
            quantityMin: 1, quantityMax: 1, chance, availability: "available", inputs: [], inputDisposition: "none",
            costs: [], costsDisposition: "none", prerequisites: [{ kind: "node", id: PR.JUNCTION_EARTH_MARS }],
            prerequisitesDisposition: "partially-known", evidence: [evidence,
                { source: "official", dataset: "Digital Extremes published drop tables", field: "Enemy Region Resource roll", confidence: "verified" },
                { source: "warframe-wiki", dataset: "Warframe Wiki: regional enemy list", field: "Regional enemy list", confidence: "verified" },
            ],
        };
        const { opportunity, bind } = bindingFor(occurrence);
        const expected = [{ routeId: route.id, opportunityIds: [opportunity.opportunityId], kind: "single" }];
        expect(bind(route)).toEqual(expected);
        expect(bind({ ...route, quantityMin: null, quantityMax: null })).toEqual(expected);
        expect(bind({ ...route, sourceId: "data:resourcebyavatar/bombard" })).toEqual([]);
        expect(bind({ ...route, chance: { ...chance, trigger: { ...chance.trigger, value: .15 } } })).toEqual([]);
        expect(bind({ ...route, chance: { ...chance, value: .1106 } })).toEqual([]);
        expect(bind({ ...route, context: { ...route.context, stageLabel: "Defeat the enemy where it spawns" } })).toEqual([]);
        expect(bind({ ...route, quantityMax: 2 })).toEqual([]);
        expect(bind({ ...route, context: { ...route.context, locationLabel: "Kuva Fortress" } })).toEqual([]);
        expect(bind({ ...route, prerequisites: [] })).toEqual([]);
    });
});

describe("Independent Sources-to-Items Opportunity Inventory (Section 6.2)", () => {
    let inventory: IndependentSourcesToItemsInventory;

    beforeAll(() => {
        inventory = buildIndependentSourcesToItemsInventory(REPO_ROOT);
    }, 30_000);

    it.each([
        ["post-capture Grustrag inbox", "items:/Lotus/Types/Recipes/Components/BrandRemovalBlueprint", "GrustragBoltInboxGrant", reconcileWave3And4Obtainability],
        ["historical Rathuum first clear", "items:/Lotus/Types/Items/SyndicateDogTags/KelaEventDogTag", "ArchivedPersonalPayouts", reconcileWave3And4Obtainability],
        ["paired Vinquibus melee form", "items:/Lotus/Weapons/Tenno/Bayonet/TnBayonetMeleeWeapon", "ResourceAndOperationPayouts", reconcileMissingPlayerAcquisitionRoutes],
    ] as const)("binds %s without accepting a fabricated table roll", (_name, id, section, reconcile) => {
        const occurrence = inventory.occurrences.find(occ => occ.canonicalId === id && occ.section === section)!;
        const [route] = reconcile([], { [id]: FULL_CATALOG.recordsById[id] });
        const opportunity: OpportunityRecord = {
            opportunityId: `opp:${occurrence.occurrenceId}`, entryId: id, dataset: occurrence.dataset,
            context: { section: occurrence.section, stage: occurrence.stage!, rotation: null, refinement: null, gameMode: null, isEvent: occurrence.isEvent ?? false,
                poolKey: occurrence.poolKey, slotIndex: occurrence.slotIndex, slotCount: occurrence.slotCount },
            sourceId: occurrence.sourceId, sourceLabel: occurrence.sourceLabel!, rewardLabel: occurrence.rawReward,
            sourceFamily: "enemies_containers_gathering", discoveryOrigin: "sources_to_items", quantityMin: 1, quantityMax: 1,
            chance: 1, chanceSemantics: "deterministic", effectiveChance: 1, triggerChance: null, availability: occurrence.availability!, costs: [], prerequisites: [],
            sourceConflictIds: [], evidenceRefsByField: { identity: [], sourceAndContext: [] }, derivedFromProduction: false, matchedProductionRouteIds: [],
        };
        const bind = (candidate: AcquisitionRoute) => bindPassBRouteOpportunities(id, [opportunity], new Map([[occurrence.occurrenceId, occurrence]]), [candidate], item => item);
        expect(bind(route!)).toEqual([{ routeId: route!.id, opportunityIds: [opportunity.opportunityId], kind: "single" }]);
        expect(bind({ ...route!, chance: { kind: "known", value: .5, semantics: "table-slot" } })).toEqual([]);
        expect(bind({ ...route!, context: { ...route!.context, stageLabel: "Generic enemy drop" } })).toEqual([]);
    });

    it("keeps Ostimyr (M) Magnificent distinct from ordinary Deimos fish (M) Medium", () => {
        const payouts = inventory.occurrences.filter(occ => occ.section === "FishingDismantlingProducts" && occ.rawReward === "Ferment Bladder"
            && (occ.stage === "Process Ostimyr with Daughter" || occ.stage === "Process Amniophysi with Daughter"));
        const mediumOrMagnificent = payouts.filter(occ => occ.costs?.[0]?.rawLabel.endsWith(" (M)"))
            .map(occ => [occ.costs![0]!.currencyOrItemId?.split("/").at(-1), occ.parsed.quantity]).sort();
        expect(mediumOrMagnificent).toEqual([["HybridUncommonAFishItemLarge", 4], ["InfestedCommonDFishItemMedium", 3]]);
        expect(payouts.filter(occ => occ.stage === "Process Ostimyr with Daughter")
            .map(occ => [occ.costs![0]!.rawLabel, occ.parsed.quantity]).sort()).toEqual([
            ["Ostimyr (A)", 3], ["Ostimyr (B)", 2], ["Ostimyr (M)", 4],
        ]);
    });
    it("keeps the fully scoped Orokin Cell table without a source-wide duplicate direct payout", () => {
        const sourceId = "data:resourcebyavatar/captain-vor";
        const slots = inventory.occurrences.filter(occ => occ.sourceId === sourceId
            && occ.canonicalId === "items:/Lotus/Types/Items/MiscItems/OrokinCell");
        expect(slots.map(slot => [slot.regionalBossCellEvidence?.nodeId, slot.slotIndex]).sort()).toEqual([
            ["data:node/ceres/exta", 0], ["data:node/ceres/exta", 1], ["data:node/mercury/tolstoj", 1],
        ]);
    });

    it("never imports or reads production acquisition routes, certifications, or review ledgers", () => {
        const scriptSource = readFileSync(
            path.join(REPO_ROOT, "scripts/buildIndependentSourcesToItemsInventory.ts"),
            "utf8",
        );
        expect(scriptSource).not.toContain("acquisition-routes.v2.auto.json");
        expect(scriptSource).not.toContain("acquisition-route-sources.v2.auto.json");
        expect(scriptSource).not.toContain("item-certifications.v1.json");
        expect(scriptSource).not.toContain("research-reviews.v1.json");
    });

    it("independently discovers Sedna Rathuum Nakki (0->10), Yam (10->15), Vodyanoi (15->25) KelaArenaToken payouts and Merrow 25 miscItemFee from ExportRegions.json", () => {
        const judgementPointsId = "items:/Lotus/Types/Items/MiscItems/KelaArenaToken";

        const regionRewards = inventory.occurrences.filter(
            (occ) =>
                occ.dataset === "public_export_regions" &&
                occ.section === "RegionMissionRewards" &&
                occ.canonicalId === judgementPointsId,
        );
        expect(regionRewards).toHaveLength(3);

        const byNodeTag = new Map(regionRewards.map((occ) => [occ.sourceId, occ]));

        // Nakki (SolNode190): 0 minimum balance -> 10 earned
        const nakki = byNodeTag.get("SolNode190");
        expect(nakki).toBeDefined();
        expect(nakki?.sourceLabel).toBe("Sedna / Nakki");
        expect(nakki?.resolutionStatus).toBe("resolved_exact");
        expect(nakki?.parsed.quantity).toBe(10);
        expect(nakki?.chance).toBe(1);
        expect(nakki?.entryFee).toEqual({
            itemPath: "/Lotus/Types/Items/MiscItems/KelaArenaToken",
            canonicalItemId: judgementPointsId,
            count: 0,
            consumed: false,
        });

        // Yam (SolNode199): 10 minimum non-consumed balance -> 15 earned
        const yam = byNodeTag.get("SolNode199");
        expect(yam).toBeDefined();
        expect(yam?.sourceLabel).toBe("Sedna / Yam");
        expect(yam?.resolutionStatus).toBe("resolved_exact");
        expect(yam?.parsed.quantity).toBe(15);
        expect(yam?.chance).toBe(1);
        expect(yam?.entryFee).toEqual({
            itemPath: "/Lotus/Types/Items/MiscItems/KelaArenaToken",
            canonicalItemId: judgementPointsId,
            count: 10,
            consumed: false,
        });

        // Vodyanoi (SolNode183): 15 minimum non-consumed balance -> 25 earned
        const vodyanoi = byNodeTag.get("SolNode183");
        expect(vodyanoi).toBeDefined();
        expect(vodyanoi?.sourceLabel).toBe("Sedna / Vodyanoi");
        expect(vodyanoi?.resolutionStatus).toBe("resolved_exact");
        expect(vodyanoi?.parsed.quantity).toBe(25);
        expect(vodyanoi?.chance).toBe(1);
        expect(vodyanoi?.entryFee).toEqual({
            itemPath: "/Lotus/Types/Items/MiscItems/KelaArenaToken",
            canonicalItemId: judgementPointsId,
            count: 15,
            consumed: false,
        });

        // Merrow (SolNode193): 25 KelaArenaToken miscItemFee assassination gate
        const merrowFee = inventory.occurrences.find(
            (occ) =>
                occ.dataset === "public_export_regions" &&
                occ.section === "RegionMiscItemFees" &&
                occ.sourceId === "SolNode193",
        );
        expect(merrowFee).toBeDefined();
        expect(merrowFee?.sourceLabel).toBe("Sedna / Merrow");
        expect(merrowFee?.canonicalId).toBe(judgementPointsId);
        expect(merrowFee?.chanceSemantics).toBe("entry_fee_gate");
        expect(merrowFee?.entryFee).toEqual({
            itemPath: "/Lotus/Types/Items/MiscItems/KelaArenaToken",
            canonicalItemId: judgementPointsId,
            count: 25,
            consumed: true,
        });
    });

    it("independently discovers Citrine's 4 blueprints on Mars/Tyana Pass Rotation C (8.62% / 5.65%) AND Otak's ExportSyndicates / vendor offers", () => {
        const expectedCitrineBps = [
            {
                id: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint",
                chance: 0.0862,
                belric: 500,
                rania: 500,
            },
            {
                id: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisBlueprint",
                chance: 0.0565,
                belric: 350,
                rania: 350,
            },
            {
                id: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeHelmetBlueprint",
                chance: 0.0565,
                belric: 350,
                rania: 350,
            },
            {
                id: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeSystemsBlueprint",
                chance: 0.0565,
                belric: 300,
                rania: 350,
            },
        ] as const;

        const belricId = "items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal";
        const raniaId = "items:/Lotus/Types/Items/MiscItems/LastWishItems/RedCrystal";

        let totalBelric = 0;
        let totalRania = 0;

        for (const expected of expectedCitrineBps) {
            // 1. Official DE Drop Tables: Mars / Tyana Pass Rotation C
            const tyanaHits = inventory.occurrences.filter(
                (occ) =>
                    occ.dataset === "official_drop_tables" &&
                    occ.section === "Missions" &&
                    occ.sourceId === "data:node/mars/tyana-pass" &&
                    occ.rotation === "C" &&
                    occ.canonicalId === expected.id,
            );
            expect(tyanaHits).toHaveLength(1);
            expect(tyanaHits[0]?.resolutionStatus).toBe("resolved_exact");
            expect(tyanaHits[0]?.chance).toBeCloseTo(expected.chance, 6);

            // 2. Otak's Unearth Citrine vendor exchange (Belric + Rania Crystal Fragments)
            const otakCitrineHits = inventory.occurrences.filter(
                (occ) =>
                    occ.dataset === "syndicate_vendor_catalog" &&
                    occ.section === "OtakCitrineExchange" &&
                    occ.sourceId === "data:vendor/deimos/otak" &&
                    occ.vendorSubId === "otak" &&
                    occ.canonicalId === expected.id,
            );
            expect(otakCitrineHits).toHaveLength(1);
            const costs = otakCitrineHits[0]?.costs ?? [];
            const belricCost = costs.find((c) => c.currencyOrItemId === belricId)?.amount ?? 0;
            const raniaCost = costs.find((c) => c.currencyOrItemId === raniaId)?.amount ?? 0;
            expect(belricCost).toBe(expected.belric);
            expect(raniaCost).toBe(expected.rania);
            totalBelric += belricCost;
            totalRania += raniaCost;
        }

        expect(totalBelric).toBe(1500);
        expect(totalRania).toBe(1550);

        // 3. Otak's ExportSyndicates (EntratiSyndicate) standing offers & SYNDICATE_VENDOR_CATALOG offerings
        const otakExportSyndicateFavours = inventory.occurrences.filter(
            (occ) =>
                occ.dataset === "public_export_syndicates" &&
                occ.section === "SyndicateFavours" &&
                occ.sourceId === "EntratiSyndicate" &&
                occ.vendorSubId === "otak",
        );
        expect(otakExportSyndicateFavours.length).toBeGreaterThanOrEqual(10);
        expect(
            otakExportSyndicateFavours.some(
                (occ) =>
                    occ.canonicalId ===
                        "items:/Lotus/Types/Recipes/DeimosRecipes/Prospecting/DeimosCommonGemACutBlueprint" &&
                    occ.standingCost === 1000 &&
                    occ.rankRequired === 0,
            ),
        ).toBe(true);

        const otakCatalogOfferings = inventory.occurrences.filter(
            (occ) =>
                occ.dataset === "syndicate_vendor_catalog" &&
                occ.section === "SyndicateVendorOfferings" &&
                occ.sourceId === "data:vendor/deimos/otak",
        );
        expect(otakCatalogOfferings.length).toBeGreaterThanOrEqual(10);
    });

    it("retains Marie's listed amount without guessing a currency from the storefront's alternatives", () => {
        const offer = inventory.occurrences.find(occ => occ.wikiVendorOffer?.vendorKey === "Marie" && occ.rawReward === "Lorak");
        expect(offer?.costs).toEqual([expect.objectContaining({ kind: "currency", currencyOrItemId: null, amount: 150 })]);
    });

    it("keeps Nezha's Dojo blueprint price separate from its Foundry crafting fee", () => {
        const blueprintPath = "/Lotus/Types/Recipes/WarframeRecipes/NezhaBlueprint";
        const replication = inventory.occurrences.find((occ) => occ.section === "ClanDojoBlueprintReplication"
            && occ.canonicalId === `items:${blueprintPath}`);
        const crafting = inventory.occurrences.find((occ) => occ.section === "ClanResearchRecipes"
            && occ.recipeMeta?.blueprintPath === blueprintPath);
        expect(replication?.costs).toEqual([
            { kind: "credits", currencyOrItemId: "currency:credits", rawLabel: "Credits", amount: 35_000, consumed: true },
        ]);
        expect(replication?.primarySources).toEqual(expect.arrayContaining([expect.objectContaining({
            locator: "Module:Blueprints/data#Nezha", excerpt: "Nezha Blueprint — 35,000 Credits (BPCost)",
        })]));
        expect(crafting?.costs?.find(({ kind }) => kind === "credits")?.amount).toBe(25_000);
    });

    it("preserves exact slot multiplicity (slotCount >= 2) without collapsing identical-looking reward slots in official DE drop tables", () => {
        const fornaxSlots = inventory.occurrences.filter((occ) => occ.section === "Missions"
            && occ.sourceId === "data:node/fornax/assassination" && occ.rawReward === "Meso K9 Relic");
        const [printed, copy] = fornaxSlots;
        expect(fornaxSlots).toHaveLength(2);
        expect(printed).toMatchObject({ slotIndex: 0, slotCount: 1, chance: 0.0611 });
        expect(copy?.duplicateOfOccurrenceId).toBe(printed?.occurrenceId);

        // Real published item multi-slot example: Shell Rush on Mercury / Caduceus (2 distinct slots in same pool)
        const caduceusShellRush = inventory.occurrences.filter(
            (occ) =>
                occ.dataset === "official_drop_tables" &&
                occ.section === "Missions" &&
                occ.sourceId === "data:node/mercury/caduceus" &&
                occ.rawReward === "Shell Rush",
        );
        expect(caduceusShellRush).toHaveLength(2);
        expect(caduceusShellRush.map((s) => s.slotIndex)).toEqual([0, 1]);
        expect(caduceusShellRush.every((s) => s.slotCount === 2)).toBe(true);
        expect(caduceusShellRush[0]?.rowIndex).not.toBe(caduceusShellRush[1]?.rowIndex);

        // Real published cache Endo multi-slot example: 400 Endo on Mercury / Terminus (Caches) Rotation B (6 slots)
        const terminusEndoSlots = inventory.occurrences.filter(
            (occ) =>
                occ.dataset === "official_drop_tables" &&
                occ.section === "Missions" &&
                occ.sourceId === "data:node/mercury/terminus-caches" &&
                occ.rotation === "B" &&
                occ.rawReward === "400 Endo",
        );
        expect(terminusEndoSlots).toHaveLength(6);
        expect(terminusEndoSlots.map((s) => s.slotIndex)).toEqual([0, 1, 2, 3, 4, 5]);
        expect(terminusEndoSlots.every((s) => s.slotCount === 6 && s.parsed.quantity === 400)).toBe(true);
    });

    it("covers all required datasets, sections, relic refinement tiers, circuit tracks, parsing rules, and zero silent discards", () => {
        const { summary } = inventory;

        // Zero silent discards: statuses sum to exact totalOccurrences
        const statusSum =
            summary.countsByResolutionStatus.resolved_exact +
            summary.countsByResolutionStatus.resolved_multi_variant_explicit +
            summary.countsByResolutionStatus.ambiguous_candidates +
            summary.countsByResolutionStatus.unmatched_label;
        expect(statusSum).toBe(summary.totalOccurrences);

        // All 15+ official drop table sections are populated
        for (const officialSection of [
            "Missions",
            "Relics",
            "Keys",
            "Transient",
            "Sorties",
            "CetusBounties",
            "SolarisBounties",
            "DeimosBounties",
            "ZarimanBounties",
            "EntratiLabBounties",
            "HexBounties",
            "ModByAvatar",
            "BlueprintByAvatar",
            "ResourceByAvatar",
            "SigilByAvatar",
            "AdditionalItemByAvatar",
        ]) {
            expect(summary.countsBySection[officialSection], `Missing official section ${officialSection}`).toBeGreaterThan(
                0,
            );
        }

        // Enemy trigger chance vs conditional slot chance is separated and multiplied cleanly
        const enemyTriggerSample = inventory.occurrences.find(
            (occ) =>
                occ.dataset === "official_drop_tables" &&
                occ.section === "ModByAvatar" &&
                typeof occ.triggerChance === "number" &&
                occ.triggerChance < 1 &&
                typeof occ.chance === "number" &&
                occ.chance < 1,
        );
        expect(enemyTriggerSample).toBeDefined();
        expect(enemyTriggerSample?.chanceSemantics).toBe("enemy_trigger_x_conditional_slot");
        expect(enemyTriggerSample?.effectiveChance).toBeCloseTo(
            (enemyTriggerSample?.triggerChance ?? 0) * (enemyTriggerSample?.chance ?? 0),
            10,
        );

        // Relic manifests cover Void, Requiem, and Vanguard across Intact/Exceptional/Flawless/Radiant (25.33/11/2 .. 16.67/20/10)
        const vanguardIntact = inventory.occurrences.filter(
            (occ) =>
                occ.dataset === "public_export_relics" &&
                occ.sourceLabel === "Vanguard C1 Intact" &&
                occ.refinement === "intact",
        );
        expect(vanguardIntact).toHaveLength(6);
        expect(vanguardIntact.map((s) => s.chance).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([
            0.02, 0.11, 0.11, 0.2533, 0.2533, 0.2533,
        ]);

        const vanguardRadiant = inventory.occurrences.filter(
            (occ) =>
                occ.dataset === "public_export_relics" &&
                occ.sourceLabel === "Vanguard C1 Radiant" &&
                occ.refinement === "radiant",
        );
        expect(vanguardRadiant).toHaveLength(6);
        expect(vanguardRadiant.map((s) => s.chance).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([
            0.1, 0.1667, 0.1667, 0.1667, 0.2, 0.2,
        ]);

        // Wiki Circuit covers all 45 SP Incarnons and all 33 Normal Warframe tracks (33 * 5 = 165 occurrences)
        expect(summary.countsBySection.CircuitSteelPathIncarnons).toBe(45);
        expect(summary.countsBySection.CircuitNormalWarframes).toBe(165);
        const normalCircuitUnresolved = inventory.occurrences.filter(
            (occ) => occ.section === "CircuitNormalWarframes" && occ.resolutionStatus !== "resolved_exact",
        );
        expect(normalCircuitUnresolved).toHaveLength(0);

        // Quantity / StoreItems / annotation parsing helpers
        expect(parseRewardQuantity("50X Endo")).toEqual({ quantity: 50, baseLabel: "Endo" });
        expect(parseRewardQuantity("1,500 Credits Cache")).toEqual({ quantity: 1500, baseLabel: "Credits Cache" });
        expect(parseRewardQuantity("3X 1,500 Credits Cache")).toEqual({
            quantity: 4500,
            bundleMultiplier: 3,
            unitQuantity: 1500,
            baseLabel: "Credits Cache",
        });
        expect(parseRewardQuantity("Pyrotic Alloy Blueprint (x20)")).toEqual({
            quantity: 1,
            batchRecipeQuantity: 20,
            baseLabel: "Pyrotic Alloy Blueprint",
        });
        expect(parseRewardQuantity("Boot Trophy Blueprint (Hai-Luk)")).toEqual({
            quantity: 1,
            vendorAnnotation: "Hai-Luk",
            baseLabel: "Boot Trophy Blueprint (Hai-Luk)",
        });
        expect(unwrapStoreItemPaths("/Lotus/StoreItems/Types/Recipes/Weapons/GrenadeLauncherBlueprint").primaryUnwrapped).toBe(
            "/Lotus/Types/Recipes/Weapons/GrenadeLauncherBlueprint",
        );
    });

    it("distinguishes ended original Prime Access from the pinned current Kullervo pack", () => {
        const methods = inventory.occurrences.filter(({ section }) => section === "PrimeSyandanaAccess");
        const ended = methods.filter(({ availability }) => availability === "conditional");
        expect(ended).toHaveLength(38);
        expect(ended.every(occ => occ.availabilityWindow === "Original Prime Access ended"
            && occ.sourceVariant === `${occ.sourceLabel} · Accessories` && occ.patchSource?.excerpt.includes("Now that Kullervo Prime Access is available"))).toBe(true);
        const current = methods.filter(({ availability }) => availability === "current");
        expect(current).toMatchObject([{ rawReward: "Laenta Prime Syandana", sourceVariant: "Kullervo Prime Access · Accessories", isEvent: true }]);
        expect(current[0]?.availabilityWindow).toBeUndefined();
        expect(current[0]?.patchSource?.excerpt).toContain("Laenta Prime Syandana");
        expect(current[0]?.costs).toBeUndefined(); // The pack price was not observed.
    });

    it("keeps a Halloween bundle's price separate from its individual cosmetics", () => {
        const offers = inventory.occurrences.filter(occ => occ.rawReward === "Kyroptera Day Of The Dead Syandana"
            && occ.availabilityWindow === "Day of the Dead Market, when the event offer returns");
        expect(offers.map(occ => [occ.marketBundleTitle ?? null, occ.costs?.[0]?.amount, occ.availability, occ.isEvent])).toEqual([
            [null, 50, "rotating", true], ["Day of the Dead Threads II", 80, "rotating", true],
        ]);
        expect(offers[1]?.primarySources?.some(ref => ref.excerpt?.includes("'''Bundle Price'''"))).toBe(true);
    });

    it("keeps Mirror Defense completion rewards separate from alternating remnant collections", () => {
        const fragments = inventory.occurrences.filter(occ => occ.section === "MirrorDefenseCrystalFragments");
        for (const name of ["Belric Crystal Fragment", "Rania Crystal Fragment"]) {
            expect(fragments.filter(occ => occ.rawReward === name).map(occ => [occ.stage, occ.parsed.quantity,
                occ.prerequisiteIds?.includes(PR.ACTIVITY_STEEL_PATH), occ.prerequisiteIds?.includes(PR.MR_3)])).toEqual([
                ["Completed rotation", 10, false, true], ["Citrine's Remnants", 5, false, true],
                ["Completed rotation", 15, true, true], ["Citrine's Remnants", 7, true, true],
            ]);
        }
    });

    it("refines player-owned Meso V20 using an actual lower grade and only incremental traces", () => {
        const rules = inventory.occurrences.filter(occ => occ.section === "RelicRefinement" && occ.rawReward.startsWith("Meso V20 "));
        expect(rules.map(occ => [occ.costs?.[0]?.rawLabel, occ.rawReward, occ.costs?.[1]?.amount])).toEqual([
            ["Meso V20 Intact", "Meso V20 Exceptional", 25], ["Meso V20 Intact", "Meso V20 Flawless", 50],
            ["Meso V20 Exceptional", "Meso V20 Flawless", 25], ["Meso V20 Intact", "Meso V20 Radiant", 100],
            ["Meso V20 Exceptional", "Meso V20 Radiant", 75], ["Meso V20 Flawless", "Meso V20 Radiant", 50],
        ]);
        expect(rules.every(occ => occ.prerequisiteIds?.includes(PR.SEGMENT_VOID_RELIC))).toBe(true);
    });

    it("records quest access distinctly from tangible Junction rewards", () => {
        const rewards = inventory.occurrences.filter(occ => occ.section === "JunctionRewards");
        const unlocks = rewards.filter(occ => occ.questUnlockOnly);
        expect(unlocks).toHaveLength(13);
        expect(unlocks.find(occ => occ.unwrappedPath?.endsWith("ArchwingQuestKeyChain"))).toMatchObject({
            sourceId: "EarthToMarsJunction", exportLocator: "ExportRegions.json#EarthToMarsJunction.missionReward.items[1]",
        });
        expect(rewards.some(occ => occ.rawReward.endsWith("Blueprint") && !occ.questUnlockOnly)).toBe(true);
    });

    it("does not turn an unpublished amount into unavailable live access or invent a separate Sentient Appetite resource", () => {
        const samples = inventory.occurrences.filter(occ => occ.section === "HelminthSecretions"
            || occ.section === "DeepminesMushroomPayouts" && occ.rawReward === "Spring Popper");
        expect(samples.map(occ => occ.rawReward).sort()).toEqual(["Bile", "Biotics", "Calx", "Oxides", "Pheromones", "Spring Popper", "Synthetics"]);
        for (const occurrence of samples) expect(occurrence).toMatchObject({ chance: null, unknownQuantity: true, availability: "current" });
    });

    it("keeps a conflict in alternative DE triggers unknown without losing either printed row", () => {
        const cases = inventory.occurrences.filter(occ => occ.sourceId === "data:enemydrop/deimos-juggernaut"
            && occ.rawReward === "Pherliac Pods Blueprint" && !occ.duplicateOfOccurrenceId);
        const conflict = cases.find(occ => occ.section === "PublishedConflictingAvatarPayouts");
        expect(conflict).toMatchObject({ chance: null, effectiveChance: null, triggerChance: null, availability: "current" });
        expect(conflict?.publishedRows?.map(row => /Drop Chance: (\d+)\.00%/.exec(row.excerpt)?.[1])).toEqual(["90", "5"]);
        expect(cases.filter(occ => occ.unresolvedRateOfOccurrenceId === conflict?.occurrenceId).map(occ => occ.triggerChance)).toEqual([0.9, 0.05]);
    });

    it("retains equal slots within complete enemy and quest-key pools", () => {
        const slots = inventory.occurrences.filter(occ => (occ.rawReward === "Auxiliary Power" && occ.sourceId === "data:enemymod/uncommon-corpus-storage-container")
            || (occ.rawReward === "Fast Deflection" && occ.sourceId === "data:key/recover-the-orokin-archive" && occ.rotation === "A"));
        expect(slots.map(occ => [occ.rawReward, occ.slotIndex, occ.chance, occ.triggerChance, occ.combinedSlotChances])).toEqual([
            ["Fast Deflection", 0, 0.1518, undefined, [0.1518, 0.1518]],
            ["Fast Deflection", 1, 0.1518, undefined, [0.1518, 0.1518]],
            ["Auxiliary Power", 0, 0.0553, 0.05, [0.0553, 0.0553]],
            ["Auxiliary Power", 1, 0.0553, 0.05, [0.0553, 0.0553]],
        ]);
    });

    it("binds mission Extras to the published room rather than inferring one universal Extra mode", () => {
        const extras = inventory.occurrences.filter(occ => occ.section === "MissionExtraRewards");
        const wisp = extras.filter(occ => occ.sourceId === "data:node/jupiter/the-ropalolyst");
        expect(wisp.map(occ => [occ.rawReward, occ.chance])).toEqual([
            ["Wisp Blueprint", 0.2256], ["Wisp Chassis Blueprint", 0.2581], ["Wisp Neuroptics Blueprint", 0.2581], ["Wisp Systems Blueprint", 0.2581],
        ]);
        expect(wisp.every(occ => occ.sourceNodeId === occ.sourceId && occ.prerequisiteIds?.includes(PR.CHIMERA_PROLOGUE)
            && !occ.prerequisiteIds.includes(PR.ACTIVITY_STEEL_PATH) && occ.primarySources?.[0]?.excerpt?.includes('ExtraDropTableAlias = "RopalolystExtra"'))).toBe(true);
        const follie = extras.find(occ => occ.sourceId === "data:node/venus/vesper-relay-extra" && occ.rawReward === "Follie Blueprint");
        expect(follie).toMatchObject({ chance: 0.06, rotation: "A", sourceNodeId: "data:node/venus/vesper-relay", prerequisiteIds: [PR.ACTIVITY_STEEL_PATH] });
    });

    it("identifies Sagek's barrel without duplicating the erroneously same-result stock recipe", () => {
        const barrels = inventory.occurrences.filter(occ => occ.section === "Missions" && occ.rawReward === "Sagek Prime Barrel Blueprint");
        expect(barrels).toHaveLength(4);
        expect(barrels.every(occ => occ.canonicalId?.endsWith("/SagekPrimeBarrelBlueprint") && occ.chance === 0.0571
            && occ.rotation === "A" && occ.prerequisiteIds?.includes(PR.THE_OLD_PEACE) && !occ.prerequisiteIds.includes(PR.TAU_QUEST))).toBe(true);
        const roathe = inventory.occurrences.find(occ => occ.wikiVendorOffer?.vendorKey === "Roathe" && occ.rawReward === "Sagek Prime Barrel Blueprint");
        expect(roathe).toMatchObject({ canonicalId: barrels[0]?.canonicalId, resolutionStatus: "resolved_exact",
            costs: [{ rawLabel: "Maphica", amount: 25 }] });
    });

    it("uses the current discounted Suumbaat price and retains the older price as a raw observation", () => {
        const observations = inventory.occurrences.filter(occ => occ.canonicalId === "items:/Lotus/Types/Items/ShipDecos/LisetPropCetusJug");
        const raw = observations.find(occ => occ.sourceId === "CetusSyndicate");
        const retained = observations.find(occ => occ.wikiVendorOffer?.vendorKey === "Old Man Suumbaat");
        expect(raw?.costs?.[0]?.amount).toBe(10_000);
        expect(retained).toMatchObject({ rawReward: "Cracked Jug", sourceId: "data:vendor/cetus/suumbaat", rankRequired: 4,
            costs: [expect.objectContaining({ currencyOrItemId: "currency:standing/ostron", amount: 10_000 })],
            primarySources: [expect.objectContaining({ locator: "Old Man Suumbaat#Patch_History",
                excerpt: expect.stringContaining("decoration prices reduced") })],
        });
        expect(observations.some(occ => occ.costs?.[0]?.amount === 50_000 && occ.duplicateOfOccurrenceId === retained?.occurrenceId)).toBe(true);
    });

    it("reads Aya as an optional pack outcome, not a direct purchase or a guaranteed drop", () => {
        const shops = inventory.occurrences.filter(occ => occ.section === "SyndicateRelicPackAya");
        expect(shops.map(occ => occ.sourceId).sort()).toEqual([
            "data:vendor/syndicate/arbiters-of-hexis", "data:vendor/syndicate/cephalon-suda", "data:vendor/syndicate/new-loka",
            "data:vendor/syndicate/red-veil", "data:vendor/syndicate/steel-meridian", "data:vendor/syndicate/the-perrin-sequence",
        ]);
        expect(shops.every(occ => occ.chance === null && occ.unknownQuantity === true && occ.rankRequired === 2
            && occ.costs?.[0]?.amount === 20_000 && occ.costs[0]?.kind === "standing")).toBe(true);
    });

    it("counts repeated slots within one DE table, not across full printed copies or different tables", () => {
        const fakeResolver = {
            catalog: {} as never,
            toCanonicalId: (id: string) => id,
            resolvePath: () => ({
                resolutionStatus: "resolved_exact" as const,
                canonicalId: "items:/Lotus/Test/Item",
                candidateIds: ["items:/Lotus/Test/Item"],
                resolutionNote: "test",
            }),
            resolveLabel: (label: string) => ({
                parsed: parseRewardQuantity(label),
                resolution: {
                    resolutionStatus: "resolved_exact" as const,
                    canonicalId: "items:/Lotus/Test/Item",
                    candidateIds: ["items:/Lotus/Test/Item"],
                    resolutionNote: "test",
                },
            }),
            recipeNumByCanonicalBpId: new Map(),
            syndicateSubVendorByPath: new Map(),
        };

        const slot = (label: string, percent: number) => `<tr><td>${label}</td><td>Common (${percent}%)</td></tr>`;
        const table = (rows: string) => `<table><tr><th>Mercury/Caduceus (Exterminate)</th></tr><tr><th>Rotation A</th></tr>${rows}</table>`;
        const original = table(slot("Shell Rush", 20) + slot("Shell Rush", 30) + slot("Pressure Point", 50));
        const different = table(slot("Shell Rush", 20) + slot("Pressure Point", 80));
        const nearMatch = table(slot("Shell Rush", 20.001) + slot("Pressure Point", 79.999));
        const parsed = parseOfficialDropTables(`<h2>Missions:</h2>${original}${original}${different}${nearMatch}`);
        const shellRush = enumerateOfficialDropTableOccurrences({ ...parsed, resolver: fakeResolver })
            .filter(({ rawReward }) => rawReward === "Shell Rush");

        expect(shellRush).toHaveLength(6); // No evidence dropped.
        const [first, second, firstCopy, secondCopy, otherPool, nearMatchPool] = shellRush;
        expect(first).toMatchObject({ slotIndex: 0, slotCount: 2, chance: 0.2, combinedSlotChances: [0.2, 0.3] });
        expect(second).toMatchObject({ poolKey: first?.poolKey, slotIndex: 1, slotCount: 2, chance: 0.3 });
        expect(firstCopy?.duplicateOfOccurrenceId).toBe(first?.occurrenceId);
        expect(secondCopy?.duplicateOfOccurrenceId).toBe(second?.occurrenceId);
        expect(otherPool).toMatchObject({ slotIndex: 0, slotCount: 1, chance: 0.2 });
        expect(otherPool?.poolKey).not.toBe(first?.poolKey);
        expect(otherPool?.combinedSlotChances).toBeUndefined();
        expect(nearMatchPool).toMatchObject({ slotIndex: 0, slotCount: 1, chance: 20.001 / 100 });
        expect(nearMatchPool?.poolKey).not.toBe(otherPool?.poolKey);
    });

    it("emits verified independent Credit tier costs (10k/20k/30k) and Hotfix 34.0.1 Flawed Antitoxin 10k override for all 103 Iron Wake Flawed Mods", () => {
        const ironWake = inventory.occurrences.filter(
            (occ) =>
                occ.dataset === "wiki_primary_mechanics" &&
                occ.section === "IronWakeFlawedMods" &&
                occ.sourceId === "data:vendor/iron-wake/steel-meridian-surplus",
        );

        expect(ironWake).toHaveLength(103);
        expect(ironWake.some((occ) => occ.rawReward === "Flawed Ammo Drum")).toBe(false);

        const countByAmount = new Map<number, number>();
        for (const occ of ironWake) {
            expect(occ.costs).toHaveLength(1);
            const cost = occ.costs![0]!;
            expect(cost.kind).toBe("credits");
            expect(cost.currencyOrItemId).toBe("currency:credits");
            expect(cost.rawLabel).toBe("Credits");
            expect(cost.consumed).toBe(true);
            expect(typeof cost.amount).toBe("number");
            countByAmount.set(cost.amount!, (countByAmount.get(cost.amount!) ?? 0) + 1);
            expect(occ.rawSection).toContain("Flawed_Mods?oldid=2794394#Details");
            expect(occ.rawSection).toContain("Iron_Wake?oldid=2816855#Lead (Chains of Harrow)");
        }

        // 27 Common @ 10,000 + 1 Flawed Antitoxin Uncommon override @ 10,000 = 28 @ 10,000
        // 55 normal Uncommon @ 20,000
        // 20 Rare @ 30,000
        expect(countByAmount.get(10_000)).toBe(28);
        expect(countByAmount.get(20_000)).toBe(55);
        expect(countByAmount.get(30_000)).toBe(20);

        // Verify exact canonical Lotus identity + pricing for representative tiers and Antitoxin exception
        const antitoxin = ironWake.find(
            (occ) => occ.canonicalId === "mods:/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarDamageResistancePoisonBeginner",
        );
        expect(antitoxin).toBeDefined();
        expect(antitoxin?.rawReward).toBe("Flawed Antitoxin");
        expect(antitoxin?.resolutionStatus).toBe("resolved_exact");
        expect(antitoxin?.costs).toEqual([
            {
                kind: "credits",
                currencyOrItemId: "currency:credits",
                rawLabel: "Credits",
                amount: 10_000,
                consumed: true,
            },
        ]);
        expect(antitoxin?.rawSection).toContain("DE Patch Notes 34-0-1");

        const commonMod = ironWake.find(
            (occ) => occ.canonicalId === "mods:/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarHealthMaxModBeginner",
        );
        expect(commonMod?.rawReward).toBe("Flawed Vitality");
        expect(commonMod?.costs?.[0]?.amount).toBe(10_000);

        const uncommonMod = ironWake.find(
            (occ) => occ.canonicalId === "mods:/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponDamageAmountModBeginner",
        );
        expect(uncommonMod?.rawReward).toBe("Flawed Serration");
        expect(uncommonMod?.costs?.[0]?.amount).toBe(20_000);

        const rareMod = ironWake.find(
            (occ) => occ.canonicalId === "mods:/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarAbilityEfficiencyModBeginner",
        );
        expect(rareMod?.rawReward).toBe("Flawed Streamline");
        expect(rareMod?.costs?.[0]?.amount).toBe(30_000);
    });

    it("fails closed when Iron Wake Flawed Mod primary evidence or mod rarity is missing or tampered", () => {
        const validRaw = JSON.parse(readFileSync(IRON_WAKE_FLAWED_EVIDENCE_PATH, "utf8")) as IronWakeFlawedEvidenceFile;
        const parsed = parseIronWakeFlawedPricingEvidence(validRaw);
        expect(parsed.tierCreditsByRarity).toEqual({
            common: 10_000,
            uncommon: 20_000,
            rare: 30_000,
        });
        expect(parsed.antitoxinOverride.credits).toBe(10_000);

        // Tampered excerpt fails SHA-256 verification
        const tampered = structuredClone(validRaw);
        tampered.sources.wikiFlawedModsDetails.excerpt = "Flawed Mods are sold at Iron Wake.";
        expect(() => parseIronWakeFlawedPricingEvidence(tampered)).toThrow(/SHA-256 mismatch/);

        // Missing/unparseable Details pricing passage fails closed even with matching digest
        const missingTiers = structuredClone(validRaw);
        missingTiers.sources.wikiFlawedModsDetails.excerpt = "Flawed Mods are sold at Iron Wake.";
        missingTiers.sources.wikiFlawedModsDetails.excerptSha256 = createHash("sha256")
            .update(missingTiers.sources.wikiFlawedModsDetails.excerpt, "utf8")
            .digest("hex");
        expect(() => parseIronWakeFlawedPricingEvidence(missingTiers)).toThrow(
            /Unable to parse Common\/Uncommon\/Rare Iron Wake Credit tiers/,
        );

        // Missing/unparseable Hotfix 34.0.1 Antitoxin exception fails closed even with matching digest
        const missingHotfix = structuredClone(validRaw);
        missingHotfix.sources.dePatchNotesHotfix3401.excerpt = "Fixed unrelated UI bug.";
        missingHotfix.sources.dePatchNotesHotfix3401.excerptSha256 = createHash("sha256")
            .update(missingHotfix.sources.dePatchNotesHotfix3401.excerpt, "utf8")
            .digest("hex");
        expect(() => parseIronWakeFlawedPricingEvidence(missingHotfix)).toThrow(
            /Unable to parse Flawed Antitoxin Hotfix 34\.0\.1 Credit override/,
        );

        // Missing/unmapped Module:Mods/data Rarity fails closed instead of emitting empty costs
        expect(() =>
            resolveIronWakeFlawedModOfferCost({
                modName: "Flawed Mystery",
                internalName: "/Lotus/Upgrades/Mods/Test/Beginner/Mystery",
                rarity: undefined,
                pricing: parsed,
            }),
        ).toThrow(/missing Rarity/);

        expect(() =>
            resolveIronWakeFlawedModOfferCost({
                modName: "Flawed Mystery",
                internalName: "/Lotus/Upgrades/Mods/Test/Beginner/Mystery",
                rarity: "Legendary",
                pricing: parsed,
            }),
        ).toThrow(/unmapped Rarity/);
    });
});

describe("Vendor provenance alignment (currency aliases and seasonal availability)", () => {
    const primaryWikiEvidence: SourceEvidence = {
        source: "warframe-wiki",
        dataset: "Module:Vendors/data",
        locator: "Module:Vendors/data#Vendors",
        field: "vendor offering",
        url: "https://wiki.warframe.com/w/Module:Vendors/data?oldid=2834596",
        revision: "revid:2834596",
        observedDate: "2026-12-22",
        confidence: "verified",
    };

    const makeVendorBindingCase = (opts: {
        occurrenceId: string;
        canonicalId: string;
        sourceId: string;
        section: string;
        rawReward: string;
        occCosts: NonNullable<IndependentOpportunityOccurrence["costs"]>;
        routeCosts: AcquisitionRoute["costs"];
        isEvent?: boolean;
        oppAvailability: OpportunityRecord["availability"];
        routeRepeatability?: AcquisitionRoute["repeatability"];
        routeIsEvent?: boolean;
        routeEvidence?: SourceEvidence[];
    }) => {
        const poolKey = JSON.stringify([opts.section, opts.sourceId, 0]);
        const occ: IndependentOpportunityOccurrence = {
            occurrenceId: opts.occurrenceId,
            dataset: "syndicate_vendor_catalog",
            section: opts.section,
            rawSection: `Module:Vendors/data#${opts.section}`,
            rowIndex: 0,
            sourceId: opts.sourceId,
            sourceLabel: opts.section,
            ...(opts.isEvent ? { isEvent: true } : {}),
            rawReward: opts.rawReward,
            parsed: { baseLabel: opts.rawReward, quantity: 1 },
            chance: null,
            chanceSemantics: "vendor_offer",
            poolKey,
            slotIndex: 0,
            slotCount: 1,
            costs: opts.occCosts,
            resolutionStatus: "resolved_exact",
            canonicalId: opts.canonicalId,
            candidateIds: [opts.canonicalId],
            resolutionNote: "exact vendor offering",
        };
        const opp: OpportunityRecord = {
            opportunityId: `opp:${opts.occurrenceId}`,
            entryId: opts.canonicalId,
            rewardLabel: opts.rawReward,
            sourceFamily: "shops_vendors_syndicates",
            discoveryOrigin: "sources_to_items",
            sourceId: opts.sourceId,
            sourceLabel: opts.section,
            dataset: "syndicate_vendor_catalog",
            context: {
                section: opts.section,
                rotation: null,
                stage: null,
                gameMode: null,
                refinement: null,
                isEvent: opts.isEvent ?? false,
                poolKey,
                slotIndex: 0,
                slotCount: 1,
            },
            quantityMin: 1,
            quantityMax: 1,
            chance: null,
            triggerChance: null,
            effectiveChance: null,
            chanceSemantics: "vendor_offer",
            costs: opts.occCosts,
            prerequisites: [],
            availability: opts.oppAvailability,
            matchedProductionRouteIds: [],
            sourceConflictIds: [],
            evidenceRefsByField: {},
            derivedFromProduction: false,
        };
        const route: AcquisitionRoute = {
            id: `route:test:${opts.occurrenceId}`,
            rewardItemId: opts.canonicalId,
            rewardAlias: {
                value: opts.rawReward,
                scope: "exact-source",
                sourceDataset: primaryWikiEvidence.dataset,
                rationale: "test vendor route",
                evidence: primaryWikiEvidence,
            },
            sourceId: opts.sourceId,
            sourceKind: opts.sourceId === "data:nightwave/cred-offerings" ? "nightwave" : "vendor",
            context: {
                vendorId: opts.sourceId,
                ...(opts.routeIsEvent ? { isEvent: true } : {}),
            },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: opts.routeCosts,
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
            ...(opts.routeRepeatability ? { repeatability: opts.routeRepeatability } : {}),
            evidence: opts.routeEvidence ?? [primaryWikiEvidence],
        };
        return {
            occ,
            opp,
            route,
            bind: (candidate: AcquisitionRoute = route, candidateOpp: OpportunityRecord = opp) =>
                bindIndependentRouteClaims(
                    opts.canonicalId,
                    [candidateOpp],
                    new Map([[occ.occurrenceId, occ]]),
                    [candidate],
                    (id) => id,
                ),
        };
    };

    it("canonicalizes Kahl's Garrison Stock currency aliases in payoutCostKey without relaxing amount checks", () => {
        const canonicalId = "items:/Lotus/Types/Items/PhotoBooth/PhotoboothTileVeilbreakerForest";
        const kahlCreds = "items:/Lotus/Types/Items/MiscItems/KahlCreds";
        const exportSyndicateEvidence: SourceEvidence = {
            source: "public-export",
            dataset: "Warframe Public Export: ExportSyndicates.json",
            locator: "ExportSyndicates.json#KahlSyndicate",
            field: "favours",
            observedDate: "2026-12-22",
            confidence: "verified",
        };
        for (const aliasId of ["currency:standing/kahl-s-garrison", "currency:standing/kahls-garrison"]) {
            const { bind, route } = makeVendorBindingCase({
                occurrenceId: `vendor-catalog:wfcd-synd:kahl-s-garrison:${aliasId}`,
                canonicalId,
                sourceId: "data:vendor/syndicate/kahls-garrison",
                section: "WfcdSyndicates",
                rawReward: "Veilbreaker Forest Scene",
                occCosts: [{ kind: "standing", currencyOrItemId: aliasId, rawLabel: "Kahl's Garrison Standing", amount: 45, consumed: true }],
                routeCosts: [{ currencyId: kahlCreds, amount: 45 }],
                oppAvailability: "current",
                routeEvidence: [exportSyndicateEvidence],
            });
            expect(bind()).toEqual([{ routeId: route.id, opportunityIds: [`opp:vendor-catalog:wfcd-synd:kahl-s-garrison:${aliasId}`], kind: "single" }]);
            // Mismatched amount still fails closed
            expect(bind({ ...route, costs: [{ currencyId: kahlCreds, amount: 50 }] })).toEqual([]);
            // Unrelated currency still fails closed
            expect(bind({ ...route, costs: [{ currencyId: "currency:credits", amount: 45 }] })).toEqual([]);
        }
    });

    it("binds Operational Supply (event-limited) and Star Days (seasonal) only when isEvent and rotating availability match", () => {
        const opSupply = makeVendorBindingCase({
            occurrenceId: "vendor-lua:operational-supply:1866",
            canonicalId: "items:/Lotus/Types/Recipes/Weapons/EventSnipetronBlueprint",
            sourceId: "data:vendor/syndicate/operational-supply",
            section: "SyndicateVendorOfferings",
            rawReward: "Snipetron Blueprint",
            occCosts: [
                { kind: "credits", currencyOrItemId: "currency:credits", rawLabel: "Credits", amount: 1000, consumed: true },
                { kind: "standing", currencyOrItemId: "currency:standing/operational-supply", rawLabel: "Operational Supply Standing", amount: 500, consumed: true },
            ],
            routeCosts: [
                { currencyId: "currency:standing/operational-supply", amount: 500 },
                { currencyId: "currency:credits", amount: 1000 },
            ],
            isEvent: true,
            routeIsEvent: true,
            oppAvailability: "rotating",
        });
        expect(opSupply.bind()).toHaveLength(1);
        expect(opSupply.bind({ ...opSupply.route, context: { vendorId: opSupply.route.sourceId, isEvent: false } })).toEqual([]);
        expect(opSupply.bind(opSupply.route, { ...opSupply.opp, availability: "current" })).toEqual([]);

        const starDays = makeVendorBindingCase({
            occurrenceId: "vendor-lua:star-days:10",
            canonicalId: "items:/Lotus/Types/Items/PhotoBooth/PhotoboothTileFortuna",
            sourceId: "data:vendor/fortuna/ticker",
            section: "SyndicateVendorOfferings",
            rawReward: "Star Days Scene",
            occCosts: [{ kind: "item", currencyOrItemId: "items:/Lotus/Types/Items/Solaris/DebtTokenE", rawLabel: "Familial Debt-Bond", amount: 5, consumed: true }],
            routeCosts: [{ currencyId: "items:/Lotus/Types/Items/Solaris/DebtTokenE", amount: 5 }],
            isEvent: false,
            routeIsEvent: false,
            routeRepeatability: "event-limited",
            oppAvailability: "rotating",
        });
        expect(starDays.bind()).toHaveLength(1);
        expect(starDays.bind(starDays.route, { ...starDays.opp, availability: "current" })).toEqual([]);
    });

    it("never binds detached opp:wiki-vendor:* opportunities absent from occurrences", () => {
        const canonicalId = "items:/Lotus/Types/Items/PhotoBooth/PhotoboothTileFortuna";
        const { opp, route } = makeVendorBindingCase({
            occurrenceId: "wiki-vendor:deadbeefcafebabe",
            canonicalId,
            sourceId: "data:vendor/fortuna/ticker",
            section: "Module:Vendors/data",
            rawReward: "Star Days Scene",
            occCosts: [{ kind: "credits", currencyOrItemId: "currency:credits", rawLabel: "Credits", amount: 1000, consumed: true }],
            routeCosts: [{ currencyId: "currency:credits", amount: 1000 }],
            oppAvailability: "current",
        });
        expect(bindIndependentRouteClaims(canonicalId, [opp], new Map(), [route], (id) => id)).toEqual([]);
    });
});
