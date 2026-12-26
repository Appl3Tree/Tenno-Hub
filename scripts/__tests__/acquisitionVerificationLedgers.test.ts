import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";

import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { isDeclaredQuarantinedHoldPath } from "../../src/domain/catalog/unreleasedCatalogRecords";
import { PR } from "../../src/domain/ids/prereqIds";
import { WIKI_VENDOR_MODULE, type WikiVendorTable } from "../../src/domain/items/wikiVendorOfferFacts";
import { loadOnlineAcquisitionCorpus } from "../lib/onlineAcquisitionCorpus";
import {
    DECISIONS_LEDGER_PATH,
    DEV_SUMMARY_OUTPUT_PATH,
    ENTRIES_LEDGER_PATH,
    MANDATORY_PROVIDERS,
    OPPORTUNITIES_LEDGER_PATH,
    SOURCE_CHECKS_LEDGER_PATH,
    VERIFICATION_REPORT_PATH,
    buildAcquisitionVerificationLedgers,
    type DecisionRecord,
    type LedgerEntryRecord,
    type LedgerSourceCheckStatus,
    type OpportunityRecord,
    type SourceCheckRecord,
    type VerificationReportV1,
} from "../buildAcquisitionVerificationLedgers";
import {
    getAcquisitionDashboardBadgeCount,
    type AcquisitionVerificationDevSummary,
} from "../../src/dev/acquisitionVerificationModel";
import {
    INDEPENDENT_INVENTORY_OUTPUT_PATH,
    createCatalogResolverContext,
    enumeratePrimaryWikiVendorAndCitrineOccurrences,
    type IndependentSourcesToItemsInventory,
} from "../buildIndependentSourcesToItemsInventory";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, "../..");

const VALID_CHECK_STATUSES: Readonly<Record<LedgerSourceCheckStatus, true>> = {
    supports: true,
    contradicts: true,
    historical_only: true,
    searched_no_match: true,
    outside_scope: true,
    missing_article: true,
    access_failed: true,
};

const VALID_OPPORTUNITY_PROVIDERS: Readonly<Record<string, true>> = {
    de_official: true,
    de_patch_notes: true,
    public_export: true,
    warframe_wiki: true,
    fandom_wiki: true,
};

const FORBIDDEN_CIRCULAR_URL_RE =
    /github\.com\/Appl3Tree\/Tenno-Hub|overframe\.gg|alecaframe|warplantool\.com/i;

it("rejects only exact cross-NPC Ostron previews and keeps the pinned Baro payout quantity and prices", () => {
    const corpus = loadOnlineAcquisitionCorpus(path.join(REPO_ROOT, ".cache/online-acquisition-corpus"));
    const wikiVendorModule = corpus.getLuaModule("warframe_wiki", WIKI_VENDOR_MODULE);
    const wikiVendorsData = corpus.getParsedLuaModule<{ Vendors: Record<string, WikiVendorTable> }>("warframe_wiki", WIKI_VENDOR_MODULE)!.Vendors;
    const wikiBaroModule = corpus.getLuaModule("warframe_wiki", "Module:Baro/data");
    const baro = corpus.getParsedLuaModule<{ Items: Record<string, unknown> }>("warframe_wiki", "Module:Baro/data")!;
    const fireworks = "10 x Ki'Teer Fireworks";
    const resolver = createCatalogResolverContext({
        catalog: FULL_CATALOG, dict: {}, exportRecipes: {}, exportBoosterPacks: {}, exportCustoms: {}, exportFlavour: {},
        publicExportItemMaps: [], namedMods: new Map(),
    });
    const offer = { item: "Murkray Bait", standing: 200 };
    const hok = "Ostron (Hok), Visitor";
    const suumbaat = "Ostron (Old Man Suumbaat), Visitor";
    const haiLuk = "Ostron (Fisher Hai-Luk), Visitor";
    const rows = enumeratePrimaryWikiVendorAndCitrineOccurrences({
        wikiVendorModule, wikiVendorsData, wikiBaroModule, wikiBaroData: { Items: { [fireworks]: baro.Items[fireworks] } },
        exportRecipes: {}, resolver, wfcdRelicsRaw: [], wfcdSyndicatesRaw: { syndicates: { Ostron: [
            { ...offer, place: hok }, { ...offer, place: suumbaat }, { ...offer, place: haiLuk },
            { ...offer, place: hok, standing: 201 }, { ...offer, place: hok, cost: 300 },
            { ...offer, place: "Ostron (Hok), Kin" }, { item: "Twilight Bait", standing: 100, place: "Ostron (Hok), Offworlder" },
            { item: "Luminous Dye", standing: 100, place: "Ostron (Hok), Neutral" },
            { item: "Luminous Dye(Hai-Luk)", standing: 100, place: "Ostron (Fisher Hai-Luk), Neutral" },
        ] } },
    });
    const baitId = "items:/Lotus/Types/Game/FishBait/BothRareFishBaitAItem";
    const owner = rows.find(row => row.canonicalId === baitId && row.wikiVendorOffer?.vendorKey === "Fisher Hai-Luk");
    expect(owner).toMatchObject({ rankRequired: 2, standingCost: 200, wikiVendorOffer: {
        revision: 2834596, url: "https://wiki.warframe.com/w/Module:Vendors/data?oldid=2834596",
    } });
    const dye = rows.find(row => row.rawReward === "Luminous Dye" && row.wikiVendorOffer?.vendorKey === "Fisher Hai-Luk");
    expect(rows.filter(row => row.duplicateOfOccurrenceId).map(row => [row.stage, row.duplicateOfOccurrenceId])).toEqual([
        [hok, owner!.occurrenceId], [suumbaat, owner!.occurrenceId], ["Ostron (Hok), Neutral", dye!.occurrenceId],
    ]);
    expect(rows.filter(row => row.section === "WfcdSyndicates" && !row.duplicateOfOccurrenceId)
        .map(row => [row.rawReward, row.stage, row.standingCost])).toEqual([
        [offer.item, haiLuk, 200], [offer.item, hok, 201], [offer.item, hok, 200], [offer.item, "Ostron (Hok), Kin", 200],
        ["Twilight Bait", "Ostron (Hok), Offworlder", 100],
        ["Luminous Dye(Hai-Luk)", "Ostron (Fisher Hai-Luk), Neutral", 100],
    ]);
    expect(rows.find(row => row.section === "BaroVoidTrader" && row.rawReward === fireworks)).toMatchObject({
        parsed: { quantity: 10, baseLabel: "Ki'Teer Fireworks" },
        costs: [
            { currencyOrItemId: "items:/Lotus/Types/Items/MiscItems/PrimeBucks", amount: 50, consumed: true },
            { currencyOrItemId: "currency:credits", amount: 100_000, consumed: true },
        ],
        primarySources: [{ revision: 2829606, url: "https://wiki.warframe.com/w/Module:Baro/data?oldid=2829606",
            locator: `Module:Baro/data#Items[${fireworks}]`, sha256: "d238cdc0fd8a876c497b823e42a0d2f7a0b74d73453deae590291e158143ac67" }],
    });
});

describe("Three-Source Auditable Verification Ledgers (Sections 5, 6, 10, 11)", () => {
    let entriesDoc: { schemaVersion: number; count: number; entries: LedgerEntryRecord[] };
    let checksDoc: { schemaVersion: number; count: number; sourceChecks: SourceCheckRecord[] };
    let opportunitiesDoc: { schemaVersion: number; count: number; opportunities: OpportunityRecord[] };
    let decisionsDoc: { schemaVersion: number; count: number; decisions: DecisionRecord[] };
    let report: VerificationReportV1;
    let devSummary: AcquisitionVerificationDevSummary;

    beforeAll(() => {
        entriesDoc = JSON.parse(
            zlib.gunzipSync(fs.readFileSync(ENTRIES_LEDGER_PATH)).toString("utf8"),
        ) as typeof entriesDoc;
        checksDoc = JSON.parse(
            zlib.gunzipSync(fs.readFileSync(SOURCE_CHECKS_LEDGER_PATH)).toString("utf8"),
        ) as typeof checksDoc;
        opportunitiesDoc = JSON.parse(
            zlib.gunzipSync(fs.readFileSync(OPPORTUNITIES_LEDGER_PATH)).toString("utf8"),
        ) as typeof opportunitiesDoc;
        decisionsDoc = JSON.parse(
            zlib.gunzipSync(fs.readFileSync(DECISIONS_LEDGER_PATH)).toString("utf8"),
        ) as typeof decisionsDoc;
        report = JSON.parse(fs.readFileSync(VERIFICATION_REPORT_PATH, "utf8")) as VerificationReportV1;
        devSummary = JSON.parse(
            fs.readFileSync(DEV_SUMMARY_OUTPUT_PATH, "utf8"),
        ) as AcquisitionVerificationDevSummary;
    }, 20_000);

    it("accounts for 100% of all canonical entries across all 3 mandatory online providers (3x source checks)", () => {
        const expectedCanonical = report.denominators.canonicalEntriesTotal;
        expect(entriesDoc.schemaVersion).toBe(1);
        expect(expectedCanonical).toBeGreaterThan(25_000);
        expect(entriesDoc.entries).toHaveLength(expectedCanonical);
        expect(entriesDoc.count).toBe(expectedCanonical);

        expect(report.denominators.inherentOrBaseTotal).toBe(903);
        expect(report.denominators.redirectedWrapperTotal).toBe(63);
        expect(
            report.denominators.acquisitionBearingTotal +
                report.denominators.inherentOrBaseTotal +
                report.denominators.redirectedWrapperTotal,
        ).toBe(expectedCanonical);
        expect(report.denominators.aliasesTotal).toBeGreaterThan(4_900);
        expect(report.denominators.excludedInternalTotal).toBeGreaterThan(2_250);

        expect(checksDoc.sourceChecks).toHaveLength(expectedCanonical * 3);
        expect(report.denominators.sourceChecksTotal).toBe(expectedCanonical * 3);
        expect(report.denominators.expectedSourceChecksTotal).toBe(expectedCanonical * 3);
        expect(report.denominators.missingProviderCheckPairsTotal).toBe(0);
        expect(report.denominators.entriesWithAllThreeProvidersChecked).toBe(expectedCanonical);

        const VALID_PROVIDER_MAP: Readonly<Record<string, true>> = {
            de_official: true,
            warframe_wiki: true,
            fandom_wiki: true,
        };
        const seenPairs = new Set<string>();
        const pairViolations: string[] = [];
        for (const check of checksDoc.sourceChecks) {
            if (!VALID_PROVIDER_MAP[check.provider]) {
                pairViolations.push(`invalid_provider:${check.checkId}:${check.provider}`);
            }
            if (!VALID_CHECK_STATUSES[check.status]) {
                pairViolations.push(`invalid_status:${check.checkId}:${check.status}`);
            }
            const pairKey = `${check.entryId}|${check.provider}`;
            if (seenPairs.has(pairKey)) {
                pairViolations.push(`duplicate_pair:${pairKey}`);
            }
            seenPairs.add(pairKey);
        }
        expect(pairViolations).toEqual([]);
        expect(seenPairs.size).toBe(expectedCanonical * 3);

        for (const provider of MANDATORY_PROVIDERS) {
            const tallies = report.threeSourceTallies[provider];
            const sum =
                tallies.supports +
                tallies.contradicts +
                tallies.historical_only +
                tallies.searched_no_match +
                tallies.outside_scope +
                tallies.missing_article +
                tallies.access_failed;
            expect(sum).toBe(expectedCanonical);
            expect(tallies.access_failed).toBe(0);
        }

        expect(report.missingFromHarvestBatch.warframe_wiki).toEqual([]);
        expect(report.missingFromHarvestBatch.fandom_wiki).toEqual([]);
    });

    it("enforces zero circular production-only evidence across all SourceCheck and Opportunity records", () => {
        const checkViolations: string[] = [];
        for (const check of checksDoc.sourceChecks) {
            if (check.derivedFromProduction !== false) {
                checkViolations.push(`${check.checkId}:derivedFromProduction`);
            }
            if (FORBIDDEN_CIRCULAR_URL_RE.test(check.url) || FORBIDDEN_CIRCULAR_URL_RE.test(check.finalUrl)) {
                checkViolations.push(`${check.checkId}:forbidden_url:${check.finalUrl}`);
            }
            if (check.retrievedAtUtc.length <= 10 || check.locator.length === 0 || check.lineageNote.length <= 10) {
                checkViolations.push(`${check.checkId}:incomplete_metadata`);
            }
            if (checkViolations.length >= 10) break;
        }
        expect(checkViolations).toEqual([]);

        expect(opportunitiesDoc.opportunities.length).toBeGreaterThan(50_000);
        const oppViolations: string[] = [];
        for (const opp of opportunitiesDoc.opportunities) {
            if (opp.derivedFromProduction !== false) {
                oppViolations.push(`${opp.opportunityId}:derivedFromProduction`);
            }
            if (
                opp.evidenceRefsByField.identity.length === 0 ||
                opp.evidenceRefsByField.sourceAndContext.length === 0
            ) {
                oppViolations.push(`${opp.opportunityId}:missing_required_field_evidence`);
            }
            for (const refGroup of Object.values(opp.evidenceRefsByField)) {
                if (!refGroup) continue;
                for (const ref of refGroup) {
                    if (!VALID_OPPORTUNITY_PROVIDERS[ref.provider]) {
                        oppViolations.push(`${opp.opportunityId}:invalid_provider:${ref.provider}`);
                    }
                    if (FORBIDDEN_CIRCULAR_URL_RE.test(ref.url)) {
                        oppViolations.push(`${opp.opportunityId}:forbidden_url:${ref.url}`);
                    }
                }
            }
            if (oppViolations.length >= 10) break;
        }
        expect(oppViolations).toEqual([]);

        // The old certifications are comparison inputs, never independent evidence.
        const legacy = JSON.parse(fs.readFileSync(
            path.join(REPO_ROOT, "scripts/data/acquisition-overhaul/item-certifications.v1.json"), "utf8",
        )) as { items: Array<{ evidence?: Array<{ url?: string }> }> };
        const legacyMissingFandom = legacy.items.filter(({ evidence }) =>
            !evidence?.some(({ url }) => url?.includes("warframe.fandom.com"))).length;
        expect(report.denominators.legacyCertificationsTotal).toBe(legacy.items.length);
        expect(report.denominators.legacyCertificationsMissingFandom).toBe(legacyMissingFandom);
        expect(entriesDoc.entries.filter(({ productionComparison }) => productionComparison.legacyCertificationPresent))
            .toHaveLength(legacy.items.length);
        expect(report.comparisonCounts.bannedProductionEvidenceUrlRoutesCount).toBe(0);
        expect(report.comparisonCounts.fieldMismatchesCount).toBe(0);
        expect(report.comparisonCounts.missingOpportunitiesCount).toBe(0);
        expect(report.comparisonCounts.duplicateSlotMismatchesCount).toBe(0);
    });

    it("replays persisted, source-scoped bundle and random login opportunities", () => {
        const inventory = JSON.parse(
            zlib.gunzipSync(fs.readFileSync(INDEPENDENT_INVENTORY_OUTPUT_PATH)).toString("utf8"),
        ) as IndependentSourcesToItemsInventory;
        const citrineId = "items:/Lotus/Powersuits/Geode/Geode";
        const bundle = inventory.occurrences.find(occurrence => occurrence.canonicalId === citrineId
            && occurrence.marketBundleTitle === "Crystal Bastion Collection");
        expect(bundle).toMatchObject({ sourceId: "data:market/platinum", section: "MarketBundle", costs: [
            { currencyOrItemId: "currency:platinum", amount: 740, consumed: true },
        ] });
        const finding = opportunitiesDoc.opportunities.find(opportunity => opportunity.opportunityId === `opp:${bundle!.occurrenceId}`);
        expect(finding?.evidenceRefsByField.costs?.[0]).toMatchObject({
            provider: "warframe_wiki", locator: "Crystal Bastion Collection#Acquisition",
        });

        const login = inventory.occurrences.find(occurrence => occurrence.section === "DailyTributeEligibleBlueprints"
            && occurrence.sourceLabel?.includes("Weapon Blueprint"));
        expect(login).toMatchObject({ sourceId: "data:system/daily-tribute", chance: null, parsed: { quantity: 1 } });
        const loginOpportunity = opportunitiesDoc.opportunities.find(opportunity => opportunity.opportunityId === `opp:${login!.occurrenceId}`);
        expect(loginOpportunity?.evidenceRefsByField.sourceAndContext[0]).toMatchObject({
            provider: "warframe_wiki", locator: "Daily Tribute#Rewards",
        });
        expect(loginOpportunity?.costs).toEqual([]);
    });

    it("explicitly detects Citrine Rotation C disagreements (8.62%/5.65% DE vs 9.30%/6.10% Wiki & Fandom), Otak 1,500/1,550 fragment costs, and Crystal Bastion Collection", () => {
        const expectedCitrineSpecs = [
            {
                id: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint",
                deRate: "8.62%",
                wikiRate: "9.30%",
                belric: 500,
                rania: 500,
            },
            {
                id: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisBlueprint",
                deRate: "5.65%",
                wikiRate: "6.10%",
                belric: 350,
                rania: 350,
            },
            {
                id: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeHelmetBlueprint",
                deRate: "5.65%",
                wikiRate: "6.10%",
                belric: 350,
                rania: 350,
            },
            {
                id: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeSystemsBlueprint",
                deRate: "5.65%",
                wikiRate: "6.10%",
                belric: 300,
                rania: 350,
            },
        ] as const;

        const entryById = new Map(entriesDoc.entries.map((e) => [e.canonicalId, e]));
        const oppsByEntryId = new Map<string, OpportunityRecord[]>();
        for (const opp of opportunitiesDoc.opportunities) {
            const list = oppsByEntryId.get(opp.entryId) ?? [];
            list.push(opp);
            oppsByEntryId.set(opp.entryId, list);
        }
        const decisionsByEntryId = new Map<string, DecisionRecord[]>();
        for (const dec of decisionsDoc.decisions) {
            const list = decisionsByEntryId.get(dec.entryId) ?? [];
            list.push(dec);
            decisionsByEntryId.set(dec.entryId, list);
        }

        let totalBelric = 0;
        let totalRania = 0;

        for (const spec of expectedCitrineSpecs) {
            const entry = entryById.get(spec.id);
            expect(entry).toBeDefined();
            expect(entry!.sourceCheckStatuses.de_official).toBe("supports");
            expect(entry!.sourceCheckStatuses.warframe_wiki).toBe("contradicts");
            expect(entry!.sourceCheckStatuses.fandom_wiki).toBe("contradicts");

            const conflict = report.sourceConflicts.find((c) => c.entryId === spec.id);
            expect(conflict).toBeDefined();
            expect(conflict!.deValue).toBe(spec.deRate);
            expect(conflict!.warframeWikiValue).toBe(spec.wikiRate);
            expect(conflict!.fandomWikiValue).toBe(spec.wikiRate);
            expect(conflict!.acceptedValue).toBe(spec.deRate);
            expect(conflict!.acceptedAuthority).toContain("de_official");

            const rateDecision = (decisionsByEntryId.get(spec.id) ?? []).find(
                (d) => d.decisionKind === "rate_disagreement",
            );
            expect(rateDecision).toBeDefined();
            expect(rateDecision!.outcome).toBe("accepted_de_official_rate");
            expect(rateDecision!.competingSources).toHaveLength(2);
            expect(rateDecision!.dependencyFingerprint.length).toBeGreaterThanOrEqual(16);

            const entryOpps = oppsByEntryId.get(spec.id) ?? [];
            const otakOpp = entryOpps.find((o) => o.sourceId === "data:vendor/deimos/otak");
            expect(otakOpp).toBeDefined();
            const belricCost = otakOpp!.costs.find((c) => c.rawLabel.includes("Belric"));
            const raniaCost = otakOpp!.costs.find((c) => c.rawLabel.includes("Rania"));
            expect(belricCost?.amount).toBe(spec.belric);
            expect(raniaCost?.amount).toBe(spec.rania);
            totalBelric += belricCost?.amount ?? 0;
            totalRania += raniaCost?.amount ?? 0;
        }

        expect(totalBelric).toBe(1_500);
        expect(totalRania).toBe(1_550);
        expect(report.workedExamples.citrine.otakOpportunityCount).toBe(4);
        expect(report.workedExamples.citrine.tyanaPassOpportunityCount).toBe(4);
        expect(report.workedExamples.citrine.crystalBastionBundleFound).toBe(true);

        const finishedCitrineOpps = oppsByEntryId.get("items:/Lotus/Powersuits/Geode/Geode") ?? [];
        expect(finishedCitrineOpps.some((o) => o.sourceId === "data:market/platinum" && o.costs[0]?.amount === 325)).toBe(true);
        expect(
            finishedCitrineOpps.some(
                (o) =>
                    o.context.section === "MarketBundle" &&
                    o.sourceId === "data:market/platinum" &&
                    o.sourceLabel === "In-Game Market — Crystal Bastion Collection" &&
                    o.costs[0]?.amount === 740,
            ),
        ).toBe(true);
        expect(finishedCitrineOpps.some((o) => o.dataset === "public_export_recipes")).toBe(true);

        // At each difficulty a completed rotation pays both types; each 50-Remnant payout alternates the awarded type.
        for (const fragId of [
            "items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal",
            "items:/Lotus/Types/Items/MiscItems/LastWishItems/RedCrystal",
        ]) {
            const tyana = (oppsByEntryId.get(fragId) ?? []).filter(o => o.sourceId === "data:node/mars/tyana-pass");
            expect(tyana).toHaveLength(4);
            for (const [stage, steelPath, quantity] of [
                ["Completed rotation", false, 10], ["Completed rotation", true, 15],
                ["Citrine's Remnants", false, 5], ["Citrine's Remnants", true, 7],
            ] as const) {
                const opp = tyana.find(o => o.context.stage === stage
                    && o.prerequisites.some(gate => gate.targetId === PR.ACTIVITY_STEEL_PATH) === steelPath);
                expect(opp).toMatchObject({ context: { section: "MirrorDefenseCrystalFragments", gameMode: "Mirror Defense" },
                    quantityMin: quantity, quantityMax: quantity, chance: 1, chanceSemantics: "deterministic",
                    evidenceRefsByField: { quantity: expect.arrayContaining([
                        expect.objectContaining({ provider: "warframe_wiki", revision: "revid:2818515", locator: "Crystal Fragment#Acquisition" }),
                        expect.objectContaining({ provider: "warframe_wiki", revision: "revid:2816581", locator: "Mirror Defense#Tyana_Pass" }),
                    ]) },
                });
                expect(opp?.prerequisites.map(gate => gate.targetId)).toEqual([
                    PR.HEART_OF_DEIMOS, PR.MR_3, ...(steelPath ? [PR.ACTIVITY_STEEL_PATH] : []),
                ]);
                if (stage === "Citrine's Remnants") {
                    expect(opp?.context.variant).toMatch(/Collect 50 Citrine's Remnants.*alternates between Belric and Rania/);
                }
            }
        }
    });

    it("models Judgement Points with 3 separate non-consumed Sedna Rathuum arenas (Nakki 0->10, Yam 10->15, Vodyanoi 15->25) and separates Merrow consumption", () => {
        const jpId = "items:/Lotus/Types/Items/MiscItems/KelaArenaToken";
        const jpEntry = entriesDoc.entries.find((e) => e.canonicalId === jpId);
        expect(jpEntry).toBeDefined();
        expect(jpEntry!.sourceCheckStatuses).toEqual({
            de_official: "searched_no_match",
            warframe_wiki: "supports",
            fandom_wiki: "supports",
        });

        const jpDeCheck = checksDoc.sourceChecks.find(
            (c) => c.entryId === jpId && c.provider === "de_official",
        );
        expect(jpDeCheck).toBeDefined();
        expect(jpDeCheck!.matchedPatchNoteSlugs).toContain("20-0-0");
        expect(jpDeCheck!.locator).toContain("Sedna/{Nakki,Yam,Vodyanoi,Merrow}");

        const jpOpps = opportunitiesDoc.opportunities.filter((o) => o.entryId === jpId);
        expect(jpOpps).toHaveLength(3);
        expect(jpOpps.some((o) => o.sourceId.includes("merrow"))).toBe(false);

        const rulesBySource = Object.fromEntries(
            jpOpps.map((o) => [
                o.sourceId,
                {
                    won: o.quantityMin,
                    minHeld: o.prerequisites[0]?.minimum,
                    consumed: o.prerequisites[0]?.consumed,
                    kind: o.prerequisites[0]?.kind,
                },
            ]),
        );
        expect(rulesBySource["data:node/sedna/nakki"]).toEqual({
            won: 10,
            minHeld: 0,
            consumed: false,
            kind: "item_balance_nonconsumed",
        });
        expect(rulesBySource["data:node/sedna/yam"]).toEqual({
            won: 15,
            minHeld: 10,
            consumed: false,
            kind: "item_balance_nonconsumed",
        });
        expect(rulesBySource["data:node/sedna/vodyanoi"]).toEqual({
            won: 25,
            minHeld: 15,
            consumed: false,
            kind: "item_balance_nonconsumed",
        });
    });

    it("keeps persisted dashboard counts and searchable queues aligned", () => {
        const expectedCanonical = report.denominators.canonicalEntriesTotal;
        const expectedAcqBearing = report.denominators.acquisitionBearingTotal;
        expect(devSummary.schemaVersion).toBe(2);
        expect(["pass_a_researched_v2", "two_pass_independent_reaudit_v2", "two_pass_verified_v2"]).toContain(devSummary.generatorStage);
        expect(devSummary.overall.canonicalEntriesTotal).toBe(expectedCanonical);
        expect(devSummary.overall.acquisitionBearingTotal).toBe(expectedAcqBearing);
        expect(devSummary.overall.uiCasesExpected).toBe(expectedAcqBearing);
        // Release holds still have acquisition research records, but deliberately have no visible methods.
        // A missing route on a non-held record cannot count as a hold or a passed structural check.
        const visible = entriesDoc.entries.filter(entry => entry.scopeDecision === "acquisition_bearing"
            && !isDeclaredQuarantinedHoldPath(entry.gamePath ?? entry.canonicalId));
        expect(visible.filter(({ unresolvedWork, productionComparison }) => unresolvedWork.length
            || productionComparison.missingOpportunityIds.length || productionComparison.fieldMismatchDescriptions.length)
            .map(entry => entry.canonicalId)).toEqual([]);
        expect(devSummary.overall.uiCasesPassed).toBe(visible.length);
        expect(devSummary.overall.structuralUiChecksPassed).toBe(visible.length);
        expect(devSummary.byCategory.length).toBeGreaterThanOrEqual(8);
        expect(devSummary.bySourceFamily).toHaveLength(9);
        expect(devSummary.byProvider).toHaveLength(3);

        const categoryEntrySum = devSummary.byCategory.reduce(
            (sum, row) => sum + row.canonicalEntriesTotal,
            0,
        );
        expect(categoryEntrySum).toBe(expectedCanonical);

        expect(devSummary.perItemQueue.length).toBeGreaterThan(0);
        expect(devSummary.perSourceQueue).toHaveLength(3);
        expect(devSummary.perRouteQueue.length).toBeGreaterThan(0);
        expect(devSummary.disagreementsQueue.length).toBe(report.comparisonCounts.sourceConflictsCount);
        expect(getAcquisitionDashboardBadgeCount(devSummary)).toBeGreaterThan(200);
    });

    it("projects the published Fomorian payout as rotating with its pinned Invasion cadence", () => {
        const imperatorVandal = "items:/Lotus/Types/Recipes/Weapons/ImperatorVandalBlueprint";
        const subset = new Set<string>([
            "items:/Lotus/Types/Items/MiscItems/KelaArenaToken",
            "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint",
            "items:/Lotus/StoreItems/Types/Items/FusionTreasures/OroFusexF",
            "ability:/Lotus/Powersuits/Geode/Abilities/GeodeCrystalAbility",
            imperatorVandal,
        ]);
        const liveSubsetResult = buildAcquisitionVerificationLedgers({
            repoRoot: REPO_ROOT,
            writeFiles: false,
            entryIdFilter: subset,
        });
        expect(liveSubsetResult.entries).toHaveLength(5);
        expect(liveSubsetResult.sourceChecks).toHaveLength(15);
        expect(liveSubsetResult.report.workedExamples.judgementPoints.arenaRules).toHaveLength(3);
        const fomorian = liveSubsetResult.opportunities.find(opp => opp.entryId === imperatorVandal
            && opp.sourceId === "data:transient/fomorian-sabotage" && opp.dataset === "official_drop_tables");
        expect(fomorian).toMatchObject({ availability: "rotating", chance: .1, quantityMin: 1, quantityMax: 1,
            evidenceRefsByField: { sourceAndContext: expect.arrayContaining([
                expect.objectContaining({ provider: "de_official", locator: expect.stringContaining("data:transient/fomorian-sabotage") }),
                expect.objectContaining({ provider: "warframe_wiki", revision: "revid:2659916", locator: "Invasion#Construction_Status" }),
            ]) },
        });
    }, 30_000);
});
