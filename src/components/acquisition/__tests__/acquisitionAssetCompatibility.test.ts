import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync, gzipSync } from "node:zlib";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCurrencyRewardsForSource } from "../../../catalog/items/currencyRewards";
import { getAcquisitionByCatalogId, getAcquisitionRoutesByCatalogId, loadNormalizedAcquisitionRouteDataset } from "../../../catalog/items/itemAcquisition";
import type { CatalogId } from "../../../domain/catalog/loadFullCatalog";
import {
    ACQUISITION_MANIFEST_VERSION,
    fetchAcquisitionAssetJson,
    getExpectedAssetSha256,
    resolveAcquisitionAssetUrl,
    setActiveAcquisitionManifestForTesting,
    type AcquisitionAssetManifest,
} from "../../../domain/items/acquisitionAssetManifest";
import { loadAcquisitionQuarantineLedger } from "../../../domain/items/acquisitionQuarantine";
import { acquisitionBucketForId } from "../../../domain/items/acquisitionRouteBuckets";
import { currencyRewardBucket, type CurrencyReward } from "../../../domain/items/currencyRewardData";
import {
    getItemAcquisitionDisposition,
    getLoadedItemAcquisitionDisposition,
    loadItemAcquisitionDispositions,
    seedLoadedItemAcquisitionDispositions,
    type ItemAcquisitionDisposition,
} from "../../../domain/items/itemAcquisitionDispositions";
import type { AcquisitionRoute } from "../../../domain/items/normalizedFarmingData";
import { createProjectedDossierAssets, dossierBucketForPath, unpackProjectedDossierAssets } from "../../dossier/projectedDossierAssets";
import { DOSSIER_PROJECTION_ASSET_DIR, DOSSIER_PROJECTION_BUCKET_COUNT, DOSSIER_PROJECTION_SCHEMA } from "../../../../scripts/build/acquisitionPublicAssets";
import { ItemAcquisitionMethodsBody } from "../ItemAcquisitionMethods";
import { loadItemAcquisitionMethodsData, type ItemAcquisitionMethodsData } from "../itemAcquisitionMethodsLoader";

const STANDARD = "mods:/Lotus/Upgrades/Mods/Shotgun/WeaponCritChanceMod";
const FLAWED = "mods:/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponCritChanceModBeginner";
const PRIMED = "/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert";
const PRIMED_IDS = [PRIMED, `items:${PRIMED}`, `mods:${PRIMED}`, `arcanes:${PRIMED}`, `  MODS:${PRIMED}  `];
const IRON_WAKE = "data:vendor/iron-wake/dumpster";
const TEST_ITEM = "items:/Lotus/CompatibilityTest/DispositionOnly";
const LAVOS = "items:/Lotus/Powersuits/Alchemist/Alchemist";
const LAVOS_BLUEPRINT = "items:/Lotus/Types/Recipes/WarframeRecipes/LavosBlueprint";
const FORMA = "items:/Lotus/Types/Items/MiscItems/Forma";
const FORMA_OFFER = "items:/Lotus/StoreItems/Types/Items/MiscItems/Forma";
const FORMA_BLUEPRINT = "items:/Lotus/Types/Recipes/Components/FormaBlueprint";
const MARS_ARA = "data:node/mars/ara";

function currencyReward(sourceId: string, id: string, unitsPerBundle: number): CurrencyReward {
    return {
        id,
        currencyId: "currency:credits",
        sourceId,
        sourceKind: "mission",
        context: { rotation: "A", gameMode: "Capture", isEvent: false },
        unitsPerBundle,
        bundleCount: 1,
        sourceLabel: `${unitsPerBundle.toLocaleString("en-US")} Credits Cache`,
        chance: { kind: "known", value: 0.25, semantics: "table-slot" },
        availability: "unknown",
        evidence: [{ source: "official", dataset: "DE Drop Tables", confidence: "verified" }],
    };
}

function route(rewardItemId: string, id: string, sourceId = "data:enemy/trooper"): AcquisitionRoute {
    const evidence = { source: "official", dataset: "DE Drop Tables", confidence: "verified" } as const;
    return {
        id,
        rewardItemId: rewardItemId as CatalogId,
        rewardAlias: { value: id, scope: "exact-source", sourceDataset: evidence.dataset, rationale: "Exact test reward", evidence },
        sourceId,
        sourceKind: sourceId === IRON_WAKE ? "vendor" : "enemy",
        context: {},
        quantityMin: 1,
        quantityMax: 1,
        chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none",
        inputs: [],
        costsDisposition: "none",
        costs: [],
        prerequisitesDisposition: "none",
        prerequisites: [],
        availability: "available",
        evidence: [evidence],
    };
}

function fixture(
    version: string,
    routes: AcquisitionRoute[],
    dispositions: Record<string, ItemAcquisitionDisposition> = {},
    currencyRewardsBySource: Record<string, CurrencyReward[]> = {},
) {
    const files = new Map<string, Uint8Array<ArrayBuffer>>();
    function asset(stem: string, payload: unknown) {
        const json = JSON.stringify(payload);
        const gz = new Uint8Array(gzipSync(json));
        const sha256 = createHash("sha256").update(gz).digest("hex");
        const uncompressedSha256 = createHash("sha256").update(json).digest("hex");
        const path = `data/acquisition-fp/${stem}.${sha256.slice(0, 12)}.json.gz`;
        files.set(`/Tenno-Hub/${path}`, gz);
        return { path, sha256, uncompressedSha256, bytes: gz.byteLength };
    }
    const buckets: AcquisitionAssetManifest["assets"]["buckets"] = {};
    const routesByBucket = new Map<number, AcquisitionRoute[]>();
    for (const row of routes) {
        const bucket = acquisitionBucketForId(row.rewardItemId);
        const rows = routesByBucket.get(bucket) ?? [];
        rows.push(row);
        routesByBucket.set(bucket, rows);
    }
    for (const [bucket, rows] of routesByBucket) {
        const key = String(bucket).padStart(3, "0");
        buckets[key] = asset(`buckets/${key}`, { schemaVersion: 1, bucket, routes: rows });
    }
    const currencyRewards: AcquisitionAssetManifest["assets"]["currencyRewards"] = {};
    const currencyByBucket = new Map<number, Record<string, CurrencyReward[]>>();
    for (const [sourceId, rewards] of Object.entries(currencyRewardsBySource)) {
        const bucket = currencyRewardBucket(sourceId);
        const bySource = currencyByBucket.get(bucket) ?? {};
        bySource[sourceId] = rewards;
        currencyByBucket.set(bucket, bySource);
    }
    for (const [bucket, bySource] of currencyByBucket) {
        const key = String(bucket).padStart(2, "0");
        currencyRewards[key] = asset(`currency-rewards/${key}`, bySource);
    }
    const manifest: AcquisitionAssetManifest = {
        schemaVersion: 1,
        manifestVersion: version,
        assets: {
            buckets,
            currencyRewards,
            dispositions: asset("dispositions", { schemaVersion: 1, byCatalogId: dispositions }),
            routes: asset("routes", { schemaVersion: 2, sources: [], acquisitionRoutes: routes }),
            quarantine: asset("quarantine", { schemaVersion: 1, generatedBy: version, entries: [] }),
        },
    };
    return { manifest, files };
}

function transportResponse(gz: Uint8Array<ArrayBuffer>, transport: "gzip" | "decoded"): Response {
    return transport === "gzip" ? new Response(gz) : new Response(new Uint8Array(gunzipSync(gz)), {
        headers: { "content-encoding": "gzip" },
    });
}

function showMethods(data: ItemAcquisitionMethodsData, sourceScoped = false) {
    return renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, { loading: false, ...data, sourceScoped, onRetry() {} }));
}

describe("acquisition asset compatibility", () => {
    beforeEach(() => {
        vi.stubEnv("BASE_URL", "/Tenno-Hub/");
    });

    afterEach(() => {
        setActiveAcquisitionManifestForTesting(null);
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
    });

    it("addresses the shipped gzip by its content hash under the Pages base URL", async () => {
        expect(ACQUISITION_MANIFEST_VERSION).toMatch(/^[0-9a-f]{16}$/);
        const url = await resolveAcquisitionAssetUrl("dispositions");
        const digest = await getExpectedAssetSha256("dispositions");
        expect(digest).toMatch(/^[0-9a-f]{64}$/);
        expect(url).toBe(`/Tenno-Hub/data/acquisition-fp/dispositions.${digest.slice(0, 12)}.json.gz`);
        await expect(resolveAcquisitionAssetUrl("bucket", 7)).resolves.toMatch(/^\/Tenno-Hub\/data\/acquisition-fp\/buckets\/007\.[0-9a-f]{12}\.json\.gz$/);
        const bytes = await readFile(new URL(`../../../../public/${url.slice("/Tenno-Hub/".length)}`, import.meta.url));
        expect(createHash("sha256").update(bytes).digest("hex")).toBe(digest);
    });

    it("verifies raw gzip, including split magic bytes, and HTTP-decompressed JSON before parsing", async () => {
        const example = { schemaVersion: 1, byCatalogId: {} };
        const test = fixture("transport", []);
        setActiveAcquisitionManifestForTesting(test.manifest);
        const gz = test.files.get(await resolveAcquisitionAssetUrl("dispositions"))!;
        const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({ start(controller) {
            controller.enqueue(gz.subarray(0, 1));
            controller.enqueue(gz.subarray(1));
            controller.close();
        } });
        const fetchAsset = vi.fn()
            .mockResolvedValueOnce(new Response(stream, { headers: { "content-type": "application/json" } }))
            .mockResolvedValueOnce(transportResponse(gz, "decoded"))
            .mockResolvedValueOnce(transportResponse(gz, "gzip"))
            .mockResolvedValueOnce(new Response("<html>SPA fallback</html>", { headers: { "content-type": "text/html" } }));
        vi.stubGlobal("fetch", fetchAsset);
        await expect(fetchAcquisitionAssetJson("dispositions")).resolves.toEqual(example);

        vi.stubGlobal("DecompressionStream", undefined);
        await expect(fetchAcquisitionAssetJson("dispositions")).resolves.toEqual(example);
        await expect(fetchAcquisitionAssetJson("dispositions")).rejects.toThrow(/DecompressionStream is unavailable/);
        await expect(fetchAcquisitionAssetJson("dispositions")).rejects.toThrow(/HTML response/);

        vi.stubGlobal("crypto", undefined);
        await expect(fetchAcquisitionAssetJson("dispositions")).rejects.toThrow(/Web Crypto requires a secure context/);
    });

    it("rejects re-encoded gzip even when it contains the expected JSON", async () => {
        const test = fixture("re-encoded", []);
        setActiveAcquisitionManifestForTesting(test.manifest);
        const gz = test.files.get(await resolveAcquisitionAssetUrl("dispositions"))!;
        const repacked = new Uint8Array(gzipSync(gunzipSync(gz), { level: 0 }));
        vi.stubGlobal("fetch", vi.fn(async () => new Response(repacked)));

        await expect(fetchAcquisitionAssetJson("dispositions")).rejects.toThrow(/content hash mismatch/i);
    });

    it.each(["fetched", "seeded"])("does not surface %s stale Iron Wake evidence for Primed Blunderbuss aliases", async (mode) => {
        const falseDisposition: ItemAcquisitionDisposition = {
            status: "retired",
            label: "Flawed Mod Variant",
            reason: "Obtained from the Iron Wake Dumpster.",
            wikiUrl: "https://wiki.warframe.com/w/Flawed_Mods",
        };
        const dispositions = Object.fromEntries(PRIMED_IDS.map(id => [id, falseDisposition]));
        const stale = fixture(`87132c2-${mode}`, [route(`mods:${PRIMED}`, "route:forged/primed", IRON_WAKE)], dispositions);
        setActiveAcquisitionManifestForTesting(stale.manifest);
        const fetchAsset = vi.fn(async (url: string) => new Response(stale.files.get(url)));
        vi.stubGlobal("fetch", fetchAsset);
        // Warm the disposition cache through each of its entry points before opening the dossier.
        if (mode === "seeded") seedLoadedItemAcquisitionDispositions(dispositions);
        else await loadItemAcquisitionDispositions();
        fetchAsset.mockClear();

        for (const id of PRIMED_IDS) {
            expect(getAcquisitionByCatalogId(id as CatalogId)).toBeNull();
            await expect(getAcquisitionRoutesByCatalogId(id as CatalogId)).resolves.toEqual([]);
            expect(getLoadedItemAcquisitionDisposition(id)?.status).toBe("unresolved");
            expect((await getItemAcquisitionDisposition(id))?.status).toBe("unresolved");
            const methods = await loadItemAcquisitionMethodsData(id);
            expect(methods).toMatchObject({
                disposition: { status: "unresolved", label: "Release Status Unverified" },
                routes: [], blueprintRoutes: [], recipes: [], error: false, partialError: false, requestVersion: stale.manifest.manifestVersion,
            });
            const html = showMethods(methods);
            expect(html).toContain("Release Status Unverified");
            expect(html).not.toContain('aria-label="Evidence sources"');
            expect(html).not.toMatch(/Iron Wake|Flawed Mod Variant|\/Lotus\//);
        }
        expect(fetchAsset).not.toHaveBeenCalled();
    });

    it.each(["gzip", "decoded"] as const)("rejects stale same-schema %s bytes at the new build URL and recovers via one reload", async (transport) => {
        const old = fixture(`stale-${transport}`, [route(STANDARD, "stale-standard")]);
        const current = fixture(`current-${transport}`, [route(STANDARD, "current-standard")]);
        const bucket = acquisitionBucketForId(STANDARD);
        const oldUrl = await resolveAcquisitionAssetUrl("bucket", bucket, old.manifest);
        const currentUrl = await resolveAcquisitionAssetUrl("bucket", bucket, current.manifest);
        const staleBytes = old.files.get(oldUrl)!;
        const currentBytes = current.files.get(currentUrl)!;
        let currentIsPublished = false;
        const fetchAsset = vi.fn(async (url: string, options?: RequestInit) => transportResponse(
            url === currentUrl && currentIsPublished && options?.cache === "reload" ? currentBytes : staleBytes,
            transport,
        ));
        vi.stubGlobal("fetch", fetchAsset);

        setActiveAcquisitionManifestForTesting(old.manifest);
        expect((await loadItemAcquisitionMethodsData(STANDARD)).routes.map(row => row.id)).toEqual(["stale-standard"]);
        fetchAsset.mockClear();

        setActiveAcquisitionManifestForTesting(current.manifest);
        const failed = await loadItemAcquisitionMethodsData(STANDARD);
        expect(failed).toMatchObject({ error: true, routes: [], disposition: null, requestVersion: current.manifest.manifestVersion });
        expect(failed.errorMessage).toMatch(/content hash mismatch/i);
        expect(fetchAsset.mock.calls).toEqual([[currentUrl], [currentUrl, { cache: "reload" }]]);

        currentIsPublished = true;
        fetchAsset.mockClear();
        expect((await loadItemAcquisitionMethodsData(STANDARD)).routes.map(row => row.id)).toEqual(["current-standard"]);
        expect(fetchAsset.mock.calls).toEqual([[currentUrl], [currentUrl, { cache: "reload" }]]);
    });

    it("keeps old and new assets isolated in both deployment mismatch directions and retries without caching an empty dossier", async () => {
        const old = fixture("old-deployment", [route(STANDARD, "old-standard"), route(FLAWED, "old-flawed")], {
            [TEST_ITEM]: { status: "retired", label: "Old disposition", reason: "Old", wikiUrl: "https://wiki.warframe.com/" },
        });
        const current = fixture("new-deployment", [route(STANDARD, "new-standard")], {
            [TEST_ITEM]: { status: "vaulted", label: "New disposition", reason: "New", wikiUrl: "https://wiki.warframe.com/" },
        });
        let published = old;
        const fetchAsset = vi.fn(async (url: string) => {
            const bytes = published.files.get(url);
            if (bytes) return new Response(bytes);
            if (published === current) throw new TypeError("Acquisition server unavailable");
            return new Response(null, { status: 404 });
        });
        vi.stubGlobal("fetch", fetchAsset);

        setActiveAcquisitionManifestForTesting(old.manifest);
        expect((await loadItemAcquisitionMethodsData(STANDARD)).routes.map(row => row.id)).toEqual(["old-standard"]);
        expect((await getItemAcquisitionDisposition(TEST_ITEM))?.label).toBe("Old disposition");
        expect((await loadNormalizedAcquisitionRouteDataset()).acquisitionRoutes[0]?.id).toBe("old-standard");
        expect((await loadAcquisitionQuarantineLedger())?.generatedBy).toBe("old-deployment");

        setActiveAcquisitionManifestForTesting(current.manifest);
        expect(getLoadedItemAcquisitionDisposition(TEST_ITEM)).toBeNull();
        const newAppOldData = await loadItemAcquisitionMethodsData(STANDARD);
        expect(newAppOldData).toMatchObject({ error: true, routes: [], disposition: null, requestVersion: "new-deployment" });
        expect(newAppOldData.errorMessage).toContain("404");
        const html = showMethods(newAppOldData);
        expect(html).toContain('role="alert"');
        expect(html).toContain(">Retry</button>");
        expect(html).not.toContain("No structured acquisition methods are recorded.");

        published = current;
        expect((await loadItemAcquisitionMethodsData(STANDARD)).routes.map(row => row.id)).toEqual(["new-standard"]);
        expect((await getItemAcquisitionDisposition(TEST_ITEM))?.label).toBe("New disposition");
        expect((await loadNormalizedAcquisitionRouteDataset()).acquisitionRoutes[0]?.id).toBe("new-standard");
        expect((await loadAcquisitionQuarantineLedger())?.generatedBy).toBe("new-deployment");

        setActiveAcquisitionManifestForTesting(old.manifest);
        const oldAppNewData = await loadItemAcquisitionMethodsData(FLAWED);
        expect(oldAppNewData).toMatchObject({ error: true, routes: [], requestVersion: "old-deployment" });
        expect(oldAppNewData.errorMessage).toContain("server unavailable");
        published = old;
        expect((await loadItemAcquisitionMethodsData(FLAWED)).routes.map(row => row.id)).toContain("old-flawed");
    });

    it("tracks exact dossiers for Standard → Flawed → Primed → Standard when asset bodies finish in reverse order", async () => {
        const old = fixture("race-old", [route(STANDARD, "early-standard"), route(FLAWED, "flawed-only", IRON_WAKE)]);
        const current = fixture("race-new", [route(STANDARD, "late-standard")]);
        const requests = new Map<string, ReadableStreamDefaultController<Uint8Array<ArrayBuffer>>>();
        vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(new ReadableStream<Uint8Array<ArrayBuffer>>({
            start(controller) { requests.set(url, controller); },
        }))));
        const complete = async (deployment: typeof old, catalogId: string) => {
            const url = await resolveAcquisitionAssetUrl("bucket", acquisitionBucketForId(catalogId), deployment.manifest);
            const body = await vi.waitFor(() => {
                const request = requests.get(url);
                if (!request) throw new Error(`Missing request for ${url}`);
                return request;
            }, { interval: 1 });
            body.enqueue(deployment.files.get(url)!);
            body.close();
        };

        setActiveAcquisitionManifestForTesting(old.manifest);
        const controller = new AbortController();
        let activeRouteIds: string[] = [];
        const abandoned = loadItemAcquisitionMethodsData(STANDARD, undefined, controller.signal).then(methods => {
            activeRouteIds = methods.routes.map(row => row.id);
        }, (error: unknown) => error);
        // A second caller shares the underlying request but retains its own lifetime.
        const first = loadItemAcquisitionMethodsData(STANDARD);
        controller.abort();
        const second = loadItemAcquisitionMethodsData(FLAWED);
        const third = await loadItemAcquisitionMethodsData(`mods:${PRIMED}`);
        expect(third.disposition?.status).toBe("unresolved");
        expect(third.routes).toEqual([]);

        setActiveAcquisitionManifestForTesting({ ...current.manifest, assets: { ...current.manifest.assets,
            buckets: async key => current.manifest.assets.buckets[key],
        } });
        const fourth = loadItemAcquisitionMethodsData(STANDARD);
        await complete(current, STANDARD);
        activeRouteIds = (await fourth).routes.map(row => row.id);
        await complete(old, FLAWED);
        const flawed = await second;
        expect(flawed.requestVersion).toBe("race-old");
        expect(flawed.routes.map(row => row.rewardItemId)).toContain(FLAWED);
        expect(flawed.routes.map(row => row.id)).toContain("flawed-only");
        await complete(old, STANDARD);
        expect((await first).routes.map(row => row.id)).toEqual(["early-standard"]);
        expect(await abandoned).toHaveProperty("name", "AbortError");
        expect(activeRouteIds).toEqual(["late-standard"]);
        expect((await loadItemAcquisitionMethodsData(STANDARD)).routes.map(row => row.id)).toEqual(["late-standard"]);
    });

    it("does not substitute a global disposition for a dossier scoped to selected sources", async () => {
        const fallback = { status: "retired", label: "Global fallback", reason: "No current route", wikiUrl: "https://wiki.warframe.com/" } as const;
        const test = fixture("source-filter", [route(STANDARD, "standard-only")], {
            [STANDARD]: fallback,
            [TEST_ITEM]: fallback,
        });
        setActiveAcquisitionManifestForTesting(test.manifest);
        vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(test.files.get(url))));
        expect((await loadItemAcquisitionMethodsData(STANDARD)).routes.map(row => row.id)).toEqual(["standard-only"]);
        for (const [id, sources] of [[STANDARD, [IRON_WAKE]], [TEST_ITEM, [IRON_WAKE]], [TEST_ITEM, []]] as const) {
            const data = await loadItemAcquisitionMethodsData(id, sources);
            expect(data).toMatchObject({ routes: [], disposition: null, error: false, partialError: false });
            const html = showMethods(data, true);
            expect(html).toContain("No recorded routes match the selected sources.");
            expect(html).not.toContain("No published route or Foundry recipe is recorded for this entry.");
        }
        expect((await loadItemAcquisitionMethodsData(TEST_ITEM)).disposition?.label).toBe("Global fallback");
    });

    it("separates a store offer's dossier from the crafting identity even when their direct routes are shared", async () => {
        const test = fixture("shared-forma-route", [route(FORMA, "forma-route"), route(FORMA_BLUEPRINT, "forma-blueprint-route")]);
        setActiveAcquisitionManifestForTesting(test.manifest);
        vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(test.files.get(url))));
        const [offer, material] = await Promise.all([
            loadItemAcquisitionMethodsData(FORMA_OFFER),
            loadItemAcquisitionMethodsData(FORMA),
        ]);
        expect(offer.routes.map(row => row.id)).toContain("forma-route");
        expect(offer).toMatchObject({ recipes: [], blueprintRoutes: [], error: false });
        expect(material.routes.map(row => row.id)).toContain("forma-route");
        expect(material.recipes.map(row => row.outputItemId)).toContain(FORMA);
        expect(material.blueprintRoutes.map(row => row.id)).toContain("forma-blueprint-route");
    });

    it("keeps independently verified Foundry and blueprint methods when the direct bucket fails", async () => {
        const test = fixture("direct-bucket-failure", [route(LAVOS, "lavos-direct"), route(LAVOS_BLUEPRINT, "lavos-blueprint")]);
        setActiveAcquisitionManifestForTesting(test.manifest);
        const directUrl = await resolveAcquisitionAssetUrl("bucket", acquisitionBucketForId(LAVOS));
        vi.stubGlobal("fetch", vi.fn(async (url: string) => url === directUrl
            ? new Response(null, { status: 404 })
            : new Response(test.files.get(url))));

        const data = await loadItemAcquisitionMethodsData(LAVOS);
        expect(data).toMatchObject({ error: true, partialError: false, routes: [], disposition: null });
        expect(data.errorMessage).toContain("404");
        expect(data.recipes.map(row => row.outputItemId)).toContain(LAVOS);
        expect(data.blueprintRoutes.map(row => row.id)).toContain("lavos-blueprint");
    });

    it.each(["gzip", "decoded"] as const)("binds currency reward %s buckets to the manifest hash and recovers via one reload", async (transport) => {
        const old = fixture(`currency-old-${transport}`, [], {}, { [MARS_ARA]: [currencyReward(MARS_ARA, "mars-old", 1500)] });
        const current = fixture(`currency-new-${transport}`, [], {}, { [MARS_ARA]: [currencyReward(MARS_ARA, "mars-new", 3000)] });
        const bucket = currencyRewardBucket(MARS_ARA);
        const oldUrl = await resolveAcquisitionAssetUrl("currencyReward", bucket, old.manifest);
        const currentUrl = await resolveAcquisitionAssetUrl("currencyReward", bucket, current.manifest);
        expect(currentUrl).toMatch(/^\/Tenno-Hub\/data\/acquisition-fp\/currency-rewards\/\d{2}\.[0-9a-f]{12}\.json\.gz$/);
        const staleBytes = old.files.get(oldUrl)!;
        const currentBytes = current.files.get(currentUrl)!;
        let currentIsPublished = false;
        const fetchAsset = vi.fn(async (url: string, options?: RequestInit) => transportResponse(
            url === currentUrl && currentIsPublished && options?.cache === "reload" ? currentBytes : staleBytes,
            transport,
        ));
        vi.stubGlobal("fetch", fetchAsset);

        setActiveAcquisitionManifestForTesting(old.manifest);
        expect((await getCurrencyRewardsForSource(MARS_ARA)).map(row => row.id)).toEqual(["mars-old"]);
        fetchAsset.mockClear();

        setActiveAcquisitionManifestForTesting(current.manifest);
        await expect(getCurrencyRewardsForSource(MARS_ARA)).rejects.toThrow(/content hash mismatch/i);
        expect(fetchAsset.mock.calls).toEqual([[currentUrl], [currentUrl, { cache: "reload" }]]);

        currentIsPublished = true;
        fetchAsset.mockClear();
        expect((await getCurrencyRewardsForSource(MARS_ARA)).map(row => row.id)).toEqual(["mars-new"]);
        expect(fetchAsset.mock.calls).toEqual([[currentUrl], [currentUrl, { cache: "reload" }]]);
    });

    it.each(["gzip", "decoded"] as const)("rejects stale %s dossier metadata, including an already cached mixed-build recipe", async (transport) => {
        const current = fixture(`dossier-live-${transport}`, []);
        const previous = fixture(`dossier-stale-${transport}`, []);
        setActiveAcquisitionManifestForTesting(current.manifest);
        const bucket = dossierBucketForPath(FORMA, DOSSIER_PROJECTION_BUCKET_COUNT);
        const itemPath = FORMA.slice("items:".length);
        const ref = { kind: "item", id: itemPath } as const;
        const recipe = { id: "current-forma", outputItemId: FORMA, outputQuantity: 1, ingredients: [], blueprints: [] };
        const document = (outputQuantity: number) => JSON.stringify({
            schemaVersion: DOSSIER_PROJECTION_SCHEMA, bucket,
            summaries: { [`item:${itemPath}`]: { ...ref, name: "Forma", catalogId: FORMA, rawTradable: false, buildCredits: 0 } },
            itemRefs: { [FORMA]: ["Forma", 0] }, sourceLabels: {}, vaultedRelicIds: [],
            acquisition: { [FORMA]: { routeCatalogId: FORMA, hasBucketRoutes: false, recipes: [{ ...recipe, outputQuantity }] } },
        });
        const json = document(1);
        const bytes = new Uint8Array(gzipSync(json));
        const stale = new Uint8Array(gzipSync(document(2)));
        const prefix = createHash("sha256").update(bytes).digest("hex").slice(0, 12);
        const jsonHash = createHash("sha256").update(json).digest("base64");
        const assets = unpackProjectedDossierAssets(
            Array.from({ length: DOSSIER_PROJECTION_BUCKET_COUNT }, () => [prefix, jsonHash] as const), DOSSIER_PROJECTION_ASSET_DIR,
        );
        const projected = createProjectedDossierAssets(assets, DOSSIER_PROJECTION_SCHEMA, current.manifest.manifestVersion, {});
        const url = `/Tenno-Hub/${DOSSIER_PROJECTION_ASSET_DIR}/${String(bucket).padStart(3, "0")}.${prefix}.json.gz`;
        const fetchAsset = vi.fn(async (request: string) => {
            expect(request).toBe(url);
            return transportResponse(stale, transport);
        });
        vi.stubGlobal("fetch", fetchAsset);
        await expect(projected.loadDossierRecipes(FORMA)).rejects.toThrow(/content hash mismatch/i);
        expect(fetchAsset).toHaveBeenCalledTimes(2);
        fetchAsset.mockResolvedValueOnce(transportResponse(bytes, transport));
        await expect(projected.loadDossierRecipes(FORMA)).resolves.toEqual([recipe]);
        expect(projected.getLoadedDossierSummary(ref)).toMatchObject({ rawTradable: false, buildCredits: 0, hasUsedIn: false });
        expect(projected.getAcquisitionItemDetailRef(FORMA)).toEqual(ref);

        setActiveAcquisitionManifestForTesting(previous.manifest);
        await expect(projected.loadDossierRecipes(FORMA)).rejects.toThrow(/does not match this build/i);
        expect(fetchAsset).toHaveBeenCalledTimes(3);
    });

    it("keeps verified route classifications bound to the projected snapshot, not a reused route ID", async () => {
        const current = fixture("availability-projection", [route(STANDARD, "current"), route(STANDARD, "retired")]);
        setActiveAcquisitionManifestForTesting(current.manifest);
        const bucket = dossierBucketForPath(STANDARD, DOSSIER_PROJECTION_BUCKET_COUNT);
        const json = JSON.stringify({ schemaVersion: DOSSIER_PROJECTION_SCHEMA, bucket, summaries: {}, itemRefs: {}, sourceLabels: {},
            vaultedRelicIds: ["items:/Lotus/Types/Game/Projections/LegacyVaultedBronze"],
            relicAvailability: { "items:/Lotus/Types/Game/Projections/T4VoidProjectionFrostPrimeABronze": "Evergreen (Perita)" },
            routeAvailability: { retired: "retired" },
            acquisition: { [STANDARD]: { routeCatalogId: STANDARD, hasBucketRoutes: true } },
        });
        const bytes = new Uint8Array(gzipSync(json));
        const path = `${DOSSIER_PROJECTION_ASSET_DIR}/${bucket}.json.gz`;
        current.files.set(`/Tenno-Hub/${path}`, bytes);
        const assets = new Array<AcquisitionAssetManifest["assets"]["buckets"][string]>(DOSSIER_PROJECTION_BUCKET_COUNT);
        assets[bucket] = { path, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"),
            uncompressedSha256: createHash("sha256").update(json).digest("hex") };
        const projected = createProjectedDossierAssets(assets, DOSSIER_PROJECTION_SCHEMA, current.manifest.manifestVersion, {});
        vi.stubGlobal("fetch", async (url: string) => new Response(current.files.get(url)));
        const rows = await projected.loadDossierRoutes(STANDARD, current.manifest);
        expect(rows.map(row => [row.id, projected.classifyDossierRouteAvailability(row)])).toEqual([
            ["current", "permanent"], ["retired", "retired"],
        ]);
        expect(projected.classifyDossierRouteAvailability(route(STANDARD, "current"))).toBe("unknown");
        expect(projected.getDossierRelicAvailabilityLabel("items:/Lotus/Types/Game/Projections/T4VoidProjectionFrostPrimeABronze")).toBe("Evergreen (Perita)");
        expect(projected.getDossierRelicAvailabilityLabel("items:/Lotus/Types/Game/Projections/LegacyVaultedBronze")).toBe("Vaulted");
        expect(projected.getDossierRelicAvailabilityLabel("items:/Lotus/Types/Items/MiscItems/Forma")).toBeUndefined();
    });

    it("consumes an early bootstrap fetch once, verifies its digest, and reloads cleanly on mismatch", async () => {
        const current = fixture("early-fetch-live", [route(STANDARD, "early-standard")]);
        const stale = fixture("early-fetch-stale", [route(STANDARD, "stale-standard")]);
        setActiveAcquisitionManifestForTesting(current.manifest);
        const bucket = acquisitionBucketForId(STANDARD);
        const url = await resolveAcquisitionAssetUrl("bucket", bucket, current.manifest);
        const staleUrl = await resolveAcquisitionAssetUrl("bucket", bucket, stale.manifest);
        const early = new Map<string, Promise<Response>>([
            [url, Promise.resolve(new Response(stale.files.get(staleUrl)))],
        ]);
        const earlyGlobal = globalThis as typeof globalThis & { __wfEarlyAcquisitionFetch?: Map<string, Promise<Response>> };
        earlyGlobal.__wfEarlyAcquisitionFetch = early;
        const fetchReload = vi.fn(async () => new Response(current.files.get(url)));
        vi.stubGlobal("fetch", fetchReload);
        try {
            const loaded = await loadItemAcquisitionMethodsData(STANDARD);
            expect(loaded.routes.map(row => row.id)).toEqual(["early-standard"]);
            expect(early.size).toBe(0);
            expect(fetchReload.mock.calls).toEqual([[url, { cache: "reload" }]]);
        } finally {
            delete earlyGlobal.__wfEarlyAcquisitionFetch;
        }
    });

    it("recovers a disposition-only dossier after its gzip fetch fails", async () => {
        const test = fixture("retry-disposition", [], {
            [TEST_ITEM]: { status: "vaulted", label: "Vaulted", reason: "Removed from active drop tables", wikiUrl: "https://wiki.warframe.com/" },
        });
        setActiveAcquisitionManifestForTesting(test.manifest);
        const load = vi.fn(async (url: string) => new Response(test.files.get(url)))
            .mockResolvedValueOnce(new Response(null, { status: 404 }))
            .mockResolvedValueOnce(new Response(null, { status: 404 }));
        vi.stubGlobal("fetch", load);
        expect(await loadItemAcquisitionMethodsData(TEST_ITEM)).toMatchObject({ error: true, disposition: null });
        expect(load).toHaveBeenCalledTimes(2);
        expect(await loadItemAcquisitionMethodsData(TEST_ITEM)).toMatchObject({ error: false, disposition: { status: "vaulted" } });
    });
});
