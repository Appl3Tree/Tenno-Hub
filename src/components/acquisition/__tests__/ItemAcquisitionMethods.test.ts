import { readFile } from "node:fs/promises";
import { loadHtml as load } from "../../../test/htmlQuery";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getAcquisitionByCatalogId, getAcquisitionRoutesByCatalogId } from "../../../catalog/items/itemAcquisition";
import { ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS } from "../../../domain/catalog/adversaryBlueprintWrappers";
import type { CatalogId } from "../../../domain/catalog/loadFullCatalog";
import { PR } from "../../../domain/ids/prereqIds";
import { getRelicInventoryIds } from "../../../domain/items/relicInventory";
import { CETUS_DAYLIGHT_WINDOW, NARMER_BOUNTIES_ALL_DAY, NARMER_THUMPER_ENCOUNTER } from "../../../domain/items/thumperResourceAccess";
import type { AcquisitionRoute, SourceEvidence } from "../../../domain/items/normalizedFarmingData";
import { getCatalogSearchEntries } from "../../../domain/search/globalSearch";
import { AcquisitionRouteList } from "../AcquisitionRouteList";
import {
    computeEffectiveRouteChance,
    describeAcquisitionAction,
    describeAcquisitionPrerequisite,
    describeItemBalanceRequirement,
    evaluateRoutePlayerAccess,
    filterRelicFarmingRoutes,
    formatEvidenceAuthorityLabel,
    isCetusDaylightFarmableRoute,
    isRouteExcludedWhenHidingVaulted,
    isRouteFarmableNow,
    selectPlayerFacingEvidenceLinks,
    summarizeAcquisitionRoutes,
} from "../acquisitionPresentation";
import { ItemAcquisitionMethodsBody } from "../ItemAcquisitionMethods";
import { loadItemAcquisitionMethodsData } from "../itemAcquisitionMethodsLoader";
import { loadDossierRoutes } from "../../dossier/dossierPrebuiltProjection";
import { getActiveAcquisitionManifest } from "../../../domain/items/acquisitionAssetManifest";

const STANDARD = "mods:/Lotus/Upgrades/Mods/Shotgun/WeaponCritChanceMod";
const FLAWED = "mods:/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponCritChanceModBeginner";
const PRIMED = "mods:/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert";
const LIVE_DROP_EVIDENCE: SourceEvidence = {
    source: "official", dataset: "Digital Extremes published drop tables", recordKey: "Missions",
    sourceUrl: "https://www.warframe.com/droptables", confidence: "verified",
};
const MISSION_ROUTE: AcquisitionRoute = {
    id: "route:test/tyana-pass-live",
    rewardItemId: STANDARD,
    rewardAlias: { value: "Blunderbuss", scope: "exact-source", sourceDataset: LIVE_DROP_EVIDENCE.dataset,
        rationale: "Example rotation reward", evidence: LIVE_DROP_EVIDENCE },
    sourceKind: "mission",
    sourceId: "data:node/mars/tyana-pass",
    context: { nodeId: "data:node/mars/tyana-pass", isEvent: false, gameMode: "Mirror Defense", rotation: "C" },
    quantityMin: 1, quantityMax: 1,
    chance: { kind: "known", value: 0.0862, semantics: "table-slot" },
    inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
    prerequisitesDisposition: "none", prerequisites: [],
    availability: "available", repeatability: "repeatable", evidence: [LIVE_DROP_EVIDENCE],
};

function stubBucketFetch() {
    const fetchMock = vi.fn(async (url: string) => {
        const asset = url.match(/data\/(?:acquisition-fp\/buckets\/\d{3}\.[0-9a-f]{12}|acquisition-buckets\/v1\/\d{3})\.json\.gz$/)?.[0];
        if (!asset) throw new Error(`Unexpected acquisition asset: ${url}`);
        return new Response(await readFile(new URL(`../../../../public/${asset}`, import.meta.url)));
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
}

describe("ItemAcquisitionMethods blueprint and vendor resolution", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("surfaces Foundry blueprint acquisition for crafted items with zero direct routes", async () => {
        stubBucketFetch();
        const acceltraPrime = "items:/Lotus/Weapons/Tenno/LongGuns/PrimeAcceltra/PrimeAcceltraWeapon";
        const data = await loadItemAcquisitionMethodsData(acceltraPrime);

        expect(data.error).toBe(false);
        expect(data.routes).toEqual([]);
        expect(data.recipes.length).toBeGreaterThan(0);
        expect(data.blueprintRoutes.length).toBeGreaterThan(0);

        const html = renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, { loading: false, ...data }));
        expect(html).toContain("Foundry crafting");
        expect(html).toContain("Crafted in Foundry — Blueprint acquisition:");
        expect(html).not.toContain("No structured acquisition methods are recorded.");
    });

    it("labels a blueprint purchase by canonical name when the source alias is a raw path", async () => {
        stubBucketFetch();
        const data = await loadItemAcquisitionMethodsData("items:/Lotus/Types/Items/MiscItems/OrokinCell");
        const $ = load(renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, { loading: false, ...data })));
        const blueprintSection = $("h4").filter((_, node) => $(node).text().startsWith("Crafted in Foundry — Blueprint acquisition:")).parent();
        const purchase = blueprintSection.find("details > summary").filter((_, node) => $(node).text().includes("100 Platinum"));
        expect(purchase.text()).toContain("Orokin Cell Blueprint");
        expect(purchase.text()).not.toContain("/Lotus/");
    });

    it("renders vendor routes for vendor-only items without showing false empty state", async () => {
        const qorvexChassis = "items:/Lotus/Types/Recipes/WarframeRecipes/ConcreteFrameChassisComponent";
        const data = await loadItemAcquisitionMethodsData(qorvexChassis);

        expect(data.error).toBe(false);
        expect(data.routes.length).toBeGreaterThan(0);

        const html = renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, { loading: false, ...data }));
        expect(html).not.toContain("No structured acquisition methods are recorded.");
        expect(html).toContain("Cavia");
    });

    it("loads blueprint acquisition routes even when a crafted item also has a direct Market route (Lavos)", async () => {
        stubBucketFetch();
        const lavos = "items:/Lotus/Powersuits/Alchemist/Alchemist";
        const data = await loadItemAcquisitionMethodsData(lavos);

        expect(data.error).toBe(false);
        expect(data.routes.some((route) => route.sourceKind === "market")).toBe(true);
        expect(data.recipes.length).toBeGreaterThan(0);
        expect(data.blueprintRoutes.length).toBeGreaterThan(0);

        const html = renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, { loading: false, ...data }));
        expect(html).toContain("Foundry crafting");
        expect(html).toContain("Crafted in Foundry — Blueprint acquisition:");
        expect(html).toContain("Market / Platinum purchase");

        const filtered = renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, {
            loading: false, ...data, initialFilterState: { methodFilter: "market", query: "Market" },
        }));
        expect(filtered).toContain("Buy from the Market");
        expect(filtered).toContain("Foundry crafting");
        expect(filtered).not.toContain("Crafted in Foundry — Blueprint acquisition:");
    });

    it("renders a structured disposition status card when an item has no routes or crafting recipes", () => {
        const html = renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, {
            loading: false,
            error: false,
            routes: [],
            blueprintRoutes: [],
            recipes: [],
            disposition: {
                status: "vaulted",
                label: "Vaulted Relic",
                reason: "Vaulted Void Relic removed from active mission drop tables.",
                wikiUrl: "https://wiki.warframe.com/w/Axi_A1",
            },
        }));
        expect(html).toContain("Vaulted Relic");
        expect(html).toContain("Vaulted Void Relic removed from active mission drop tables.");
        expect(html).toContain("https://wiki.warframe.com/w/Axi_A1");
    });

    it("never presents Kuva/Tenet Blueprint wrappers as literal Lich, Sister, or Ergo Glast rewards in UI or Codex search", async () => {
        stubBucketFetch();
        const cases = [
            {
                wrapperId: "items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaGrnBowBlueprint",
                wrapperName: "Kuva Bramma Blueprint",
                weaponName: "Kuva Bramma",
                parentWeaponId: "items:/Lotus/Weapons/Grineer/Bows/GrnBow/GrnBowWeapon",
                expectedText: "Kuva Lich",
            },
            {
                wrapperId: "items:/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBEPlinxBlueprint",
                wrapperName: "Tenet Plinx Blueprint",
                weaponName: "Tenet Plinx",
                parentWeaponId: "items:/Lotus/Weapons/Corpus/BoardExec/Secondary/CrpBEPlinx/CrpBEPlinxWeapon",
                expectedText: "Sister of Parvos",
            },
            {
                wrapperId: "items:/Lotus/Types/Recipes/Weapons/CrpBigSlashBlueprint",
                wrapperName: "Tenet Exec Blueprint",
                weaponName: "Tenet Exec",
                parentWeaponId: "items:/Lotus/Weapons/Tenno/Melee/Swords/CrpBigSlash/CrpBigSlash",
                expectedText: "Ergo Glast",
            },
        ] as const;

        for (const testCase of cases) {
            // 1. No literal Blueprint acquisition route exists on the wrapper ID itself.
            expect(getAcquisitionByCatalogId(testCase.wrapperId as CatalogId)).toBeNull();
            expect(await getAcquisitionRoutesByCatalogId(testCase.wrapperId as CatalogId)).toEqual([]);

            // 2. Direct UI load explicitly aliases to the parent built weapon with rationale and Wiki evidence.
            const data = await loadItemAcquisitionMethodsData(testCase.wrapperId);
            expect(data.error).toBe(false);
            expect(data.recipes).toEqual([]);
            expect(data.blueprintRoutes).toEqual([]);
            expect(data.adversaryWrapper?.parentWeaponId).toBe(testCase.parentWeaponId);
            expect(data.routes.length).toBeGreaterThan(0);
            expect(data.routes.every((route) => route.rewardItemId === testCase.parentWeaponId)).toBe(true);

            // 3. Rendered UI states built-weapon delivery and never renders "<Weapon> Blueprint" as a literal reward.
            const html = renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, { loading: false, catalogId: testCase.wrapperId, ...data }));
            expect(html).toContain(`Internal Foundry delivery record for ${testCase.weaponName}`);
            expect(html).toContain("not a standalone Blueprint");
            expect(html).toContain(testCase.expectedText);
            expect(html).not.toContain(testCase.wrapperName);
            expect(html).not.toContain("Crafted in Foundry — Blueprint acquisition:");
        }

        // 4. Player-facing Codex search excludes all 37 internal Kuva/Tenet Blueprint wrappers while retaining built weapons.
        const searchEntries = getCatalogSearchEntries();
        const leakedWrappers = searchEntries.filter(
            (entry) =>
                ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS.has(`items:${entry.id}`)
                || /^(?:Kuva|Tenet) .+ Blueprint$/i.test(entry.name),
        );
        expect(leakedWrappers).toEqual([]);
        expect(searchEntries.some((entry) => entry.name === "Kuva Bramma")).toBe(true);
        expect(searchEntries.some((entry) => entry.name === "Tenet Plinx")).toBe(true);
        expect(searchEntries.some((entry) => entry.name === "Tenet Exec")).toBe(true);
    });

    it("shows a visible retryable alert on partial blueprint load failure instead of silently presenting a complete list", () => {
        const directRoute: AcquisitionRoute = {
            id: "route:test/citrine-market",
            rewardItemId: "items:/Lotus/Powersuits/Geode/Geode",
            rewardAlias: {
                value: "Citrine",
                scope: "exact-source",
                sourceDataset: "Warframe Update 32.3",
                rationale: "Direct market listing",
                evidence: {
                    source: "official",
                    dataset: "Warframe Update 32.3",
                    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/32-3-0",
                    confidence: "verified",
                },
            },
            sourceId: "data:market/platinum",
            sourceKind: "market",
            context: { locationLabel: "In-game Market" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [{ currencyId: "currency:platinum", amount: 325 }],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
            evidence: [{
                source: "official",
                dataset: "Warframe Update 32.3",
                sourceUrl: "https://www.warframe.com/en/patch-notes/pc/32-3-0",
                locator: "Citrine's Last Wish › Market",
                sourceRevision: "32.3.0",
                confidence: "verified",
            }],
        };

        const html = renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, {
            loading: false,
            error: false,
            partialError: true,
            failedBlueprintIds: ["items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint"],
            errorMessage: "Failed to load blueprint acquisition methods for 1 blueprint (GeodeBlueprint).",
            onRetry: () => undefined,
            routes: [directRoute],
            blueprintRoutes: [],
            recipes: [],
        }));

        expect(html).toContain('role="alert"');
        expect(html).toContain("Some blueprint acquisition methods failed to load (partial results shown)");
        expect(html).toContain("GeodeBlueprint");
        expect(html).toContain(">Retry</button>");
        expect(html).not.toContain("No direct drop table route verified");
        expect(html).toContain("325 Platinum");
    });

    it("renders true authority labels, locators, revisions, and disagreement disclosures without mislabeling repos or patch notes as Wiki", () => {
        const citrineBpRoute: AcquisitionRoute = {
            id: "route:test/citrine-tyana-pass",
            rewardItemId: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint",
            rewardAlias: {
                value: "Citrine Blueprint",
                scope: "exact-source",
                sourceDataset: "Digital Extremes published drop tables",
                rationale: "Exact DE drop table match",
                evidence: {
                    source: "official",
                    dataset: "Digital Extremes published drop tables",
                    sourceUrl: "https://www.warframe.com/droptables",
                    confidence: "verified",
                },
            },
            sourceId: "data:node/mars/tyana-pass",
            sourceKind: "mission",
            context: {
                nodeId: "data:node/mars/tyana-pass",
                locationLabel: "Mars / Tyana Pass",
                gameMode: "Mirror Defense",
                rotation: "C",
            },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 0.0862, semantics: "table-slot" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
            disagreements: [{
                field: "chance",
                acceptedValue: "8.62%",
                acceptedAuthority: "current DE PC drop table (2026-12-16)",
                competingValue: "9.30%",
                competingSources: ["Warframe Wiki", "Fandom archive"],
                rationale: "Prefer current official DE PC drop table over older wiki tables.",
                reviewedDate: "2026-12-22",
            }],
            evidence: [
                {
                    source: "overframe",
                    dataset: "Tenno-Hub canonical catalog",
                    sourceUrl: "https://github.com/Appl3Tree/Tenno-Hub",
                    confidence: "inferred",
                },
                {
                    source: "maintainer",
                    dataset: "Mirror check",
                    sourceUrl: "https://warplantool.com/items/citrine",
                    confidence: "inferred",
                },
                {
                    source: "official",
                    dataset: "Digital Extremes published drop tables",
                    sourceUrl: "https://www.warframe.com/droptables",
                    locator: "Mars / Tyana Pass › Rotation C",
                    sourceRevision: "2026-12-16",
                    confidence: "verified",
                },
                {
                    source: "official",
                    dataset: "Warframe Update 32.3",
                    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/32-3-0",
                    locator: "Citrine's Last Wish › Mirror Defense",
                    sourceRevision: "32.3.0",
                    confidence: "verified",
                },
                {
                    source: "warframe-wiki",
                    dataset: "Warframe Wiki",
                    sourceUrl: "https://wiki.warframe.com/w/Citrine?oldid=2814551",
                    locator: "Citrine › Acquisition",
                    sourceRevision: "oldid 2814551",
                    confidence: "verified",
                },
                {
                    source: "fandom-wiki",
                    dataset: "Warframe Fandom Wiki",
                    sourceUrl: "https://warframe.fandom.com/wiki/Citrine",
                    locator: "Citrine › Acquisition",
                    confidence: "verified",
                },
            ],
        };

        expect(formatEvidenceAuthorityLabel({ source: "official", sourceUrl: "https://www.warframe.com/droptables" })).toBe("DE drop table");
        expect(formatEvidenceAuthorityLabel({ source: "official", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/32-3-0" })).toBe("Update notes");
        expect(formatEvidenceAuthorityLabel({ source: "warframe-wiki", sourceUrl: "https://wiki.warframe.com/w/Citrine" })).toBe("Warframe Wiki");
        expect(formatEvidenceAuthorityLabel({ source: "fandom-wiki", sourceUrl: "https://warframe.fandom.com/wiki/Citrine" })).toBe("Fandom archive");
        expect(formatEvidenceAuthorityLabel({ source: "public-export" })).toBe("DE Public Export");
        expect(formatEvidenceAuthorityLabel({ source: "wfcd" })).toBe("WFCD dataset");
        expect(formatEvidenceAuthorityLabel({ source: "alecaframe" })).toBe("AlecaFrame");
        expect(formatEvidenceAuthorityLabel({ source: "maintainer", sourceUrl: "https://github.com/Appl3Tree/Tenno-Hub" })).toBe("Reference");

        const selected = selectPlayerFacingEvidenceLinks(citrineBpRoute.evidence);
        expect(selected.map((link) => link.authorityLabel)).toEqual([
            "DE drop table",
            "Update notes",
            "Warframe Wiki",
            "Fandom archive",
        ]);
        expect(selected.some((link) => link.url.includes("github.com/Appl3Tree/Tenno-Hub"))).toBe(false);
        expect(selected.some((link) => link.url.includes("warplantool.com"))).toBe(false);
        const mirrorUrls = ["warplantool.com", "www.warframe-tracker.com", "timesaver.gg", "www.gamers.wiki"];
        expect(selectPlayerFacingEvidenceLinks(mirrorUrls.map(host => ({
            ...LIVE_DROP_EVIDENCE, sourceUrl: `https://${host}/?claimed=wiki.warframe.com`,
        })))).toEqual([]);

        const html = renderToStaticMarkup(createElement(AcquisitionRouteList, { routes: [citrineBpRoute] }));
        expect(html).toContain("DE drop table");
        expect(html).toContain("Update notes");
        expect(html).toContain("Warframe Wiki");
        expect(html).toContain("Fandom archive");
        expect(html).toContain("Mars / Tyana Pass › Rotation C");
        expect(html).toContain("8.62%");
        expect(html).toContain("(2026-12-16)");
        expect(html).toContain("<details");
        expect(html).toContain("Source note");
        expect(html).toContain("Warframe Wiki &amp; Fandom archive list 9.30%; current DE PC drop table (2026-12-16) lists 8.62%.");
        expect(html).not.toContain(">Wiki</a>");
        expect(html).not.toContain("github.com/Appl3Tree/Tenno-Hub");
        expect(html).not.toContain("warplantool.com");
    });

    it("renders non-consumed item-balance entry thresholds distinctly from consumed inputs and costs", () => {
        expect(describeItemBalanceRequirement({ kind: "item-balance", id: "currency:judgement-points", minimum: 25 }))
            .toBe("Requires at least 25 Judgement Points held to enter (not consumed)");
        expect(describeAcquisitionPrerequisite("item-balance:items:/Lotus/Types/Items/MiscItems/KelaArenaToken:15"))
            .toBe("Requires at least 15 Judgement Points held to enter (not consumed)");

        const merrowRoute: AcquisitionRoute = {
            id: "route:test/merrow-saryn",
            rewardItemId: "items:/Lotus/Types/Recipes/WarframeRecipes/SarynChassisBlueprint",
            rewardAlias: {
                value: "Saryn Chassis Blueprint",
                scope: "exact-source",
                sourceDataset: "Digital Extremes published drop tables",
                rationale: "Merrow boss reward",
                evidence: {
                    source: "official",
                    dataset: "Digital Extremes published drop tables",
                    sourceUrl: "https://www.warframe.com/droptables",
                    confidence: "verified",
                },
            },
            sourceId: "data:node/sedna/merrow",
            sourceKind: "mission",
            context: {
                nodeId: "data:node/sedna/merrow",
                locationLabel: "Sedna / Merrow",
                gameMode: "Assassination",
            },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 0.3872, semantics: "table-slot" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [{ currencyId: "currency:judgement-points", amount: 12 }],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "item-balance", id: "currency:judgement-points", minimum: 25 }],
            availability: "available",
            evidence: [{
                source: "warframe-wiki",
                dataset: "Warframe Wiki: Rathuum",
                sourceUrl: "https://wiki.warframe.com/w/Rathuum?oldid=2697818",
                locator: "Merrow › Entry requirement",
                confidence: "verified",
            }],
        };

        const html = renderToStaticMarkup(createElement(AcquisitionRouteList, { routes: [merrowRoute] }));
        expect(html).toContain("Entry threshold:");
        expect(html).toContain("Requires at least 25 Judgement Points held to enter (not consumed)");
        expect(html).toContain("Consumes ");
        expect(html).toContain("12 Judgement Points per completion");
    });

    it("reconciles summary counts and renders extended disposition states including wrapper-redirect and historical notes", () => {
        const missionRoute: AcquisitionRoute = {
            id: "route:test/tyana-pass",
            rewardItemId: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint",
            rewardAlias: {
                value: "Citrine Blueprint",
                scope: "exact-source",
                sourceDataset: "Digital Extremes published drop tables",
                rationale: "Tyana Pass Rotation C payout",
                evidence: { source: "official", dataset: "Digital Extremes published drop tables", confidence: "verified" },
            },
            sourceId: "data:node/mars/tyana-pass",
            sourceKind: "mission",
            context: { nodeId: "data:node/mars/tyana-pass", locationLabel: "Mars / Tyana Pass", gameMode: "Mirror Defense", rotation: "C", isEvent: false },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 0.0862, semantics: "table-slot" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
            evidence: [{ source: "official", dataset: "Digital Extremes published drop tables", recordKey: "Missions", sourceUrl: "https://www.warframe.com/droptables", confidence: "verified" }],
        };
        const vendorRoute: AcquisitionRoute = {
            ...missionRoute,
            id: "route:test/otak-vendor",
            sourceId: "data:vendor/deimos/otak",
            sourceKind: "vendor",
            context: { locationLabel: "Deimos / Necralisk" },
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "quest", id: "quest_heart_of_deimos" }],
            evidence: [
                { source: "official", dataset: "Warframe: Update 32.3: Citrine's Last Wish", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/32-3-0", confidence: "verified" },
                { source: "warframe-wiki", dataset: "Warframe Wiki: Citrine acquisition", sourceUrl: "https://wiki.warframe.com/w/Citrine", confidence: "verified" },
            ],
        };
        const retiredRoute: AcquisitionRoute = {
            ...missionRoute,
            id: "route:test/retired-event",
            sourceId: "data:event/past-operation",
            sourceKind: "event",
            availability: "retired",
        };

        const summary = summarizeAcquisitionRoutes([missionRoute, vendorRoute, retiredRoute], [], []);
        expect(summary.methodFamiliesCount).toBe(3);
        expect(summary.locationsCount).toBe(3);
        expect(summary.totalRoutesCount).toBe(3);
        expect(summary.currentCount).toBe(2);
        expect(summary.limitedCount).toBe(0);
        expect(summary.historicalCount).toBe(1);
        expect(summary.reconciledCountLabel).toContain("3 method families across 3 locations");

        const redirectHtml = renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, {
            loading: false,
            error: false,
            routes: [],
            blueprintRoutes: [],
            recipes: [],
            disposition: {
                status: "wrapper-redirect",
                label: "Wrapper Redirect",
                reason: "Internal delivery wrapper pointing to the built item.",
                wikiUrl: "https://wiki.warframe.com/w/Citrine",
                redirectTargetId: "items:/Lotus/Powersuits/Geode/Geode",
                originalRoute: "Originally granted during event launch.",
                changedIn: "Update 32.3",
                tradableNote: "Only the Prime Blueprint is tradable.",
                evidenceLinks: [
                    { label: "Update notes", url: "https://www.warframe.com/en/patch-notes/pc/32-3-0", revision: "32.3.0", locator: "Changes" },
                    { label: "Warframe Wiki", url: "https://wiki.warframe.com/w/Citrine", locator: "Acquisition" },
                ],
            },
        }));

        expect(redirectHtml).toContain("Wrapper Redirect");
        expect(redirectHtml).toContain("Canonical acquisition entry:");
        expect(redirectHtml).toContain("Citrine");
        expect(redirectHtml).toContain("Original route:");
        expect(redirectHtml).toContain("Changed in Update 32.3");
        expect(redirectHtml).toContain("Trading note:");
        expect(redirectHtml).toContain("Update notes");
        expect(redirectHtml).toContain("Warframe Wiki");
    });

    it("windows across route sections without losing search matches or the full SSR evidence", () => {
        const historicalRoutes: AcquisitionRoute[] = Array.from({ length: 14 }, (_, index) => ({
            id: `route:test/historical-${index}`,
            rewardItemId: "items:/Lotus/Powersuits/Geode/Geode",
            rewardAlias: {
                value: "Test Reward",
                scope: "exact-source",
                sourceDataset: "Test",
                rationale: "Test",
                evidence: { source: "official", dataset: "Test", confidence: "verified" },
            },
            sourceId: `data:node/mars/historical-node-${index}`,
            sourceKind: "mission",
            context: { locationLabel: `Mars / Historical Node ${index}` },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 0.1, semantics: "table-slot" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "retired",
            evidence: [{ source: "official", dataset: "Test", sourceUrl: "https://www.warframe.com/droptables", confidence: "verified" }],
        }));

        const routes = [MISSION_ROUTE, ...historicalRoutes];
        const render = (query?: string, showAll?: boolean) => load(renderToStaticMarkup(createElement(AcquisitionRouteList, { routes, query, showAll })));
        expect(render()("details > summary")).toHaveLength(15);
        vi.stubGlobal("window", {});
        const $ = render();
        expect($("h4").map((_, node) => $(node).text()).get()).toEqual([
            "Current methods · 1", "Unavailable methods · 14 (showing 11)",
        ]);
        expect($("details > summary")).toHaveLength(12);
        expect($("button[aria-expanded=false]").text()).toBe("Show all 15 methods");
        const filtered = render("Historical Node");
        expect(filtered("details > summary")).toHaveLength(12);
        expect(filtered("button[aria-expanded=false]").text()).toBe("Show all 14 methods");
        const restored = render("Historical Node", true);
        expect(restored("details > summary")).toHaveLength(14);
        expect(restored("button[aria-expanded=true]").text()).toBe("Show fewer methods");
        const miss = load(renderToStaticMarkup(createElement(AcquisitionRouteList, {
            routes, query: "no-such-route", onResetFilters: () => undefined,
        })));
        expect(miss("details > summary")).toHaveLength(0);
        expect(miss("[role=status]").text()).toContain("No routes match the active filters");
        expect(miss("[role=status] button").text()).toBe("Clear filters");
        const cleared = render("   ");
        expect(cleared("h4").map((_, node) => cleared(node).text()).get()).toEqual([
            "Current methods · 1", "Unavailable methods · 14 (showing 11)",
        ]);
        expect(cleared("details > summary")).toHaveLength(12);
        expect(cleared("button[aria-expanded=false]").text()).toBe("Show all 15 methods");
    });

    it("keeps distinct reward facts for the same source without listing identical routes twice", () => {
        const rotationA: AcquisitionRoute = {
            ...MISSION_ROUTE,
            id: "rotation-a",
            context: { ...MISSION_ROUTE.context, rotation: "A" },
        };
        const unrelated: AcquisitionRoute = { ...rotationA, id: "other-mission", sourceId: "data:node/mars/wahiba" };
        const $ = load(renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, {
            loading: false, error: false, blueprintRoutes: [], recipes: [],
            routes: [MISSION_ROUTE, rotationA, { ...rotationA, id: "duplicate-a" }, unrelated],
        })));
        expect($("[aria-live=polite]").text()).toBe("3 routes");
        expect($("details > summary").filter((_, row) => $(row).text().includes("Rotation C"))).toHaveLength(1);
        expect($("details > summary").filter((_, row) => $(row).text().includes("Rotation A"))).toHaveLength(2);
    });

    it("preserves sorted order, lead exclusion, and distinct-source preview across query and methodFilter transitions", () => {
        const makeRoute = (id: string, sourceId: string, sourceKind: AcquisitionRoute["sourceKind"], rate: number, label: string): AcquisitionRoute => ({
            ...MISSION_ROUTE,
            id,
            sourceId,
            sourceKind,
            context: { locationLabel: label, isEvent: false, ...(sourceKind === "mission" ? { nodeId: sourceId } : {}) },
            chance: { kind: "known", value: rate, semantics: "table-slot" },
        });
        const lead = makeRoute("route:lead", "data:node/mars/alpha", "mission", 0.5, "Mars / Alpha");
        const repeat = makeRoute("route:repeat", "data:node/mars/alpha", "mission", 0.4, "Mars / Alpha");
        const enemy = makeRoute("route:enemy", "data:enemymod/beta", "enemy", 0.3, "Mars / Beta");
        const extras = Array.from({ length: 12 }, (_, index) => makeRoute(
            `route:extra-${index}`,
            `data:node/mars/extra-${index}`,
            "mission",
            0.2 - index * 0.01,
            `Mars / Extra ${index}`,
        ));
        const routes = [repeat, ...extras, enemy, lead];
        vi.stubGlobal("window", {});
        const render = (props: Partial<Parameters<typeof AcquisitionRouteList>[0]> = {}) => load(
            renderToStaticMarkup(createElement(AcquisitionRouteList, {
                routes, leadRouteId: lead.id, sortMode: "recommended", ...props,
            })),
        );

        const initial = render();
        const initialSummaries = initial("details > summary").map((_, node) => initial(node).text()).get();
        expect(initialSummaries).toHaveLength(13); // 1 lead + 12 preview rows
        expect(initialSummaries[0]).toContain("Lead route");
        expect(initialSummaries[0]).toContain("Alpha");
        // Distinct sources appear before repeating the lead source in the 12-row preview.
        expect(initialSummaries.slice(1).some(text => text.includes("Alpha"))).toBe(false);
        const matchingMissions = render({ query: "Extra", methodFilter: "mission" });
        const matchingRows = matchingMissions("details > summary");
        expect(matchingRows).toHaveLength(12);
        expect(matchingRows.first().text()).toContain("Extra 0");
        expect(matchingRows.last().text()).toContain("Extra 11");

        const enemyOnly = render({ methodFilter: "enemy" });
        expect(enemyOnly("details > summary")).toHaveLength(1);
        expect(enemyOnly("details > summary").text()).toContain("Beta");

        const miss = render({ query: "nonmatching" });
        expect(miss("details > summary")).toHaveLength(0);

        const cleared = render({ query: "" });
        expect(cleared("details > summary").map((_, node) => cleared(node).text()).get()).toEqual(initialSummaries);
    });

    it("presents a single Flawed Blunderbuss purchase instead of a farming workbench", async () => {
        stubBucketFetch();
        const data = await loadItemAcquisitionMethodsData(FLAWED);
        expect(data.routes).toHaveLength(1);
        const $ = load(renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, {
            loading: false, ...data, catalogId: FLAWED, initialFilterState: { filtersOpen: true },
        })));
        const card = $("section[aria-label='Purchase route']");
        expect(card.text()).toContain("Visit Iron Wake on Earth");
        expect(card.text()).toContain("Mod Storage Box near Cressa Tal");
        expect(card.text()).toContain("Requires Chains of Harrow");
        expect(card.text()).toContain("10,000 Cr");
        expect(card.find("details summary").text()).toContain("Details & sources");
        expect(card.find("details").text()).toContain("10,000 Credits per purchase");
        expect(card.find("details").text()).toContain("Untradeable");
        expect(card.find("a[href='https://www.warframe.com/en/patch-notes/pc/34-0-0']")).toHaveLength(1);
        expect($("select, input, button")).toHaveLength(0);
        expect(card.text()).not.toContain("Guaranteed reward");
    });

    it("shows one set of filters and the compound Jackal and Arid Butcher rates for Standard Blunderbuss", async () => {
        stubBucketFetch();
        const data = await loadItemAcquisitionMethodsData(STANDARD);
        const render = (initialFilterState?: { filtersOpen: boolean; query?: string }) => load(renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, {
            loading: false, ...data, catalogId: STANDARD, initialFilterState,
        })));
        const unfiltered = render();
        expect(unfiltered("button").first().text()).toBe("Find routes");
        expect(unfiltered("select")).toHaveLength(0);
        const lead = unfiltered("details > summary").first().text();
        expect(lead).toContain("Lead route");
        expect(lead).toContain("Defeat Jackal");
        expect(lead).toContain("Fossa, Venus · Assassination");
        expect(lead).toContain("75.88% · per kill");
        const jackal = data.routes.find(route => route.sourceId === "data:enemymod/jackal")!;
        expect(jackal.context.tableId).toMatch(/\/9fd531ec185b75e7b4f91700eef72478$/);
        expect(evaluateRoutePlayerAccess(jackal, {
            hasAccountData: true, completedPrereqs: { [PR.JUNCTION_VENUS_EARTH]: false }, masteryRank: null,
        }).status).toBe("locked");

        const $ = render({ filtersOpen: true });
        const summary = $("details > summary");
        expect($("select").filter((_, element) => $(element).parent().contents().first().text().trim() === "Sort")).toHaveLength(1);
        expect($("input[type=search]")).toHaveLength(1);
        expect($("input[type=checkbox]").toArray().map(element => $(element).parent().text().trim()))
            .toEqual(["Farmable now", "Exclude vaulted", "Accessible to me"]);
        expect(summary.filter((_, element) => $(element).text().includes("Defeat Jackal"))).toHaveLength(1);
        expect(summary.map((_, element) => $(element).text()).get()).toEqual(unfiltered("details > summary").map((_, element) => unfiltered(element).text()).get());
        expect($("[aria-live=polite]").text()).toBe(`${data.routes.length} routes`);
        const arid = summary.filter((_, element) => $(element).text().includes("Defeat Arid Butcher"));
        expect(arid.text()).toContain("1.14% · per kill");
        expect(arid.parent().text()).toContain("3% enemy mod roll × 37.94% table share = 1.138% per kill");
        expect(arid.parent().find("a").map((_, element) => $(element).attr("href")).get()).toEqual(["https://www.warframe.com/droptables"]);

        const search = render({ filtersOpen: true, query: "Defeat Jackal" });
        expect(search("details > summary").text()).toContain("Defeat Jackal");
        expect(search("details > summary").text()).not.toContain("Arid Butcher");
        expect(search("[aria-live=polite]").text()).toBe(`1 of ${data.routes.length} routes`);
    });

    it("keeps a promoted blueprint named alongside its unlock requirement", () => {
        const blueprintId = "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint";
        const route: AcquisitionRoute = { ...MISSION_ROUTE, rewardItemId: blueprintId,
            prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }] };
        const $ = load(renderToStaticMarkup(createElement(AcquisitionRouteList, {
            routes: [route], leadRouteId: route.id, blueprintRouteIds: new Set([route.id]),
        })));
        const lead = $("details > summary").first().text();
        expect(lead).toContain("Citrine Blueprint");
        expect(lead).toContain("Requires Heart of Deimos");
    });

    it("shows both fragment payments on the actionable Otak exchange row", () => {
        const route: AcquisitionRoute = { ...MISSION_ROUTE, sourceKind: "vendor", sourceId: "data:vendor/deimos/otak",
            inputDisposition: "known", inputs: [
                { itemId: "items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal", count: 60 },
                { itemId: "items:/Lotus/Types/Items/MiscItems/LastWishItems/RedCrystal", count: 60 },
            ],
        };
        const $ = load(renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, {
            loading: false, error: false, routes: [route], blueprintRoutes: [], recipes: [],
        })));
        const purchase = $("section[aria-label='Purchase route']").find(".tabular-nums").first().text();
        expect(purchase).toMatch(/60 Belric Crystal Fragment[s]? \+ 60 Rania Crystal Fragment[s]?/);
    });

    it("shows Dry Dock crafting and its cost without calling it blueprint replication", () => {
        const sigma: AcquisitionRoute = { ...MISSION_ROUTE, sourceKind: "clan", sourceId: "data:dojo/dry-dock",
            context: { variant: "Sigma" }, costsDisposition: "known", costs: [{ currencyId: "currency:credits", amount: 10_000 }],
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
        };
        const $ = load(renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, {
            loading: false, error: false, routes: [sigma], blueprintRoutes: [], recipes: [],
        })));
        const row = $("section[aria-label='Purchase route']");
        expect(row.text()).toContain("Craft a Sigma armament at the Clan Dojo Dry Dock");
        expect(row.text()).not.toContain("Replicate at");
        expect(row.find(".tabular-nums").first().text()).toBe("10,000 Cr");
    });

    it("keeps a rate conditional when the trigger is unknown and sorts by effective chance when the trigger is known", () => {
        const chance: AcquisitionRoute["chance"] = {
            kind: "conditional", value: 0.9, semantics: "table-slot", condition: "The enemy drop-table roll occurs.",
            trigger: { kind: "unknown", reason: "No published trigger" },
        };
        expect(computeEffectiveRouteChance(chance)).toMatchObject({
            effectiveValue: null, formattedPrimary: "90%", unit: "of conditional table",
            breakdownText: "The enemy drop-table roll occurs. · trigger chance not established",
        });
        const enemyA: AcquisitionRoute = { ...MISSION_ROUTE, id: "a", sourceKind: "enemy", sourceId: "data:enemymod/arid-butcher", context: {},
            chance: { ...chance, trigger: { kind: "known", value: 0.03, semantics: "independent-roll" } } };
        const enemyB: AcquisitionRoute = { ...enemyA, id: "b", sourceId: "data:enemymod/jackal",
            context: { nodeId: "data:node/venus/fossa" }, chance: { ...chance, value: 0.4, trigger: { kind: "known", value: 0.5, semantics: "independent-roll" } } };
        expect(describeAcquisitionAction(enemyB)).toMatchObject({ action: "Defeat Jackal", destination: "Fossa, Venus · Assassination", condition: "20% · per kill" });
        const $ = load(renderToStaticMarkup(createElement(AcquisitionRouteList, { routes: [enemyA, enemyB], sortMode: "chance_desc" })));
        expect($("details > summary").map((_, element) => $(element).text()).get().join("|")).toMatch(/Defeat Jackal.*20%.*\|Defeat Arid Butcher.*2\.7%/);
    });

    it("limits Farmable now to verified permanent repeatable gameplay sources", () => {
        const validEnemy: AcquisitionRoute = { ...MISSION_ROUTE, sourceKind: "enemy", sourceId: "data:enemymod/arid-butcher", context: {} };
        const wiki = { ...LIVE_DROP_EVIDENCE, source: "warframe-wiki" as const };
        const vendor: AcquisitionRoute = { ...MISSION_ROUTE, sourceKind: "vendor", sourceId: "data:vendor/deimos/otak", context: {},
            evidence: [{ ...wiki, dataset: "Warframe Wiki: Otak" }] };
        const market: AcquisitionRoute = { ...MISSION_ROUTE, sourceKind: "market", sourceId: "data:market/credits", context: {},
            evidence: [{ ...wiki, dataset: "Warframe Wiki: Market revision" }] };
        const clan: AcquisitionRoute = { ...MISSION_ROUTE, sourceKind: "clan", sourceId: "data:clan/tenno-lab", context: {},
            evidence: [{ ...wiki, dataset: "Warframe Wiki: Tenno Lab Warframe blueprint" }], prerequisites: [{ kind: "clan-research", id: "clan_research_volt" }] };
        const vaulted: AcquisitionRoute = { ...MISSION_ROUTE, rewardItemId: getRelicInventoryIds("data:relic/lith/e2")[0]! };
        const enemyUnverified: AcquisitionRoute = { ...validEnemy, availability: "unknown", evidence: [{ ...LIVE_DROP_EVIDENCE, confidence: "inferred" }] };
        expect([MISSION_ROUTE, validEnemy].map(route => isRouteFarmableNow(route))).toEqual([true, true]);
        for (const route of [vendor, market, clan, vaulted, enemyUnverified,
            { ...MISSION_ROUTE, repeatability: "one-time" }, { ...MISSION_ROUTE, repeatability: "event-limited" },
            { ...MISSION_ROUTE, availability: "retired" }, { ...MISSION_ROUTE, availability: "temporarily-unavailable" },
        ] satisfies AcquisitionRoute[]) expect(isRouteFarmableNow(route)).toBe(false);
    });

    it("gates Farmable now on live Cetus daylight only for verified rotational Tusk Thumper resource routes", () => {
        const tuskBull: AcquisitionRoute = {
            ...MISSION_ROUTE,
            id: "route:test/tusk-thumper-bull-resource",
            sourceKind: "enemy",
            sourceId: "data:enemydrop/tusk-thumper-bull",
            context: { availabilityWindow: CETUS_DAYLIGHT_WINDOW, locationLabel: "Plains of Eidolon" },
        };
        const tuskDoma: AcquisitionRoute = {
            ...tuskBull,
            id: "route:test/tusk-thumper-doma-resource",
            sourceId: "data:enemydrop/tusk-thumper-doma",
        };
        const tuskModTable: AcquisitionRoute = {
            ...tuskBull,
            id: "route:test/tusk-thumper-bull-mod",
            sourceId: "data:enemymod/tusk-thumper-bull",
        };
        const tuskWithoutExactWindow: AcquisitionRoute = {
            ...tuskBull,
            id: "route:test/tusk-thumper-bull-no-window",
            context: { locationLabel: "Plains of Eidolon" },
        };
        const narmerPermanent: AcquisitionRoute = {
            ...MISSION_ROUTE,
            id: "route:test/narmer-thumper-permanent",
            sourceKind: "enemy",
            sourceId: "data:resourcebyavatar/narmer-thumper",
            context: { enemyId: "data:resourcebyavatar/narmer-thumper", tableId: "narmer-thumper-table", locationLabel: "Plains of Eidolon" },
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "other", id: PR.HUB_CETUS }, { kind: "quest", id: PR.NEW_WAR }],
            evidence: [
                { ...LIVE_DROP_EVIDENCE, locator: "narmer-thumper-table" },
                { source: "warframe-wiki", dataset: "Warframe Wiki: Module:DropTables/data", confidence: "verified" },
                { source: "warframe-wiki", dataset: "Warframe Wiki: Tusk Thumper", field: NARMER_THUMPER_ENCOUNTER, confidence: "verified" },
                { source: "warframe-wiki", dataset: "Warframe Wiki: Bounty", field: NARMER_BOUNTIES_ALL_DAY, confidence: "verified" },
            ],
        };
        const narmerRotational: AcquisitionRoute = {
            ...tuskBull,
            id: "route:test/narmer-thumper-doma-rotational",
            sourceId: "data:enemydrop/narmer-thumper-doma",
        };
        const unrelatedRotational: AcquisitionRoute = {
            ...tuskBull,
            id: "route:test/eidolon-vomvalyst",
            sourceId: "data:resourcebyavatar/eidolon-vomvalyst",
        };
        const ghoulRotational: AcquisitionRoute = {
            ...tuskBull,
            id: "route:test/ghoul-auger-alpha",
            sourceId: "data:enemydrop/ghoul-auger-alpha",
        };
        const vaulted: AcquisitionRoute = {
            ...MISSION_ROUTE,
            id: "route:test/vaulted-drop",
            rewardItemId: getRelicInventoryIds("data:relic/lith/e2")[0]!,
            context: { ...MISSION_ROUTE.context, availabilityWindow: CETUS_DAYLIGHT_WINDOW },
        };

        // Verified rotational Tusk Thumper resource routes require live Cetus daylight.
        for (const route of [tuskBull, tuskDoma]) {
            expect(isCetusDaylightFarmableRoute(route)).toBe(true);
            expect(isRouteFarmableNow(route)).toBe(false);
            expect(isRouteFarmableNow(route, false)).toBe(false);
            expect(isRouteFarmableNow(route, true)).toBe(true);
        }

        // Permanent Narmer routes stay farmable regardless of Cetus daylight.
        expect(isCetusDaylightFarmableRoute(narmerPermanent)).toBe(false);
        expect(isRouteFarmableNow(narmerPermanent, false)).toBe(true);
        expect(isRouteFarmableNow(narmerPermanent, true)).toBe(true);

        // Non-Tusk, mod-table, missing-window, event, vaulted, retired, one-time, or unverified routes stay excluded.
        for (const route of [
            tuskModTable,
            tuskWithoutExactWindow,
            narmerRotational,
            { ...narmerPermanent, evidence: narmerPermanent.evidence.slice(0, -1) },
            unrelatedRotational,
            ghoulRotational,
            vaulted,
            { ...tuskBull, context: { ...tuskBull.context, isEvent: true } },
            { ...tuskBull, availability: "retired" },
            { ...tuskBull, availability: "temporarily-unavailable" },
            { ...tuskBull, availability: "unknown" },
            { ...tuskBull, repeatability: "one-time" },
            { ...tuskBull, repeatability: "event-limited" },
            { ...tuskBull, repeatability: "unknown" },
            { ...tuskBull, evidence: [{ ...LIVE_DROP_EVIDENCE, confidence: "inferred" }] },
        ] satisfies AcquisitionRoute[]) {
            expect(isCetusDaylightFarmableRoute(route)).toBe(false);
            expect(isRouteFarmableNow(route, false)).toBe(false);
            expect(isRouteFarmableNow(route, true)).toBe(false);
        }
    });

    it("does not guess lock state without recorded progress and filters to confirmed access", () => {
        const gatedRoute: AcquisitionRoute = { ...MISSION_ROUTE, id: "gated", sourceKind: "enemy", sourceId: "data:enemymod/jackal", context: {},
            prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: "quest_chains_of_harrow" }, { kind: "mastery", id: "mastery_rank_5" }] };
        const noData = { hasAccountData: false, completedPrereqs: {}, masteryRank: null };
        const locked = { hasAccountData: true, completedPrereqs: { quest_chains_of_harrow: true }, masteryRank: 4 };
        const unlocked = { ...locked, masteryRank: 5 };
        expect(evaluateRoutePlayerAccess(gatedRoute, noData)).toEqual({ status: "requirements-unverified", missingLabels: ["Chains of Harrow", "Mastery Rank 5"] });
        expect(evaluateRoutePlayerAccess({ ...MISSION_ROUTE, prerequisitesDisposition: "unknown" }, noData).status).toBe("requirements-unverified");
        expect(evaluateRoutePlayerAccess(gatedRoute, locked)).toEqual({ status: "locked", missingLabels: ["Mastery Rank 5"] });
        expect(evaluateRoutePlayerAccess(gatedRoute, unlocked)).toEqual({ status: "accessible", missingLabels: [] });
        expect(evaluateRoutePlayerAccess(gatedRoute, { ...unlocked, completedPrereqs: { quest_chains_of_harrow: false } }))
            .toEqual({ status: "locked", missingLabels: ["Chains of Harrow"] });
        const render = (playerProgress: typeof noData | typeof unlocked, accessibleOnly: boolean) => load(renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, {
            loading: false, error: false, routes: [MISSION_ROUTE, gatedRoute], blueprintRoutes: [], recipes: [], playerProgress,
            initialFilterState: { accessibleOnly, filtersOpen: true },
        })));
        const unverifiedUi = render(noData, false);
        expect(unverifiedUi("details").text()).toContain("Requirements unverified");
        expect(unverifiedUi("details").text()).not.toContain("Locked");
        expect(render(locked, false)("details").text()).toContain("Locked");
        const filteredWithoutData = render(noData, true);
        expect(filteredWithoutData("fieldset").next("p").text()).toContain("Without recorded progress");
        expect(filteredWithoutData("details > summary").text()).not.toContain("Jackal");
        expect(render(locked, true)("details > summary").text()).not.toContain("Jackal");
        expect(render(unlocked, true)("details").text()).toContain("Requirements met");
    });

    it("hides vaulted drops and unstocked vaulted openings without hiding unrelated history", () => {
        const itemId = getRelicInventoryIds("data:relic/lith/e2")[0]!;
        const historical: AcquisitionRoute = { ...MISSION_ROUTE, id: "history", sourceId: "data:node/phobos/opik", context: {}, availability: "retired" };
        const vaultedDrop: AcquisitionRoute = { ...MISSION_ROUTE, id: "vaultedDrop", rewardItemId: itemId };
        const opening: AcquisitionRoute = { ...MISSION_ROUTE, id: "opening", sourceKind: "relic", sourceId: "data:relic/lith/e2",
            inputDisposition: "known", inputs: [{ itemId, count: 1 }], context: { baseRelicId: itemId, refinement: "intact" } };
        const unrecorded = { hasAccountData: false, completedPrereqs: {}, masteryRank: null };
        const stocked = { ...unrecorded, hasAccountData: true, inventoryCounts: { [itemId]: 1 } };
        expect(evaluateRoutePlayerAccess(opening, unrecorded).status).toBe("requirements-unverified");
        expect(evaluateRoutePlayerAccess(opening, { ...stocked, inventoryCounts: { [itemId]: 0 } }).status).toBe("locked");
        expect(evaluateRoutePlayerAccess(opening, stocked).status).toBe("accessible");
        expect(isRouteExcludedWhenHidingVaulted(vaultedDrop, stocked)).toBe(true);
        expect(isRouteExcludedWhenHidingVaulted(opening, unrecorded)).toBe(true);
        expect(isRouteExcludedWhenHidingVaulted(opening, stocked)).toBe(false);
        expect(isRouteExcludedWhenHidingVaulted(historical, stocked)).toBe(false);
        const render = (query: string) => load(renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, {
            loading: false, error: false, routes: [MISSION_ROUTE, historical, vaultedDrop, opening], blueprintRoutes: [], recipes: [],
            initialFilterState: { query, excludeVaulted: true }, playerProgress: stocked,
        })));
        const $ = render("");
        expect($("[aria-live=polite]").text()).toBe("3 of 4 routes");
        expect($("h4").text()).toContain("Relic openings");
        expect($("details > summary").text()).toContain("Opik");
        const empty = render("No such source");
        expect(empty("[role=status]").text()).toContain("No routes match the active filters");
        expect(empty("[role=status] button").text()).toBe("Clear filters");
    });

    it("uses authoritative Primed Blunderbuss release eligibility even if routes or filters are present", async () => {
        const data = await loadItemAcquisitionMethodsData(PRIMED);
        expect(data.disposition?.status).toBe("unresolved");
        const $ = load(renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, {
            loading: false, ...data, catalogId: PRIMED, initialFilterState: { filtersOpen: true },
            routes: [{ ...MISSION_ROUTE, sourceKind: "vendor", sourceId: "data:vendor/iron-wake/steel-meridian-surplus" }],
            playableVariants: [{ ref: { kind: "mod", id: STANDARD.slice(5) }, name: "Blunderbuss" }],
        })));
        const card = $("section[aria-label='Acquisition status']");
        expect(card.text()).toContain("Release Status Unverified");
        expect(card.text()).toContain("held out of playable catalog until confirmed");
        expect(card.find("[aria-label='Evidence sources']")).toHaveLength(0);
        expect(card.find("a[href^='#search-detail']").text()).toBe("Blunderbuss");
        expect($("select, input, button, details, [role=tab]")).toHaveLength(0);
        expect(card.text()).not.toContain("Iron Wake");
    });

    it("collapses per-relic refinements in How to Get, defaults Uncommon drops to Flawless, shows Owned + Vaulted/Active badges, and sorts Active then Owned Vaulted then Unowned Vaulted", async () => {
        stubBucketFetch();
        const reaperBlade = "items:/Lotus/Types/Recipes/Weapons/WeaponParts/PrimeScytheBlade";
        const data = await loadItemAcquisitionMethodsData(reaperBlade);
        expect(data.routes.length).toBe(16);

        // Blank profile: Stock unrecorded, 4 collapsed rows (not 16), Flawless (17%) recommended, Evergreen Axi F6 ranked #1 ahead of Vaulted relics.
        const blank = load(renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, {
            loading: false, ...data, catalogId: reaperBlade,
        })));
        expect(blank("[aria-live=polite]").text()).toBe("4 routes");
        expect(blank("h4").text()).toContain("Relic openings · 4");
        const blankSummaries = blank("details > summary").map((_, node) => blank(node).text()).get();
        expect(blankSummaries).toHaveLength(4);
        expect(blankSummaries[0]).toContain("Open Relic: Axi F6");
        expect(blankSummaries[0]).toContain("Recommended: Flawless (50 traces)");
        expect(blankSummaries[0]).toContain("Evergreen (Perita)");
        expect(blankSummaries[0]).toContain("Stock unrecorded");
        expect(blankSummaries[0]).toContain("17% · of reward table");
        for (const vaultedRow of blankSummaries.slice(1)) {
            expect(vaultedRow).toContain("Vaulted");
            expect(vaultedRow).toContain("Stock unrecorded");
            expect(vaultedRow).toContain("Recommended: Flawless (50 traces)");
        }

        // Sparse profile without full inventory snapshot: recorded Meso F2 shows Owned 3, unrecorded Axi F6 stays Stock unrecorded.
        const mesoIds = getRelicInventoryIds("data:relic/meso/f2");
        const mesoIntact = mesoIds.find(id => id.endsWith("Bronze"))!;
        const mesoFlawless = mesoIds.find(id => id.endsWith("Gold"))!;
        const sparseProgress = {
            hasAccountData: true,
            completedPrereqs: {},
            masteryRank: 15,
            inventoryCounts: { [mesoIntact]: 2, [mesoFlawless]: 1 },
        };
        const sparse = load(renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, {
            loading: false, ...data, catalogId: reaperBlade, playerProgress: sparseProgress,
        })));
        const sparseSummaries = sparse("details > summary").map((_, node) => sparse(node).text()).get();
        expect(sparseSummaries[0]).toContain("Open Relic: Axi F6");
        expect(sparseSummaries[0]).toContain("Stock unrecorded");
        expect(sparseSummaries[1]).toContain("Open Relic: Meso F2");
        expect(sparseSummaries[1]).toContain("Owned 3");
        // Void Fissure is not completed in sparseProgress, so real progression gate stays honest.
        expect(sparse("details").eq(1).text()).toContain("Requirements unverified");
        expect(sparse("details").eq(1).text()).toContain("Requires Void Fissure");

        // Full snapshot + Void Fissure unlocked + Intact-only Meso F2 stock: Axi F6 shows Owned 0, Meso F2 shows Requirements met across refinements.
        const stockedProgress = {
            hasAccountData: true,
            completedPrereqs: { [PR.ACTIVITY_VOID_FISSURES]: true },
            masteryRank: 15,
            hasInventorySnapshot: true,
            inventoryCounts: { [mesoIntact]: 2 },
        };
        const stocked = load(renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, {
            loading: false, ...data, catalogId: reaperBlade, playerProgress: stockedProgress,
        })));
        const stockedSummaries = stocked("details > summary").map((_, node) => stocked(node).text()).get();
        expect(stockedSummaries[0]).toContain("Open Relic: Axi F6");
        expect(stockedSummaries[0]).toContain("Evergreen (Perita)");
        expect(stockedSummaries[0]).toContain("Owned 0");
        expect(stockedSummaries[1]).toContain("Open Relic: Meso F2");
        expect(stockedSummaries[1]).toContain("Vaulted");
        expect(stockedSummaries[1]).toContain("Owned 2");
        expect(stockedSummaries[2]).toContain("Open Relic: Lith M8");
        expect(stockedSummaries[2]).toContain("Owned 0");
        expect(stockedSummaries[3]).toContain("Open Relic: Neo E1");
        expect(stockedSummaries[3]).toContain("Owned 0");

        // Expanded Meso F2 row lists all 4 refinement odds with Flawless marked Recommended, Intact ×2 owned, and is NOT falsely Locked.
        const axiDetails = stocked("details").eq(0).text();
        expect(axiDetails).toContain("Locked");
        const mesoDetails = stocked("details").eq(1).text();
        expect(mesoDetails).toContain("Refinement odds · Uncommon slot");
        expect(mesoDetails).toContain("Intact");
        expect(mesoDetails).toContain("11% · of reward table");
        expect(mesoDetails).toContain("×2");
        expect(mesoDetails).toContain("FlawlessRecommended50 traces");
        expect(mesoDetails).toContain("Radiant");
        expect(mesoDetails).toContain("20% · of reward table");
        expect(mesoDetails).toContain("Consumes 1 × Relic: Meso F2 per opening (+ 50 Void Traces from Intact for Flawless)");
        expect(mesoDetails).not.toContain("Locked");
        expect(mesoDetails).toContain("Requirements unverified");

        // Exclude vaulted keeps Active Axi F6 and Intact-owned Meso F2 with its Flawless recommendation and 4-tier breakdown intact.
        const keptVaulted = load(renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, {
            loading: false, ...data, catalogId: reaperBlade, playerProgress: stockedProgress,
            initialFilterState: { excludeVaulted: true },
        })));
        expect(keptVaulted("[aria-live=polite]").text()).toBe("2 of 4 routes");
        const keptSummaries = keptVaulted("details > summary").map((_, node) => keptVaulted(node).text()).get();
        expect(keptSummaries[0]).toContain("Open Relic: Axi F6");
        expect(keptSummaries[1]).toContain("Open Relic: Meso F2");
        expect(keptSummaries[1]).toContain("Recommended: Flawless (50 traces)");
        expect(keptVaulted("details").eq(1).text()).toContain("Refinement odds · Uncommon slot");

        // When prerequisites are fully known and satisfied, Intact-owned stock marks the collapsed Flawless row Requirements met and passes Accessible to me.
        const knownPrereqRoutes = data.routes.map(route => ({
            ...route,
            prerequisitesDisposition: "known" as const,
            prerequisites: [{ kind: "other" as const, id: PR.ACTIVITY_VOID_FISSURES }],
        }));
        const accessibleVaulted = load(renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, {
            loading: false, ...data, routes: knownPrereqRoutes, catalogId: reaperBlade, playerProgress: stockedProgress,
            initialFilterState: { excludeVaulted: true, accessibleOnly: true },
        })));
        expect(accessibleVaulted("[aria-live=polite]").text()).toBe("1 of 4 routes");
        expect(accessibleVaulted("details > summary").text()).toContain("Open Relic: Meso F2");
        expect(accessibleVaulted("details > summary").text()).toContain("Recommended: Flawless (50 traces)");
        expect(accessibleVaulted("details").text()).toContain("Requirements met · 2 owned across refinements");

        // Live Prime Resurgence rotates Lith M8 into the farmable bucket ahead of owned Vaulted Meso F2 and keeps it visible when excluding vaulted.
        const now = Date.now();
        const resurgenceProgress = {
            ...stockedProgress,
            vaultTrader: {
                active: true,
                character: "Varzia",
                location: "Maroo's Bazaar",
                observedAt: new Date(now).toISOString(),
                activation: new Date(now - 60_000).toISOString(),
                expiry: new Date(now + 3_600_000).toISOString(),
                inventory: [{ item: "Lith M8 Relic" }],
            },
        };
        const resurgence = load(renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, {
            loading: false, ...data, catalogId: reaperBlade, playerProgress: resurgenceProgress,
            initialFilterState: { excludeVaulted: true },
        })));
        const resurgenceSummaries = resurgence("details > summary").map((_, node) => resurgence(node).text()).get();
        expect(resurgenceSummaries).toHaveLength(3);
        expect(resurgenceSummaries[0]).toContain("Open Relic: Axi F6");
        expect(resurgenceSummaries[1]).toContain("Open Relic: Lith M8");
        expect(resurgenceSummaries[1]).toContain("Prime Resurgence");
        expect(resurgenceSummaries[2]).toContain("Open Relic: Meso F2");
        expect(resurgenceSummaries[2]).toContain("Owned 2");

        // Highest-chance sort mode surfaces Radiant (20%) while keeping 4 collapsed rows.
        const chanceSorted = load(renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, {
            loading: false, ...data, catalogId: reaperBlade, initialFilterState: { sortMode: "chance_desc" },
        })));
        const chanceSummaries = chanceSorted("details > summary").map((_, node) => chanceSorted(node).text()).get();
        expect(chanceSummaries).toHaveLength(4);
        expect(chanceSummaries[0]).toContain("Radiant (100 traces) · Best odds");
        expect(chanceSummaries[0]).toContain("20% · of reward table");

        // Source-name sort mode sorts strictly alphabetically even when Meso F2 is owned.
        const nameSorted = load(renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, {
            loading: false, ...data, catalogId: reaperBlade, playerProgress: stockedProgress,
            initialFilterState: { sortMode: "source_asc" },
        })));
        const nameOrder = nameSorted("details > summary").map((_, node) => nameSorted(node).text()).get();
        expect(nameOrder[0]).toContain("Open Relic: Axi F6");
        expect(nameOrder[1]).toContain("Open Relic: Lith M8");
        expect(nameOrder[2]).toContain("Open Relic: Meso F2");
        expect(nameOrder[3]).toContain("Open Relic: Neo E1");
    });

    it("recommends Intact on Common relics and Flawless on Uncommon relics for the same item", async () => {
        stubBucketFetch();
        const bratonBp = "items:/Lotus/Types/Recipes/Weapons/BratonPrimeBlueprint";
        const data = await loadItemAcquisitionMethodsData(bratonBp);
        const $ = load(renderToStaticMarkup(createElement(AcquisitionRouteList, { routes: data.routes, showAll: true })));
        const summaries = $("details > summary").map((_, node) => $(node).text()).get();
        const neoT3 = summaries.find(text => text.includes("Open Relic: Neo T3"));
        const lithB11 = summaries.find(text => text.includes("Open Relic: Lith B11"));
        expect(neoT3).toContain("Recommended: Intact (0 traces)");
        expect(neoT3).toContain("25.33% · of reward table");
        expect(lithB11).toContain("Recommended: Flawless (50 traces)");
        expect(lithB11).toContain("17% · of reward table");
    });

    it("strips circular Void Relic Refinement routes from refined relic dossiers and shows real Intact farming routes instead", async () => {
        stubBucketFetch();
        const axiF6Radiant = "items:/Lotus/Types/Game/Projections/T4VoidProjectionFrostPrimeAPlatinum";
        const data = await loadItemAcquisitionMethodsData(axiF6Radiant);
        expect(data.error).toBe(false);
        expect(data.routes.length).toBeGreaterThan(0);
        expect(data.routes.every(route => route.sourceId !== "data:relic-refinement")).toBe(true);
        expect(data.refinedRelicNote).toMatchObject({
            baseRelicName: "Axi F6 Intact",
            targetRelicName: "Axi F6 Radiant",
            traceCost: 100,
        });
        const html = renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, { loading: false, ...data, catalogId: axiF6Radiant }));
        expect(html).not.toContain("Void Relic Refinement");
        expect(html).toContain("Axi F6 Radiant");
        expect(html).toContain("does not drop directly");
        expect(html).toContain("100 Void Traces from Intact");
        expect(html).toContain("Perita");

        // Vaulted refined relic shows no circular refinement routes and surfaces its Vaulted disposition.
        const lithM8Radiant = "items:/Lotus/Types/Game/Projections/T1VoidProjectionFrostMagVaultAPlatinum";
        const vaultedData = await loadItemAcquisitionMethodsData(lithM8Radiant);
        expect(vaultedData.routes).toEqual([]);
        expect(vaultedData.refinedRelicNote?.baseRelicName).toBe("Lith M8 Intact");
        const vaultedHtml = renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, { loading: false, ...vaultedData, catalogId: lithM8Radiant }));
        expect(vaultedHtml).not.toContain("Void Relic Refinement");
        expect(vaultedHtml).toContain("Lith M8 Radiant");
        expect(vaultedHtml).toContain("does not drop directly");

        // RelicAcquisitionMethods ("Where to farm" in Relic Planner) strips all 6 circular refinement routes for both active and vaulted relics.
        const manifest = getActiveAcquisitionManifest();
        const axiF6AllRoutes = (await Promise.all(getRelicInventoryIds("data:relic/axi/f6").map(id => loadDossierRoutes(id, manifest)))).flat();
        expect(axiF6AllRoutes.some(route => route.sourceId === "data:relic-refinement")).toBe(true);
        const axiF6FarmRoutes = filterRelicFarmingRoutes(axiF6AllRoutes);
        expect(axiF6FarmRoutes.length).toBeGreaterThan(0);
        expect(axiF6FarmRoutes.every(route => route.sourceId !== "data:relic-refinement")).toBe(true);
        expect(axiF6FarmRoutes.some(route => route.sourceKind === "mission" || route.sourceKind === "vendor")).toBe(true);

        const lithM8AllRoutes = (await Promise.all(getRelicInventoryIds("data:relic/lith/m8").map(id => loadDossierRoutes(id, manifest)))).flat();
        expect(lithM8AllRoutes.some(route => route.sourceId === "data:relic-refinement")).toBe(true);
        expect(filterRelicFarmingRoutes(lithM8AllRoutes)).toEqual([]);
    });
});
