import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getAcquisitionByCatalogId, getAcquisitionRoutesByCatalogId } from "../../../catalog/items/itemAcquisition";
import { ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS } from "../../../domain/catalog/adversaryBlueprintWrappers";
import type { CatalogId } from "../../../domain/catalog/loadFullCatalog";
import type { AcquisitionRoute } from "../../../domain/items/normalizedFarmingData";
import { getCatalogSearchEntries } from "../../../domain/search/globalSearch";
import { AcquisitionRouteList } from "../AcquisitionRouteList";
import {
    describeAcquisitionPrerequisite,
    describeItemBalanceRequirement,
    formatEvidenceAuthorityLabel,
    selectPlayerFacingEvidenceLinks,
    summarizeAcquisitionRoutes,
} from "../acquisitionPresentation";
import { ItemAcquisitionMethodsBody } from "../ItemAcquisitionMethods";
import { loadItemAcquisitionMethodsData } from "../itemAcquisitionMethodsLoader";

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
            const html = renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, { loading: false, ...data }));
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

    it("does not silently truncate at 5 grouped methods and exposes Show all N methods when exceeding 12 historical groups", () => {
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

        const html = renderToStaticMarkup(createElement(AcquisitionRouteList, { routes: historicalRoutes }));
        expect(html).toContain("(showing 12)");
        expect(html).toContain('aria-expanded="false"');
        expect(html).toContain("Show all 14 methods");
    });
});
