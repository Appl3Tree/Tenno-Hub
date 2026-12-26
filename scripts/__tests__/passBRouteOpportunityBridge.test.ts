import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { OfficialRow } from "../lib/officialDropTables";
import { sha256SourceText } from "../lib/sourceTextHash";
import { PR } from "../../src/domain/ids/prereqIds";
import { CETUS_DAYLIGHT_WINDOW, NARMER_BOUNTIES_ALL_DAY, NARMER_THUMPER_ENCOUNTER } from "../../src/domain/items/thumperResourceAccess";
import { reconcileMarketWarframeBlueprints } from "../lib/marketWarframeBlueprints";
import { reconcileMilestone4B } from "../lib/reconcileMilestone4B";
import { buildVerifiedCatalogSupplementRoutes, enrichPrimaryVendorAndBaroRouteCosts } from "../lib/verified338CatalogResolutions";
import marketWarframeSnapshot from "../data/acquisition-overhaul/market-warframe-blueprints.v1.json";
import { ETERNA, eternaEvidence } from "../lib/requiemEterna";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { readExportSyndicatePackQuantity } from "../../src/domain/items/wikiVendorOfferFacts";
import type { OpportunityRecord } from "../buildAcquisitionVerificationLedgers";
import { appendTeshinCaveBlueprints, createCatalogResolverContext, type CatalogResolutionResult, type IndependentOpportunityOccurrence }
    from "../buildIndependentSourcesToItemsInventory";
import { loadOnlineAcquisitionCorpus, type WikiLuaModuleObservation, type WikiPageObservation } from "../lib/onlineAcquisitionCorpus";
import { buildFishProcessingRoutes } from "../lib/fishProcessingRoutes";
import { reconcileScopedTicorPlate } from "../lib/cannonBatteryResources";
import { scopedCannonBatteryModTableId } from "../lib/officialModTableCrosswalk";
import { railjackStorageContainerTableId } from "../lib/salvageContainers";
import { wikiVendorListingLocator, wikiVendorTableId } from "../../src/domain/items/wikiVendorOfferFacts";
import { reconcileSteelEssence } from "../lib/steelEssenceAcquisition";
import { buildMilestone4AcquisitionRoutes } from "../lib/milestone4AcquisitionRoutes";
import { isRouteFarmableNow } from "../../src/components/acquisition/acquisitionPresentation";
import { reconcileLaboratoryResources } from "../lib/laboratoryResourceRoutes";
import { ST_JUDE_2026_TILTIFY_CLOSURE } from "../lib/passBRetiredAndExcerpts";
import {
    bindPassBRouteOpportunities,
    extractSupplementalPrimaryOccurrences,
    nightwaveListingField,
    passBOpportunitySourceKey,
    preparePassBIndependentOccurrences,
    resolvePublishedOpportunityAvailability,
    TEMPORAL_WEEKLY_WINDOW,
    thumperEncounterStage,
} from "../lib/passBRouteOpportunityBridge";
const OFFICIAL_EVENT_SNAPSHOT = "2573a0692ff6aea9d800653e4889bf352c11c974c83e6d64948c65711a5f33cb";
const ashPrime = "items:/Lotus/Types/Recipes/WarframeRecipes/AshPrimeBlueprint";
const duviri = { kind: "quest", id: "quest_the_duviri_paradox" } as const;
const guaranteed = { kind: "known", value: 1, semantics: "guaranteed" } as const;

const evidence = (
    dataset: string,
    source: SourceEvidence["source"] = "warframe-wiki",
    extra: Partial<SourceEvidence> = {},
): SourceEvidence => ({ dataset, source, confidence: "verified", ...extra });

function occurrence(patch: Partial<IndependentOpportunityOccurrence> = {}): IndependentOpportunityOccurrence {
    return {
        occurrenceId: "test:1",
        canonicalId: ashPrime,
        candidateIds: [ashPrime],
        resolutionStatus: "resolved_exact",
        resolutionNote: "Exact asset identity",
        dataset: "wiki_primary_mechanics",
        sourceId: "data:system/daily-tribute",
        section: "DailyTribute",
        rawSection: "Daily Tribute#Rewards",
        rowIndex: 1,
        rawReward: "Ash Prime Blueprint",
        parsed: { quantity: 1, baseLabel: "Ash Prime Blueprint" },
        poolKey: "test",
        slotIndex: 0,
        slotCount: 1,
        chance: 1,
        chanceSemantics: "deterministic",
        ...patch,
    };
}

function route(occ: IndependentOpportunityOccurrence, right: Partial<AcquisitionRoute> = {}): AcquisitionRoute {
    const source = evidence("Pinned acquisition data");
    return {
        id: "route:1",
        rewardItemId: occ.canonicalId!,
        sourceId: occ.sourceId,
        sourceKind: "other",
        context: {},
        rewardAlias: {
            value: occ.rawReward,
            scope: "exact-source",
            sourceDataset: source.dataset,
            rationale: "Exact payout",
            evidence: source,
        },
        quantityMin: 1,
        quantityMax: 1,
        chance: guaranteed,
        availability: "available",
        costs: [],
        costsDisposition: "none",
        inputs: [],
        inputDisposition: "none",
        prerequisites: [],
        prerequisitesDisposition: "known",
        evidence: [source],
        ...right,
    };
}

function project(
    occ: IndependentOpportunityOccurrence,
    availability: OpportunityRecord["availability"],
    patch: Partial<OpportunityRecord> = {},
): OpportunityRecord {
    return {
        opportunityId: `opp:${occ.occurrenceId}`,
        entryId: occ.canonicalId!,
        rewardLabel: occ.rawReward,
        dataset: occ.dataset,
        sourceId: passBOpportunitySourceKey(occ),
        sourceLabel: occ.sourceLabel ?? occ.sourceId,
        sourceFamily: "specialist_systems",
        discoveryOrigin: "sources_to_items",
        context: occ,
        quantityMin: occ.parsed.quantity,
        quantityMax: occ.parsed.quantityMax ?? occ.parsed.quantity,
        chance: occ.chance,
        chanceSemantics: occ.chanceSemantics,
        triggerChance: occ.triggerChance ?? null,
        effectiveChance: occ.effectiveChance ?? occ.chance,
        costs: occ.costs ?? [],
        prerequisites: [],
        availability,
        matchedProductionRouteIds: [],
        sourceConflictIds: [],
        evidenceRefsByField: { identity: [], sourceAndContext: [] },
        derivedFromProduction: false,
        ...patch,
    };
}

function bind(occ: IndependentOpportunityOccurrence, opp: OpportunityRecord, ...routes: AcquisitionRoute[]) {
    return bindPassBRouteOpportunities(opp.entryId, [opp], new Map([[occ.occurrenceId, occ]]), routes, id => id);
}

function listedOffer(patch: Partial<IndependentOpportunityOccurrence>, vendorKey: string, listingIndex: number) {
    const listing = { vendorKey, listingIndex, revision: 2834596,
        url: "https://wiki.warframe.com/w/Module:Vendors/data?oldid=2834596", sha256: "a04874d2bd3414effaddfd37361baa84986f39d5c714331ed0f2473328747181",
        retrievedAtUtc: "2026-12-22T23:42:57.910Z" };
    const occ = occurrence({ dataset: "syndicate_vendor_catalog", section: "SyndicateVendorOfferings", chanceSemantics: "vendor_offer", chance: null,
        rawSection: wikiVendorListingLocator(vendorKey, listingIndex), sourceTableId: wikiVendorTableId(vendorKey, listingIndex), wikiVendorOffer: listing, ...patch });
    const ref = { provider: "warframe_wiki" as const, url: listing.url, revision: `revid:${listing.revision}`, sha256: listing.sha256,
        retrievedAtUtc: listing.retrievedAtUtc, locator: occ.rawSection };
    return { occ, opp: (obs = occ) => project(obs, obs.availability ?? "current", {
        prerequisites: (obs.rankRequired ?? 0) > 0 ? [{ kind: "syndicate_rank", targetId: obs.sourceId, consumed: false,
            minimum: obs.rankRequired!, note: `Requires Syndicate Rank ${obs.rankRequired}.` }] : [],
        evidenceRefsByField: { identity: [], sourceAndContext: [ref] },
    }) };
}

function makeWikiPage(
    title: string,
    revid: number,
    sections: Array<{ headingPath: string; wikitext: string }>,
): WikiPageObservation {
    return {
        title,
        resolvedTitle: title,
        pageid: revid,
        revid,
        revTimestamp: null,
        url: `https://wiki.warframe.com/w/${encodeURIComponent(title.replaceAll(" ", "_"))}`,
        permanentUrl: `https://wiki.warframe.com/w/index.php?title=${encodeURIComponent(title.replaceAll(" ", "_"))}&oldid=${revid}`,
        retrievedAtUtc: "1970-01-01T00:00:00Z",
        sha256: "a".repeat(64),
        contentLength: 1000,
        redirects: [],
        isExternalOrInterwikiRedirect: false,
        externalOrInterwikiTarget: null,
        transcludedSubpages: [],
        acquisitionExcerpt: "",
        fullAcquisitionSections: sections.map(sec => ({
            heading: sec.headingPath.split(" > ").at(-1)!,
            headingPath: sec.headingPath,
            level: 2,
            anchor: sec.headingPath.replaceAll(" ", "_"),
            locator: `${title}#${sec.headingPath.replaceAll(" ", "_")}`,
            wikitext: sec.wikitext,
            plainText: sec.wikitext,
        })),
        templates: [],
    };
}

function makeLuaModule(title: string, revid: number): WikiLuaModuleObservation {
    return {
        title,
        resolvedTitle: title,
        pageid: revid,
        revid,
        revTimestamp: null,
        url: `https://wiki.warframe.com/w/${title}`,
        permanentUrl: `https://wiki.warframe.com/w/index.php?title=${title}&oldid=${revid}`,
        retrievedAtUtc: "1970-01-01T00:00:00Z",
        sha256: "b".repeat(64),
        redirects: [],
        contentLength: 500,
        content: "-- mocked lua",
    };
}

describe("Scoped shipped offers", () => {
    it.each([
        ["Blueprint", "Kullervo's Archive", "/Lotus/Types/Recipes/Weapons/PaxDuviricusShotgunBlueprint", "Rauta Blueprint", "Rauta", "Kullervo's Bane", "/Lotus/Types/Gameplay/Duviri/Resource/DuviriKullervoDropItem", 12, 5, true],
        ["Barrel", "Kullervo's Archive", "/Lotus/Types/Recipes/Weapons/WeaponParts/PaxDuviricusShotgunBarrel", "Rauta Barrel", "Rauta", "Kullervo's Bane", "/Lotus/Types/Gameplay/Duviri/Resource/DuviriKullervoDropItem", 6, 6, false],
        ["Thalys", "Exchange Scuttler Husks", "/Lotus/Types/Recipes/Weapons/ZarimanHeavyScytheIncarnonBlueprint", "Thalys Blueprint", "Thalys", "Scuttler Husk", "/Lotus/Types/Gameplay/DuviriMITW/Resources/DuviriMurmurItemB", 96, 8, true],
    ] as const)("binds %s to its named Acrithis subtable and exact payment", (image, vendor, path, rawReward, item, currency, currencyPath, amount, index, blueprint) => {
        const sourceId = "data:vendor/duviri/acrithis", currencyId = `items:${currencyPath}`;
        const { occ, opp } = listedOffer({ canonicalId: `items:${path}`, sourceId, rawReward,
            costs: [{ kind: "item", rawLabel: currency, currencyOrItemId: currencyId, amount, consumed: true }] }, vendor, index);
        const pin = evidence("Warframe Wiki: Acrithis", "warframe-wiki", { sourceUrl: "https://wiki.warframe.com/w/Acrithis?oldid=2823699",
            sourceRevision: "revid:2823699", recordKey: "1b0171964d26491c530cc39737635757d5562ce25f80f291f3f6f55a6c3187f1",
            locator: `Acrithis#${vendor.replaceAll(" ", "_")}`,
            field: `{{OfferingsBox|${image}.png|${item}|${rawReward}|${currency}|${amount}${blueprint ? "|blueprint=t" : ""}}}` });
        const shipped = route(occ, { sourceKind: "vendor", context: { vendorId: sourceId }, prerequisites: [duviri], evidence: [pin],
            costsDisposition: "known", costs: [{ currencyId, amount }] });
        expect(bind(occ, opp(), shipped)).toMatchObject([{ routeId: shipped.id }]);
        expect(bind(occ, opp(), { ...shipped, costs: [{ currencyId, amount: amount + 1 }] })).toEqual([]);
        expect(bind(occ, opp(), { ...shipped, evidence: [{ ...pin, locator: "Acrithis#Wares" }] })).toEqual([]);
    });
    it("accepts the ranked Lavos blueprint sale, not a different Entrati vendor or rank", () => {
        const sourceId = "data:vendor/deimos/father", currencyId = "currency:standing/entrati";
        const { occ, opp } = listedOffer({ sourceId, canonicalId: "items:/Lotus/Types/Recipes/WarframeRecipes/LavosBlueprint", rawReward: "Lavos Blueprint", rankRequired: 2,
            costs: [{ kind: "standing", rawLabel: "Standing", currencyOrItemId: currencyId, amount: 5000, consumed: true }] }, "Father", 18);
        occ.wikiVendorOffer!.gate = { kind: "syndicate-rank", id: "syndicate_entrati", minimum: 2 };
        const shipped = route(occ, { sourceKind: "vendor", context: { vendorId: sourceId }, costsDisposition: "known", costs: [{ currencyId, amount: 5000 }],
            prerequisites: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }, { kind: "syndicate-rank", id: PR.SYNDICATE_ENTRATI_RANK2 }],
            evidence: [evidence("DE Hotfix 29.6.8", "official", { sourceUrl: "https://forums.warframe.com/topic/1246499-orphix-venom-hotfix-2968-29681/",
                field: "Father offers Lavos blueprints at Entrati ranks 2 and 3" }), evidence("Lavos", "warframe-wiki", {
                sourceUrl: "https://wiki.warframe.com/w/Lavos", field: "Father's 5,000 Entrati Standing blueprint prices" })] });
        expect(bind(occ, opp(), shipped)).toMatchObject([{ routeId: shipped.id }]);
        expect(bind(occ, opp(), { ...shipped, context: { vendorId: "data:vendor/deimos/otak" } })).toEqual([]);
        expect(bind(occ, opp(), { ...shipped, prerequisites: [shipped.prerequisites[0]!, { kind: "syndicate-rank", id: PR.SYNDICATE_ENTRATI_RANK3 }] })).toEqual([]);
    });
    it("uses the two primary rank-one witnesses to identify the faction Sigil purchase, not the first initiation grant", () => {
        const sourceId = "data:vendor/syndicate/steel-meridian", canonicalId = "items:/Lotus/Upgrades/Skins/Sigils/SyndicateSigilSteelMeridianA";
        const { occ, opp } = listedOffer({ sourceId, canonicalId, rawReward: "Steel Meridian Sigil", rankRequired: 0,
            costs: [{ kind: "standing", rawLabel: "Standing", currencyOrItemId: "currency:standing/steel-meridian", amount: 1000, consumed: true }] }, "Steel Meridian", 1);
        const field = "{{SynOfferBox|SteelMeridianSigil.png|Sigils|Steel Meridian Sigil|1,000|Rank 1: Brave}}";
        const page = makeWikiPage("Steel Meridian", 2832145, [{ headingPath: "Offerings", wikitext: field }]);
        const storeItem = "/Lotus/StoreItems/Upgrades/Skins/Sigils/SyndicateSigilSteelMeridianA";
        const corpus = { getPageObservation: (_provider: string, title: string) => title === "Steel Meridian" ? page : null,
            getLuaModule: () => null, getParsedLuaModule: () => null };
        const [corrected] = preparePassBIndependentOccurrences([occ], OFFICIAL_EVENT_SNAPSHOT, { corpus,
            exportSyndicates: { SteelMeridianSyndicate: { favours: [{ storeItem, requiredLevel: 1, standingCost: 1000, creditsCost: 0 }] } } });
        const shipped = route(occ, { id: "route:initial-faction-sigil/steel-meridian", sourceKind: "vendor", context: { vendorId: sourceId },
            costsDisposition: "known", costs: [{ currencyId: "currency:standing/steel-meridian", amount: 1000 }],
            prerequisites: [{ kind: "syndicate-rank", id: "syndicate_steel_meridian", minimum: 1 }],
            evidence: [evidence("Steel Meridian", "warframe-wiki", { sourceUrl: page.permanentUrl!, sourceRevision: "revid:2832145",
                recordKey: page.sha256!, locator: "Steel Meridian#Offerings", field }), evidence("ExportSyndicates.json", "public-export", { recordPath: storeItem })] });
        expect(bind(corrected!, opp(corrected), shipped)).toMatchObject([{ routeId: shipped.id }]);
        expect(bind(occ, opp(), shipped)).toEqual([]);
        expect(bind(corrected!, opp(corrected), { ...shipped, sourceKind: "other", context: { variant: "First initiation" } })).toEqual([]);
    });
    it("joins Nightcap's updated offer without binding the outdated bundle size or another NPC", () => {
        const canonicalId = "items:/Lotus/Types/Items/MiscItems/Kuva", sourceId = "data:vendor/fortuna/nightcap";
        const currencyId = "items:/Lotus/Types/Items/MiscItems/MushroomFood";
        const { occ, opp } = listedOffer({ canonicalId, sourceId, rawReward: "Kuva", rankRequired: 3, parsed: { quantity: 7000, baseLabel: "Kuva" },
            costs: [{ kind: "item", rawLabel: "Fergolyte", currencyOrItemId: currencyId, amount: 75, consumed: true }] }, "Nightcap", 20);
        const rank = { kind: "syndicate-rank" as const, id: "syndicate_nightcap", minimum: 3 };
        occ.wikiVendorOffer!.gate = rank;
        const page = makeWikiPage("Kuva (Resource)", 2836788, [{ headingPath: "Patch History", wikitext: "{{ver|44.1}}\n**Nightcap’s Wares:\n***Increased to 14,000 Kuva for 75 Fergolyte (was 7,000 for 75)\n***Reduced purchase limit from six to three times per week." }]);
        const corpus = { getPageObservation: (_provider: string, title: string) => title === "Kuva (Resource)" ? page : null,
            getLuaModule: () => null, getParsedLuaModule: () => null };
        const [corrected] = preparePassBIndependentOccurrences([occ], OFFICIAL_EVENT_SNAPSHOT, { corpus });
        const shipped = route(occ, { sourceKind: "vendor", quantityMin: 14000, quantityMax: 14000, prerequisites: [rank],
            context: { vendorId: sourceId, availabilityWindow: "Weekly limit 3" }, costsDisposition: "known", costs: [{ currencyId, amount: 75 }],
            evidence: [evidence("Warframe Update 44.1.0", "official", { sourceUrl: "https://www.warframe.com/en/patch-notes/pc/44-1-0", field: "Nightcap Kuva quantity and weekly limit" }),
                evidence("Warframe Wiki: Vendor identity crosswalk", "warframe-wiki", { field: "Vendor reward identity and offer" })] });
        expect(bind(corrected!, opp(corrected), shipped)).toMatchObject([{ routeId: shipped.id }]);
        expect(bind(occ, opp(), shipped)).toEqual([]);
        expect(bind(corrected!, opp(corrected), { ...shipped, context: { ...shipped.context, vendorId: "data:vendor/fortuna/ticker" } })).toEqual([]);
        expect(bind(corrected!, opp(corrected), { ...shipped, costs: [{ currencyId, amount: 100 }] })).toEqual([]);
    });
    it("uses the exact Published Export Qitian Sigil price without accepting a bundle or a different export row", () => {
        const path = "/Lotus/Upgrades/Skins/Sigils/WukongDeluxeBSigil", canonicalId = `items:${path}`;
        const sourceId = "data:market/platinum", currencyId = "currency:platinum";
        const obs = occurrence({ dataset: "syndicate_vendor_catalog", section: "SyndicateVendorOfferings", rawSection: "Module:Vendors/data#Market",
            sourceId, canonicalId, rawReward: "Wukong Qitian Sigil", chance: null, chanceSemantics: "vendor_offer",
            costs: [{ kind: "platinum", currencyOrItemId: currencyId, amount: 25, rawLabel: "Platinum", consumed: true }] });
        const [corrected] = preparePassBIndependentOccurrences([obs], OFFICIAL_EVENT_SNAPSHOT, { exportCustoms: { [path]: { platinumCost: 15 } } });
        const priceProof = evidence("Public Export: ExportCustoms.json", "public-export", { recordPath: path,
            locator: `ExportCustoms.json#platinumCost[${path}]`, field: "platinumCost" });
        const shipped = route(obs, { sourceKind: "market", context: { vendorId: sourceId }, costsDisposition: "known", costs: [{ currencyId, amount: 15 }], evidence: [priceProof] });
        expect(bind(corrected!, project(corrected!, "current"), shipped)).toMatchObject([{ routeId: shipped.id }]);
        expect(bind(obs, project(obs, "current"), shipped)).toEqual([]);
        expect(bind(corrected!, project(corrected!, "current"), { ...shipped, context: { variant: "Bundle: Another offer" } })).toEqual([]);
        expect(bind(corrected!, project(corrected!, "current"), { ...shipped, evidence: [{ ...priceProof, recordPath: "/Lotus/Other" }] })).toEqual([]);
    });
    it("keeps the permanent Wolf Beacon out of rotating Nightwave stock", () => {
        const canonicalId = "items:/Lotus/Types/Restoratives/Consumable/AssassinBaitD", sourceId = "data:nightwave/cred-offerings";
        const { occ, opp } = listedOffer({ canonicalId, sourceId, rawReward: "Wolf Beacon", availability: "rotating",
            costs: [{ kind: "currency", currencyOrItemId: "currency:nightwave-cred", amount: 50, rawLabel: "Nightwave Cred", consumed: true }] }, "Nightwave", 8);
        const page = makeWikiPage("Wolf Beacon", 2800264, [{ headingPath: "Patch History", wikitext: "{{ver|43.5}}\n*'''Permanent Cred Offerings'''\n\nThe following rewards are now available at all times in the Cred Offerings Store – in other words, they are no longer part of the store rotations and are now permanent fixtures in the store. These are in addition to the existing permanent offerings, which remain unchanged.\n**Wolf Beacon\n" }]);
        const corpus = { getPageObservation: (_provider: string, title: string) => title === "Wolf Beacon" ? page : null,
            getLuaModule: () => null, getParsedLuaModule: () => null };
        const [corrected] = preparePassBIndependentOccurrences([occ], OFFICIAL_EVENT_SNAPSHOT, { corpus });
        const shipped = route(occ, { sourceKind: "nightwave", context: { vendorId: sourceId,
            tableId: wikiVendorTableId("Nightwave", 8), availabilityWindow: "Permanent offering" }, costsDisposition: "known",
            costs: [{ currencyId: "currency:nightwave-cred", amount: 50 }], evidence: [
                evidence("Warframe Wiki: Module:Vendors/data", "warframe-wiki", { sourceUrl: occ.wikiVendorOffer!.url, sourceRevision: "revid:2834596", locator: occ.rawSection, field: "Wolf Beacon (Gear), quantity 1; 50 Nora's Mix Vol. 6 Cred" }),
                evidence("Warframe Update 43.5", "official", { sourceUrl: "https://www.warframe.com/en/patch-notes/pc/43-5-0", field: "Permanent Wolf Beacon offering" }),
            ] });
        expect(bind(corrected!, opp(corrected), shipped)).toMatchObject([{ routeId: shipped.id }]);
        expect(bind(occ, opp(), shipped)).toEqual([]);
        expect(bind(corrected!, opp(corrected), { ...shipped, context: { ...shipped.context, tableId: wikiVendorTableId("Nightwave", 7) } })).toEqual([]);
        expect(bind(corrected!, opp(corrected), { ...shipped, evidence: shipped.evidence.slice(0, 1) })).toEqual([]);
    });
    it.each([
        ["VoidAngelEphemeraA", "Raptwing Ephemera"],
        ["VoidAngelEphemeraB", "Seraphayre Ephemera"],
    ])("binds %s to Cavalero, not another Holdfasts vendor with the same rank and price", (leaf, rawReward) => {
        const sourceId = "data:vendor/syndicate/the-holdfasts", currencyId = "currency:standing/the-holdfasts";
        const obs = occurrence({ dataset: "syndicate_vendor_catalog", section: "WfcdSyndicates", sourceId,
            canonicalId: `items:/Lotus/Upgrades/Skins/Effects/${leaf}`, rawReward,
            stage: "The Holdfasts (Cavalero), Angel", chance: null, chanceSemantics: "vendor_offer",
            costs: [{ kind: "standing", currencyOrItemId: currencyId, amount: 30000, rawLabel: "Holdfasts Standing", consumed: true }] });
        const shipped = route(obs, { sourceKind: "vendor", context: { vendorId: sourceId, availabilityWindow: "Blueprint" },
            costsDisposition: "known", costs: [{ currencyId, amount: 30000 }],
            prerequisites: [{ kind: "syndicate-rank", id: PR.SYNDICATE_HOLDFASTS_RANK5 }],
            evidence: [evidence("Warframe Wiki: Cavalero", "warframe-wiki", {
                sourceUrl: "https://wiki.warframe.com/w/Cavalero", field: "Cavalero wares, rank and Standing cost",
            })] });
        const expected = project(obs, "current");
        expect(bind(obs, expected, shipped)).toEqual([{ routeId: shipped.id, opportunityIds: [expected.opportunityId], kind: "single" }]);
        expect(bind(obs, expected, { ...shipped, context: { ...shipped.context, vendorId: "data:vendor/zariman/hombask" } })).toEqual([]);
    });
    it("matches the exact Invasion payout after its access gate, not a same-item variant", () => {
        const canonicalId = "items:/Lotus/Types/Recipes/Weapons/SnipetronVandalBlueprint";
        const sourceId = "data:invasion/rewards";
        const obs = occurrence({ canonicalId, sourceId, section: "InvasionBattlePay", rawReward: "Snipetron Vandal Blueprint",
            chance: null, chanceSemantics: "table_slot", availability: "rotating", prerequisiteIds: [PR.ACTIVITY_INVASIONS],
            exportLocator: "ExportRecipes.json#/Lotus/Types/Recipes/Weapons/SnipetronVandalBlueprint.resultType",
            primarySources: [{ url: "https://wiki.warframe.com/w/Snipetron_Vandal?oldid=2785210", revision: 2785210,
                sha256: "923425e9710b87da5db1162b8651c00d5697ca135681420a363383227799b268", locator: "Snipetron Vandal#Acquisition",
                excerpt: "This weapon's blueprint and parts can currently be found as [[Invasion]] rewards." }, {
                url: "https://wiki.warframe.com/w/Invasion?oldid=2659916", revision: 2659916,
                sha256: "ffdfb994663fe21a4083d6b91a5324c47a7b93e0215e09654f04373d168c26c7", locator: "Invasion#Rewards",
                excerpt: "**{{Weapon|Snipetron Vandal}}",
            }, {
                url: "https://wiki.warframe.com/w/Invasion?oldid=2659916", revision: 2659916,
                sha256: "ffdfb994663fe21a4083d6b91a5324c47a7b93e0215e09654f04373d168c26c7", locator: "Invasion#Chances",
                excerpt: "The below table shows the chances that an invasion node may have a particular reward for completing three missions for one side of conflicts. Rotation A corresponds to rewards from siding with the Grineer, rotation B is for siding with the Corpus, and rotation C is for completing any Infestation Outbreaks.",
            }] });
        const expected = project(obs, "rotating", { prerequisites: [{ kind: "quest_or_unlock", targetId: PR.ACTIVITY_INVASIONS,
            minimum: 1, consumed: false, note: "Required to earn Invasion battle pay." }] });
        const [shipped] = buildMilestone4AcquisitionRoutes({ [canonicalId]: {} });
        expect(bind(obs, expected, shipped!)).toMatchObject([{ routeId: shipped!.id }]);
        const fullyPinned = route(obs, { id: "route:snipetron-pinned", sourceKind: "invasion",
            context: { locationLabel: "Invasion", availabilityWindow: "Active Invasion rotation" },
            prerequisites: [{ kind: "other", id: PR.ACTIVITY_INVASIONS }],
            evidence: [
                ...obs.primarySources!.map(ref => evidence("Warframe Wiki", "warframe-wiki", {
                    sourceUrl: ref.url, sourceRevision: `revid:${ref.revision}`, locator: ref.locator, recordKey: ref.sha256, field: ref.excerpt,
                })),
                evidence("Warframe Public Export: ExportRecipes.json", "public-export", { locator: obs.exportLocator }),
            ] });
        expect(bind(obs, expected, fullyPinned)).toMatchObject([{ routeId: fullyPinned.id }]);
        expect(bind(obs, expected, { ...fullyPinned, evidence: fullyPinned.evidence.slice(0, 2) })).toEqual([]);
        expect(bind(obs, expected, { ...shipped!, prerequisites: [] })).toEqual([]);
        expect(bind(obs, expected, { ...shipped!, context: { ...shipped!.context, availabilityWindow: "Ended operation" } })).toEqual([]);
    });
    it("requires the Steel Path mode and the matching quest for a Perita completion", () => {
        const canonicalId = "items:/Lotus/Types/Items/MiscItems/SteelEssence";
        const sourceId = "data:activity/steel-path/perita-completion";
        const obs = occurrence({ canonicalId, sourceId, section: "SteelEssenceActivities", rawReward: "Steel Essence",
            parsed: { quantity: 3, baseLabel: "Steel Essence" }, sourceLocation: "Steel Path Perita Rebellion", stage: "Complete a Perita Rebellion mission",
            patchSource: { url: "https://forums.warframe.com/topic/1478634-update-41-the-old-peace/", revision: "patch-notes/pc/41-0-0",
                locator: "Update 41: The Old Peace#Steel Path Perita Rebellion", sha256: "e5ec3f55e52585a70dc5ff59daa8193e9452f0246c037272f2d1fa846b889d40",
                excerpt: "In addition to the listed rewards, players will receive 3 Steel Essence after completing any Steel Path mission in The Perita Rebellion." } });
        const shipped = reconcileSteelEssence([], { [canonicalId]: {} }).find(r => r.sourceId === sourceId)!;
        const expected = project(obs, "current");
        expect(bind(obs, expected, shipped)).toMatchObject([{ routeId: shipped.id }]);
        expect(bind(obs, expected, { ...shipped, context: { ...shipped.context, difficulty: "Normal" } })).toEqual([]);
        expect(bind(obs, expected, { ...shipped, prerequisites: [shipped.prerequisites[0]!, { kind: "quest", id: PR.TAU_QUEST }] })).toEqual([]);
    });
});

describe("Cluster 1: Vanguard & owned relic openings vs non-opening relic payouts", () => {
    const path = "/Lotus/Types/Game/Projections/T4VanguardVaultDSilver";
    const relic = occurrence({
        occurrenceId: "export-relics:/Lotus/Types/Game/Projections/T4VanguardVaultDSilver:20098",
        dataset: "public_export_relics",
        section: "RelicManifests",
        sourceId: path,
        sourceLabel: "Vanguard E1 Exceptional",
        refinement: "exceptional",
        chanceSemantics: "relic_refinement_slot",
        chance: 0.13,
        costs: [{ kind: "item", currencyOrItemId: `items:${path}`, amount: 1, rawLabel: "Vanguard E1 Exceptional", consumed: true }],
    });
    const opening = route(relic, {
        sourceId: "data:relic/vanguard/e1",
        sourceKind: "relic",
        context: { refinement: "exceptional", baseRelicId: "items:/Lotus/Types/Game/Projections/T4VanguardVaultDBronze" },
        chance: { kind: "known", value: 0.13, semantics: "table-slot" },
        inputs: [{ itemId: `items:${path}`, count: 1 }],
        inputDisposition: "known",
        prerequisites: [{ kind: "other", id: "activity/void-fissure" }],
        evidence: [evidence("Warframe Wiki: Void Relics")],
    });
    const vaulted = project(relic, "conditional");

    it("binds Vanguard E1 when consuming the exact owned refinement even though obtaining the relic is vaulted", () => {
        expect(bind(relic, vaulted, opening)).toEqual([{ kind: "single", opportunityIds: [vaulted.opportunityId], routeId: opening.id }]);
    });

    it("rejects sibling codes, grades, input counts, odds, unavailable openings and ambiguous routes", () => {
        for (const wrong of [
            { ...opening, sourceId: "data:relic/vanguard/e2" },
            { ...opening, sourceKind: "mission" } as const,
            { ...opening, context: { ...opening.context, refinement: "radiant" } } as const,
            { ...opening, inputs: [{ itemId: opening.inputs[0]!.itemId, count: 2 }] },
            { ...opening, inputs: [], costs: [{ currencyId: `items:${path}`, amount: 1 }] },
            { ...opening, chance: { kind: "known", semantics: "table-slot", value: 0.1301 } } as const,
            { ...opening, prerequisites: [] },
            { ...opening, availability: "retired" } as const,
            { ...opening, rewardItemId: "items:/Lotus/Types/Recipes/WarframeRecipes/AshBlueprint" },
        ]) expect(bind(relic, vaulted, wrong)).toEqual([]);
        expect(bind(relic, vaulted, opening, { ...opening, id: "route:duplicate" })).toEqual([]);
    });

    it("binds unqualified intact relic mission drops without confusing reward grade with source refinement", () => {
        const mesoK9 = "items:/Lotus/Types/Game/Projections/T2VoidProjectionCitrinePrimeDBronze";
        const fornaxOcc = occurrence({
            occurrenceId: "official:Missions:9619",
            dataset: "official_drop_tables",
            section: "Missions",
            sourceId: "data:node/fornax/lastbloom-lounge-to-manifold-90bf",
            canonicalId: mesoK9,
            candidateIds: [mesoK9],
            rawReward: "Meso K9 Relic",
            parsed: { quantity: 1, baseLabel: "Meso K9 Relic" },
            rotation: "B",
            gameMode: "Void Cascade",
            isEvent: true,
            chance: 0.0948,
            chanceSemantics: "table_slot",
        });
        const fornaxOpp = project(fornaxOcc, "rotating");
        const fornaxRoute = route(fornaxOcc, {
            sourceKind: "mission",
            context: { nodeId: fornaxOcc.sourceId, rotation: "B", gameMode: "Void Cascade", isEvent: true },
            chance: { kind: "known", value: 0.0948, semantics: "table-slot" },
            evidence: [evidence("Digital Extremes published drop tables", "official")],
        });
        expect(bind(fornaxOcc, fornaxOpp, fornaxRoute)).toEqual([
            { kind: "single", opportunityIds: [fornaxOpp.opportunityId], routeId: fornaxRoute.id },
        ]);
        // Explicitly refined route must fail closed against an unqualified intact drop
        expect(bind(fornaxOcc, fornaxOpp, { ...fornaxRoute, context: { ...fornaxRoute.context, refinement: "radiant" } })).toEqual([]);
    });
});

describe("Cluster 2: Duviri Circuit explicit week, choice, and tier", () => {
    it("binds the Normal Tier 7 augment only for the documented weekly Warframe choice", () => {
        const normal = occurrence({
            dataset: "wiki_circuit_rewards",
            sourceId: "data:duviri/circuit/warframe-rewards",
            section: "CircuitNormalWarframes",
            rotation: "Week 4",
            stage: "Tier 7",
            gameMode: "The Circuit",
            poolKey: '["CircuitNormalWarframes","Week 4","Nova"]',
            canonicalId: "mods:/Lotus/Powersuits/AntiMatter/MolecularPrimeAugmentCard",
            rawReward: "Molecular Fission",
        });
        const opp = project(normal, "rotating");
        const augment = route(normal, {
            sourceId: "data:node/duviri/endless-tier-7",
            sourceKind: "circuit",
            prerequisites: [duviri],
            evidence: [evidence("Warframe Update 33: Circuit", "official")],
            context: {
                tableId: "circuit/normal/augment-week-4",
                rotation: "Week 4",
                stageLabel: "Tier 7",
                difficulty: "Normal",
                variant: "Select Nova in the weekly reward selection.",
            },
        });
        expect(bind(normal, opp, augment)).toEqual([{ kind: "single", opportunityIds: [opp.opportunityId], routeId: augment.id }]);
        for (const wrong of [
            { stageLabel: "Tier 10" },
            { rotation: "Week 3" },
            { difficulty: "Steel Path" },
            { tableId: "circuit/normal/augment-week-3" },
            { variant: "Select Mag in the weekly reward selection." },
            { gameMode: "The Circuit (Steel Path)" },
        ]) expect(bind(normal, opp, { ...augment, context: { ...augment.context, ...wrong } })).toEqual([]);
    });

    it("admits an exact Tier 10 main blueprint, but rejects unspecified 'Weekly Warframe choice'", () => {
        const normal = occurrence({
            dataset: "wiki_circuit_rewards",
            sourceId: "data:duviri/circuit/warframe-rewards",
            section: "CircuitNormalWarframes",
            rotation: "Week 7",
            stage: "Tier 10",
            gameMode: "The Circuit",
            canonicalId: "items:/Lotus/Types/Recipes/WarframeRecipes/BrawlerBlueprint",
        });
        const opp = project(normal, "rotating");
        const blueprint = route(normal, {
            sourceId: "data:node/duviri/the-circuit",
            sourceKind: "circuit",
            prerequisites: [duviri],
            evidence: [evidence("Warframe Wiki: Normal Circuit Warframe rotation")],
            context: { locationLabel: "The Circuit (Normal), Tier 10", rotation: "Week 7", difficulty: "Normal" },
        });
        expect(bind(normal, opp, blueprint)).toEqual([{ kind: "single", opportunityIds: [opp.opportunityId], routeId: blueprint.id }]);
        expect(bind(normal, opp, { ...blueprint, context: { ...blueprint.context, rotation: "Weekly Warframe choice" } })).toEqual([]);
        expect(bind(normal, opp, { ...blueprint, context: { ...blueprint.context, stageLabel: "Tier 8" } })).toEqual([]);
    });

    it("binds the exact Steel Path adapter and rejects internal *IncarnonBlueprint records", () => {
        const steel = occurrence({
            dataset: "wiki_circuit_rewards",
            sourceId: "data:duviri/circuit/steel-path",
            section: "CircuitSteelPathIncarnons",
            rotation: "Week 6",
            stage: "Tier 5 or Tier 10",
            gameMode: "The Circuit (Steel Path)",
            canonicalId: "items:/Lotus/Types/Items/MiscItems/IncarnonAdapters/Melee/AckAndBruntIncarnonUnlocker",
        });
        const opp = project(steel, "rotating");
        const adapter = route(steel, {
            sourceKind: "circuit",
            availability: "unknown",
            evidence: [evidence("The Circuit")],
            prerequisites: [
                duviri,
                { kind: "quest", id: "quest_angels_of_the_zariman" },
                { kind: "steel-path", id: "activity_circuit_steel_path" },
            ],
            context: { rotation: "Week 6", stageLabel: "Selected reward at tier 5 or 10", gameMode: "The Circuit", difficulty: "Steel Path" },
        });
        expect(bind(steel, opp, adapter)).toEqual([{ kind: "single", opportunityIds: [opp.opportunityId], routeId: adapter.id }]);
        expect(bind(steel, opp, {
            ...adapter,
            rewardItemId: "items:/Lotus/Types/Items/MiscItems/IncarnonAdapters/UnlockerBlueprints/AckAndBruntIncarnonBlueprint",
        })).toEqual([]);
        expect(bind(steel, opp, { ...adapter, prerequisites: [duviri] })).toEqual([]);
        expect(bind(steel, opp, { ...adapter, context: { ...adapter.context, stageLabel: "Tier 5" } })).toEqual([]);
    });
});

describe("Cluster 3: Vendors, syndicates, Ostron preview deduplication, and Nightwave/Offerings", () => {
    it("requires the exact pinned Lua row, payout and faction gate for a named vendor offer", () => {
        // Module:Vendors/data oldid 2834596: Chief Neressh, first offer.
        const url = "https://wiki.warframe.com/w/Module:Vendors/data?oldid=2834596";
        const locator = "Module:Vendors/data#Vendors[Chief Neressh].Offerings[1]";
        const tableId = "wiki-vendors/Chief%20Neressh/1";
        const gate = { kind: "syndicate-rank", id: "syndicate_cleaving_glaive", minimum: 1 } as const;
        const listing = occurrence({
            canonicalId: "items:/Lotus/Upgrades/Skins/Operator/Skirts/SkirtOperatorCatulast",
            dataset: "syndicate_vendor_catalog", section: "SyndicateVendorOfferings", sourceId: "data:vendor/tau/chief-neressh",
            rawReward: "Catulast Operator Sylket", rawSection: locator, sourceTableId: tableId, rankRequired: 1,
            parsed: { quantity: 1, baseLabel: "Catulast Operator Sylket" }, chance: null, chanceSemantics: "vendor_offer",
            costs: [{ kind: "standing", amount: 7500, currencyOrItemId: "currency:standing/cleaving-glaive",
                rawLabel: "Cleaving Glaive Standing", consumed: true }],
            wikiVendorOffer: { vendorKey: "Chief Neressh", listingIndex: 1, revision: 2834596, url,
                sha256: "a04874d2bd3414effaddfd37361baa84986f39d5c714331ed0f2473328747181",
                retrievedAtUtc: "2026-12-22T23:42:57.910Z", gate },
        });
        const ref = { provider: "warframe_wiki" as const, url, locator, revision: "revid:2834596",
            sha256: listing.wikiVendorOffer!.sha256, retrievedAtUtc: listing.wikiVendorOffer!.retrievedAtUtc };
        const projected = project(listing, "current", {
            prerequisites: [{ kind: "syndicate_rank", targetId: listing.sourceId, minimum: 1, consumed: false, note: "Ancient Foe" }],
            evidenceRefsByField: { identity: [ref], sourceAndContext: [ref] },
        });
        const shipped = route(listing, { sourceKind: "vendor", context: { tableId },
            costsDisposition: "known", costs: [{ currencyId: "currency:standing/cleaving-glaive", amount: 7500 }],
            prerequisites: [gate], evidence: [evidence("Warframe Wiki: Module:Vendors/data", "warframe-wiki",
                { sourceUrl: url, sourceRevision: "revid:2834596", locator })] });
        expect(bind(listing, projected, shipped)).toMatchObject([{ routeId: shipped.id, kind: "single" }]);
        expect(bind(listing, projected, { ...shipped, context: { tableId: "wiki-vendors/Chief%20Neressh/2" } })).toEqual([]);
        expect(bind(listing, projected, { ...shipped, prerequisites: [{ ...gate, id: "syndicate_hex_1999" }] })).toEqual([]);
        expect(bind(listing, projected, { ...shipped, costsDisposition: "partially-known" })).toEqual([]);
        expect(bind(listing, projected, { ...shipped, evidence: [{ ...shipped.evidence[0]!, locator: "Module:Vendors/data#Vendors[Chief Neressh]" }] })).toEqual([]);
    });

    it("uses the corresponding named listing for DE pack quantities without guessing from equal prices", () => {
        const shops = {
            "Cephalon Simaris": { Currency: "Standing", Offerings: [
                ["Synthesis Scanner", "Gear", { Credits: 5000 }, 25], ["Kinetic Siphon Trap", "Gear", { Credits: 5000 }, 10],
            ] },
            "Arbiters of Hexis": { Currency: "Standing", Offerings: [
                { 1: "Arbiters of Hexis Sigil", 2: "Sigil", 3: 1000, 4: 1, Prereq: 0 },
                { 1: "Corrupted Lancer Specter", 2: "Gear", 3: 2500, 4: 5, Prereq: 1 },
            ] },
        };
        const scanner = "LibrarySyndicate:/Lotus/StoreItems/Types/Restoratives/Consumable/LibraryScanner";
        const specter = "ArbitersSyndicate:/Lotus/StoreItems/Types/Restoratives/Consumable/CorruptedLancerBall";
        expect(readExportSyndicatePackQuantity(shops, scanner, 0, 5000, 0)).toEqual({ vendorKey: "Cephalon Simaris", listingIndex: 1, quantity: 25 });
        expect(readExportSyndicatePackQuantity(shops, specter, 2500, 0, 1)).toEqual({ vendorKey: "Arbiters of Hexis", listingIndex: 2, quantity: 5 });
        expect(readExportSyndicatePackQuantity(shops, scanner, 5000, 0, 0)).toBeUndefined();
        expect(readExportSyndicatePackQuantity(shops, specter, 2500, 0, 2)).toBeUndefined();
        expect(readExportSyndicatePackQuantity(shops, specter.replace("ArbitersSyndicate", "RedVeilSyndicate"), 2500, 0, 1)).toBeUndefined();
    });

    it("binds sub-vendor offerings to parent syndicate routes only when the exact NPC, Standing, and Rank agree", () => {
        const baitId = "items:/Lotus/Types/Game/FishBait/BothRareFishBaitAItem";
        const haiLukOcc = occurrence({
            occurrenceId: "vendor-lua:fisher-hai-luk:1036",
            dataset: "syndicate_vendor_catalog",
            section: "SyndicateVendorOfferings",
            sourceId: "data:vendor/cetus/hai-luk",
            canonicalId: baitId,
            candidateIds: [baitId],
            rawReward: "Murkray Bait",
            chance: null,
            chanceSemantics: "vendor_offer",
            rankRequired: 2,
            costs: [{ kind: "standing", currencyOrItemId: "currency:standing/ostron", rawLabel: "Ostron Standing", amount: 200, consumed: true }],
        });
        const haiLukOpp = project(haiLukOcc, "current", {
            prerequisites: [{ kind: "syndicate_rank", targetId: "data:vendor/cetus/hai-luk", minimum: 2, consumed: false, note: "Rank 2" }],
        });
        const ostronRoute = route(haiLukOcc, {
            sourceId: "data:vendor/syndicate/ostron",
            sourceKind: "vendor",
            costs: [{ currencyId: "currency:standing/ostron", amount: 200 }],
            costsDisposition: "known",
            prerequisites: [{ kind: "syndicate-rank", id: "syndicate_ostron_rank2" }],
            context: { tableId: "syndicates/Ostron/Ostron (Fisher Hai-Luk), Visitor/Hai-Luk", variant: "Hai-Luk" },
        });
        expect(bind(haiLukOcc, haiLukOpp, ostronRoute)).toEqual([
            { kind: "single", opportunityIds: [haiLukOpp.opportunityId], routeId: ostronRoute.id },
        ]);
        // Sibling NPC (Hok) on the same syndicate must fail closed
        expect(bind(haiLukOcc, haiLukOpp, {
            ...ostronRoute,
            context: { tableId: "syndicates/Ostron/Ostron (Hok), Visitor/Hok", variant: "Hok" },
        })).toEqual([]);
        // Bare faction label without NPC attribution must fail closed
        expect(bind(haiLukOcc, haiLukOpp, {
            ...ostronRoute,
            context: { locationLabel: "Ostron, Cetus" },
        })).toEqual([]);
        // Missing syndicate rank gate on shipped route must fail closed
        expect(bind(haiLukOcc, haiLukOpp, { ...ostronRoute, prerequisites: [] })).toEqual([]);
    });

    it("binds Simaris storefront alias and Ergo Glast 4-day cadence label while enforcing exact prices", () => {
        const simarisItem = "items:/Lotus/Types/Recipes/Weapons/SimarisWeaponBlueprint";
        const simOcc = occurrence({
            occurrenceId: "vendor-lua:cephalon-simaris:529",
            dataset: "syndicate_vendor_catalog",
            section: "SyndicateVendorOfferings",
            sourceId: "data:vendor/simaris",
            canonicalId: simarisItem,
            candidateIds: [simarisItem],
            chance: null,
            chanceSemantics: "vendor_offer",
            costs: [{ kind: "standing", currencyOrItemId: "currency:standing/cephalon-simaris", rawLabel: "Simaris Standing", amount: 25000, consumed: true }],
        });
        const simRoute = route(simOcc, {
            sourceId: "data:vendor/syndicate/cephalon-simaris",
            sourceKind: "vendor",
            costs: [{ currencyId: "currency:standing/cephalon-simaris", amount: 25000 }],
            costsDisposition: "known",
        });
        expect(bind(simOcc, project(simOcc, "current"), simRoute)).toHaveLength(1);

        const tenetId = "items:/Lotus/Weapons/Corpus/Melee/CrpBriefcase2HKatana";
        const ergoOcc = occurrence({
            occurrenceId: "vendor-lua:ergo-glast:989",
            dataset: "syndicate_vendor_catalog",
            section: "SyndicateVendorOfferings",
            sourceId: "data:vendor/relay/ergo-glast",
            canonicalId: tenetId,
            candidateIds: [tenetId],
            chance: null,
            chanceSemantics: "vendor_offer",
            costs: [{ kind: "item", currencyOrItemId: "items:/Lotus/Types/Items/MiscItems/GranumBucks", rawLabel: "Corrupted Holokey", amount: 40, consumed: true }],
        });
        const ergoRoute = route(ergoOcc, {
            sourceId: "data:vendor/relay/ergo-glast",
            sourceKind: "vendor",
            costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/GranumBucks", amount: 40 }],
            costsDisposition: "known",
            context: { rotation: "Ergo Glast four-day rotation" },
            evidence: [evidence("Warframe Wiki: Ergo Glast")],
        });
        expect(bind(ergoOcc, project(ergoOcc, "rotating"), ergoRoute)).toHaveLength(1);
        expect(bind(ergoOcc, project(ergoOcc, "rotating"), {
            ...ergoRoute,
            costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/GranumBucks", amount: 35 }],
        })).toEqual([]);
    });

    it("marks annotated Ostron cross-NPC rank preview copies as duplicates only when the unannotated owner row exists", () => {
        const zawId = "items:/Lotus/Types/Recipes/Weapons/WeaponParts/BalanceDamageIBlueprint";
        const owner = occurrence({
            occurrenceId: "vendor-catalog:wfcd-synd:ostron:1",
            dataset: "syndicate_vendor_catalog",
            section: "WfcdSyndicates",
            sourceId: "data:vendor/syndicate/ostron",
            stage: "Ostron (Hok), Neutral",
            canonicalId: zawId,
            rawReward: "Ruhang Blueprint",
            parsed: { quantity: 1, baseLabel: "Ruhang Blueprint" },
            chance: null,
            chanceSemantics: "vendor_offer",
            costs: [{ kind: "standing", currencyOrItemId: "currency:standing/ostron", rawLabel: "Ostron Standing", amount: 1000, consumed: true }],
        });
        const previewCopy = occurrence({
            ...owner,
            occurrenceId: "vendor-catalog:wfcd-synd:ostron:2",
            stage: "Ostron (Master Teasonai), Neutral",
            vendorSubId: "hok",
            rawReward: "Ruhang Blueprint(Hok)",
            parsed: { quantity: 1, baseLabel: "Ruhang Blueprint(Hok)", vendorAnnotation: "Hok" },
        });
        const prepared = preparePassBIndependentOccurrences([owner, previewCopy], "0".repeat(64));
        expect(prepared[0]!.duplicateOfOccurrenceId).toBeUndefined();
        expect(prepared[1]!.duplicateOfOccurrenceId).toBe(owner.occurrenceId);

        // Without an unannotated Hok owner row, previewCopy must remain untouched
        const orphanOnly = preparePassBIndependentOccurrences([previewCopy], "0".repeat(64));
        expect(orphanOnly[0]!.duplicateOfOccurrenceId).toBeUndefined();
    });
});

describe("Cluster 4: Official drop tables (Sorties, Transient, Missions, Keys, SigilByAvatar)", () => {
    it("binds a published Ghoul weapon slot only to its proved Olympus encounter", () => {
        const sourceId = "data:enemydrop/ghoul-rictus", nodeId = "data:node/mars/olympus";
        const printed = { locator: "Blueprint/Item Drops by Source :: Ghoul Rictus :: row[0]",
            excerpt: "Blueprint/Item Drops by Source | Ghoul Rictus | Blueprint/Item Drop Chance: 5.00% | Tonkkatt Blade — Common (33.33%)" };
        const access = { url: "https://wiki.warframe.com/w/Tonkkatt?oldid=2820301", revision: 2820301, sha256: "a".repeat(64),
            locator: "Tonkkatt#Patch_History", retrievedAtUtc: "2026-12-22T23:44:24.028Z",
            excerpt: "**If you missed out on the Galleon of Ghouls event, you can now earn these weapons by encountering them in the Plains of Eidolon, during regularly scheduled Ghoul Purge and in Olympus, Mars. " };
        const occ = occurrence({ occurrenceId: "official:BlueprintByAvatar:41868", dataset: "official_drop_tables", section: "BlueprintByAvatar",
            canonicalId: "items:/Lotus/Types/Recipes/Weapons/WeaponParts/GrnChainSawTonfaBlade", sourceId, rawReward: "Tonkkatt Blade",
            parsed: { baseLabel: "Tonkkatt Blade", quantity: 1 }, chance: .3333, triggerChance: .05,
            chanceSemantics: "enemy_trigger_x_conditional_slot", sourceNodeId: nodeId, availability: "current", isEvent: false,
            publishedRows: [printed], primarySources: [access] });
        const shipped = route(occ, { sourceKind: "enemy", context: { nodeId, enemyId: sourceId, isEvent: false },
            chance: { kind: "conditional", semantics: "table-slot", condition: "Source drop roll", value: .3333,
                trigger: { kind: "known", semantics: "independent-roll", value: .05 } },
            prerequisites: [{ kind: "node", id: PR.JUNCTION_EARTH_MARS }],
            evidence: [
                evidence("Digital Extremes published drop tables", "official", { field: "Ghoul weapon blueprint and component drop slots" }),
                evidence("Warframe Update 38.6: Yareli Prime", "official"),
                evidence("Digital Extremes published drop tables", "official", { sourceUrl: "https://www.warframe.com/droptables", locator: printed.locator, field: printed.excerpt }),
                evidence("Warframe Wiki: Tonkkatt", "warframe-wiki", { sourceUrl: access.url, sourceRevision: `revid:${access.revision}`,
                    locator: access.locator, recordKey: access.sha256, field: access.excerpt }),
            ] });
        const opp = project(occ, "current");
        expect(bind(occ, opp, shipped)).toEqual([{ routeId: shipped.id, opportunityIds: [opp.opportunityId], kind: "single" }]);
        expect(bind(occ, opp, { ...shipped, context: { ...shipped.context, nodeId: undefined, isEvent: true } })).toEqual([]);
        expect(bind(occ, opp, { ...shipped, prerequisites: [] })).toEqual([]);
        expect(bind(occ, opp, { ...shipped, evidence: shipped.evidence.slice(0, -1) })).toEqual([]);
        expect(bind(occ, opp, { ...shipped, evidence: shipped.evidence.map(ev => ev.locator === printed.locator
            ? { ...ev, locator: printed.locator.replace("row[0]", "row[1]") } : ev) })).toEqual([]);
        expect(resolvePublishedOpportunityAvailability({ ...occ, primarySources: [] })).toBe("rotating");
    });

    it("binds each Thumper resource roll only with its source window and access proofs", () => {
        const ref = (locator: string, excerpt: string) => ({ locator, excerpt, revision: 123,
            url: `https://wiki.warframe.com/w/${locator.split("#")[0]!.replaceAll(" ", "_")}?oldid=123`,
            sha256: "a".repeat(64), retrievedAtUtc: "2026-12-22T23:42:57.910Z" });
        for (const narmer of [false, true]) {
            const name = `${narmer ? "Narmer" : "Tusk"} Thumper Bull`;
            const sourceId = `data:enemydrop/${name.toLowerCase().replaceAll(" ", "-")}`;
            const stage = thumperEncounterStage(name);
            const availability = narmer ? "current" : "rotating";
            const availabilityWindow = narmer ? undefined : CETUS_DAYLIGHT_WINDOW;
            const locator = `Sigil Drops by Source :: ${name} :: row[0]`;
            const excerpt = `${name} | Sigil Drop Chance: 100.00% | Maprico — Uncommon (25.00%)`;
            const primarySources = [ref(`Module:DropTables/data#Enemies[${name}].Sigils[0]`, '["Maprico","Resource",25]'),
                ...(narmer ? [ref("Tusk Thumper#Patch_History", NARMER_THUMPER_ENCOUNTER), ref("Bounty#Patch_History", NARMER_BOUNTIES_ALL_DAY)]
                    : [ref(`${name}#Lead`, `The '''${name}''' is an enemy found in the [[Plains of Eidolon]] during daytime.`)])];
            const prerequisiteIds = narmer ? [PR.HUB_CETUS, PR.NEW_WAR] : [PR.HUB_CETUS];
            const occ = occurrence({ dataset: "official_drop_tables", section: "ResourceByAvatar", sourceId, sourceLabel: name,
                canonicalId: "items:/Lotus/Types/Gameplay/Eidolon/Resources/NistlebrushItem", rawReward: "Maprico",
                parsed: { quantity: 1, baseLabel: "Maprico" }, unknownQuantity: true, chance: .25, triggerChance: 1,
                effectiveChance: .25, chanceSemantics: "enemy_trigger_x_conditional_slot", publishedResourceRolls: { count: 1, slotChance: .25 },
                sourceLocation: "Plains of Eidolon", stage, availability, availabilityWindow, prerequisiteIds,
                publishedRows: [{ locator, excerpt }], primarySources });
            const shipped = route(occ, { sourceKind: "enemy", repeatability: "repeatable", quantityMin: null, quantityMax: null,
                context: { tableId: locator, enemyId: sourceId, locationLabel: occ.sourceLocation, stageLabel: stage, availabilityWindow,
                    variant: "1 resource rolls · 25% chance for this slot per roll" },
                chance: { kind: "conditional", value: .25, semantics: "table-slot", condition: "Resource selection after the published enemy roll",
                    trigger: { kind: "known", value: 1, semantics: "independent-roll" } },
                prerequisites: prerequisiteIds.map(id => ({ kind: id === PR.NEW_WAR ? "quest" : "other", id })),
                evidence: [evidence("Digital Extremes published drop tables", "official", { locator, field: excerpt, sourceUrl: "https://www.warframe.com/droptables" }),
                    ...primarySources.map(r => evidence(`Warframe Wiki: ${r.locator.split("#")[0]}`, "warframe-wiki", { locator: r.locator,
                        field: r.excerpt, recordKey: r.sha256, sourceUrl: r.url, sourceRevision: `revid:${r.revision}` }))] });
            const opp = project(occ, availability, { quantityMin: null, quantityMax: null, publishedResourceRolls: occ.publishedResourceRolls });
            expect(bind(occ, opp, shipped)).toMatchObject([{ routeId: shipped.id }]);
            const otherWindow = narmer ? CETUS_DAYLIGHT_WINDOW : undefined;
            expect(bind(occ, { ...opp, context: { ...opp.context, availabilityWindow: otherWindow } }, shipped)).toEqual([]);
            expect(bind(occ, opp, { ...shipped, context: { ...shipped.context, availabilityWindow: otherWindow } })).toEqual([]);
            expect(bind(occ, opp, { ...shipped, evidence: shipped.evidence.slice(0, -1) })).toEqual([]);
        }
    });
    it("distinguishes rotating Sortie rewards from repeatable Circuit stage resources and binds single-mode nodes", () => {
        const coreId = "items:/Lotus/StoreItems/Upgrades/Mods/Fusers/LegendaryModFuser";
        const sortieOcc = occurrence({
            occurrenceId: "official:Sorties:32063",
            dataset: "official_drop_tables",
            section: "Sorties",
            sourceId: "data:sortie",
            canonicalId: coreId,
            candidateIds: [coreId],
            chance: 0.0019,
            chanceSemantics: "table_slot",
        });
        expect(resolvePublishedOpportunityAvailability(sortieOcc)).toBe("rotating");
        const sortieRoute = route(sortieOcc, {
            sourceKind: "mission",
            chance: { kind: "known", value: 0.0019, semantics: "table-slot" },
            evidence: [evidence("Sortie published reward table", "official"), evidence("Warframe Wiki: Sortie")],
        });
        expect(bind(sortieOcc, project(sortieOcc, "current"), sortieRoute)).toHaveLength(1);

        // This exact transient table contains repeatable stage resources, not weekly track rewards.
        const kovnik = "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriPlantItemA";
        const plantOcc = occurrence({
            occurrenceId: "official:Transient:31561",
            dataset: "official_drop_tables",
            section: "Transient",
            sourceId: "data:transient/duviri-circuit",
            canonicalId: kovnik,
            candidateIds: [kovnik],
            rawReward: "Kovnik",
            parsed: { quantity: 1, baseLabel: "Kovnik" },
            chance: 0.22,
            chanceSemantics: "table_slot",
        });
        expect(resolvePublishedOpportunityAvailability(plantOcc)).toBe("current");
        expect(bind(plantOcc, project(plantOcc, "current"), route(plantOcc, {
            sourceKind: "circuit", context: { tableId: "transientRewards/Duviri Circuit/flat" },
            chance: { kind: "known", value: 0.22, semantics: "table-slot" },
            evidence: [evidence("Digital Extremes published drop tables", "official")],
        }))).toHaveLength(1);

        // Tyana Pass DE 'Defense' header binds to 'Mirror Defense' node route
        const citrineBp = "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint";
        const tyanaOcc = occurrence({
            occurrenceId: "official:Missions:1658",
            dataset: "official_drop_tables",
            section: "Missions",
            sourceId: "data:node/mars/tyana-pass",
            canonicalId: citrineBp,
            candidateIds: [citrineBp],
            rotation: "C",
            gameMode: "Defense",
            isEvent: false,
            chance: 0.0862,
            chanceSemantics: "table_slot",
        });
        const tyanaRoute = route(tyanaOcc, {
            sourceKind: "mission",
            context: { nodeId: tyanaOcc.sourceId, rotation: "C", gameMode: "Mirror Defense", isEvent: false },
            chance: { kind: "known", value: 0.0862, semantics: "table-slot" },
            prerequisites: [{ kind: "quest", id: "quest_heart_of_deimos" }],
            evidence: [evidence("Warframe: Update 32.3: Citrine's Last Wish", "official")],
        });
        expect(bind(tyanaOcc, project(tyanaOcc, "current"), tyanaRoute)).toHaveLength(1);
    });

    it("stamps Orphix Venom and Galleon block tableIds only on the pinned DE snapshot and binds SigilByAvatar 1-to-1", () => {
        const helmetId = "items:/Lotus/Types/Recipes/Helmets/AlchemistAltHelmetBlueprint";
        const rawOrphix = occurrence({
            occurrenceId: "official:Keys:31186",
            dataset: "official_drop_tables",
            section: "Keys",
            sourceId: "data:key/operation-orphix-venom",
            canonicalId: helmetId,
            candidateIds: [helmetId],
            rotation: "C",
            chance: 0.0556,
            chanceSemantics: "table_slot",
            poolKey: '["Keys","data:key/operation-orphix-venom",null,false,"C",null,null,"table:31169"]',
        });
        const wrongSha = preparePassBIndependentOccurrences([rawOrphix], "f".repeat(64))[0]!;
        expect(wrongSha.sourceTableId).toBeUndefined();

        const pinnedOrphix = preparePassBIndependentOccurrences([rawOrphix], OFFICIAL_EVENT_SNAPSHOT)[0]!;
        expect(pinnedOrphix.sourceTableId).toBe("orphix-venom/published-1/C");
        const orphixRoute = route(pinnedOrphix, {
            sourceKind: "event",
            availability: "temporarily-unavailable",
            chance: { kind: "known", value: 0.0556, semantics: "table-slot" },
            context: {
                tableId: "orphix-venom/published-1/C",
                rotation: "C",
                isEvent: true,
                availabilityWindow: "Historical operation; ended",
            },
        });
        expect(bind(pinnedOrphix, project(pinnedOrphix, "retired"), orphixRoute)).toHaveLength(1);
        expect(bind(pinnedOrphix, project(pinnedOrphix, "retired"), {
            ...orphixRoute,
            context: { ...orphixRoute.context, tableId: "orphix-venom/published-3/C" },
        })).toEqual([]);

        const rawGalleon = occurrence({ ...rawOrphix, occurrenceId: "official:Keys:31159",
            sourceId: "data:key/galleon-of-ghouls", rotation: undefined, chance: 0.5,
            canonicalId: "items:/Lotus/Types/Recipes/Weapons/WeaponParts/GrnChainSawTonfaBlade", rawReward: "Tonkkatt Blade",
            poolKey: '["Keys","data:key/galleon-of-ghouls",null,false,null,null,null,"table:31159"]' });
        const galleon = preparePassBIndependentOccurrences([rawGalleon], OFFICIAL_EVENT_SNAPSHOT)[0]!;
        const galleonRoute = route(galleon, {
            sourceKind: "event", availability: "temporarily-unavailable", chance: { kind: "known", value: 0.5, semantics: "table-slot" },
            context: { tableId: "galleon-of-ghouls/week-1/Repeat completion", stageLabel: "Weekend 1", isEvent: true },
        });
        expect(bind(galleon, project(galleon, "rotating"), galleonRoute)).toHaveLength(1);
        expect(bind(galleon, project(galleon, "rotating"), {
            ...galleonRoute, context: { ...galleonRoute.context, tableId: "galleon-of-ghouls/week-1/First completion, inbox" },
        })).toEqual([]);

        // SigilByAvatar: Alad V never cross-matches Mutalist Alad V
        const sigilId = "items:/Lotus/Upgrades/Skins/Sigils/BossSigilAladV";
        const aladSigil = occurrence({
            occurrenceId: "official:SigilByAvatar:22",
            dataset: "official_drop_tables",
            section: "SigilByAvatar",
            sourceId: "data:sigilbyavatar/alad-v",
            sourceLabel: "Alad V",
            canonicalId: sigilId,
            candidateIds: [sigilId],
            chance: 1,
            triggerChance: 1,
            chanceSemantics: "enemy_trigger_x_conditional_slot",
        });
        const aladRoute = route(aladSigil, {
            id: "route:verified-primary-sigil/alad",
            sourceId: "data:resourcebyavatar/alad-v",
            sourceKind: "enemy",
            chance: { kind: "known", value: 1, semantics: "table-slot" },
            evidence: [evidence("Digital Extremes published drop tables (SigilByAvatar)", "official", {
                locator: "Sigil Drops by Source#Alad V[0]",
            })],
        });
        const mutalistRoute = {
            ...aladRoute,
            id: "route:verified-primary-sigil/mutalist",
            sourceId: "data:resourcebyavatar/mutalist-alad-v",
            evidence: [evidence("Digital Extremes published drop tables (SigilByAvatar)", "official", {
                locator: "Sigil Drops by Source#Mutalist Alad V[0]",
            })],
        };
        const aladOpp = project(aladSigil, "unknown");
        expect(bind(aladSigil, aladOpp, aladRoute, mutalistRoute)).toEqual([
            { kind: "single", opportunityIds: [aladOpp.opportunityId], routeId: aladRoute.id },
        ]);
        expect(bind(aladSigil, aladOpp, mutalistRoute)).toEqual([]);
        expect(bind(aladSigil, aladOpp, { ...aladRoute, evidence: mutalistRoute.evidence })).toEqual([]);
    });
});

describe("Cluster 5 & 6: Dojo lab+cost corroboration, Regional fail-closed, Daily Tribute, TennoGen, and Fishing#Products", () => {
    const ok = (canonicalId: string): CatalogResolutionResult => ({
        resolutionStatus: "resolved_exact",
        canonicalId,
        candidateIds: [canonicalId],
        resolutionNote: "Exact",
    });

    it("uses independently pinned replication prices without accepting an uncorrected ExportRecipes price or different lab", () => {
        const bansheeBp = "items:/Lotus/Types/Recipes/WarframeRecipes/BansheeBlueprint";
        const nezhaBp = "items:/Lotus/Types/Recipes/WarframeRecipes/NezhaBlueprint";
        const corpus = {
            getPageObservation: () => null,
            getLuaModule: (_p: unknown, title: string) => makeLuaModule(title, 2707762),
            getParsedLuaModule: <T,>(_p: unknown, title: string): T | null => {
                if (title === "Module:Research/data") {
                    return { Research: { Banshee: { Lab: "Tenno", Credits: 5000 }, Nezha: { Lab: "Tenno", Credits: 5000 } } } as T;
                }
                if (title === "Module:Blueprints/data") {
                    return {
                        Suits: {
                            Banshee: { Name: "Banshee Blueprint", BPCost: 35000, InternalName: bansheeBp.slice(6) },
                            Nezha: { Name: "Nezha Blueprint", BPCost: 35000, InternalName: nezhaBp.slice(6) },
                        },
                    } as T;
                }
                return null;
            },
        };
        const supp = extractSupplementalPrimaryOccurrences({
            corpus,
            resolver: {
                resolvePath: raw => ok(`items:${raw}`),
                resolveLabel: raw => ({ parsed: { quantity: 1, baseLabel: raw }, resolution: ok(`items:/Lotus/${raw}`) }),
            },
        });
        expect(supp).toHaveLength(2);

        const rawBanshee = occurrence({
            occurrenceId: "export-recipes:dojo-bp:Banshee:1", dataset: "public_export_recipes", section: "ClanDojoBlueprintReplication",
            sourceId: "data:dojo/research", canonicalId: bansheeBp, candidateIds: [bansheeBp], chance: null, chanceSemantics: "vendor_offer",
            rawSection: "ExportRecipes.json#ClanTech", rawReward: bansheeBp.slice(6),
            costs: [{ kind: "credits", currencyOrItemId: "currency:credits", rawLabel: "Credits", amount: 35000, consumed: true }],
            recipeMeta: { blueprintPath: bansheeBp.slice(6), blueprintCanonicalId: bansheeBp, resultPath: "/Lotus/Powersuits/Banshee/Banshee",
                outputCount: 1, buildPrice: 25000, buildTimeSeconds: 259200, consumeOnUse: true, isClanResearch: true, ingredients: [] },
        });
        const wikiBanshee = supp.find(s => s.canonicalId === bansheeBp)!;
        const [exportBanshee] = preparePassBIndependentOccurrences([rawBanshee, wikiBanshee], OFFICIAL_EVENT_SNAPSHOT) as [IndependentOpportunityOccurrence, IndependentOpportunityOccurrence];
        const bansheeRoute = route(exportBanshee, {
            sourceId: "data:clan/tenno-lab",
            sourceKind: "clan",
            costs: [{ currencyId: "currency:credits", amount: 35000 }],
            costsDisposition: "known",
            prerequisites: [
                { kind: "other", id: "system_clan_dojo_access" },
                { kind: "clan-research", id: "clan_research_banshee" },
            ],
        });
        const bothBanshee = bindPassBRouteOpportunities(
            bansheeBp,
            [project(exportBanshee, "current"), project(wikiBanshee, "current")],
            new Map([[exportBanshee.occurrenceId, exportBanshee], [wikiBanshee.occurrenceId, wikiBanshee]]),
            [bansheeRoute],
            id => id,
        );
        expect(bothBanshee).toEqual([{
            routeId: bansheeRoute.id,
            opportunityIds: [`opp:${exportBanshee.occurrenceId}`, `opp:${wikiBanshee.occurrenceId}`].sort(),
            kind: "corroborated",
        }]);
        expect(bind(rawBanshee, project(rawBanshee, "current"), bansheeRoute)).toEqual([]);
        // An unpriced ClanTech row is an identity observation, not another free lab offer.
        const unpriced = { ...rawBanshee, costs: undefined };
        expect(preparePassBIndependentOccurrences([unpriced, wikiBanshee], OFFICIAL_EVENT_SNAPSHOT)[0]?.duplicateOfOccurrenceId)
            .toBe(wikiBanshee.occurrenceId);
        expect(bind(exportBanshee, project(exportBanshee, "current"), { ...bansheeRoute, sourceId: "data:dojo/chem-lab" })).toEqual([]);

        const exportNezha = { ...exportBanshee, occurrenceId: "export-recipes:dojo-bp:Nezha:2", canonicalId: nezhaBp, candidateIds: [nezhaBp],
            rawReward: nezhaBp.slice(6), recipeMeta: { ...exportBanshee.recipeMeta!, blueprintCanonicalId: nezhaBp, blueprintPath: nezhaBp.slice(6) },
            costs: [{ kind: "credits" as const, currencyOrItemId: "currency:credits", rawLabel: "Credits", amount: 100000, consumed: true }] };
        const wikiNezha = supp.find(row => row.canonicalId === nezhaBp)!;
        const [corrected] = preparePassBIndependentOccurrences([exportNezha, wikiNezha], OFFICIAL_EVENT_SNAPSHOT);
        const nezhaRoute = { ...bansheeRoute, id: "route:nezha", rewardItemId: nezhaBp, prerequisites: [
            { kind: "other" as const, id: "system_clan_dojo_access" },
            { kind: "clan-research" as const, id: "clan_research_nezha" },
        ], evidence: wikiNezha.primarySources!.map(ref =>
            evidence("Pinned replication proof", "warframe-wiki", { sourceUrl: ref.url, sourceRevision: `revid:${ref.revision}`,
                locator: ref.locator, recordKey: ref.sha256, field: ref.excerpt })) };
        expect(bind(exportNezha, project(exportNezha, "current"), nezhaRoute)).toEqual([]);
        expect(bind(corrected!, project(corrected!, "current"), nezhaRoute)).toMatchObject([{ routeId: nezhaRoute.id }]);
        expect(bind(corrected!, project(corrected!, "current"), { ...nezhaRoute, evidence: nezhaRoute.evidence.slice(0, 1) })).toEqual([]);
        expect(bind(corrected!, project(corrected!, "current"), { ...nezhaRoute, costs: [{ currencyId: "currency:credits", amount: 100000 }] })).toEqual([]);
    });

    it("extracts Daily Tribute blueprints, TennoGen platform splits, and Fishing#Products while rejecting contradicted Synathid Medium yield", () => {
        const afurisBp = "items:/Lotus/Types/Recipes/Weapons/AFurisBlueprint";
        const akSura = "items:/Lotus/Upgrades/Skins/Scarves/SWAkSuraScarf";
        const synathidBasic = "items:/Lotus/Types/Items/Fish/Solaris/OrokinBothLegendaryFishAItem";
        const synathidMed = "items:/Lotus/Types/Items/Fish/Solaris/OrokinBothLegendaryFishAMediumItem";
        const synathidLarge = "items:/Lotus/Types/Items/Fish/Solaris/OrokinBothLegendaryFishALargeItem";
        const scrapId = "items:/Lotus/Types/Items/Fish/Solaris/FishParts/GenericFishScrapItem";

        const dtPage = makeWikiPage("Daily Tribute", 2826496, [{
            headingPath: "Rewards",
            wikitext: [
                "|Random [[Warframe]] or [[Weapon]] [[Blueprint]]³ || 1 || —",
                "*³Only blueprints purchaseable from the [[Market]] for standard weapons or Warframes that a player does ''not'' already have full mastery on can be awarded.",
            ].join("\n"),
        }]);
        const fishPage = makeWikiPage("Fishing", 2822651, [{
            headingPath: "Products",
            wikitext: [
                '{| class="wikitable"',
                "|+ Orb Vallis Fish Products",
                "! Name (size)",
                "! Reputation<br />Gain",
                "! Scrap",
                "! Special part",
                "|-",
                "|[[Synathid]] (A)",
                '|data-sort-value="200" | {{sc|200}} || 7 || —',
                "|}",
            ].join("\n"),
        }]);
        const synathidPage = makeWikiPage("Synathid", 2770176, [{ headingPath: "Lead", wikitext: [
            '{| class="wikitable"', "! Basic !! Adorned !! Magnificent", "|-",
            "| {{Resource|Scrap}} x5 || {{Resource|Scrap}} x6 || {{Resource|Scrap}} x8", "|}",
        ].join("\n") }]);

        const supp = extractSupplementalPrimaryOccurrences({
            corpus: {
                getPageObservation: (_p, title) => (title === "Daily Tribute" ? dtPage : title === "Fishing" ? fishPage : title === "Synathid" ? synathidPage : null),
                getLuaModule: () => null,
                getParsedLuaModule: () => null,
            },
            resolver: {
                resolvePath: raw => ok(`items:${raw}`),
                resolveLabel: raw => {
                    if (raw === "Synathid") {
                        return {
                            parsed: { quantity: 1, baseLabel: raw },
                            resolution: {
                                resolutionStatus: "ambiguous_candidates",
                                canonicalId: null,
                                candidateIds: [synathidBasic, synathidMed, synathidLarge],
                                resolutionNote: "3 sizes",
                            },
                        };
                    }
                    if (raw === "Scrap") return { parsed: { quantity: 1, baseLabel: raw }, resolution: ok(scrapId) };
                    return { parsed: { quantity: 1, baseLabel: raw }, resolution: { resolutionStatus: "unmatched_label", canonicalId: null, candidateIds: [], resolutionNote: "none" } };
                },
            },
            exportRecipes: { [afurisBp.slice(6)]: { resultType: "/Lotus/Weapons/Tenno/Akimbo/AkimboAutoPistols", creditsCost: 15000 } },
            exportWeapons: { "/Lotus/Weapons/Tenno/Akimbo/AkimboAutoPistols": { productCategory: "Pistols", variantType: "VT_NORMAL" } },
            exportCustoms: { [akSura.slice(6)]: { platinumCost: 105 } },
            dailyTributeWeaponSnapshot: {
                schemaVersion: 1,
                wikiRevision: 2826496,
                entries: [{ itemId: afurisBp, name: "Afuris Blueprint", result: "/Lotus/Weapons/Tenno/Akimbo/AkimboAutoPistols" }],
            },
            tennoGenSnapshots: [{
                schemaVersion: 1,
                officialGuide: "https://www.warframe.com/en/news/tennogen-101",
                entries: [{
                    itemId: akSura,
                    name: "Ak-Sura Syandana",
                    revision: 2766488,
                    consolePlatinum: 105,
                    componentPrice: 105,
                    bundle: { name: "TennoGen Bundle XXVI", price: 515, revision: 2766486, listingConfirmed: true },
                }],
            }],
        });

        // 1. Daily Tribute weapon blueprint binds only to non-milestone login route
        const dtOcc = supp.find(s => s.section === "DailyTributeEligibleBlueprints")!;
        const dtRoute = route(dtOcc, {
            sourceId: "data:system/daily-tribute",
            sourceKind: "other",
            chance: { kind: "unknown", reason: "Unpublished", reasonCode: "not-published" },
            context: {
                locationLabel: "Daily Tribute",
                availabilityWindow: "Random non-milestone login",
                variant: "Weapon not fully mastered; selected from eligible Market blueprints",
            },
            evidence: [evidence("Warframe Wiki: Daily Tribute blueprint eligibility")],
        });
        const dtOpp = project(dtOcc, "current");
        expect(bind(dtOcc, dtOpp, dtRoute)).toHaveLength(1);
        expect(bind(dtOcc, dtOpp, { ...dtRoute, context: { ...dtRoute.context, availabilityWindow: "Milestone login" } })).toEqual([]);
        expect(bind(dtOcc, dtOpp, { ...dtRoute, chance: guaranteed })).toEqual([]);

        // 2. TennoGen Steam, non-PC standalone, and non-PC bundle bind strictly by platform gates and bundle title
        const tgSteam = supp.find(s => s.sourceId === "data:market/tennogen-steam")!;
        const tgNonPc = supp.find(s => s.sourceId === "data:market/tennogen-non-pc" && !s.marketBundleTitle)!;
        const tgBundle = supp.find(s => s.sourceId === "data:market/tennogen-non-pc" && s.marketBundleTitle === "TennoGen Bundle XXVI")!;
        const steamRoute = route(tgSteam, {
            sourceId: "data:market/tennogen-steam",
            sourceKind: "market",
            costs: [],
            costsDisposition: "unknown",
            prerequisites: [{ kind: "other", id: "platform/pc" }, { kind: "other", id: "account/steam-linked" }],
        });
        const nonPcRoute = route(tgNonPc, {
            sourceId: "data:market/tennogen-non-pc",
            sourceKind: "market",
            costs: [{ currencyId: "currency:platinum", amount: 105 }],
            costsDisposition: "known",
            prerequisites: [{ kind: "other", id: "platform/licensed-non-pc" }],
        });
        const nonPcBundleRoute = route(tgBundle, {
            id: "route:bundle",
            sourceId: "data:market/tennogen-non-pc",
            sourceKind: "market",
            costs: [{ currencyId: "currency:platinum", amount: 515 }],
            costsDisposition: "partially-known",
            prerequisites: [{ kind: "other", id: "platform/licensed-non-pc" }],
            context: { variant: "Licensed non-PC · TennoGen Bundle XXVI (full bundle price)" },
        });
        expect(bind(tgSteam, project(tgSteam, "unknown", {
            prerequisites: [
                { kind: "quest_or_unlock", targetId: "platform/pc", minimum: 1, consumed: false, note: "" },
                { kind: "quest_or_unlock", targetId: "account/steam-linked", minimum: 1, consumed: false, note: "" },
            ],
        }), steamRoute)).toHaveLength(1);
        expect(bind(tgNonPc, project(tgNonPc, "unknown", {
            prerequisites: [{ kind: "quest_or_unlock", targetId: "platform/licensed-non-pc", minimum: 1, consumed: false, note: "" }],
        }), nonPcRoute, nonPcBundleRoute)).toEqual([{ kind: "single", opportunityIds: [`opp:${tgNonPc.occurrenceId}`], routeId: nonPcRoute.id }]);
        expect(bind(tgBundle, project(tgBundle, "unknown", {
            prerequisites: [{ kind: "quest_or_unlock", targetId: "platform/licensed-non-pc", minimum: 1, consumed: false, note: "" }],
        }), nonPcRoute, nonPcBundleRoute)).toEqual([{ kind: "single", opportunityIds: [`opp:${tgBundle.occurrenceId}`], routeId: nonPcBundleRoute.id }]);
        expect(bind(tgSteam, project(tgSteam, "unknown"), { ...steamRoute, prerequisites: steamRoute.prerequisites.slice(0, 1) })).toEqual([]);
        expect(bind(tgBundle, project(tgBundle, "unknown"), {
            ...nonPcBundleRoute, context: { variant: "Licensed non-PC · TennoGen Bundle XXV (full bundle price)" },
        })).toEqual([]);
        expect(bind(tgNonPc, project(tgNonPc, "unknown"), { ...nonPcBundleRoute, costs: nonPcRoute.costs })).toEqual([]);

        // The species table, not the conflicting summary, proves the Adorned yield.
        const fishOcc = supp.find(s => s.section === "FishingDismantlingProducts")!;
        expect(fishOcc.costs?.[0]?.currencyOrItemId).toBe(synathidMed);
        expect(fishOcc.parsed.quantity).toBe(6);
        const exactFishRoute = route(fishOcc, {
            sourceId: "data:fishing/fortuna/processing",
            sourceKind: "other",
            quantityMin: 6,
            quantityMax: 6,
            inputs: [{ itemId: synathidMed, count: 1 }],
            inputDisposition: "known",
            context: { stageLabel: "Process Synathid with The Business", locationLabel: "Fortuna", variant: "Adorned · undamaged" },
            prerequisites: [{ kind: "other", id: "hub_fortuna" }, { kind: "quest", id: "quest_vox_solaris" }],
            evidence: [evidence("Warframe Wiki: Fishing")],
        });
        const fishOpp = project(fishOcc, "current");
        expect(bind(fishOcc, fishOpp, exactFishRoute)).toHaveLength(1);
        expect(bind(fishOcc, fishOpp, { ...exactFishRoute, quantityMin: 7, quantityMax: 7 })).toEqual([]);
        for (const context of [
            { ...exactFishRoute.context, variant: "Medium" },
            { ...exactFishRoute.context, locationLabel: "Necralisk" },
            { ...exactFishRoute.context, stageLabel: undefined },
        ]) expect(bind(fishOcc, fishOpp, { ...exactFishRoute, context })).toEqual([]);
        expect(bind(fishOcc, fishOpp, { ...exactFishRoute, prerequisites: exactFishRoute.prerequisites.slice(0, 1) })).toEqual([]);

        // 4. Fingerprintless ResourceByAvatar occurrence never binds onto route:regional-enemy-resource/*
        const bareEnemyOcc = occurrence({
            occurrenceId: "official:ResourceByAvatar:1",
            dataset: "official_drop_tables",
            section: "ResourceByAvatar",
            sourceId: "data:resourcebyavatar/fusion-moa",
            chance: 0.1106,
            triggerChance: 0.07,
            chanceSemantics: "enemy_trigger_x_conditional_slot",
        });
        const regionalRoute = route(bareEnemyOcc, {
            id: "route:regional-enemy-resource/028133c81f555ae2a7e0cdae",
            sourceKind: "enemy",
            chance: {
                kind: "conditional",
                value: 0.1106,
                semantics: "table-slot",
                condition: "Regional selection after the enemy resource roll",
                trigger: { kind: "known", value: 0.07, semantics: "independent-roll" },
            },
        });
        const proof = { permanentUrl: "https://wiki.warframe.com/w/Pluto?oldid=2827662", revision: 2827662,
            locator: "Pluto#Enemies", sha256: "a".repeat(64), retrievedAtUtc: "1970-01-01T00:00:00Z", excerpt: "*{{E|Fusion MOA}}" };
        const complete = { ...bareEnemyOcc, stage: "Defeat the enemy in an applicable non-Survival mission",
            regionalResourceEvidence: { regionId: "planet:pluto" as const, locationLabel: "Pluto", excludedGameMode: "Survival" as const,
                prerequisiteIds: ["junction_neptune_pluto"], access: proof, membership: proof, selection: proof,
                outerRoll: { sha256: OFFICIAL_EVENT_SNAPSHOT, locator: "Resource Drops by Source#Fusion MOA", excerpt: "Region Resource" } } };
        const completeRoute: AcquisitionRoute = { ...regionalRoute,
            context: { enemyId: bareEnemyOcc.sourceId, locationLabel: "Pluto", stageLabel: complete.stage },
            prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "node", id: "junction_neptune_pluto" }],
            evidence: [evidence("Digital Extremes published drop tables", "official", { field: "Enemy Region Resource roll" }),
                evidence("Warframe Wiki: regional enemy list", "warframe-wiki", { field: "Regional enemy list" })],
        };
        expect(bind(complete, project(complete, "current"), completeRoute)).toHaveLength(1);
        expect(bind(complete, project(complete, "current"), {
            ...completeRoute, context: { ...completeRoute.context, locationLabel: "Neptune" },
        })).toEqual([]);
        expect(bind(bareEnemyOcc, project(bareEnemyOcc, "current"), completeRoute)).toEqual([]);
    });

    it("binds Charamote's exact adorned Scrap yield despite a conflicting Fishing summary", () => {
        const region = "items:/Lotus/Types/Items/Fish/Solaris/";
        const adorned = `${region}OrokinBothRareFishAMediumItem`;
        const scrap = `${region}FishParts/GenericFishScrapItem`;
        const fishing = makeWikiPage("Fishing", 2822651, [{ headingPath: "Products", wikitext: `
{| class="wikitable"
|+ Orb Vallis Fish Products
! Name (size)
! Reputation Gain
! Scrap
! Special part
|-
|[[Charamote]] (A) || 200 || 4 || —
|}` }]);
        const species = makeWikiPage("Charamote", 2794685, [{ headingPath: "Lead", wikitext: `
{| class="wikitable"
!Basic
!Adorned
!Magnificent
|-
|{{Resource|Scrap}} x1 || {{Resource|Scrap}} x3 || {{Resource|Scrap}} x5
|}` }]);
        const labelIds = new Map([["Charamote", adorned], ["Scrap", scrap]]);
        const [offer] = extractSupplementalPrimaryOccurrences({
            corpus: { getPageObservation: (_p, title) => title === "Charamote" ? species : title === "Fishing" ? fishing : null,
                getLuaModule: () => null, getParsedLuaModule: () => null },
            resolver: { resolvePath: raw => ok(`items:${raw}`), resolveLabel: label => ({
                parsed: { quantity: 1, baseLabel: label }, resolution: ok(labelIds.get(label)!),
            }) },
        });
        expect(offer?.parsed.quantity).toBe(3);
        expect(offer?.primarySources).toEqual([expect.objectContaining({ revision: 2794685,
            locator: expect.stringContaining(".column[Adorned]"), excerpt: "{{Resource|Scrap}} x3" })]);
        const [processingRoute] = buildFishProcessingRoutes({ [adorned]: {}, [scrap]: {} });
        expect(processingRoute?.prerequisites).toContainEqual({ kind: "quest", id: "quest_vox_solaris" });
        expect(bind(offer!, project(offer!, "current"), processingRoute!)).toHaveLength(1);
        expect(bind(offer!, project(offer!, "current"), { ...processingRoute!, quantityMin: 4, quantityMax: 4 })).toEqual([]);
    });

    it("binds a documented evergreen Cred listing without treating the rotating stock as evergreen", () => {
        const page = makeWikiPage("Nightwave/Offerings", 2827162, [{ headingPath: "Weapon Blueprints (50 each)", wikitext:
            "Names in '''bold''' indicate the item is always available.\nDarkSword.png |link=Dark Sword |[[Dark Sword|'''Dark Sword Blueprint''']]" }]);
        const [evergreen] = extractSupplementalPrimaryOccurrences({
            corpus: { getPageObservation: () => page, getLuaModule: () => null, getParsedLuaModule: () => null },
            resolver: { resolvePath: raw => ok(`items:${raw}`), resolveLabel: raw => ({ parsed: { quantity: 1, baseLabel: raw },
                resolution: ok("items:/Lotus/Types/Recipes/DarkSwordBlueprint") }) },
        });
        const fact = evergreen!;
        const ref = fact.primarySources[0]!;
        const listing = route(fact, { sourceKind: "nightwave", costsDisposition: "known", costs: [{ currencyId: "currency:nightwave-cred", amount: 50 }],
            context: { stageLabel: "Always available" }, evidence: [evidence("Warframe Wiki: Nightwave/Offerings", "warframe-wiki", {
                sourceUrl: ref.url, sourceRevision: `revid:${ref.revision}`, locator: ref.locator,
                field: nightwaveListingField(fact.rawReward, 50, true),
            })] });
        const opp = project(fact, "current");
        expect(bind(fact, opp, listing)).toMatchObject([{ routeId: listing.id }]);
        expect(bind(fact, opp, { ...listing, context: {} })).toEqual([]);
        expect(bind(fact, opp, { ...listing, evidence: [evidence("Nightwave season rewards")] })).toEqual([]);
    });

    it("extracts a priced Nightwave blueprint, not the finished helmet or an unpriced listing", () => {
        const helmetBlueprint = "items:/Lotus/Types/Recipes/Helmets/BrawlerAltTwoHelmetBlueprint";
        const page = makeWikiPage("Nightwave/Offerings", 2827162, [
            { headingPath: "Alternate Helmets Blueprints (35 each)",
                wikitext: "AtlasShikoroHelmet.png |link=Atlas Shikoro Helmet |[[Atlas Shikoro Helmet|Atlas Shikoro Helmet Blueprint]]" },
            { headingPath: "Weapon Skin Blueprints",
                wikitext: "AtlasShikoroHelmet.png |link=Atlas Shikoro Helmet |[[Atlas Shikoro Helmet|Atlas Shikoro Helmet Blueprint]]" },
        ]);
        const rows = extractSupplementalPrimaryOccurrences({
            corpus: { getPageObservation: (_provider, title) => title === page.title ? page : null,
                getLuaModule: () => null, getParsedLuaModule: () => null },
            resolver: { resolvePath: raw => ok(`items:${raw}`), resolveLabel: label => ({
                parsed: { quantity: 1, baseLabel: label }, resolution: ok(helmetBlueprint),
            }) },
        });
        const nightwave = rows[0]!;
        expect(rows.map(row => row.costs)).toEqual([[{ kind: "currency", currencyOrItemId: "currency:nightwave-cred",
            amount: 35, rawLabel: "Nightwave Cred", consumed: true }]]);
        const ref = nightwave.primarySources[0]!;
        const confirmed = { ...nightwave, occurrenceId: "wiki:nightwave-exact", chance: 1, costsDisposition: "known" as const,
            prerequisiteIds: [PR.ACTIVITY_NIGHTWAVE] };
        const [duplicate] = preparePassBIndependentOccurrences([nightwave, confirmed], OFFICIAL_EVENT_SNAPSHOT);
        expect(duplicate?.duplicateOfOccurrenceId).toBe(confirmed.occurrenceId);
        const changedStock = { ...confirmed, stage: "Always available" };
        expect(preparePassBIndependentOccurrences([nightwave, changedStock], OFFICIAL_EVENT_SNAPSHOT)[0]?.duplicateOfOccurrenceId).toBeUndefined();
        const vendor = route(nightwave, { sourceKind: "nightwave", costsDisposition: "known",
            costs: [{ currencyId: "currency:nightwave-cred", amount: 35 }], evidence: [evidence("Warframe Wiki: Nightwave/Offerings", "warframe-wiki", {
                field: ref.excerpt, locator: ref.locator, sourceUrl: ref.url, sourceRevision: `revid:${ref.revision}`, recordKey: ref.sha256,
            })] });
        expect(bind(nightwave, project(nightwave, "rotating"), vendor)).toHaveLength(1);
        expect(bind(nightwave, project(nightwave, "rotating"), { ...vendor, costs: [{ currencyId: "currency:credits", amount: 35 }] })).toEqual([]);
        expect(bind(nightwave, project(nightwave, "rotating"), { ...vendor, evidence: [{ ...vendor.evidence[0]!, recordKey: "c".repeat(64) }] })).toEqual([]);
        expect(bind(nightwave, project(nightwave, "rotating"), { ...vendor, context: { stageLabel: "Always available" } })).toEqual([]);
        expect(bind(nightwave, project(nightwave, "rotating"), { ...vendor, rewardItemId: "items:/Lotus/Upgrades/Skins/Brawler/BrawlerAltHelmetB" })).toEqual([]);
    });
});

describe("Exact scoped payout bridges", () => {
    it("does not accept an old Prime Access pack as live or bind a sibling Accessories pack", () => {
        const ref = { url: "https://wiki.warframe.com/w/Syandana?oldid=2833987", revision: 2833987, sha256: "a".repeat(64),
            locator: "Syandana#Prime_Access/Resurgence:table[0].row[9](Cycuta Prime Syandana)",
            excerpt: "Acquired by purchasing [[Prime Access#Saryn Prime|Saryn Prime Access]]." };
        const old = occurrence({ section: "PrimeSyandanaAccess", sourceId: "data:market/prime-access", sourceLabel: "Saryn Prime Access",
            rawReward: "Cycuta Prime Syandana", canonicalId: "items:/Lotus/Characters/Tenno/Accessory/Scarves/PrimeScarfD/Cloth/PrimeScarfDItem",
            sourceVariant: "Saryn Prime Access · Accessories", availability: "conditional", availabilityWindow: "Original Prime Access ended",
            isEvent: true, chanceSemantics: "market_offer", primarySources: [ref] });
        const valid = route(old, { sourceKind: "market", availability: "temporarily-unavailable", costsDisposition: "unknown",
            context: { isEvent: true, variant: old.sourceVariant, availabilityWindow: old.availabilityWindow },
            evidence: [evidence("Warframe Wiki: Syandana", "warframe-wiki", { sourceUrl: ref.url, sourceRevision: `revid:${ref.revision}`,
                locator: ref.locator, recordKey: ref.sha256, field: ref.excerpt })] });
        const opp = project(old, "conditional");
        expect(bind(old, opp, valid)).toHaveLength(1);
        expect(bind(old, opp, { ...valid, availability: "available" })).toEqual([]);
        expect(bind(old, opp, { ...valid, context: { ...valid.context, variant: "Ivara Prime Access · Accessories" } })).toEqual([]);
        expect(bind(old, opp, { ...valid, evidence: [{ ...valid.evidence[0]!, recordKey: "b".repeat(64) }] })).toEqual([]);
    });

    it("moves the mislabelled vendor slot to the Companion Weapon Riven without removing legitimate Rifle offers", () => {
        const prefix = "mods:/Lotus/Upgrades/Mods/Randomized/";
        const companion = `${prefix}RawSentinelWeaponRandomMod`;
        const rifle = `${prefix}LotusRifleRandomModRare`;
        const clamp = "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriDragonDropItem";
        const sourceId = "data:vendor/duviri/acrithis";
        const legacy = route(occurrence({ canonicalId: rifle, sourceId }), {
            sourceKind: "vendor", context: { tableId: "wiki-vendors/Acrithis/14" }, costsDisposition: "known",
            costs: [{ currencyId: clamp, amount: 20 }],
            evidence: [evidence("Warframe Wiki: Module:Vendors/data", "warframe-wiki", {
                sourceUrl: "https://wiki.warframe.com/w/Module:Vendors/data?oldid=2834596", sourceRevision: "revid:2834596",
                locator: "Module:Vendors/data#Vendors[Acrithis].Offerings[14]",
            })],
        });
        const existingRoutes = [legacy];
        const additions = buildVerifiedCatalogSupplementRoutes({ existingRoutes, catalogById: {
            [companion]: { displayName: "Companion Weapon Riven Mod" }, [rifle]: { displayName: "Rifle Riven Mod" },
            [clamp]: { displayName: "Pathos Clamp" },
        }, allItemsRaw: [], exportSyndicatesRaw: {}, exportRecipesRaw: {}, officialRows: [], officialSha256: OFFICIAL_EVENT_SNAPSHOT,
        knownSourceIds: new Set([sourceId]) });
        const slots = [...existingRoutes, ...additions].filter(r => r.sourceId === sourceId && r.context.tableId?.startsWith("wiki-vendors/Acrithis/"));
        expect(slots.map(r => [r.rewardItemId, r.context.tableId, r.costs])).toEqual(expect.arrayContaining([
            [rifle, "wiki-vendors/Acrithis/9", [{ currencyId: clamp, amount: 15 }]],
            [companion, "wiki-vendors/Acrithis/14", [{ currencyId: clamp, amount: 20 }]],
        ]));
        expect(slots.find(r => r.rewardItemId === rifle && r.context.tableId === "wiki-vendors/Acrithis/14")).toBeUndefined();
    });

    it("publishes and binds all five Teshin first-unlock Warframe blueprint offers", () => {
        const sourceId = "data:vendor/duviri/teshins-cave";
        const clamp = "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriDragonDropItem";
        const offers = [
            ["Hammer", "Sampotes", 60], ["Katana", "Syam", 50], ["MaceShield", "Argo & Vel", 60],
            ["Polearm", "Edun", 50], ["TwoHandedKatana", "Azothane", 50],
        ] as const;
        const blueprints = offers.map(([stem, name, price]) => ({ id: `items:/Lotus/Types/Recipes/Weapons/DaxDuviri${stem}Blueprint`, name, price }));
        const recordsById = Object.fromEntries([
            ...blueprints.map(({ id, name }) => [id, { displayName: `${name} Blueprint` }] as const),
            [clamp, { displayName: "Pathos Clamp" }] as const,
        ]);
        // The source extractor needs only these exact catalog identities and display names.
        const catalog = { recordsById } as Parameters<typeof createCatalogResolverContext>[0]["catalog"];
        const resolver = createCatalogResolverContext({ catalog, dict: {}, exportRecipes: {}, exportBoosterPacks: {},
            exportCustoms: {}, exportFlavour: {}, publicExportItemMaps: [], namedMods: new Map() });
        const observations: IndependentOpportunityOccurrence[] = [];
        appendTeshinCaveBlueprints(observations, loadOnlineAcquisitionCorpus(".cache/online-acquisition-corpus"), resolver);
        const routes = buildVerifiedCatalogSupplementRoutes({ existingRoutes: [], catalogById: recordsById,
            allItemsRaw: [], exportSyndicatesRaw: {}, exportRecipesRaw: {}, officialRows: [], officialSha256: OFFICIAL_EVENT_SNAPSHOT,
            knownSourceIds: new Set([sourceId]) });
        expect(routes.map(r => r.rewardItemId).sort()).toEqual(blueprints.map(bp => bp.id).sort());
        for (const { id, price } of blueprints) {
            const observed = observations.find(o => o.canonicalId === id)!;
            const payout = routes.find(r => r.rewardItemId === id)!;
            const opp = project(observed, "current", { prerequisites: [{ kind: "quest_or_unlock", targetId: PR.DUVIRI_PARADOX,
                minimum: 1, consumed: false, note: "Required by the pinned source." }] });
            expect(payout).toMatchObject({ sourceId, sourceKind: "vendor", repeatability: "one-time", costs: [{ currencyId: clamp, amount: price }] });
            expect(bind(observed, opp, payout)).toEqual([{ routeId: payout.id, opportunityIds: [opp.opportunityId], kind: "single" }]);
            expect(bind(observed, opp, { ...payout, repeatability: "repeatable" })).toEqual([]);
        }
    });

    it("keeps the Normal Orowyrm reward separate from the Steel Path payout and the former 10–15 range", () => {
        const reward = "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriDragonDropItem";
        const price = { url: "https://wiki.warframe.com/w/Pathos_Clamp?oldid=2830000", revision: 2830000, sha256: "a".repeat(64),
            locator: "Pathos Clamp#Acquisition", excerpt: "Looted from the chest reward after defeating an Orowyrm in quantities of 10 (15 in The Steel Path)." };
        const clamp = occurrence({ canonicalId: reward, section: "DuviriLandscapePayouts", sourceId: "data:openworld/duviri",
            sourceVariant: "Normal", sourceLocation: "Duviri", stage: "Orowyrm reward chest", rawReward: "Pathos Clamp",
            parsed: { baseLabel: "Pathos Clamp", quantity: 10 }, prerequisiteIds: [PR.DUVIRI_PARADOX], primarySources: [price] });
        const normal = route(clamp, { sourceKind: "enemy", quantityMin: 10, quantityMax: 10, prerequisites: [duviri],
            context: { difficulty: "Normal", variant: "Normal", locationLabel: "Duviri", stageLabel: "Orowyrm reward chest" },
            evidence: [evidence("Warframe Wiki: Pathos Clamp", "warframe-wiki", { sourceUrl: price.url, sourceRevision: `revid:${price.revision}`,
                recordKey: price.sha256, field: price.excerpt, locator: price.locator })] });
        expect(bind(clamp, project(clamp, "current"), normal)).toHaveLength(1);
        expect(bind(clamp, project(clamp, "current"), { ...normal, quantityMax: 15 })).toEqual([]);
        expect(bind(clamp, project(clamp, "current"), { ...normal, context: { ...normal.context, difficulty: "Steel Path" } })).toEqual([]);
    });
    it("binds a regional selection cell only after the unknown outer pickup roll", () => {
        const sourceId = "data:node/earth/oro";
        const stage = "Regional enemy and container pickups";
        const proof = (title: string, locator: string, excerpt: string) => ({
            permanentUrl: `https://wiki.warframe.com/w/${title}?oldid=2026`, revision: 2026, sha256: "a".repeat(64), locator, excerpt,
        });
        const selection = proof("Region_Resource", "Region Resource#Calculated_Drop_Chances", "Ferrite 50–100x 37.94%");
        const membership = proof("Module:Missions/data", "Module:Missions/data#SolNode24", "Oro, Earth; Assassination");
        const access = proof("Oro", "Oro#Lead", "Requires Mastery Rank 5");
        const data = occurrence({ section: "RegionalMissionPickups", sourceId, stage, gameMode: "Assassination", rawReward: "Ferrite",
            canonicalId: "items:/Lotus/Types/Items/MiscItems/Ferrite", parsed: { quantity: 50, quantityMax: 100, baseLabel: "Ferrite" },
            chance: .3794, triggerChance: null, effectiveChance: null, chanceSemantics: "table_slot", availability: "unknown",
            regionalMissionEvidence: { nodeTag: "SolNode24", locationLabel: "Earth", prerequisiteIds: ["mastery_rank_5"], selection, membership, access },
        });
        const opp = project(data, "unknown", { effectiveChance: null });
        const payout = route(data, { sourceKind: "mission", availability: "unknown", quantityMin: 50, quantityMax: 100,
            context: { nodeId: sourceId, stageLabel: stage, gameMode: data.gameMode, locationLabel: "Earth" },
            prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "mastery", id: "mastery_rank_5", minimum: 5 }],
            chance: { kind: "conditional", semantics: "table-slot", value: .3794, condition: "Regional selection", trigger: { kind: "unknown", reason: "Not published" } },
            evidence: [selection, membership, access].map(ref => evidence("Warframe Wiki", "warframe-wiki", {
                sourceUrl: ref.permanentUrl, sourceRevision: `revid:${ref.revision}`, recordKey: ref.sha256, locator: ref.locator, field: ref.excerpt,
            })),
        });
        expect(bind(data, opp, payout)).toMatchObject([{ kind: "single", routeId: payout.id }]);
        expect(bind(data, opp, { ...payout, context: { ...payout.context, rotation: "A" } })).toEqual([]);
        expect(bind(data, opp, { ...payout, prerequisites: [] })).toEqual([]);
        expect(bind(data, opp, { ...payout, evidence: payout.evidence.slice(0, 2) })).toEqual([]);
        expect(bind(data, opp, { ...payout, chance: { kind: "known", value: .3794, semantics: "table-slot" } })).toEqual([]);
    });

    it("quarantines a cache attributed to the wrong node while retaining the separately pinned Eximus drop", () => {
        const id = "items:/Lotus/Types/Items/MiscItems/Nanospores";
        const sourceId = "data:node/deimos/armatus";
        const counterfeit = route(occurrence({ canonicalId: id, sourceId }), { sourceKind: "mission", context: { gameMode: "Caches", rotation: "A" },
            evidence: [evidence("Digital Extremes published drop tables", "official", { locator: "Missions :: Deimos/Formido (Caches) :: Rotation A :: row[4]" })] });
        const genuineCache = { ...counterfeit, id: "route:formido-cache", sourceId: "data:node/deimos/formido" };
        const catalog = Object.fromEntries([id, "items:/Lotus/Types/Items/MiscItems/OrokinCell",
            "items:/Lotus/Types/Items/MiscItems/Neurode", "items:/Lotus/Types/Items/Research/BioFragment"].map(key => [key, {}]));
        const sources = Object.fromEntries(["armatus", "cambire", "effervo", "persto", "nex", "munio"].map(name => [`data:node/deimos/${name}`, {}]));
        const routes = reconcileLaboratoryResources([counterfeit, genuineCache], catalog, sources);
        expect(routes.some(r => r.id === counterfeit.id)).toBe(false);
        expect(routes).toContain(genuineCache);
        const corpus = loadOnlineAcquisitionCorpus(".cache/online-acquisition-corpus");
        const rows = extractSupplementalPrimaryOccurrences({ corpus, resolver: {
            resolveLabel: label => ({ parsed: { quantity: 1, baseLabel: label }, resolution: { canonicalId: null, candidateIds: [],
                resolutionStatus: "unmatched_label", resolutionNote: "The fixture only resolves exact Eximus resource paths." } }),
            resolvePath: path => ({ canonicalId: `items:${path}`, candidateIds: [`items:${path}`], resolutionStatus: "resolved_exact", resolutionNote: "Exact fixture path." }),
        } });
        const proof = rows.find(o => o.section === "LaboratoryEximusRegionalPickups" && o.sourceId === sourceId && o.canonicalId === id)!;
        const opp = project(proof, "current", { quantityMin: null, quantityMax: null });
        const payouts = routes.filter(r => r.rewardItemId === id);
        const bindings = bind(proof, opp, ...payouts);
        expect(bindings).toHaveLength(1);
        expect(payouts.find(r => r.id === bindings[0]!.routeId)).toMatchObject({ sourceId, quantityMin: null, quantityMax: null, chance: { kind: "unknown" } });
        expect(bind(proof, opp, counterfeit, genuineCache)).toEqual([]);
    });

    it("binds a Sentinel's own default weapon without consuming the craftable parent", () => {
        const parent = "/Lotus/Types/Sentinels/SentinelPowersuits/WyrmPowerSuit";
        const retiredVariant = "/Lotus/Types/Sentinels/SentinelPowersuits/PrismaShadePowerSuit";
        const weapon = "/Lotus/Types/Sentinels/SentinelWeapons/LaserRifle";
        const occ = occurrence({ section: "SentinelDefaultWeapons", sourceId: "data:sentinel/inherent",
            canonicalId: `items:${weapon}`, acquisitionParentId: `items:${parent}`, sourceVariant: "Sentinel default weapon" });
        const gate = { kind: "item_balance_nonconsumed", targetId: `items:${parent}`, minimum: 1, consumed: false, note: "Inherent weapon" } as const;
        const opp = project(occ, "current", { prerequisites: [gate] });
        const bundle = route(occ, { id: "route:baro-bundle", sourceKind: "vendor", sourceId: "data:baro/void-trader" });
        const { routes } = reconcileMilestone4B([bundle], {
            recipeBytes: Buffer.from(JSON.stringify({ [`${parent}Blueprint`]: { resultType: parent } })),
            allItemsBytes: Buffer.from("[]"), syndicateBytes: Buffer.from("{}"), blueprintsDbText: "", protectedItems: new Set(),
            catalogItems: new Set([`items:${parent}`, `items:${retiredVariant}`, `items:${weapon}`]),
            sentinelBytes: Buffer.from(JSON.stringify({ [parent]: { defaultWeapon: weapon }, [retiredVariant]: { defaultWeapon: weapon } })),
        });
        const inherited = routes.filter(candidate => candidate.sourceId === occ.sourceId);
        expect(inherited.map(candidate => candidate.prerequisites)).toEqual([[{ kind: "item-balance", id: `items:${parent}`, minimum: 1 }]]);
        const proved = inherited[0]!;
        expect(bind(occ, opp, ...routes)).toEqual([{ routeId: proved.id, opportunityIds: [opp.opportunityId], kind: "single" }]);
        expect(bind(occ, project(occ, "current", { prerequisites: [{ ...gate, consumed: true }] }), proved)).toEqual([]);
        expect(bind(occ, opp, { ...proved, inputs: [{ itemId: `items:${parent}`, count: 1 }], inputDisposition: "known" })).toEqual([]);
        expect(bind(occ, opp, { ...proved, prerequisites: [{ kind: "item-balance", id: `items:${retiredVariant}`, minimum: 1 }] })).toEqual([]);
    });

    it("keeps extractor deployment, region, and an unpublished quantity distinct", () => {
        const locator = "Extractor#Resources_Rarity_Rates";
        const ref = { url: "https://wiki.warframe.com/w/Extractor?oldid=8", locator, revision: 8, sha256: "a".repeat(64),
            excerpt: "See [[Region Resource]] for a list of resources by rarity." };
        const drone = "items:/Lotus/Types/Ship/BasicResourceDrone";
        const occ = occurrence({ section: "ExtractorRegionPayouts", sourceId: "data:extractor/deimos", sourceLocation: "Deimos",
            sourceVariant: "Titan Extractor", availabilityWindow: "4-hour deployment", unknownQuantity: true, chance: null,
            chanceSemantics: "table_slot", prerequisiteIds: [drone, PR.DEIMOS_ACCESS], primarySources: [ref] });
        const opp = project(occ, "current", { quantityMin: null, quantityMax: null });
        const shipped = route(occ, { context: { locationLabel: "Deimos", variant: "Titan Extractor", availabilityWindow: "4-hour deployment" },
            quantityMin: null, quantityMax: null, chance: { kind: "unknown", reason: "Unpublished" },
            prerequisites: [{ kind: "other", id: drone }, { kind: "node", id: PR.DEIMOS_ACCESS }],
            evidence: [evidence("Warframe Wiki: Extractor", "warframe-wiki", { sourceUrl: ref.url, sourceRevision: "revid:8",
                locator, field: ref.excerpt, recordKey: ref.sha256 })] });
        expect(bind(occ, opp, shipped)).toEqual([{ routeId: shipped.id, opportunityIds: [opp.opportunityId], kind: "single" }]);
        for (const context of [{ ...shipped.context, locationLabel: "Mars" }, { ...shipped.context, variant: "Distilling Extractor" },
            { ...shipped.context, availabilityWindow: "8-hour deployment" }]) expect(bind(occ, opp, { ...shipped, context })).toEqual([]);
        expect(bind(occ, opp, { ...shipped, quantityMin: 1, quantityMax: 1 })).toEqual([]);
        expect(bind(occ, { ...opp, quantityMin: 1 }, shipped)).toEqual([]);
    });

    it("does not bind a Temporal Archimedea award to another pool or a per-completion payout", () => {
        const ref = { url: "https://wiki.warframe.com/w/Temporal_Archimedea?oldid=9", revision: 9,
            locator: "Temporal Archimedea#Rewards", sha256: "a".repeat(64), excerpt: "Each reward can only be earned '''once''' per week." };
        const printed = { locator: "Dynamic Location Rewards :: Temporal Archimedea Gold Rewards :: row[0]", excerpt: "Sample — Rare (8.51%)" };
        const occ = occurrence({ section: "Transient", dataset: "official_drop_tables", sourceId: "data:transient/temporal-archimedea-gold-rewards",
            chance: .0851, chanceSemantics: "table_slot", availability: "rotating", prerequisiteIds: [PR.THE_HEX, PR.SYNDICATE_HEX_RANK5],
            primarySources: [ref], publishedRows: [printed] });
        const proof = [evidence("Digital Extremes published drop tables", "official", { sourceUrl: "https://www.warframe.com/droptables",
            field: printed.excerpt, locator: printed.locator }), evidence("Warframe Wiki: Temporal Archimedea", "warframe-wiki", {
            sourceUrl: ref.url, sourceRevision: `revid:${ref.revision}`, locator: ref.locator, field: ref.excerpt, recordKey: ref.sha256,
        })];
        const shipped = route(occ, { sourceKind: "mission", repeatability: "weekly", evidence: proof,
            context: { tableId: "transientRewards/Temporal Archimedea Gold Rewards/flat", availabilityWindow: TEMPORAL_WEEKLY_WINDOW },
            chance: { kind: "known", value: .0851, semantics: "table-slot" }, prerequisites: [
                { kind: "quest", id: PR.THE_HEX }, { kind: "syndicate-rank", id: PR.SYNDICATE_HEX_RANK5 },
            ] });
        const opp = project(occ, "rotating");
        expect(bind(occ, opp, shipped)).toEqual([{ routeId: shipped.id, opportunityIds: [opp.opportunityId], kind: "single" }]);
        expect(bind(occ, opp, { ...shipped, repeatability: "repeatable" })).toEqual([]);
        expect(bind(occ, opp, { ...shipped, context: { ...shipped.context, tableId: "transientRewards/Temporal Archimedea Silver Rewards/flat" } })).toEqual([]);
        expect(bind(occ, opp, { ...shipped, prerequisites: shipped.prerequisites.slice(0, 1) })).toEqual([]);
        expect(bind(occ, opp, { ...shipped, evidence: proof.slice(1) })).toEqual([]);
    });

    it("matches a Raptor's encounter without substituting another node, variant or resource roll", () => {
        const sourceId = "data:resourcebyavatar/raptor-ns";
        const nodeId = "data:node/europa/naamah";
        const ref = { permanentUrl: "https://wiki.warframe.com/w/Raptors?oldid=8", revision: 8, locator: "Raptors#Lead",
            sha256: "a".repeat(64), retrievedAtUtc: "2026-12-22T00:00:00Z", excerpt: "Raptor NS on Naamah, Europa" };
        const occ = occurrence({ section: "RegionalRaptorResourceSlots", sourceId, sourceNodeId: nodeId, sourceLocation: "Europa", stage: "Regional resource drop",
            chance: .005, triggerChance: .1, chanceSemantics: "enemy_trigger_x_conditional_slot", availability: "current",
            regionalResourceEvidence: { regionId: "planet:europa", locationLabel: "Europa", prerequisiteIds: [PR.JUNCTION_JUPITER_EUROPA],
                access: ref, membership: ref, selection: ref, mission: ref, outerRoll: { sha256: OFFICIAL_EVENT_SNAPSHOT,
                    locator: "Resource Drops by Source :: Raptor NS :: row[0]", excerpt: "10% | Region Resource — Rare (50.00%)" } } });
        const using: AcquisitionRoute = route(occ, { id: "route:raptor-regional-resource/example", sourceKind: "enemy",
            context: { enemyId: sourceId, nodeId, locationLabel: "Europa", stageLabel: "Defeat this Raptor during the Naamah assassination" },
            chance: { kind: "conditional", value: .005, semantics: "table-slot", condition: "Regional selection after the Raptor resource roll",
                trigger: { kind: "known", value: .1, semantics: "independent-roll" } }, prerequisitesDisposition: "partially-known",
            prerequisites: [{ kind: "node", id: PR.JUNCTION_JUPITER_EUROPA }], evidence: [evidence("Digital Extremes published drop tables", "official", {
                sourceUrl: "https://www.warframe.com/droptables", field: "Raptor variant resource table and outer roll",
            })] });
        const opp = project(occ, "current");
        expect(bind(occ, opp, using)).toEqual([{ routeId: using.id, opportunityIds: [opp.opportunityId], kind: "single" }]);
        expect(bind(occ, opp, { ...using, context: { ...using.context, nodeId: "data:node/europa/baal" } })).toEqual([]);
        expect(bind(occ, opp, { ...using, context: { ...using.context, stageLabel: "Resource drops" } })).toEqual([]);
        expect(bind(occ, opp, { ...using, context: { ...using.context, enemyId: "data:resourcebyavatar/raptor-mt" } })).toEqual([]);
        expect(bind({ ...occ, triggerChance: .05 }, opp, using)).toEqual([]);
    });
});

describe("Exact storefront and route reconciliation", () => {
    it("keeps the canonical Baro listing, not the overlapping historical audit projection", () => {
        const rawReward = "5 x Corrupted Heavy Gunner Specter";
        const canonicalId = "items:/Lotus/Types/Restoratives/Consumable/CorruptedHeavyGunnerBall";
        const ducats = "items:/Lotus/Types/Items/MiscItems/PrimeBucks";
        const occ = occurrence({ canonicalId, rawReward, parsed: { quantity: 5, baseLabel: "Corrupted Heavy Gunner Specter" },
            sourceId: "data:baro/void-trader", dataset: "syndicate_vendor_catalog", section: "BaroVoidTrader", chance: null, chanceSemantics: "vendor_offer",
            costs: [{ kind: "ducats", currencyOrItemId: ducats, amount: 100, rawLabel: "Ducats", consumed: true },
                { kind: "credits", currencyOrItemId: "currency:credits", amount: 40_000, rawLabel: "Credits", consumed: true }] });
        const old = route(occ, { id: "route:reaudit-v2/baro", sourceKind: "vendor", quantityMin: 5, quantityMax: 5, repeatability: "repeatable",
            tradeEligibility: "untradable", costsDisposition: "known", costs: [{ currencyId: ducats, amount: 100 }, { currencyId: "currency:credits", amount: 40_000 }],
            context: { vendorId: occ.sourceId, availabilityWindow: "Rotating biweekly Baro Ki'Teer visit",
                stageLabel: "Rotating biweekly Void Trader offering: 5x pack for 100 Ducats + 40,000 Credits (untradeable)" },
            prerequisites: [{ kind: "other", id: PR.HUB_RELAY }] });
        const different = { ...old, id: "route:reaudit-v2/other-baro-offer", costs: [{ currencyId: ducats, amount: 125 }, old.costs[1]!] };
        const routes = [old, different];
        const catalog = { [canonicalId]: { displayName: occ.parsed.baseLabel }, [ducats]: { displayName: "Ducats" } };
        enrichPrimaryVendorAndBaroRouteCosts(routes, catalog, {}, new Set());
        expect(routes.find(r => r.id === different.id)?.costs[0]?.amount).toBe(125);
        const exact = routes.find(r => r.id.startsWith("route:verified-primary-baro/"))!;
        expect(exact).toMatchObject({ tradeEligibility: "untradable", context: { tableId: `wiki-baro/${encodeURIComponent(rawReward)}` } });
        expect(bind(occ, project(occ, "rotating"), ...routes)).toMatchObject([{ routeId: exact.id }]);
    });

    it("uses the exact DE favour locator and pinned NPC/tier when corroborating a faction listing", () => {
        const canonicalId = "items:/Lotus/Types/Items/Emotes/Syndicate/SMCombatEmote";
        const storePath = "/Lotus/StoreItems/Types/Items/Emotes/Syndicate/SMCombatEmote";
        const src = "data:vendor/syndicate/steel-meridian";
        const cost = { kind: "standing", currencyOrItemId: "currency:standing/steel-meridian", rawLabel: "Standing", amount: 70_000, consumed: true } as const;
        const fav = occurrence({ canonicalId, dataset: "public_export_syndicates", section: "SyndicateFavours",
            sourceId: "SteelMeridianSyndicate", rawReward: storePath, chance: null, chanceSemantics: "vendor_offer", rankRequired: 5, costs: [cost] });
        const catalog = { [canonicalId]: { displayName: "Steel Meridian Combat Emote" } };
        const rs = buildVerifiedCatalogSupplementRoutes({ existingRoutes: [], catalogById: catalog, allItemsRaw: [], exportRecipesRaw: {},
            exportSyndicatesRaw: { SteelMeridianSyndicate: { favours: [{ storeItem: storePath, standingCost: 70_000, creditsCost: 0, requiredLevel: 5 }] } },
            officialRows: [], officialSha256: OFFICIAL_EVENT_SNAPSHOT });
        const storefront = rs.find(r => r.rewardItemId === canonicalId && r.sourceId === src)!;
        const opp = project(fav, "current", { prerequisites: [{ kind: "syndicate_rank", targetId: fav.sourceId, minimum: 5, consumed: false, note: "Rank 5" }] });
        expect(bind(fav, opp, storefront)).toMatchObject([{ routeId: storefront.id }]);
        expect(bind(fav, opp, { ...storefront, evidence: storefront.evidence.filter(e => e.source !== "public-export") })).toEqual([]);
        expect(bind(fav, opp, { ...storefront, prerequisites: [{ kind: "syndicate-rank", id: "syndicate_steel_meridian", minimum: 4 }] })).toEqual([]);
        const wfcd = occurrence({ ...fav, occurrenceId: "wfcd:emote", dataset: "syndicate_vendor_catalog", section: "WfcdSyndicates", sourceId: src,
            stage: "Steel Meridian, General", rankRequired: undefined, rawReward: "Steel Meridian Combat Emote" });
        expect(bind(wfcd, project(wfcd, "current"), storefront)).toMatchObject([{ routeId: storefront.id }]);
        const wrongTier = { ...wfcd, stage: "Steel Meridian, Protector" };
        expect(bind(wrongTier, project(wrongTier, "current"), storefront)).toEqual([]);
    });

    it("does not turn a randomized Grandmother decoration price into a fixed 10-token exchange", () => {
        const vendorKey = "Grandmother", revision = 2834596, listingIndex = 22;
        const url = `https://wiki.warframe.com/w/Module:Vendors/data?oldid=${revision}`;
        const locator = "Module:Vendors/data#Vendors[Grandmother].Offerings[22]";
        const sourceId = "data:vendor/deimos/grandmother";
        const data = occurrence({ sourceId, dataset: "syndicate_vendor_catalog", section: "SyndicateVendorOfferings",
            rawReward: "Ansophys", rawSection: locator, sourceTableId: "wiki-vendors/Grandmother/22", chance: null, chanceSemantics: "vendor_offer",
            costs: [{ kind: "currency", currencyOrItemId: null, rawLabel: "Random Entrati Tokens", amount: 10, consumed: true }],
            wikiVendorOffer: { vendorKey, revision, listingIndex, url, sha256: "a".repeat(64), retrievedAtUtc: "2026-12-22T23:42:57.910Z" } });
        const ref = { provider: "warframe_wiki" as const, url, locator, revision: `revid:${revision}`, sha256: data.wikiVendorOffer!.sha256,
            retrievedAtUtc: data.wikiVendorOffer!.retrievedAtUtc };
        const obs = project(data, "rotating", { evidenceRefsByField: { identity: [ref], sourceAndContext: [ref] } });
        const vendor = route(data, { sourceKind: "vendor", context: { rotation: "Daily", variant: "Randomized price: 5–20 Entrati Tokens across up to two types" },
            repeatability: "daily", costsDisposition: "partially-known", evidence: [evidence("Warframe Wiki: Module:Vendors/data", "warframe-wiki",
                { sourceUrl: url, sourceRevision: `revid:${revision}`, locator }), evidence("Warframe Wiki: Grandmother decorations", "warframe-wiki",
                { field: "Daily rotation and randomized Entrati Token prices" })] });
        expect(bind(data, obs, vendor)).toMatchObject([{ routeId: vendor.id }]);
        expect(bind(data, obs, { ...vendor, costsDisposition: "known", costs: [{ currencyId: "currency:standing/entrati", amount: 10 }] })).toEqual([]);
        expect(bind(data, obs, { ...vendor, evidence: vendor.evidence.slice(0, 1) })).toEqual([]);
    });
    it("suppresses a copied unannotated Ostron preview only when the named vendor owns the exact offer", () => {
        const parent = "data:vendor/syndicate/ostron";
        const costs = [{ kind: "standing", currencyOrItemId: "currency:standing/ostron", amount: 1000, rawLabel: "Ostron Standing", consumed: true }] as const;
        const lua = (npc: string, sub: string, canonicalId: string) => occurrence({ occurrenceId: `lua:${sub}`, canonicalId,
            dataset: "syndicate_vendor_catalog", section: "SyndicateVendorOfferings", sourceId: sub === "hok" ? parent : `data:vendor/cetus/${sub}`,
            rawSection: `Module:Vendors/data#Vendors[${npc}].Offerings[1]`, sourceTableId: `wiki-vendors/${encodeURIComponent(npc)}/1`,
            chance: null, chanceSemantics: "vendor_offer", rankRequired: 0, costs: [...costs],
            wikiVendorOffer: { vendorKey: npc, listingIndex: 1, revision: 2834596, sha256: "b".repeat(64),
                url: "https://wiki.warframe.com/w/Module:Vendors/data?oldid=2834596", retrievedAtUtc: "2026-12-22T23:42:57.910Z" } });
        const owner = lua("Hok", "hok", "items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Balance/BalanceSpeedIBlueprint");
        const previewNpc = lua("Master Teasonai", "teasonai", "items:/Lotus/Types/Items/Pets/CagedKuaka");
        const wfcd = occurrence({ ...owner, occurrenceId: "wfcd:preview", sourceId: parent, wikiVendorOffer: undefined,
            section: "WfcdSyndicates", rankRequired: undefined, stage: "Ostron (Master Teasonai), Neutral" });
        const [copy] = preparePassBIndependentOccurrences([wfcd, owner, previewNpc], OFFICIAL_EVENT_SNAPSHOT);
        expect(copy?.duplicateOfOccurrenceId).toBe(owner.occurrenceId);
        const [kept] = preparePassBIndependentOccurrences([wfcd, owner, { ...previewNpc, canonicalId: owner.canonicalId }], OFFICIAL_EVENT_SNAPSHOT);
        expect(kept?.duplicateOfOccurrenceId).toBeUndefined();
        const mod = "mods:/Lotus/Upgrades/Mods/Sentinel/SentinelRegenLinkMod";
        const teasonai = { ...lua("Master Teasonai", "teasonai", mod), rawReward: "Restorative Bond", rankRequired: 3 };
        const companion = { ...wfcd, canonicalId: mod, rawReward: "Restorative Bond (Companion)",
            stage: "Ostron (Hok), Trusted", parsed: { quantity: 1, baseLabel: "Restorative Bond", vendorAnnotation: "Companion" } };
        expect(preparePassBIndependentOccurrences([companion, owner, teasonai], OFFICIAL_EVENT_SNAPSHOT)[0]?.duplicateOfOccurrenceId)
            .toBe(teasonai.occurrenceId);
    });

    it("links a stale Suumbaat decoration preview to its exact repriced storefront, not the preview NPC", () => {
        const canonicalId = "items:/Lotus/Types/Items/ShipDecos/LisetPropCetusJug";
        const standing = { kind: "standing", currencyOrItemId: "currency:standing/ostron", rawLabel: "Ostron Standing", consumed: true } as const;
        const lua = (vendorKey: string, sourceId: string) => occurrence({ occurrenceId: `lua:${vendorKey}`, sourceId,
            canonicalId, rawReward: "Cracked Jug", parsed: { quantity: 1, baseLabel: "Cracked Jug" },
            dataset: "syndicate_vendor_catalog", section: "SyndicateVendorOfferings", rankRequired: 4,
            rawSection: `Module:Vendors/data#Vendors[${vendorKey}].Offerings[1]`, sourceTableId: `wiki-vendors/${encodeURIComponent(vendorKey)}/1`,
            chance: null, chanceSemantics: "vendor_offer", costs: [{ ...standing, amount: 10000 }],
            wikiVendorOffer: { vendorKey, listingIndex: 1, revision: 2834596, sha256: "b".repeat(64),
                url: "https://wiki.warframe.com/w/Module:Vendors/data?oldid=2834596", retrievedAtUtc: "2026-12-22T23:42:57.910Z" } });
        const owner = lua("Old Man Suumbaat", "data:vendor/cetus/suumbaat");
        const hok = { ...lua("Hok", "data:vendor/syndicate/ostron"), canonicalId: ashPrime };
        const rawReward = "Cracked Jug(Old Man Suumbaat)";
        const preview = occurrence({ occurrenceId: "vendor-catalog:wfcd-synd:ostron:4646", canonicalId, rawReward,
            dataset: "syndicate_vendor_catalog", section: "WfcdSyndicates", sourceId: "data:vendor/syndicate/ostron",
            chance: null, chanceSemantics: "vendor_offer", stage: "Ostron (Hok), Surah", vendorSubId: "old-man-suumbaat",
            parsed: { quantity: 1, baseLabel: rawReward, vendorAnnotation: "Old Man Suumbaat" }, costs: [{ ...standing, amount: 50000 }] });
        const page = makeWikiPage("Old Man Suumbaat", 123, [{ headingPath: "Patch History",
            wikitext: "{{ver|40}}\n***Old Man Suumbaat’s decoration prices reduced up to ~80%." }]);
        const facts = { corpus: { getPageObservation: (_provider: string, title: string) => title === page.title ? page : null,
            getLuaModule: () => null, getParsedLuaModule: () => null }, exportSyndicates: { CetusSyndicate: { favours: [{
                storeItem: "/Lotus/StoreItems/Types/Items/ShipDecos/LisetPropCetusJug", requiredLevel: 4, creditsCost: 0, standingCost: 10000,
            }] } } };
        const reconcile = (observedHok: typeof hok, sourceFacts: Parameters<typeof preparePassBIndependentOccurrences>[2]) =>
            preparePassBIndependentOccurrences([preview, owner, observedHok], OFFICIAL_EVENT_SNAPSHOT, sourceFacts)[0]!;
        expect(reconcile(hok, facts)).toMatchObject({ duplicateOfOccurrenceId: owner.occurrenceId, costs: preview.costs });
        expect(reconcile({ ...hok, canonicalId }, facts).duplicateOfOccurrenceId).toBeUndefined();
        expect(reconcile(hok, { ...facts, corpus: null }).duplicateOfOccurrenceId).toBeUndefined();
        expect(reconcile(hok, { ...facts, exportSyndicates: {} }).duplicateOfOccurrenceId).toBeUndefined();
    });

    it("completes a standing-only Plague Star preview from the matching composite Lua price", () => {
        const src = "data:vendor/syndicate/operational-supply";
        const vendorKey = "Operational Supply";
        const standing = { kind: "standing", currencyOrItemId: "currency:standing/operational-supply", amount: 750,
            rawLabel: "Operational Supply Standing", consumed: true } as const;
        const credits = { kind: "credits", currencyOrItemId: "currency:credits", amount: 1500, rawLabel: "Credits", consumed: true } as const;
        const obs = occurrence({ occurrenceId: "vendor-lua:plague-star", canonicalId: "items:/Lotus/Types/Gameplay/Eidolon/Resources/CetusWispItem",
            sourceId: src, isEvent: true, dataset: "syndicate_vendor_catalog", section: "SyndicateVendorOfferings", rankRequired: 0,
            chance: null, chanceSemantics: "vendor_offer", costs: [standing, credits], wikiVendorOffer: { vendorKey, listingIndex: 4,
                revision: 2834596, url: "https://wiki.warframe.com/w/Module:Vendors/data?oldid=2834596", sha256: "c".repeat(64),
                retrievedAtUtc: "2026-12-22T23:42:57.910Z" } });
        const wfcd = occurrence({ ...obs, occurrenceId: "vendor-catalog:plague-star", wikiVendorOffer: undefined,
            section: "WfcdSyndicates", stage: "Operational Supply, Neutral", costs: [standing], rankRequired: undefined });
        const [reconciled] = preparePassBIndependentOccurrences([wfcd, obs], OFFICIAL_EVENT_SNAPSHOT);
        const vendor = route(wfcd, { sourceKind: "vendor", context: { isEvent: true, stageLabel: wfcd.stage }, costsDisposition: "known",
            costs: [{ currencyId: standing.currencyOrItemId, amount: standing.amount }, { currencyId: credits.currencyOrItemId, amount: credits.amount }] });
        const opp = project(reconciled!, "rotating");
        expect(bind(reconciled!, opp, vendor)).toMatchObject([{ routeId: vendor.id }]);
        expect(bind(wfcd, project(wfcd, "rotating"), vendor)).toEqual([]);
        expect(bind(reconciled!, opp, { ...vendor, costs: [{ currencyId: standing.currencyOrItemId, amount: standing.amount }] })).toEqual([]);
    });

    it("does not map an ended operation listing to a recurring offer from another vendor", () => {
        const historical = occurrence({ sourceId: "data:vendor/wiki/belly-of-the-beast", section: "SyndicateVendorOfferings",
            dataset: "syndicate_vendor_catalog", isEvent: true, chance: null, chanceSemantics: "vendor_offer",
            wikiVendorOffer: { vendorKey: "Belly of the Beast", listingIndex: 1, revision: 2834596, sha256: "b".repeat(64),
                url: "https://wiki.warframe.com/w/Module:Vendors/data?oldid=2834596", retrievedAtUtc: "2026-12-22T23:42:57.910Z" } });
        const [kept] = preparePassBIndependentOccurrences([historical], OFFICIAL_EVENT_SNAPSHOT);
        expect(resolvePublishedOpportunityAvailability(kept!)).toBe("historical");
        expect(kept?.duplicateOfOccurrenceId).toBeUndefined();
        expect(bind(kept!, project(kept!, "historical"), route(kept!, { sourceKind: "vendor", sourceId: "data:vendor/earth/ordis/vestigial-motes" }))).toEqual([]);
    });

    it("publishes the numbered Circuit week and rejects a sibling week for the same exact blueprint", () => {
        const recipes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");
        const frames = readFileSync("external/warframe-public-export-plus/raw/ExportWarframes.json");
        const ash = occurrence({ sourceId: "data:duviri/circuit/warframe-rewards", section: "CircuitNormalWarframes",
            dataset: "wiki_circuit_rewards", canonicalId: "items:/Lotus/Types/Recipes/WarframeRecipes/AshBlueprint", rawReward: "Ash Blueprint",
            rotation: "Week 3", stage: "Tier 10", gameMode: "The Circuit" });
        const key = sha256SourceText(recipes);
        const input = marketWarframeSnapshot.entries.map(entry => route(ash, { id: `test:${entry.name}`, rewardItemId: entry.itemId,
            sourceId: "data:market/credits", sourceKind: "market", costsDisposition: "known", costs: [{ currencyId: "currency:credits", amount: entry.price }],
            evidence: [evidence("DE Public Export", "public-export", { recordKey: key, recordPath: entry.itemId.slice(6) })] }));
        const candidate = reconcileMarketWarframeBlueprints(input, recipes, frames).find(r => r.id.startsWith("route:normal-circuit-warframe-blueprint/")
            && r.rewardItemId === ash.canonicalId)!;
        expect(bind(ash, project(ash, "rotating"), candidate)).toMatchObject([{ routeId: candidate.id }]);
        expect(bind({ ...ash, rotation: "Week 4" }, project(ash, "rotating"), candidate)).toEqual([]);
    });

    it("merges an exact Ventkids NPC/rank spelling variant without binding another price", () => {
        const canonicalId = "items:/Lotus/Types/Recipes/Weapons/TnYareliPistolBlueprint";
        const storeItem = "/Lotus/StoreItems/Types/Recipes/Weapons/TnYareliPistolBlueprint";
        const sourceId = "data:vendor/syndicate/ventkids";
        const rank = { kind: "syndicate-rank", id: "syndicate_ventkids_rank5" } as const;
        const row = occurrence({ canonicalId, dataset: "public_export_syndicates", section: "SyndicateFavours",
            sourceId: "VentKidsSyndicate", rawReward: storeItem, chance: null, chanceSemantics: "vendor_offer", rankRequired: 5,
            costs: [{ kind: "standing", currencyOrItemId: "currency:standing/ventkids", rawLabel: "Ventkids Standing", amount: 25000, consumed: true }] });
        const opp = project(row, "current", { prerequisites: [{ kind: "syndicate_rank", targetId: row.sourceId, minimum: 5, consumed: false, note: "Logical" }] });
        const old = route(row, { sourceId, sourceKind: "vendor", context: { tableId: "syndicates/Ventkids/Ventkids, Logical" },
            costsDisposition: "known", costs: [{ currencyId: "currency:standing/ventkids", amount: 25000 }], prerequisites: [rank] });
        const conflicting = { ...old, id: "route:conflicting-ventkids", costs: [{ currencyId: "currency:standing/ventkids", amount: 25001 }] };
        const catalog = { [canonicalId]: { displayName: "Kompressa Blueprint" } };
        const exportSyndicatesRaw = { VentKidsSyndicate: { favours: [{ storeItem, standingCost: 25000, creditsCost: 0, requiredLevel: 5 }] } };
        const { routes } = reconcileMilestone4B([old, conflicting], { recipeBytes: Buffer.from("{}"), allItemsBytes: Buffer.from("[]"),
            syndicateBytes: Buffer.from(JSON.stringify(exportSyndicatesRaw)), protectedItems: new Set(), blueprintsDbText: "" });
        const locator = `ExportSyndicates.json#VentKidsSyndicate.favours[${storeItem}]`;
        expect(routes[0]).toMatchObject({ context: { stageLabel: "Ventkids, Logical" },
            evidence: expect.arrayContaining([expect.objectContaining({ locator })]) });
        expect(routes[1]!.evidence.some(ev => ev.locator === locator)).toBe(false);
        const added = buildVerifiedCatalogSupplementRoutes({ existingRoutes: routes, catalogById: catalog, allItemsRaw: [], exportRecipesRaw: {},
            exportSyndicatesRaw, officialRows: [], officialSha256: OFFICIAL_EVENT_SNAPSHOT });
        expect(bind(row, opp, ...routes, ...added)).toEqual([{ kind: "single", opportunityIds: [opp.opportunityId], routeId: old.id }]);
        expect(bind(row, opp, { ...routes[0]!, costs: conflicting.costs })).toEqual([]);
    });

    it("combines repeated DE bounty slots only within a verified complete stage table", () => {
        const sourceId = "data:bounty/deimos/level-25-30-cambion-drift-bounty";
        const stage = "Final Stage";
        const slots = [0.27, 0.16, 0.57].map((value, i) => occurrence({ occurrenceId: `bounty:${i}`, dataset: "official_drop_tables",
            sourceId, section: "DeimosBounties", rawSection: "Cambion Drift Bounty Rewards", rawReward: i === 2 ? "250 Endo" : "Ash Prime Blueprint",
            canonicalId: i === 2 ? null : ashPrime, parsed: { quantity: i === 2 ? 250 : 1, baseLabel: i === 2 ? "Endo" : "Ash Prime Blueprint" },
            chance: value, chanceSemantics: "table_slot", stage, rotation: "A", slotCount: i === 2 ? 1 : 2, slotIndex: i === 2 ? 0 : i }));
        const prepared = preparePassBIndependentOccurrences(slots, OFFICIAL_EVENT_SNAPSHOT).slice(0, 2);
        const payout = route(prepared[0]!, { sourceKind: "mission", context: { stageLabel: stage, rotation: "A" },
            chance: { kind: "known", value: .43, semantics: "table-slot" }, evidence: [evidence("Digital Extremes published drop tables", "official")] });
        const projected = prepared.map(row => project(row, "current"));
        const observations = new Map(prepared.map(row => [row.occurrenceId, row]));
        expect(bindPassBRouteOpportunities(ashPrime, projected, observations, [payout], id => id)).toEqual([{
            kind: "combined_slots", opportunityIds: projected.map(row => row.opportunityId), routeId: payout.id,
        }]);
        expect(bindPassBRouteOpportunities(ashPrime, projected.slice(0, 1), observations, [payout], id => id)).toEqual([]);
        const splitStage = preparePassBIndependentOccurrences([slots[0]!, { ...slots[1]!, stage: "Stage 4 of 5" }, slots[2]!], OFFICIAL_EVENT_SNAPSHOT);
        expect(splitStage[0]!.combinedSlotChances).toBeUndefined();
    });

    it("binds the exported Scanner purchase pack rather than one scanner or an unrelated vendor", () => {
        const rawReward = "/Lotus/Types/Restoratives/Consumable/Scanner";
        const scanner = occurrence({ canonicalId: `items:${rawReward}`, sourceId: "data:market/credits", rawReward,
            dataset: "public_export_market", section: "MarketCredits", rawSection: "ExportGear.json#creditsCost", chanceSemantics: "market_offer",
            costs: [{ kind: "credits", currencyOrItemId: "currency:credits", rawLabel: "Credits", amount: 500, consumed: true }] });
        const [pack] = preparePassBIndependentOccurrences([scanner], OFFICIAL_EVENT_SNAPSHOT,
            { exportGear: { [rawReward]: { creditsCost: 500, purchaseQuantity: 25 } } });
        const sold = route(scanner, { sourceKind: "market", quantityMin: 25, quantityMax: 25, costsDisposition: "known",
            costs: [{ currencyId: "currency:credits", amount: 500 }] });
        expect(bind(pack!, project(pack!, "current"), sold)).toMatchObject([{ routeId: sold.id }]);
        expect(bind(pack!, project(pack!, "current"), { ...sold, quantityMin: 1, quantityMax: 1 })).toEqual([]);
    });

    it("requires the actual Void Surplus odds, visit price, and applied booster duration", () => {
        const rawReward = "/Lotus/Types/Boosters/AffinityBooster", packId = "/Lotus/Types/BoosterPacks/BaroTreasureBox";
        const sourceId = "data:vendor/baro-ki-teer/void-surplus";
        const row = occurrence({ canonicalId: `items:${rawReward}`, sourceId: packId, rawReward, chance: null,
            dataset: "public_export_market", section: "BoosterPacks", rawSection: "ExportBoosterPacks.json#components", chanceSemantics: "table_slot" });
        const [pack] = preparePassBIndependentOccurrences([row], OFFICIAL_EVENT_SNAPSHOT,
            { exportBoosterPacks: { [packId]: { components: [{ Item: rawReward, Amount: 86400, Probability: .07 }] } } });
        const box = route(row, { sourceId, sourceKind: "vendor", context: { vendorId: sourceId, availabilityWindow: "Once per Baro visit" },
            rewardDurationSeconds: 86400, chance: { kind: "known", value: .07, semantics: "table-slot" }, costsDisposition: "known",
            costs: [{ currencyId: "currency:credits", amount: 50000 }], prerequisites: [{ kind: "other", id: PR.HUB_RELAY }],
            evidence: [evidence("Warframe Update 39: Void Surplus", "official", { sourceUrl: "https://www.warframe.com/en/patch-notes/pc/39-0-0" })] });
        const opp = project(pack!, "rotating");
        expect(bind(pack!, opp, box)).toMatchObject([{ routeId: box.id }]);
        expect(bind(pack!, opp, { ...box, rewardDurationSeconds: 259200 })).toEqual([]);
        expect(bind(pack!, opp, { ...box, chance: { kind: "known", value: .05, semantics: "table-slot" } })).toEqual([]);
        expect(bind(row, project(row, "rotating"), box)).toEqual([]);
    });
});

describe("Verified mission gates, archived payouts, and named shops", () => {
    const sourceRef = (locator: string, url: string, revision: number, sha256: string, excerpt: string) => ({
        locator, url: `https://wiki.warframe.com/w/${url}?oldid=${revision}`, revision, sha256, excerpt, retrievedAtUtc: "2026-12-22T23:43:00Z",
    });

    it.each([
        ["Chassis", "Chassis", "Icefields of Riddah", "icefields-of-riddah", "icefields-of-riddah", "A", "Defense"],
        ["Neuroptics", "Helmet", "Archaeo-freighter", "archaeofreighter", "archaeo-freighter", "B", "Survival"],
        ["Systems", "Systems", "Mines of Karishh", "mines-of-karishh", "mines-of-karishh", "C", "Excavation"],
    ])("binds the exact Grendel %s mission and one host Locator", (part, recipe, mission, observedSlug, shippedSlug, key, mode) => {
        const locator = `Grendel ${part} Locator`;
        const stage = `Requires ${locator} or a squad host with one`;
        const ref = sourceRef("Grendel/Main#Acquisition", "Grendel/Main", 2825881, "4f73f85cdff3b65a2efcb99eb4ca5c8a263215fe45144b121e3a92300eedf6c6",
            `*The {{Resource|${locator}}} unlocks the '''[[${mission}]]''',\nEach mission is guaranteed to award the associated Grendel component blueprint if successfully completed, despite the Locator's flavor text stating sites ''"likely"'' to contain blueprints. The Locators and their associated unlocks are as follows:\nLocators are consumed upon mission completion. To unlock the mission once again another Locator has to be purchased. However, only the player who selects the mission requires a Locator, while all squad members receive the component reward upon completion.`);
        const occ = occurrence({ canonicalId: `items:/Lotus/Types/Recipes/WarframeRecipes/Grendel${recipe}Blueprint`, rawReward: `Grendel ${part} Blueprint`,
            sourceId: `data:grendel/${observedSlug}`, sourceLabel: mission, section: "GrendelLocatorMissions", rawSection: ref.locator, stage,
            primarySources: [ref], availability: "current" });
        const shipped = route(occ, { sourceId: `data:grendel/${shippedSlug}`, sourceKind: "mission", context: { stageLabel: stage, locationLabel: "Europa", gameMode: mode },
            inputDisposition: "known", inputs: [{ itemId: `items:/Lotus/Types/Keys/GrendelKey${key}`, count: 1 }],
            evidence: [evidence("Grendel locator missions", "warframe-wiki", { sourceUrl: "https://wiki.warframe.com/w/Grendel", recordKey: part,
                field: "Locator purchase and guaranteed mission reward" })] });
        const expected = project(occ, "current");
        expect(bind(occ, expected, shipped)).toEqual([{ routeId: shipped.id, opportunityIds: [expected.opportunityId], kind: "single" }]);
        expect(bind(occ, expected, { ...shipped, inputs: [{ itemId: `items:/Lotus/Types/Keys/GrendelKey${key}`, count: 2 }] })).toEqual([]);
        expect(bind(occ, expected, { ...shipped, context: { ...shipped.context, stageLabel: `Requires ${locator}` } })).toEqual([]);
    });

    it("keeps the La Cathédrale scene at Lyon's exact two-currency storefront", () => {
        const sourceId = "data:vendor/lyon/la-cathedrale";
        const costs = [
            { kind: "item", currencyOrItemId: "items:/Lotus/Types/Gameplay/EntratiLab/Resources/EntratiLabDogTagRare", rawLabel: "Echo Voca", amount: 10, consumed: true },
            { kind: "item", currencyOrItemId: "items:/Lotus/Types/Gameplay/Tau/Resources/TwelveResourceRareItem", rawLabel: "Servoris", amount: 20, consumed: true },
        ] as const;
        const ref = sourceRef("Lyon#Offerings", "Lyon", 2836991, "6804104a7857cfd86ff13e276d763b8afbb8d7f50577314df522d52308c4e49f",
            "{{SynOfferBoxM|LaCathedraleScene.png|Captura|La Cathédrale Scene|Echo Voca|10|Servoris|20}}");
        const occ = occurrence({ canonicalId: "items:/Lotus/Types/Items/PhotoBooth/TauOldPeace/PhotoboothTileTauOldPeaceCathedral1799ProtoframeRoom",
            sourceId, sourceLabel: "Lyon", sourceLocation: "Lyon, La Cathédrale", section: "NamedEquipmentOffers", rawSection: ref.locator,
            rawReward: "La Cathédrale Scene", chanceSemantics: "vendor_offer", costs: [...costs], availability: "current", prerequisiteIds: [PR.THE_OLD_PEACE], primarySources: [ref] });
        const shipped = route(occ, { sourceKind: "vendor", context: { vendorId: sourceId, locationLabel: occ.sourceLocation },
            costsDisposition: "known", costs: costs.map(c => ({ currencyId: c.currencyOrItemId, amount: c.amount })),
            prerequisites: [{ kind: "quest", id: PR.THE_OLD_PEACE }], evidence: [evidence("Warframe Wiki: Lyon", "warframe-wiki", {
                sourceUrl: ref.url, sourceRevision: `revid:${ref.revision}`, recordKey: ref.sha256, locator: ref.locator, field: ref.excerpt,
            })] });
        const expected = project(occ, "current");
        expect(bind(occ, expected, shipped)).toEqual([{ routeId: shipped.id, opportunityIds: [expected.opportunityId], kind: "single" }]);
        expect(bind(occ, expected, { ...shipped, context: { ...shipped.context, vendorId: "data:vendor/roathe/la-cathedrale" } })).toEqual([]);
    });

    it("binds the retired Arid Fear alert award without filling in its unpublished odds or quantity", () => {
        const gamePath = "/Lotus/Types/Items/Research/CipherPlus";
        const ref = sourceRef("Corpus Void Key#Acquisition", "Corpus_Void_Key", 2294975, "70fa3d1263703b7f8fca2703bc738969cab3ecc1fa953ff2a1ac6af17da3286c",
            "The Corpus Void Key's blueprint was obtained from the [[Market]] for {{cc|2,000}}. It used a [[Corpus Cipher]] and [[Corpus Datamass]], both components that could only be gained from [[Alerts]] during the event.\nNeither the Key, nor its blueprint or components were removed from the player's inventory after Operation: Arid Fear ended.");
        const occ = occurrence({ canonicalId: `items:${gamePath}`, rawReward: "Corpus Cipher", sourceId: "data:events/arid-fear", sourceLabel: "Operation: Arid Fear",
            section: "ArchivedOperationPayouts", rawSection: ref.locator, isEvent: true, availability: "retired", unknownQuantity: true,
            chance: null, chanceSemantics: "table_slot", primarySources: [ref] });
        const shipped = route(occ, { sourceKind: "event", availability: "retired", quantityMin: null, quantityMax: null,
            chance: { kind: "unknown", reason: "No published drop odds" }, evidence: [evidence("Warframe Wiki: Corpus Cipher", "warframe-wiki", {
                sourceUrl: "https://wiki.warframe.com/w/Operation:_Arid_Fear", recordPath: gamePath, field: "Reviewed exact acquisition source on Operation:_Arid_Fear",
            })] });
        const expected = project(occ, "retired", { quantityMin: null, quantityMax: null });
        expect(bind(occ, expected, shipped)).toEqual([{ routeId: shipped.id, opportunityIds: [expected.opportunityId], kind: "single" }]);
        expect(bind(occ, expected, { ...shipped, context: { isEvent: false } })).toEqual([]);
        expect(bind(occ, expected, { ...shipped, costs: [{ currencyId: "currency:credits", amount: 2_000 }] })).toEqual([]);
    });

    it("binds Otak's exact Arcane Steadfast listing independently of the older acquisition heading", () => {
        const vendor = "Unearth Citrine";
        const ref = sourceRef("Arcane Steadfast#Effect", "Arcane_Steadfast", 2795304, "bbff0cf2ecff2cf2a361c3e7a5c0d4e4162384785676ea4cec429885007a6211",
            "{{Acquisition|*Arcane Steadfast can be obtained from [[Mirror Defense]] as a [[Rotation]] C reward. Alternatively it can be purchased from [[Otak]] for 60 {{Resource|Belric Crystal Fragment}} and {{Resource|Rania Crystal Fragment}} each, for a total of 1,260 of each for max rank.");
        const costs = ["Blue", "Red"].map((color, i) => ({ kind: "item" as const, currencyOrItemId: `items:/Lotus/Types/Items/MiscItems/LastWishItems/${color}Crystal`,
            rawLabel: `${i === 0 ? "Belric" : "Rania"} Crystal Fragment`, amount: 60, consumed: true }));
        const occ = occurrence({ canonicalId: "mods:/Lotus/Upgrades/CosmeticEnhancers/Utility/NoCostCastChanceOnCast", sourceId: "data:vendor/deimos/otak",
            sourceLabel: "Otak — Unearth Citrine", sourceLocation: "Necralisk", rawReward: "Arcane Steadfast", section: "OtakDocumentedOffers",
            rawSection: ref.locator, chanceSemantics: "vendor_offer", costs, availability: "current", prerequisiteIds: [PR.HEART_OF_DEIMOS], primarySources: [ref] });
        const listing = evidence("Warframe Wiki: Module:Vendors/data", "warframe-wiki", { sourceUrl: "https://wiki.warframe.com/w/Module:Vendors/data?oldid=2834596",
            sourceRevision: "revid:2834596", locator: wikiVendorListingLocator(vendor, 13), field: "Arcane Steadfast (Arcane), quantity 1; 60 Rania Crystal Fragment + 60 Belric Crystal Fragment" });
        const shipped = route(occ, { sourceKind: "vendor", context: { vendorId: occ.sourceId, tableId: wikiVendorTableId(vendor, 13), variant: vendor,
            locationLabel: "Otak (Unearth Citrine, Necralisk, Deimos)" }, inputDisposition: "known", inputs: costs.map(c => ({ itemId: c.currencyOrItemId, count: c.amount })),
            prerequisites: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }], evidence: [listing] });
        const expected = project(occ, "current");
        expect(bind(occ, expected, shipped)).toEqual([{ routeId: shipped.id, opportunityIds: [expected.opportunityId], kind: "single" }]);
        expect(bind(occ, expected, { ...shipped, evidence: [{ ...listing, locator: wikiVendorListingLocator(vendor, 12) }] })).toEqual([]);
        expect(bind(occ, expected, { ...shipped, inputs: [{ itemId: costs[0]!.currencyOrItemId, count: 120 }] })).toEqual([]);
    });
});

describe("Exact transformations of published reward rows", () => {
    it("does not let the same Cannon Battery parent ID identify two different printed pools", () => {
        const sourceId = "data:enemymod/cannon-battery";
        const sourceTableId = "c1f63667723c1a88594bf98fe2874459";
        const occ = occurrence({ dataset: "official_drop_tables", section: "ModByAvatar", rawSection: "Mod Drops by Source",
            occurrenceId: "official:ModByAvatar:36530", rowIndex: 36530, sourceId, sourceTableId,
            tableFingerprint: "da7419f15553f1074fd34ffd8dc6d1e63c5e9e5ef10c5d9de684d618bccdd323",
            canonicalId: "mods:/Lotus/Upgrades/Mods/Railjack/Abilities/CrewShipThumperAbilityCard", rawReward: "Shatter Burst",
            chance: .2529, chanceSemantics: "enemy_trigger_x_conditional_slot", triggerChance: .15 });
        const shipped = route(occ, { sourceKind: "enemy", availability: "unknown",
            context: { enemyId: sourceId, tableId: `enemyModTables/Enemy Mod Drop: Cannon Battery/${sourceTableId}` },
            chance: { kind: "conditional", value: .2529, semantics: "table-slot", condition: "Mod-drop roll",
                trigger: { kind: "known", value: .15, semantics: "independent-roll" } },
            evidence: [evidence("Digital Extremes published drop tables", "official", {
                field: "Railjack Battle mod enemy table and independent mod-drop trigger",
            })],
        });
        expect(bind(occ, project(occ, "unknown"), shipped)).toEqual([]);
        const qualified = scopedCannonBatteryModTableId(occ.tableFingerprint!);
        const scoped = { ...occ, sourceTableId: qualified };
        const exact = { ...shipped, context: { ...shipped.context, tableId: `enemyModTables/Cannon Battery/${qualified}` },
            evidence: [evidence("Digital Extremes published drop tables", "official", { sourceUrl: "https://www.warframe.com/droptables",
                sourceRevision: `sha256:${OFFICIAL_EVENT_SNAPSHOT}`, recordKey: qualified, locator: "Mod Drops by Source :: Cannon Battery :: row[0]",
                field: "Railjack Battle mod enemy table and independent mod-drop trigger" })] };
        expect(bind(scoped, project(scoped, "unknown"), exact)).toMatchObject([{ routeId: exact.id }]);
        const sibling = { ...scoped, rowIndex: 36537, tableFingerprint: "0c4aa56e067f3841001eeb2396fc09242ae74d2c2b9c2a1746ec88b043a4ba18" };
        expect(bind(sibling, project(sibling, "unknown"), exact)).toEqual([]);
    });
    it("requires the exact DE pool and row for a named Railjack enemy payout", () => {
        const sourceId = "data:enemymod/elite-exo-flak", name = "Elite Exo Flak";
        const parent = "3d8f5fba1479f19ae32b13a541cde179";
        const occ = occurrence({ dataset: "official_drop_tables", section: "ModByAvatar", rawSection: "Mod Drops by Source",
            occurrenceId: "official:ModByAvatar:40463", rowIndex: 40463, sourceId, sourceTableId: parent,
            tableFingerprint: "4a420d5f894ee2899a1dd796f48edaa87fedd1baf36e5da02c3995ca656121ac",
            canonicalId: "mods:/Lotus/Upgrades/Mods/Railjack/Abilities/CrewShipRamAbilityCard", rawReward: "Particle Ram",
            chance: .0137, chanceSemantics: "enemy_trigger_x_conditional_slot", triggerChance: .15 });
        const official = evidence("Digital Extremes published drop tables", "official", {
            sourceUrl: "https://www.warframe.com/droptables", sourceRevision: `sha256:${OFFICIAL_EVENT_SNAPSHOT}`, recordKey: parent,
            field: "Railjack Battle mod enemy table and independent mod-drop trigger",
            locator: `Mod Drops by Source :: ${name} :: row[5]`,
        });
        const shipped = route(occ, { sourceKind: "enemy", context: { enemyId: sourceId, tableId: `enemyModTables/${name}/${parent}` },
            prerequisites: [{ kind: "other", id: PR.SYSTEM_PROXIMA_ACCESS }],
            chance: { kind: "conditional", value: .0137, semantics: "table-slot", condition: "Mod-drop roll",
                trigger: { kind: "known", value: .15, semantics: "independent-roll" } },
            evidence: [official, evidence("Warframe Wiki: Particle Ram", "warframe-wiki", { field: "Railjack Battle mod enemy source corroboration" }),
                evidence("Module:DropTables/data", "warframe-wiki", { sourceUrl: "https://wiki.warframe.com/w/Module:DropTables/data?oldid=2834966",
                    sourceRevision: "revid:2834966", recordKey: "751bf67fb12eaa121705bd038b9a7d33e631e90991ca4c92e978890203fe73b1",
                    locator: `Module:DropTables/data#Enemies[${name}].Mods` })],
        });
        const opp = project(occ, "current");
        expect(bind(occ, opp, shipped)).toEqual([{ routeId: shipped.id, opportunityIds: [opp.opportunityId], kind: "single" }]);
        expect(bind(occ, opp, { ...shipped, context: { ...shipped.context, tableId: `enemyModTables/Exo Flak/${parent}` } })).toEqual([]);
        expect(bind(occ, opp, { ...shipped, evidence: [{ ...official, locator: `Mod Drops by Source :: ${name} :: row[6]` }, ...shipped.evidence.slice(1)] })).toEqual([]);
        expect(bind(occ, opp, { ...shipped, evidence: [{ ...official, recordKey: "f8dc81bf693ec69b41c49562883fa155" }, ...shipped.evidence.slice(1)] })).toEqual([]);
        expect(bind(occ, opp, { ...shipped, evidence: [{ ...official, sourceRevision: `sha256:${"f".repeat(64)}` }, ...shipped.evidence.slice(1)] })).toEqual([]);
    });
    it("keeps the two same-rate Ticor Plate pools distinct and does not invent a stack size", () => {
        const sourceId = "data:resourcebyavatar/taro-crewship", canonicalId = "items:/Lotus/Types/Items/RailjackMiscItems/ScrapRailjackItem";
        const occurrences = [43530, 43534].map(start => occurrence({ sourceId, canonicalId, rowIndex: start + 1,
            occurrenceId: `official:ResourceByAvatar:${start + 1}`, rawReward: "Ticor Plate", dataset: "official_drop_tables",
            section: "ResourceByAvatar", rawSection: "Resource Drops by Source", isEvent: false,
            poolKey: JSON.stringify(["ResourceByAvatar", sourceId, null, false, null, null, null, `table:${start}`]),
            parsed: { quantity: 1, baseLabel: "Ticor Plate" }, chance: .3794, chanceSemantics: "enemy_trigger_x_conditional_slot", triggerChance: .75,
        }));
        const [corpus, unresolved] = preparePassBIndependentOccurrences(occurrences, OFFICIAL_EVENT_SNAPSHOT) as [IndependentOpportunityOccurrence, IndependentOpportunityOccurrence];
        const legacy = route(corpus, { sourceKind: "enemy", availability: "unknown", quantityMin: null, quantityMax: null,
            context: { enemyId: sourceId, tableId: "json/Resources.json" },
            chance: { kind: "conditional", value: .3794, semantics: "table-slot", condition: "Source drop roll",
                trigger: { kind: "known", value: .75, semantics: "independent-roll" } },
        });
        const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8"));
        const raw = JSON.parse(readFileSync("external/warframe-drop-data/raw/resourceByAvatar.json", "utf8"));
        const [shipped, alternate] = reconcileScopedTicorPlate([legacy], official.rows, official.sha256, raw)
            .map(r => AcquisitionRouteSchema.parse(r)) as [AcquisitionRoute, AcquisitionRoute];
        const opp = project(corpus, "current", { quantityMin: null, quantityMax: null });
        expect(bind(corpus, opp, shipped!)).toEqual([{ routeId: legacy.id, opportunityIds: [opp.opportunityId], kind: "single" }]);
        expect(bind(corpus, project(corpus, "current"), shipped!)).toEqual([]);
        expect(bind(corpus, opp, { ...shipped!, prerequisites: [] })).toEqual([]);
        const sibling = { ...shipped!, context: { ...shipped!.context,
            tableId: "resourceByAvatar/Taro Crewship/9277d651cebed0db0e63b9e46b9c4faf/table:43534" } };
        expect(bind(corpus, opp, sibling)).toEqual([]);
        expect(isRouteFarmableNow(shipped!)).toBe(true);
        expect(isRouteFarmableNow(sibling)).toBe(false);
        expect(isRouteFarmableNow({ ...shipped!, evidence: shipped!.evidence.slice(0, -1) })).toBe(false);
        expect(unresolved.duplicateOfOccurrenceId).toBeUndefined();
        const alternateOpp = project(unresolved, "unknown", { quantityMin: null, quantityMax: null });
        expect(bind(unresolved, alternateOpp, shipped)).toEqual([]);
        expect(bind(unresolved, alternateOpp, shipped, alternate)).toMatchObject([{ routeId: alternate.id }]);
        expect(bind(unresolved, alternateOpp, { ...alternate, availability: "available" })).toEqual([]);
        const changed = { resourceByAvatar: raw.resourceByAvatar.map((p: { source: string }) => p.source === "Taro Crewship" ? { ...p, _id: "wrong-parent" } : p) };
        expect(() => reconcileScopedTicorPlate([legacy], official.rows, official.sha256, changed)).toThrow("resource identity");
    });
    it("maps the 25% Lua puzzle roll, not the other Rare Orokin container", () => {
        const sourceId = "data:resourcebyavatar/rare-orokin-storage-container";
        const obs = occurrence({ canonicalId: "items:/Lotus/Types/Items/MiscItems/Forma", sourceId, rawReward: "Forma",
            dataset: "official_drop_tables", section: "ResourceByAvatar", rawSection: "Resource Drops by Source", rowIndex: 43125,
            poolKey: JSON.stringify(["ResourceByAvatar", sourceId, null, false, null, null, null, "table:43125"]),
            chance: .5, triggerChance: .25, chanceSemantics: "enemy_trigger_x_conditional_slot" });
        const lua = route(obs, { sourceId: `${sourceId}-lua-music-puzzle`, context: { locationLabel: "Lua Music Puzzle", variant: "Puzzle reward container" },
            prerequisites: [{ kind: "quest", id: PR.SECOND_DREAM }], chance: { kind: "conditional", semantics: "table-slot", value: .5,
                condition: "Container resource roll", trigger: { kind: "known", semantics: "independent-roll", value: .25 } },
            evidence: [evidence("Official Forma container resource drops", "official", { sourceUrl: "https://www.warframe.com/droptables",
                recordKey: OFFICIAL_EVENT_SNAPSHOT, field: "25% resource roll, 50% Forma selection" }),
            evidence("Warframe Wiki: Lua Music Puzzle", "warframe-wiki", { sourceUrl: "https://wiki.warframe.com/w/Orokin_Moon", field: "Music puzzle reward container" }),
            evidence("Warframe Wiki: Forma Containers")] });
        expect(bind(obs, project(obs, "current"), lua)).toMatchObject([{ routeId: lua.id }]);
        expect(bind(obs, project(obs, "current"), { ...lua, sourceId })).toEqual([]);
        const wrongRow = { ...obs, rowIndex: 43127 };
        expect(bind(wrongRow, project(wrongRow, "current"), lua)).toEqual([]);
    });
    it("keeps each Railjack container roll schedule and pool fingerprint separate", () => {
        const sourceLabel = "Reinforced Grineer Storage Container", sourceVariant = `${sourceLabel} (2)`;
        const sourceId = "data:resourcebyavatar/reinforced-grineer-storage-container";
        const field = `${sourceLabel} | Resource Drop Chance: 400.00% | Carbides — Very Common (75.88%)`;
        const locator = `Resource Drops by Source :: ${sourceLabel} :: row[0]`;
        const proof = { url: "https://wiki.warframe.com/w/Module:DropTables/data?oldid=2834966", revision: 2834966,
            sha256: "751bf67fb12eaa121705bd038b9a7d33e631e90991ca4c92e978890203fe73b1",
            locator: `Module:DropTables/data#Containers[${sourceVariant}].Resources` };
        const poolKey = JSON.stringify(["Resource Drops by Source", sourceVariant, 4, [["Carbides", 75.88], ["Gallos Rods", 22.11], ["Komms", 2.01]]]);
        const obs = occurrence({ canonicalId: "items:/Lotus/Types/Items/RailjackMiscItems/CarbidesRailjackItem", sourceId, sourceLabel, sourceVariant,
            occurrenceId: `official-container:${sourceVariant}:0`, dataset: "official_drop_tables", section: "ResourceByAvatar", rowIndex: 0,
            rawSection: "Resource Drops by Source", rawReward: "Carbides", poolKey, chanceSemantics: "table_slot", chance: null,
            effectiveChance: null, unknownQuantity: true, availability: "current", publishedResourceRolls: { count: 4, slotChance: .7588 },
            publishedRows: [{ locator, excerpt: field }], primarySources: [proof] });
        const shipped = route(obs, { sourceKind: "enemy", quantityMin: null, quantityMax: null,
            chance: { kind: "unknown", reason: "Per-roll odds only" }, prerequisites: [{ kind: "other", id: PR.SYSTEM_PROXIMA_ACCESS }],
            context: { tableId: railjackStorageContainerTableId(sourceVariant, 4, poolKey), variant: sourceVariant, enemyId: sourceId,
                stageLabel: "4 resource rolls · 75.88% chance for this slot per roll" },
            evidence: [evidence("Digital Extremes published drop tables", "official", { sourceUrl: "https://www.warframe.com/droptables", locator, field }),
                evidence("Module:DropTables/data", "warframe-wiki", { sourceUrl: proof.url, sourceRevision: "revid:2834966", locator: proof.locator, recordKey: proof.sha256 })] });
        const opp = project(obs, "current", { quantityMin: null, quantityMax: null, effectiveChance: null,
            publishedResourceRolls: obs.publishedResourceRolls, context: { ...obs, variant: sourceVariant } });
        expect(bind(obs, opp, shipped)).toMatchObject([{ routeId: shipped.id }]);
        expect(bind(obs, opp, { ...shipped, context: { ...shipped.context, variant: sourceLabel } })).toEqual([]);
        expect(bind(obs, opp, { ...shipped, context: { ...shipped.context, tableId: railjackStorageContainerTableId(sourceVariant, 4, "different pool") } })).toEqual([]);
        expect(bind(obs, opp, { ...shipped, chance: { kind: "known", value: .7588, semantics: "independent-roll" } })).toEqual([]);
    });
    it("separates the Wolf Beacon Nitain payout from the ended Wolf encounter", () => {
        const sourceId = "data:resourcebyavatar/wolf-of-saturn-six", beaconId = "items:/Lotus/Types/Restoratives/Consumable/AssassinBaitD";
        const [obs] = preparePassBIndependentOccurrences([occurrence({ sourceId, canonicalId: "items:/Lotus/Types/Items/MiscItems/Alertium",
            dataset: "official_drop_tables", section: "ResourceByAvatar", rawSection: "Resource Drops by Source",
            occurrenceId: "official:ResourceByAvatar:42742", rowIndex: 42742, rawReward: "Nitain Extract",
            parsed: { quantity: 1, baseLabel: "Nitain Extract" }, triggerChance: .05, chance: .0258, chanceSemantics: "enemy_trigger_x_conditional_slot",
        })], OFFICIAL_EVENT_SNAPSHOT);
        const occ = obs!;
        const shipped = route(occ, { sourceKind: "enemy", context: { enemyId: sourceId, variant: "Wolf Beacon summon",
            tableId: "resourceByAvatar/Wolf Of Saturn Six/48fd4309d62c555ba9bd850c1b52668d" },
            prerequisites: [{ kind: "other", id: "activity_assassin_spawn_eligible" }], inputDisposition: "known", inputs: [{ itemId: beaconId, count: 1 }],
            chance: { kind: "conditional", value: .0258, semantics: "table-slot", condition: "Source drop roll",
                trigger: { kind: "known", value: .05, semantics: "independent-roll" } },
            evidence: [evidence("Official Nitain resource drops", "official", { sourceUrl: "https://www.warframe.com/droptables",
                recordKey: OFFICIAL_EVENT_SNAPSHOT, field: "5% resource roll, 2.58% conditional selection" }),
                evidence("external/warframe-drop-data/raw/resourceByAvatar.json", "wfcd", { recordKey: "05b92a3cdb8a2236201f386769bcc82c", field: "chance" })],
        });
        const opp = project(occ, "current");
        expect(bind(occ, opp, shipped)).toEqual([{ routeId: shipped.id, opportunityIds: [opp.opportunityId], kind: "single" }]);
        expect(bind(occ, opp, { ...shipped, inputs: [] })).toEqual([]);
        expect(bind(occ, opp, { ...shipped, context: { ...shipped.context, variant: undefined } })).toEqual([]);
    });
    it("combines categorical slots without merging same-named enemy tables or changing key access", () => {
        const wfcd = "external/warframe-drop-data/raw/";
        const modId = "mods:/Lotus/Upgrades/Mods/Archwing/Suit/ArchwingSuitPowerMaxMod";
        const keyId = "mods:/Lotus/Upgrades/Mods/Warframe/AvatarShieldRechargeRateMod";
        const cases = [
            { id: modId, sourceId: "data:enemymod/reinforced-grineer-storage-container", name: "Auxiliary Power",
                tableId: "enemyModTables/Enemy Mod Drop: Reinforced Grineer Storage Container/23c70f7a1bef3c49ed6fbfdc9a53f073",
                recordKey: "fb22777a0c44b1457f0912f38160d377", rowLabel: "Reinforced Grineer Storage Container", trigger: .1,
                chance: .0553, slotRows: [3, 4], poolId: "23c70f7a1bef3c49ed6fbfdc9a53f073" },
            { id: keyId, sourceId: "data:key/recover-the-orokin-archive", name: "Fast Deflection",
                tableId: "keyRewards/Recover The Orokin Archive/f8a5482637296393dfbff7e75d3a1ff7/A",
                recordKey: "7c1a3ffa8df6d19cd15edd6cdd68752b", rowLabel: "Recover The Orokin Archive", rotation: "A",
                chance: .1518, slotRows: [1, 2] },
        ];
        const fixtures = cases.map(({ id, sourceId, name, tableId, recordKey, rotation, trigger, chance, poolId }) => {
            const enemy = trigger !== undefined;
            const section = enemy ? "ModByAvatar" : "Keys";
            const rawSection = enemy ? "Mod Drops by Source" : "Keys";
            const rows = [0, 1].map(slotIndex => occurrence({ canonicalId: id, sourceId, rawReward: name, section, rawSection,
                occurrenceId: `official:${section}:${slotIndex}`, dataset: "official_drop_tables", slotIndex, slotCount: 2,
                ...(poolId ? { tableFingerprint: "linked-full-pool", sourceTableId: poolId } : {}),
                chance, chanceSemantics: enemy ? "enemy_trigger_x_conditional_slot" : "table_slot", triggerChance: trigger, rotation,
                combinedSlotChances: [chance, chance] }));
            const original = route(rows[0]!, { id: `route:${sourceId}`, sourceKind: enemy ? "enemy" : "mission",
                context: { tableId, rotation, ...(enemy ? { enemyId: sourceId } : {}) }, availability: "unknown",
                chance: enemy ? { kind: "conditional", semantics: "table-slot", value: chance, condition: "Source drop roll",
                    trigger: { kind: "known", semantics: "independent-roll", value: trigger } } : { kind: "known", semantics: "table-slot", value: chance },
                rewardAlias: { value: name, scope: "exact-source", sourceDataset: "Publisher alias", rationale: "Exact named mod",
                    evidence: evidence("Catalog", "public-export", { recordPath: id.slice(5) }) },
                evidence: [evidence(`${wfcd}${enemy ? "enemyModTables" : "keyRewards"}.json`, "wfcd", { recordKey, field: "chance" })],
            });
            return { original, rows };
        });
        const enemy = fixtures[0]!.original;
        const sibling = { ...enemy, id: "route:other-container-table", evidence: [...enemy.evidence], context: {
            ...enemy.context, tableId: "enemyModTables/Reinforced Grineer Storage Container/24f3433d75d640b0c85d3a9013200a2f",
        } };
        const existingRoutes = [...fixtures.map(({ original }) => original), sibling];
        buildVerifiedCatalogSupplementRoutes({ existingRoutes,
            catalogById: Object.fromEntries(cases.map(c => [c.id, { displayName: c.name }])),
            allItemsRaw: [], exportSyndicatesRaw: {}, exportRecipesRaw: {}, officialRows: [], officialSha256: OFFICIAL_EVENT_SNAPSHOT,
            knownSourceIds: new Set(cases.map(c => c.sourceId)) });
        expect(sibling.chance).toMatchObject({ value: .0553 });
        for (const [i, { rows, original }] of fixtures.entries()) {
            const { id, sourceId, tableId, rowLabel, rotation, slotRows, trigger, chance } = cases[i]!;
            const opportunities = rows.map(occ => project(occ, trigger === undefined ? "unknown" : "current"));
            const observations = new Map(rows.map(occ => [occ.occurrenceId, occ]));
            expect(original).toMatchObject({ id: `route:${sourceId}`, quantityMin: 1, quantityMax: 1, availability: "unknown",
                context: { tableId }, chance: { value: chance * 2, semantics: "table-slot",
                    ...(trigger === undefined ? { kind: "known" } : { kind: "conditional", trigger: { value: trigger, semantics: "independent-roll" } }) } });
            expect(original.evidence.filter(e => e.source === "official").map(e => e.locator)).toEqual(slotRows.map(index =>
                [rows[0]!.rawSection, rowLabel, ...(rotation ? [`Rotation ${rotation}`] : []), `row[${index}]`].join(" :: ")));
            expect(bindPassBRouteOpportunities(id, opportunities, observations, existingRoutes, value => value)).toEqual([
                { routeId: original.id, opportunityIds: opportunities.map(opp => opp.opportunityId), kind: "combined_slots" },
            ]);
            expect(bindPassBRouteOpportunities(id, opportunities.slice(0, 1), observations, existingRoutes, value => value)).toEqual([]);
        }
    });

    it("keeps the mid-quest Fornax Chips payout separate from the repeatable bounty", () => {
        const sourceId = "data:bounty/fornax/level-55-60-tau-fornax-docks-bounty";
        const sourceLabel = "Level 55 - 60 Tau Fornax Docks Bounty";
        const canonicalId = "items:/Lotus/Types/Gameplay/TauFornax/Resources/TauFornaxResourceChips";
        const availabilityWindow = "Tau quest — Earn 1,000,000 Chips, then Visit Albrecht";
        const locator = `Tau Fornax Bounty Rewards :: ${sourceLabel} :: Final stage :: row[0]`;
        const excerpt = `${sourceLabel} | Final stage | 270000X Chips — Very Common (100.00%)`;
        const url = "https://wiki.warframe.com/w/Tau_(Quest)?oldid=2836974";
        const ref = { url, revision: 2836974, locator: "Tau (Quest)#Earn_1,000,000_Chips,_then_Visit_Albrecht", sha256: "a".repeat(64) };
        // Share the printed locator and payout numbers so only the independently proved window distinguishes these two rows.
        const normal = occurrence({ occurrenceId: "fornax:normal", canonicalId, sourceId, sourceLabel, stage: "Final stage",
            dataset: "official_drop_tables", section: "TauFornaxBounties", rawReward: "270000X Chips",
            parsed: { quantity: 270000, baseLabel: "Chips" }, chance: 1, chanceSemantics: "table_slot", availability: "current",
            publishedRows: [{ locator, excerpt }] });
        const tutorial = occurrence({ ...normal, occurrenceId: "fornax:tutorial", availabilityWindow, availability: "conditional", primarySources: [ref] });
        const bounty = route(normal, { id: "route:fornax:normal", sourceKind: "mission", repeatability: "repeatable", quantityMin: 270000, quantityMax: 270000,
            context: { bountyTier: sourceLabel, tableId: locator, stageLabel: normal.stage }, chance: { kind: "known", value: 1, semantics: "table-slot" },
            prerequisites: [{ kind: "quest", id: PR.TAU_QUEST }],
            evidence: [evidence("Digital Extremes published drop tables", "official", { locator, field: excerpt, sourceUrl: "https://www.warframe.com/droptables" })] });
        const quest = route(tutorial, { ...bounty, id: "route:fornax:tutorial", sourceId: "data:quest/tau", sourceKind: "quest", repeatability: "one-time",
            context: { ...bounty.context, availabilityWindow }, prerequisites: [], prerequisitesDisposition: "none",
            evidence: [...bounty.evidence, evidence("Warframe Wiki: Tau (Quest)", "warframe-wiki", {
                sourceUrl: ref.url, sourceRevision: `revid:${ref.revision}`, locator: ref.locator, recordKey: ref.sha256,
            })] });
        const first = project(tutorial, "conditional"), repeat = project(normal, "current");
        expect(bind(tutorial, first, bounty, quest)).toMatchObject([{ routeId: quest.id }]);
        expect(bind(normal, repeat, quest, bounty)).toMatchObject([{ routeId: bounty.id }]);
        for (const wrong of [{ ...quest, prerequisites: bounty.prerequisites }, { ...quest, evidence: bounty.evidence },
            { ...quest, repeatability: "repeatable" } as const, { ...quest, context: bounty.context }]) {
            expect(bind(tutorial, first, wrong)).toEqual([]);
        }
        expect(bind(normal, repeat, { ...bounty, repeatability: "one-time" })).toEqual([]);
        expect(bind(normal, repeat, { ...bounty, context: quest.context })).toEqual([]);
    });

    it("distinguishes the equal six-Bane slots on Normal and Steel Path", () => {
        const sourceId = "data:key/kullervos-hold", canonicalId = "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriKullervoDropItem";
        const rows = [4, 5, 6, 6, 7, 8].map((quantity, index) => occurrence({ occurrenceId: `bane:${index}`, canonicalId,
            sourceId, dataset: "official_drop_tables", section: "Keys", rawSection: "Keys",
            rawReward: `${quantity}X Kullervo's Bane`, parsed: { quantity, baseLabel: "Kullervo's Bane" }, chance: index % 3 === 1 ? .4 : .3,
            chanceSemantics: "table_slot" }));
        const [, , normal, steel] = preparePassBIndependentOccurrences(rows, OFFICIAL_EVENT_SNAPSHOT);
        const make = (mode: string, difficulty: string) => route(normal!, { id: `route:bane/${mode}`, sourceKind: "other",
            context: { tableId: `kullervo-hold/${mode}`, difficulty }, quantityMin: 6, quantityMax: 6,
            chance: { kind: "known", value: .3, semantics: "table-slot" }, evidence: [evidence("Warframe Update 33.5: The Seven Crimes of Kullervo", "official")] });
        const normalRoute = make("normal", "Normal"), steelRoute = make("steel-path", "Steel Path");
        expect(bind(normal!, project(normal!, "rotating"), steelRoute, normalRoute)).toMatchObject([{ routeId: normalRoute.id }]);
        expect(bind(steel!, project(steel!, "rotating"), normalRoute)).toEqual([]);
        expect(bind(steel!, project(steel!, "rotating"), normalRoute, steelRoute)).toMatchObject([{ routeId: steelRoute.id }]);
    });

    it("preserves the Wolf Mask's corpus-backed trigger when called with the approved general snapshot", () => {
        const rawReward = "Saturn Six Mask", id = "items:/Lotus/Upgrades/Skins/Events/WolfStalkerMask";
        const enemy = "data:resourcebyavatar/wolf-of-saturn-six";
        const sigil = occurrence({ canonicalId: id, sourceId: "data:sigilbyavatar/wolf-of-saturn-six", sourceLabel: "Wolf Of Saturn Six", rawReward,
            dataset: "official_drop_tables", section: "SigilByAvatar", rawSection: "Sigil Drops by Source", chance: 1, triggerChance: .02,
            chanceSemantics: "enemy_trigger_x_conditional_slot" });
        const approved = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as {
            sha256: string; rows: OfficialRow[];
        };
        const { dropTables } = JSON.parse(readFileSync(".cache/online-acquisition-corpus/de_official/manifest.v1.json", "utf8")) as {
            dropTables: { sha256: string };
        };
        const existing = route(sigil, { sourceId: enemy, sourceKind: "enemy", availability: "unknown", quantityMin: null, quantityMax: null,
            chance: { kind: "unknown", reason: "Legacy source mapping" }, evidence: [evidence("Warframe Wiki: Saturn Six Mask")] });
        const alternatives = buildVerifiedCatalogSupplementRoutes({ existingRoutes: [existing], catalogById: { [id]: { displayName: rawReward } },
            allItemsRaw: [], exportSyndicatesRaw: {}, exportRecipesRaw: {}, officialRows: approved.rows.filter(row => row.sourceId === enemy),
            officialSha256: approved.sha256, knownSourceIds: new Set([enemy]) });
        expect(bind(sigil, project(sigil, "rotating"), existing, ...alternatives)).toMatchObject([{ routeId: existing.id }]);
        expect(existing.evidence).toContainEqual(expect.objectContaining({
            locator: "Sigil Drops by Source#Wolf Of Saturn Six[0]", sourceRevision: `sha256:${dropTables.sha256.slice(0, 12)}`,
        }));
        const flattened = { ...sigil, chance: .02, triggerChance: 1 };
        expect(bind(flattened, project(flattened, "rotating"), existing)).toEqual([]);
    });

    it("extracts Hex KIM date scenes through scoped supplements without requiring full catalog records for unrelated Dagath recipes", () => {
        const scenes = [
            ["/Lotus/Types/Items/MiscItems/CapturaDates/Hex/PhotoboothTileDateAmirOrbitArcade", "Amir's Arcade Date"],
            ["/Lotus/Types/Items/MiscItems/CapturaDates/Hex/PhotoboothTileDateAmirOrbitBar", "Amir's Bar Date"],
            ["/Lotus/Types/Items/MiscItems/CapturaDates/Hex/PhotoboothTileDateAmirOrbitMall", "Amir's Mall Date"],
            ["/Lotus/Types/Items/MiscItems/CapturaDates/Hex/PhotoboothTileDateAmirOrbitPark", "Amir's Park Date"],
            ["/Lotus/Types/Items/MiscItems/CapturaDates/Hex/PhotoboothTileDateAmirOrbitRooftop", "Amir's Rooftop Date"],
        ] as const;
        const dagathBp = "/Lotus/Types/Recipes/WarframeRecipes/DagathBlueprint";
        const catalogById = Object.fromEntries([
            ...scenes.map(([p, name]) => [`items:${p}`, { displayName: name }]),
            [`items:${dagathBp}`, { displayName: "Dagath Blueprint" }],
        ]);
        const allItemsRaw = scenes.map(([uniqueName, name]) => ({
            uniqueName, name, codexSecret: false, description: "Relive the memory of a date with Amir.",
        }));
        const exportRecipesRaw = {
            [dagathBp]: { resultType: "/Lotus/Powersuits/Dagath/Dagath", excludeFromMarket: true, creditsCost: 15000, buildPrice: 25000, buildTime: 259200 },
        };
        const added = buildVerifiedCatalogSupplementRoutes({
            existingRoutes: [], catalogById, allItemsRaw, exportSyndicatesRaw: {}, exportRecipesRaw,
            officialRows: [], officialSha256: OFFICIAL_EVENT_SNAPSHOT,
            knownSourceIds: new Set(["data:kim/date-scene/amir", "data:dojo/dagaths-hollow"]),
        });
        expect(added.filter(r => r.sourceId === "data:kim/date-scene/amir")).toHaveLength(5);
        expect(added.some(r => r.sourceId === "data:dojo/dagaths-hollow")).toBe(false);
    });

    it("binds the unrefinable Eterna opening only with its exact consumption and correction evidence", () => {
        const row = occurrence({ sourceId: ETERNA, section: "Relics", dataset: "official_drop_tables", refinement: "intact", rawReward: "Khra",
            chance: .095, chanceSemantics: "table_slot", canonicalId: "mods:/Lotus/Upgrades/Mods/Immortal/ImmortalEightMod" });
        const [proof] = preparePassBIndependentOccurrences([row], OFFICIAL_EVENT_SNAPSHOT);
        const relic = "items:/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmniA";
        const opening = route(row, { sourceKind: "relic", context: { baseRelicId: relic, refinement: "unrefinable" },
            chance: { kind: "known", value: .125, semantics: "table-slot" }, inputs: [{ itemId: relic, count: 1 }], inputDisposition: "known",
            prerequisites: [{ kind: "other", id: "activity/void-fissure" }], evidence: [eternaEvidence] });
        const opp = project(proof!, "current");
        expect(bind(proof!, opp, opening)).toMatchObject([{ routeId: opening.id }]);
        expect(bind(proof!, opp, { ...opening, evidence: [] })).toEqual([]);
        expect(bind(proof!, opp, { ...opening, inputs: [] })).toEqual([]);
    });

    it("does not substitute another Junction with the same destination or payout", () => {
        const rawReward = "/Lotus/StoreItems/Weapons/Tenno/Pistol/AutoPistol";
        const row = occurrence({ canonicalId: "items:/Lotus/Weapons/Tenno/Pistol/AutoPistol", rawReward, sourceId: "EarthToVenusJunction",
            dataset: "public_export_regions", section: "JunctionRewards", rawSection: "ExportRegions.json#missionReward.items", gameMode: "MT_JUNCTION" });
        const junction = route(row, { sourceId: "data:junction/venus-mercury", quantityMin: 1, quantityMax: 1,
            context: { locationLabel: "Venus Junction", availabilityWindow: "One-time Junction completion" },
            prerequisites: [{ kind: "node", id: PR.JUNCTION_VENUS_EARTH }],
            evidence: [evidence("Warframe Update 39: Junction completion rewards", "official", { sourceUrl: "https://www.warframe.com/en/patch-notes/pc/39-0-0" })] });
        expect(bind(row, project(row, "current"), junction)).toMatchObject([{ routeId: junction.id }]);
        const wrongNode = { ...row, sourceId: "MarsToVenusJunction" };
        expect(bind(wrongNode, project(wrongNode, "current"), junction)).toEqual([]);
        expect(bind(row, project(row, "current"), { ...junction, prerequisites: [] })).toEqual([]);
    });

    it("only canonicalizes the Perita payout when the counted node and reward are exact", () => {
        const rawReward = "/Lotus/Types/Gameplay/Tau/Resources/TwelveBossResourceDactolystItem";
        const nodeId = "data:node/dark-refractory-deimos/recall-dactolyst";
        const exported = occurrence({ occurrenceId: "perita:export", canonicalId: "items:" + rawReward, rawReward,
            sourceId: "SolNode251", sourceLabel: "Dark Refractory, Deimos / Recall: Dactolyst", gameMode: "MT_TAU_WAR",
            dataset: "public_export_regions", section: "RegionMissionRewards", rawSection: "ExportRegions.json#missionReward.countedItems",
            parsed: { quantity: 10, baseLabel: rawReward } });
        const published = occurrence({ occurrenceId: "perita:published", canonicalId: exported.canonicalId, sourceId: nodeId, gameMode: "The Perita Rebellion",
            dataset: "official_drop_tables", section: "Missions", rawSection: "Missions", rotation: "B", rawReward: "Ren Hypercore", chanceSemantics: "table_slot" });
        const [, slot] = preparePassBIndependentOccurrences([exported, published], OFFICIAL_EVENT_SNAPSHOT);
        const exact = route(exported, { sourceId: nodeId, sourceKind: "mission", quantityMin: 10, quantityMax: 10,
            chance: { kind: "known", value: 1, semantics: "table-slot" }, context: { nodeId, gameMode: "The Perita Rebellion", rotation: "B", isEvent: false },
            evidence: [evidence("Warframe Public Export: ExportRegions.json", "public-export", { recordKey: "SolNode251",
                recordPath: rawReward, locator: "ExportRegions.json#SolNode251.missionReward.countedItems[0]" })] });
        expect(bind(exported, project(exported, "current"), exact)).toMatchObject([{ routeId: exact.id }]);
        expect(bind(slot!, project(slot!, "current"), exact)).toMatchObject([{ routeId: exact.id }]);
        expect(bind(exported, project(exported, "current"), { ...exact, context: { ...exact.context, rotation: "A" } })).toEqual([]);
    });

    it("keeps a Hades completion reward separate from its consumed entry fee", () => {
        const rawReward = "/Lotus/Types/Items/Events/AmbulasDataFragment";
        const id = `items:${rawReward}`;
        const row = occurrence({ canonicalId: id, sourceId: "SolNode51", sourceLabel: "Pluto / Hades", rawReward, gameMode: "MT_ASSASSINATION",
            dataset: "public_export_regions", section: "RegionMissionRewards", rawSection: "ExportRegions.json#missionReward.countedItems",
            parsed: { quantity: 3, baseLabel: rawReward }, entryFee: { itemPath: rawReward, canonicalItemId: id, count: 5, consumed: true } });
        const nodeId = "data:node/pluto/hades";
        const payout = route(row, { sourceId: nodeId, sourceKind: "mission", quantityMin: 3, quantityMax: 3,
            context: { nodeId, gameMode: "Assassination" }, inputs: [{ itemId: id, count: 5 }], inputDisposition: "known",
            evidence: [evidence("Warframe Public Export: ExportRegions.json", "public-export", { recordKey: row.sourceId,
                recordPath: rawReward, locator: "ExportRegions.json#SolNode51.missionReward.countedItems[0]" })] });
        const opp = project(row, "current", { prerequisites: [{ kind: "item_consumed", targetId: id, minimum: 5, consumed: true, note: "Entry fee" }] });
        expect(bind(row, opp, payout)).toMatchObject([{ routeId: payout.id }]);
        expect(bind(row, opp, { ...payout, inputs: [{ itemId: id, count: 3 }] })).toEqual([]);
        expect(bind(row, opp, { ...payout, context: { ...payout.context, nodeId: "data:node/pluto/outer-terminus" } })).toEqual([]);
    });

    it("bridges AmirFablesOffers across data:vendor/hollvania/the-hex and data:vendor/hollvania/amir with exact pinned proof", () => {
        const canonicalId = "items:/Lotus/Types/Items/PhotoBooth/Vania/PhotoboothTileMallHubTennoProtoRelayBase";
        const sha256 = "907733775d73cf05f7935e7790b2b2ab1712f974c67d3e9c8715b253089fc59c";
        const line = "DominionOfHöllvandeimScene.png|[[Captura|Dominion of Höllvandeim Scene]]<br / >{{sc|25,000}}";
        const excerpt = `After opening Höllvandeim in the [[Höllvania Central Mall]], Amir sells items that were previously available from [[Nightwave/Nora's Mix Volume 8|Nightwave: Nora's Mix Volume 8]], as well as various [[Fables & Frontiers]]-themed [[Glyph]]s and [[Decorations]].\n${line}`;
        const obs = occurrence({
            occurrenceId: "wiki:AmirFablesOffers:test",
            canonicalId, section: "AmirFablesOffers", sourceId: "data:vendor/hollvania/the-hex", sourceLabel: "Amir Beckett",
            sourceLocation: "Amir Beckett, Höllvania Central Mall", rawReward: "Dominion of Höllvandeim Scene",
            chance: 1, chanceSemantics: "vendor_offer", availability: "current", prerequisiteIds: [PR.THE_HEX],
            costs: [{ kind: "standing", currencyOrItemId: "currency:standing/the-hex", rawLabel: "Hex Standing", amount: 25_000, consumed: true }],
            primarySources: [{ url: "https://wiki.warframe.com/w/Amir?oldid=2836983", revision: 2836983, sha256,
                locator: "Amir#Fables_&_Frontiers_Store", excerpt }],
        });
        const expected = project(obs, "current", { prerequisites: [{ kind: "quest_or_unlock", targetId: PR.THE_HEX, minimum: 1, consumed: false, note: "Quest" }] });
        const shipped = route(obs, {
            id: "route:amir-fables-scene", sourceId: "data:vendor/hollvania/amir", sourceKind: "vendor",
            context: { vendorId: "data:vendor/hollvania/amir", locationLabel: "Amir Beckett, Höllvania Central Mall" },
            costsDisposition: "known", costs: [{ currencyId: "currency:standing/the-hex", amount: 25_000 }],
            prerequisites: [{ kind: "quest", id: PR.THE_HEX }],
            evidence: [evidence("Warframe Wiki: Amir", "warframe-wiki", {
                sourceUrl: "https://wiki.warframe.com/w/Amir?oldid=2836983", sourceRevision: "revid:2836983",
                locator: "Amir#Fables_&_Frontiers_Store", field: line,
            })],
        });
        expect(bind(obs, expected, shipped)).toEqual([{ routeId: shipped.id, opportunityIds: [expected.opportunityId], kind: "single" }]);
        expect(bind(obs, expected, { ...shipped, evidence: [{ ...shipped.evidence[0]!, recordKey: sha256, field: excerpt }] }))
            .toEqual([{ routeId: shipped.id, opportunityIds: [expected.opportunityId], kind: "single" }]);
        expect(bind(obs, expected, { ...shipped, costs: [{ currencyId: "currency:standing/the-hex", amount: 5_000 }] })).toEqual([]);
        expect(bind(obs, expected, { ...shipped, evidence: [{ ...shipped.evidence[0]!, recordKey: "0".repeat(64) }] })).toEqual([]);
        expect(bind(obs, expected, { ...shipped, sourceId: "data:vendor/hollvania/flare", context: { ...shipped.context, vendorId: "data:vendor/hollvania/flare" } })).toEqual([]);
    });

    it("keeps GrandmotherDocumentedOffers strict on Update 40 unknown-quantity/cost offers and rejects unpinned daily cadence/qty", () => {
        const canonicalId = "items:/Lotus/Types/Items/ShipDecos/Props/LisetPropOrbStone";
        const patchSource = {
            url: "https://forums.warframe.com/topic/1470920-update-40-the-vallis-undermind/",
            revision: "patch-notes/pc/40-0-0",
            sha256: "e5ec3f55e52585a70dc5ff59daa8193e9452f0246c037272f2d1fa846b889d40",
            locator: "Update 40: The Vallis Undermind#Decoration Vendors",
            excerpt: "Grandmother in the Necralisk:\nVitrific Outcrop Decoration and Orokin Tree Planter",
        };
        const obs = occurrence({
            occurrenceId: "wiki:GrandmotherDocumentedOffers:test",
            canonicalId, section: "GrandmotherDocumentedOffers", sourceId: "data:vendor/deimos/grandmother",
            sourceLabel: "Grandmother", sourceLocation: "Necralisk", rawReward: "Vitrific Outcrop Decoration",
            chance: 1, chanceSemantics: "vendor_offer", costsDisposition: "unknown", unknownQuantity: true,
            prerequisiteIds: [PR.HEART_OF_DEIMOS], patchSource,
        });
        const expected = project(obs, "current", {
            quantityMin: null, quantityMax: null, costsDisposition: "unknown",
            prerequisites: [{ kind: "quest_or_unlock", targetId: PR.HEART_OF_DEIMOS, minimum: 1, consumed: false, note: "Quest" }],
        });
        const exactUpdate40 = route(obs, {
            id: "route:verified-primary-payout/orbstone", sourceKind: "vendor",
            context: { vendorId: "data:vendor/deimos/grandmother", locationLabel: "Necralisk" },
            quantityMin: null, quantityMax: null, costsDisposition: "unknown", costs: [],
            prerequisites: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }],
            evidence: [evidence("Update 40: The Vallis Undermind", "official", {
                sourceUrl: patchSource.url, sourceRevision: patchSource.revision,
                locator: patchSource.locator, recordKey: patchSource.sha256, field: patchSource.excerpt,
            })],
        });
        const unpinnedDaily = route(obs, {
            id: "route:grandmother-daily-orbstone", sourceKind: "vendor",
            context: {
                vendorId: "data:vendor/deimos/grandmother", rotation: "Daily",
                locationLabel: "Buy from Grandmother (Necralisk)",
                variant: "Randomized price: 5–20 Entrati Tokens across up to two types",
                availabilityWindow: "Daily rotation",
            },
            quantityMin: 1, quantityMax: 1, costsDisposition: "partially-known", costs: [],
            prerequisites: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }],
            evidence: [...exactUpdate40.evidence],
        });
        expect(bind(obs, expected, exactUpdate40)).toEqual([{ routeId: exactUpdate40.id, opportunityIds: [expected.opportunityId], kind: "single" }]);
        expect(bind(obs, expected, unpinnedDaily)).toEqual([]);
        expect(bind(obs, expected, exactUpdate40, unpinnedDaily)).toEqual([{ routeId: exactUpdate40.id, opportunityIds: [expected.opportunityId], kind: "single" }]);
    });

    it("bridges CommunityCampaignPayouts for Bombyx Syandana to the retired Level Up for St. Jude 2026 campaign route", () => {
        const wiki = {
            url: "https://wiki.warframe.com/w/Bombyx_Syandana?oldid=2805615", revision: 2805615,
            sha256: "e9da7f8927cb0f47d6ec801c5ea5c3ab18f2f9cfc079a70027e010f01bba2581",
            locator: "Bombyx Syandana#Acquisition",
            excerpt: "Available for a limited time as part of the Level Up for St. Jude 2026 Childhood Cancer Awareness Month campaign.",
        };
        const observed = occurrence({
            occurrenceId: "wiki:CommunityCampaignPayouts:test",
            canonicalId: "items:/Lotus/Upgrades/Skins/Scarves/TennoAngleCapeScarf",
            section: "CommunityCampaignPayouts", sourceId: "data:event/level-up-for-st-jude-2026",
            sourceLabel: "Level Up for St. Jude 2026", rawReward: "Bombyx Syandana",
            isEvent: true, availability: "conditional", availabilityWindow: "Level Up for St. Jude 2026",
            primarySources: [wiki],
        });
        const [closed] = preparePassBIndependentOccurrences([observed], OFFICIAL_EVENT_SNAPSHOT);
        const closure = ST_JUDE_2026_TILTIFY_CLOSURE;
        expect(closed).toMatchObject({ availability: "retired", patchSource: {
            url: closure.url, revision: closure.revision, sha256: closure.sha256, locator: closure.locator,
            excerpt: expect.stringContaining("This reward is no longer available."),
        } });
        const expected = project(closed!, "retired");
        const wikiEvidence = evidence("Warframe Wiki: Bombyx Syandana", "warframe-wiki", {
            sourceUrl: wiki.url, sourceRevision: `revid:${wiki.revision}`, recordKey: wiki.sha256, locator: wiki.locator, field: wiki.excerpt,
        });
        const shipped = route(closed!, {
            id: "route:st-jude-bombyx", sourceKind: "event", availability: "retired", repeatability: "event-limited",
            context: { isEvent: true, availabilityWindow: "September 2026 campaign ended" },
            evidence: [wikiEvidence, evidence(closure.title, "official", {
                sourceUrl: closure.url, sourceRevision: closure.revision, recordKey: closure.sha256,
                locator: closure.locator, field: closure.excerpt,
            })],
        });
        expect(bind(closed!, expected, shipped)).toEqual([{ routeId: shipped.id, opportunityIds: [expected.opportunityId], kind: "single" }]);
        expect(bind(observed, project(observed, "conditional"), shipped)).toEqual([]);
        expect(bind(closed!, expected, { ...shipped, availability: "available" })).toEqual([]);
        expect(bind(closed!, expected, { ...shipped, evidence: [wikiEvidence] })).toEqual([]);
    });

    it("binds pinned activity sections with exact source, tier, quantity, gate, and availability alignment", () => {
        interface PinnedTestSource {
            url: string;
            revision: number;
            sha256: string;
            locator: string;
            excerpt: string;
        }
        const pin = (title: string, locator: string, excerpt: string): PinnedTestSource => ({
            url: `https://wiki.warframe.com/w/${title}?oldid=2836788`, revision: 2836788,
            sha256: "71a01a45e0a2f6ddc4d41b399123a566a407c54412f779415b828407fb81843e", locator, excerpt,
        });
        const pinEv = (ref: PinnedTestSource) => evidence("Warframe Wiki", "warframe-wiki", {
            sourceUrl: ref.url, sourceRevision: `revid:${ref.revision}`, locator: ref.locator, recordKey: ref.sha256, field: ref.excerpt,
        });

        // KuvaHarvestRewards (Kuva Siphon: Pass A current vs classifyRouteAvailability rotational)
        const kuvaPin = pin("Kuva_(Resource)", "Kuva (Resource)#Mission_Sources", "**'''Kuva Siphon''' awards 1,100-1,400.");
        const kuvaObs = occurrence({
            occurrenceId: "wiki:KuvaHarvestRewards:siphon", canonicalId: "items:/Lotus/Types/Items/MiscItems/Kuva",
            section: "KuvaHarvestRewards", sourceId: "data:activity/kuva-siphon", rawReward: "Kuva",
            stage: "Successfully harvest a Kuva Siphon (yield varies)", availability: "current",
            parsed: { quantity: 1100, quantityMax: 1400, baseLabel: "Kuva" },
            prerequisiteIds: [PR.WAR_WITHIN, PR.MR_5], primarySources: [kuvaPin],
        });
        const kuvaOpp = project(kuvaObs, "current", {
            prerequisites: [
                { kind: "quest_or_unlock", targetId: PR.WAR_WITHIN, minimum: 1, consumed: false, note: "Quest" },
                { kind: "quest_or_unlock", targetId: PR.MR_5, minimum: 1, consumed: false, note: "MR 5" },
            ],
        });
        const kuvaRoute = route(kuvaObs, {
            id: "route:kuva-siphon", sourceKind: "mission", quantityMin: 1100, quantityMax: 1400,
            context: { stageLabel: kuvaObs.stage },
            prerequisites: [{ kind: "quest", id: PR.WAR_WITHIN }, { kind: "mastery", id: PR.MR_5, minimum: 5 }],
            evidence: [pinEv(kuvaPin)],
        });
        expect(bind(kuvaObs, kuvaOpp, kuvaRoute)).toEqual([{ routeId: kuvaRoute.id, opportunityIds: [kuvaOpp.opportunityId], kind: "single" }]);
        expect(bind(kuvaObs, kuvaOpp, { ...kuvaRoute, evidence: [] })).toEqual([]);
        expect(bind(kuvaObs, kuvaOpp, { ...kuvaRoute, quantityMin: 200, quantityMax: 200 })).toEqual([]);

        // BreakNarmerChallengeStock (Pass A rotating + unknownQuantity vs classifyRouteAvailability permanent)
        const kahlPin = pin("Stock", "Stock#Acquisition", "Up to 105 Stock across weekly challenges.");
        const kahlObs = occurrence({
            occurrenceId: "wiki:BreakNarmerChallengeStock:1", canonicalId: "items:/Lotus/Types/Items/MiscItems/KahlCreds",
            section: "BreakNarmerChallengeStock", sourceId: "data:activity/kahl-garrison/break-narmer",
            sourceLocation: "Kahl's Garrison, Drifter's Camp", gameMode: "Break Narmer",
            stage: "Complete weekly Break Narmer mission challenges", availability: "rotating",
            availabilityWindow: "Up to 105 Stock across the weekly bonus challenges", unknownQuantity: true,
            rawReward: "Stock", prerequisiteIds: [PR.VEILBREAKER], primarySources: [kahlPin],
        });
        const kahlOpp = project(kahlObs, "rotating", {
            quantityMin: null, quantityMax: null,
            prerequisites: [{ kind: "quest_or_unlock", targetId: PR.VEILBREAKER, minimum: 1, consumed: false, note: "Quest" }],
        });
        const kahlRoute = route(kahlObs, {
            id: "route:break-narmer-stock", sourceKind: "mission", quantityMin: null, quantityMax: null,
            context: { stageLabel: kahlObs.stage, gameMode: "Break Narmer", locationLabel: kahlObs.sourceLocation, availabilityWindow: kahlObs.availabilityWindow },
            prerequisites: [{ kind: "quest", id: PR.VEILBREAKER }],
            evidence: [pinEv(kahlPin), evidence("Warframe Update 32: Veilbreaker", "official")],
        });
        expect(bind(kahlObs, kahlOpp, kahlRoute)).toEqual([{ routeId: kahlRoute.id, opportunityIds: [kahlOpp.opportunityId], kind: "single" }]);
        expect(bind(kahlObs, kahlOpp, { ...kahlRoute, quantityMin: 15, quantityMax: 105 })).toEqual([]);

        // LandingCraftAirSupportUnlocks (Nightwave landing craft: data:landing-craft/nightwave)
        const nwPin = pin("Nightwave_(Landing_Craft)", "Nightwave (Landing Craft)#Lead", "Dreamers air support");
        const nwObs = occurrence({
            occurrenceId: "wiki:LandingCraftAirSupportUnlocks:nw", canonicalId: "items:/Lotus/Types/Restoratives/LisetStun",
            section: "LandingCraftAirSupportUnlocks", sourceId: "data:landing-craft/nightwave",
            stage: "Own the Nightwave landing craft", availability: "current", rawReward: "Dreamers", primarySources: [nwPin],
        });
        const nwOpp = project(nwObs, "current");
        const nwRoute = route(nwObs, { id: "route:liset-stun", sourceKind: "other", context: { stageLabel: nwObs.stage }, evidence: [pinEv(nwPin)] });
        expect(bind(nwObs, nwOpp, nwRoute)).toEqual([{ routeId: nwRoute.id, opportunityIds: [nwOpp.opportunityId], kind: "single" }]);

        // Multi-tier 1-to-1 separation (QuinnBountyQuills Normal vs Steel Path)
        const quinnPin = pin("Voidplume_Quill", "Voidplume Quill#Acquisition", "1-5 Normal / 2-8 Steel Path");
        const quinnNormal = occurrence({
            occurrenceId: "wiki:QuinnBountyQuills:normal", canonicalId: "items:/Lotus/Types/Gameplay/Zariman/Resources/ZarimanDogTagBounty",
            section: "QuinnBountyQuills", sourceId: "data:zariman/quinn-bounties", sourceVariant: "Normal",
            stage: "Complete a Quinn bounty; quantity depends on tier", availability: "current",
            rawReward: "Voidplume Quill", parsed: { quantity: 1, quantityMax: 5, baseLabel: "Voidplume Quill" },
            prerequisiteIds: [PR.ANGELS_ZARIMAN], primarySources: [quinnPin],
        });
        const quinnSteel = occurrence({
            ...quinnNormal, occurrenceId: "wiki:QuinnBountyQuills:sp", sourceVariant: "Steel Path",
            parsed: { quantity: 2, quantityMax: 8, baseLabel: "Voidplume Quill" },
            prerequisiteIds: [PR.ANGELS_ZARIMAN, PR.ACTIVITY_STEEL_PATH],
        });
        const normalOpp = project(quinnNormal, "current", {
            prerequisites: [{ kind: "quest_or_unlock", targetId: PR.ANGELS_ZARIMAN, minimum: 1, consumed: false, note: "Quest" }],
        });
        const steelOpp = project(quinnSteel, "current", {
            prerequisites: [
                { kind: "quest_or_unlock", targetId: PR.ANGELS_ZARIMAN, minimum: 1, consumed: false, note: "Quest" },
                { kind: "quest_or_unlock", targetId: PR.ACTIVITY_STEEL_PATH, minimum: 1, consumed: false, note: "SP" },
            ],
        });
        const rNormal = route(quinnNormal, {
            id: "route:quinn-normal", sourceKind: "other", quantityMin: 1, quantityMax: 5,
            context: { stageLabel: quinnNormal.stage, variant: "Normal" },
            prerequisites: [{ kind: "quest", id: PR.ANGELS_ZARIMAN }], evidence: [pinEv(quinnPin)],
        });
        const rSteel = route(quinnSteel, {
            id: "route:quinn-sp", sourceKind: "other", quantityMin: 2, quantityMax: 8,
            context: { stageLabel: quinnSteel.stage, variant: "Steel Path" },
            prerequisites: [{ kind: "quest", id: PR.ANGELS_ZARIMAN }, { kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH }],
            evidence: [pinEv(quinnPin)],
        });
        expect(bindPassBRouteOpportunities(
            quinnNormal.canonicalId!, [normalOpp, steelOpp],
            new Map([[quinnNormal.occurrenceId, quinnNormal], [quinnSteel.occurrenceId, quinnSteel]]),
            [rNormal, rSteel], id => id,
        )).toEqual([
            { routeId: rNormal.id, opportunityIds: [normalOpp.opportunityId], kind: "single" },
            { routeId: rSteel.id, opportunityIds: [steelOpp.opportunityId], kind: "single" },
        ]);

        // GarnetCompletionRewards (Normal 5 vs Steel Path 10 Distilled Lashali)
        const garnetPatch = {
            url: "https://forums.warframe.com/topic/1534598-update-45-tau/",
            revision: "patch-notes/pc/45-0-0",
            sha256: "e5ec3f55e52585a70dc5ff59daa8193e9452f0246c037272f2d1fa846b889d40",
            locator: "Update 45: Tau#Garnet: Assassination",
            excerpt: "Guaranteed rewards for defeating the Ancient Thumper include:\n5 Distilled Lashali (10 on Steel Path)",
        };
        const garnetNormal = occurrence({
            occurrenceId: "wiki:GarnetCompletionRewards:normal", canonicalId: "items:/Lotus/Types/Gameplay/TauPerita/Resources/TauPeritaResourceUncommon",
            section: "GarnetCompletionRewards", sourceId: "data:node/perita/garnet", sourceNodeId: "data:node/perita/garnet",
            sourceLocation: "Garnet, Perita", gameMode: "Assassination", rawReward: "Distilled Lashali",
            parsed: { quantity: 5, baseLabel: "Distilled Lashali" }, availability: "current", isEvent: false,
            prerequisiteIds: [PR.TAU_QUEST], patchSource: garnetPatch,
        });
        const garnetSteel = occurrence({
            ...garnetNormal, occurrenceId: "wiki:GarnetCompletionRewards:sp",
            parsed: { quantity: 10, baseLabel: "Distilled Lashali" },
            prerequisiteIds: [PR.TAU_QUEST, PR.ACTIVITY_STEEL_PATH],
        });
        const garnetNormalOpp = project(garnetNormal, "current", {
            prerequisites: [{ kind: "quest_or_unlock", targetId: PR.TAU_QUEST, minimum: 1, consumed: false, note: "Quest" }],
        });
        const garnetSteelOpp = project(garnetSteel, "current", {
            prerequisites: [
                { kind: "quest_or_unlock", targetId: PR.TAU_QUEST, minimum: 1, consumed: false, note: "Quest" },
                { kind: "quest_or_unlock", targetId: PR.ACTIVITY_STEEL_PATH, minimum: 1, consumed: false, note: "SP" },
            ],
        });
        const garnetEv = evidence("Warframe Update 45: Tau", "official", { sourceUrl: "https://www.warframe.com/en/patch-notes/pc/45-0-0" });
        const rGarnetNormal = route(garnetNormal, {
            id: "route:garnet-normal", sourceKind: "mission", quantityMin: 5, quantityMax: 5,
            context: { nodeId: "data:node/perita/garnet", gameMode: "Assassination", isEvent: false, locationLabel: "Garnet, Perita", difficulty: "Normal" },
            prerequisites: [{ kind: "quest", id: PR.TAU_QUEST }], evidence: [garnetEv],
        });
        const rGarnetSteel = route(garnetSteel, {
            id: "route:garnet-sp", sourceKind: "mission", quantityMin: 10, quantityMax: 10,
            context: { nodeId: "data:node/perita/garnet", gameMode: "Assassination", isEvent: false, locationLabel: "Garnet, Perita", difficulty: "Steel Path" },
            prerequisites: [{ kind: "quest", id: PR.TAU_QUEST }, { kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH }], evidence: [garnetEv],
        });
        expect(bindPassBRouteOpportunities(
            garnetNormal.canonicalId!, [garnetNormalOpp, garnetSteelOpp],
            new Map([[garnetNormal.occurrenceId, garnetNormal], [garnetSteel.occurrenceId, garnetSteel]]),
            [rGarnetNormal, rGarnetSteel], id => id,
        )).toEqual([
            { routeId: rGarnetNormal.id, opportunityIds: [garnetNormalOpp.opportunityId], kind: "single" },
            { routeId: rGarnetSteel.id, opportunityIds: [garnetSteelOpp.opportunityId], kind: "single" },
        ]);
    });
});
