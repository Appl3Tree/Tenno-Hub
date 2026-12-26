import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { currencyRewardBucket } from "../../../domain/items/currencyRewardData";

describe("normalized acquisition route loading", () => {
    afterEach(async () => {
        // Intentional dynamic import: vi.resetModules() requires re-binding the fresh module instance.
        const { setActiveAcquisitionManifestForTesting } = await import("../../../domain/items/acquisitionAssetManifest");
        setActiveAcquisitionManifestForTesting(null);
        vi.unstubAllGlobals();
        vi.resetModules();
    });

    it("parses the body directly when Fetch has decoded HTTP gzip content encoding", async () => {
        const dataset = {
            schemaVersion: 2,
            sources: [],
            acquisitionRoutes: [],
        };
        const text = JSON.stringify(dataset);
        const gz = gzipSync(Buffer.from(text, "utf8"));
        const sha256 = createHash("sha256").update(gz).digest("hex");
        const uncompressedSha256 = createHash("sha256").update(text, "utf8").digest("hex");
        // Intentional dynamic import: exercise module-level fetch/manifest cache from a clean resetModules boundary.
        const { getActiveAcquisitionManifest, setActiveAcquisitionManifestForTesting } = await import("../../../domain/items/acquisitionAssetManifest");
        const base = getActiveAcquisitionManifest();
        setActiveAcquisitionManifestForTesting({
            ...base,
            manifestVersion: `${base.manifestVersion}-decoded-test`,
            assets: {
                ...base.assets,
                routes: {
                    path: `data/acquisition-fp/routes.${sha256.slice(0, 12)}.json.gz`,
                    sha256,
                    uncompressedSha256,
                    bytes: gz.byteLength,
                },
            },
        });
        const fetchMock = vi.fn(async () => new Response(text, {
            headers: { "content-encoding": "gzip" },
        }));
        vi.stubGlobal("fetch", fetchMock);

        const { loadNormalizedAcquisitionRouteDataset } = await import("../itemAcquisition");

        await expect(loadNormalizedAcquisitionRouteDataset()).resolves.toEqual(dataset);
        expect(fetchMock).toHaveBeenCalledOnce();
    }, 15_000);

    it("loads Endo only on demand, keeping verified payouts visible and retrying only the failed shard", async () => {
        // This test owns the manifest instance created after vi.resetModules().
        const { getActiveAcquisitionManifest, setActiveAcquisitionManifestForTesting } = await import("../../../domain/items/acquisitionAssetManifest");
        const manifest = getActiveAcquisitionManifest();
        const currencyId = "currency:endo";
        const endpoints = new Map<string, string>();
        const currencyRewards = Object.fromEntries(([
            ["data:node/deimos/terrorem", 400], ["data:node/earth/coba", 100],
        ] as const).map(([sourceId, units]) => {
            const bucket = currencyRewardBucket(sourceId);
            const body = JSON.stringify({ [sourceId]: [{
                id: `payout:${sourceId}`, currencyId, sourceId, sourceKind: "mission", context: { rotation: "A" },
                unitsPerBundle: units, bundleCount: 1, sourceLabel: `${units} Endo`, availability: "unknown",
                chance: { kind: "known", value: 0.25, semantics: "table-slot" },
                evidence: [{ source: "official", dataset: "Digital Extremes published drop tables", sourceUrl: "https://www.warframe.com/droptables", confidence: "verified" }],
            }] });
            const path = `fixture/${units}-endo.json`;
            endpoints.set(path, body);
            const digest = createHash("sha256").update(body).digest("hex");
            return [String(bucket).padStart(2, "0"), { path, sha256: digest, uncompressedSha256: digest, bytes: Buffer.byteLength(body) }];
        }));
        setActiveAcquisitionManifestForTesting({ ...manifest, manifestVersion: `${manifest.manifestVersion}-endo`,
            assets: { ...manifest.assets, currencyRewards } });
        vi.stubGlobal("window", Object.assign(new EventTarget(), { location: { hash: "#search-detail?kind=item&id=currency%3Aendo" } }));
        vi.stubGlobal("document", new EventTarget());
        let available = false;
        const fetchMock = vi.fn(async (url: string) => {
            const path = url.slice(url.indexOf("fixture/"));
            const body = endpoints.get(path);
            if (!body) throw new Error(`Unexpected asset: ${url}`);
            return path.endsWith("100-endo.json") && !available ? new Response(null, { status: 503 }) : new Response(body);
        });
        vi.stubGlobal("fetch", fetchMock);
        // Import against the direct-link hash so the module's startup prefetch is exercised.
        const { loadItemAcquisitionMethodsData } = await import("../../../components/acquisition/itemAcquisitionMethodsLoader");
        await vi.dynamicImportSettled();
        expect(fetchMock).not.toHaveBeenCalled();

        const partial = await loadItemAcquisitionMethodsData(currencyId);
        expect(partial).toMatchObject({ error: true, errorMessage: expect.stringContaining("Showing verified methods"),
            routes: [{ sourceId: "data:node/deimos/terrorem", quantityMin: 400 }] });
        expect(fetchMock).toHaveBeenCalledTimes(2);

        available = true;
        const complete = await loadItemAcquisitionMethodsData(currencyId);
        expect(complete.error).toBe(false);
        expect(complete.routes.map(({ quantityMin }) => quantityMin).sort()).toEqual([100, 400]);
        expect(fetchMock.mock.calls.map(([url]) => url.split("/").at(-1)).sort()).toEqual(["100-endo.json", "100-endo.json", "400-endo.json"]);
    }, 15_000);
});
