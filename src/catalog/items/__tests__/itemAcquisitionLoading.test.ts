import { afterEach, describe, expect, it, vi } from "vitest";

describe("normalized acquisition route loading", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.resetModules();
    });

    it("parses the body directly when Fetch has decoded HTTP gzip content encoding", async () => {
        const dataset = {
            schemaVersion: 2,
            sources: [],
            acquisitionRoutes: [],
        };
        const fetchMock = vi.fn(async () => new Response(JSON.stringify(dataset), {
            headers: { "content-encoding": "gzip" },
        }));
        vi.stubGlobal("fetch", fetchMock);

        const { loadNormalizedAcquisitionRouteDataset } = await import("../itemAcquisition");

        await expect(loadNormalizedAcquisitionRouteDataset()).resolves.toEqual(dataset);
        expect(fetchMock).toHaveBeenCalledOnce();
    }, 15_000);
});
