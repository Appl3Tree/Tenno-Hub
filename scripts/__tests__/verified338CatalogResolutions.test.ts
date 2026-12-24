import { readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { SOURCE_INDEX } from "../../src/catalog/sources/sourceCatalog";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { AcquisitionRouteSchema, type NormalizedAcquisitionRouteDataset } from "../../src/domain/items/normalizedFarmingData";
import { auditPlatinumMarket } from "../lib/auditPlatinumMarket";
import type { OfficialRow } from "../lib/officialDropTables";
import { buildRuntimeAcquisitionDispositions } from "../lib/reconcileCatalogAcquisitionCoverage";
import { buildVerifiedCatalogSupplementRoutes } from "../lib/verified338CatalogResolutions";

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
    const baseProdRoutes = prodDataset.acquisitionRoutes.filter(
        (r) =>
            !r.id.startsWith("route:verified-") &&
            !r.id.startsWith("route:supplement/") &&
            !r.id.startsWith("route:syndicate-vendor/") &&
            !r.id.startsWith("route:verified-catalog-market/"),
    );

    const supplementFromEmpty = buildVerifiedCatalogSupplementRoutes({
        existingRoutes: [],
        catalogById: FULL_CATALOG.recordsById,
        allItemsRaw,
        exportSyndicatesRaw,
        exportRecipesRaw,
        officialRows: official.rows,
        officialSha256: official.sha256,
    });

    const supplementOnProd = buildVerifiedCatalogSupplementRoutes({
        existingRoutes: baseProdRoutes,
        catalogById: FULL_CATALOG.recordsById,
        allItemsRaw,
        exportSyndicatesRaw,
        exportRecipesRaw,
        officialRows: official.rows,
        officialSha256: official.sha256,
    });

    const idempotentOnFullProd = buildVerifiedCatalogSupplementRoutes({
        existingRoutes: prodDataset.acquisitionRoutes,
        catalogById: FULL_CATALOG.recordsById,
        allItemsRaw,
        exportSyndicatesRaw,
        exportRecipesRaw,
        officialRows: official.rows,
        officialSha256: official.sha256,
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
            expect(route?.costs[0]).toEqual({ currencyId: "currency:standing/operational-supply", amount: 2000 });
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
        expect(umbra?.costs).toEqual([
            { currencyId: "currency:standing/operational-supply", amount: 20000 },
            { currencyId: "currency:credits", amount: 50000 },
        ]);
    });

    it("validates every supplement route against AcquisitionRouteSchema, SOURCE_INDEX, corpus URLs, and auditPlatinumMarket", () => {
        expect(supplementOnProd.length).toBeGreaterThan(2500);
        const marketSupplements = supplementOnProd.filter((r) => r.id.startsWith("route:verified-catalog-market/"));
        expect(marketSupplements.length).toBeGreaterThan(2000);

        const sourceIds = new Set(Object.keys(SOURCE_INDEX));
        const catalogIds = new Set(Object.keys(FULL_CATALOG.recordsById));
        const routeIds = new Set<string>();

        for (const route of supplementOnProd) {
            expect(AcquisitionRouteSchema.safeParse(route).success).toBe(true);
            expect(routeIds.has(route.id)).toBe(false);
            routeIds.add(route.id);
            expect(catalogIds.has(route.rewardItemId)).toBe(true);
            expect(sourceIds.has(route.sourceId), `Unknown sourceId: ${route.sourceId}`).toBe(true);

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

        const merged = [...baseProdRoutes, ...supplementOnProd];
        expect(() => auditPlatinumMarket(merged, allItemsBytes)).not.toThrow();
        expect(idempotentOnFullProd).toHaveLength(0);

        // Verify deterministic output and complete Intact Void Relic coverage
        const secondPass = buildVerifiedCatalogSupplementRoutes({
            existingRoutes: baseProdRoutes,
            catalogById: FULL_CATALOG.recordsById,
            allItemsRaw,
            exportSyndicatesRaw,
            exportRecipesRaw,
            officialRows: official.rows,
            officialSha256: official.sha256,
        });
        expect(secondPass).toEqual(supplementOnProd);

        const mergedRewards = new Set(merged.map((r) => r.rewardItemId));
        const identityAliases = readJson<{ aliases: Record<string, string> }>(
            "scripts/data/acquisition-overhaul/catalog-identity-aliases.v1.auto.json",
        ).aliases;
        const unroutedNamedProjections = Object.entries(FULL_CATALOG.recordsById).filter(
            ([id, rec]) =>
                id.startsWith("items:/Lotus/Types/Game/Projections/") &&
                /^(Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+[A-Za-z0-9]+/i.test(rec.displayName ?? "") &&
                !mergedRewards.has(id) &&
                !(rec.displayAliasOf && mergedRewards.has(rec.displayAliasOf)) &&
                !(identityAliases[id] && mergedRewards.has(identityAliases[id])),
        );
        expect(unroutedNamedProjections).toEqual([]);
    });

    it("resolves all 338 remaining-item-dispositions IDs and full catalog dispositions with 3-source evidence and zero placeholders", () => {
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

        for (const entry of remainingLedger.entries) {
            const hasRoute = routedSet.has(entry.itemId);
            const disp = dispSnapshot.byCatalogId[entry.itemId];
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

        expect(routed338Count + disposed338Count).toBe(338);
        expect(routed338Count).toBeGreaterThan(100);

        for (const disp of Object.values(dispSnapshot.byCatalogId)) {
            expect(disp.status).not.toBe("unresolved");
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
});
