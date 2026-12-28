import { describe, expect, it, vi } from "vitest";
import { createCatalogSearchClient, type CatalogSearchResponse } from "../catalogSearchClient";
import { ensureGlobalSearchMeta, searchCatalogEntities, type SearchEntityResult } from "../globalSearch";

vi.mock("../globalSearch", () => ({
    ensureGlobalSearchMeta: vi.fn(),
    searchCatalogEntities: vi.fn(),
}));

function fakeWorker() {
    const port = {
        onmessage: null as ((event: MessageEvent<CatalogSearchResponse>) => void) | null,
        onerror: null as (() => void) | null,
        postMessage: vi.fn(),
        terminate: vi.fn(),
    };
    return port;
}
const result: SearchEntityResult = { kind: "item", id: "/test", name: "Test", subtitle: "", summary: "", keywords: [] };

describe("catalog search client", () => {
    it("returns zero results when a working index has no match", async () => {
        const port = fakeWorker();
        const client = createCatalogSearchClient(() => port as unknown as Worker);
        const search = client.search("no matches");
        port.onmessage?.({ data: { id: 1, results: [] } } as unknown as MessageEvent<CatalogSearchResponse>);
        await expect(search).resolves.toEqual([]);
        client.dispose();
    });

    it("matches out-of-order worker responses to their requests", async () => {
        const port = fakeWorker();
        const client = createCatalogSearchClient(() => port as unknown as Worker);
        const first = client.search("first");
        const second = client.search("second", 4);
        expect(port.postMessage.mock.calls.map(([request]) => request)).toEqual([
            { id: 1, query: "first", limit: 12 }, { id: 2, query: "second", limit: 4 },
        ]);
        port.onmessage?.({ data: { id: 2, results: [result] } } as unknown as MessageEvent<CatalogSearchResponse>);
        port.onmessage?.({ data: { id: 1, results: [] } } as unknown as MessageEvent<CatalogSearchResponse>);
        await expect(second).resolves.toEqual([result]);
        await expect(first).resolves.toEqual([]);
        client.dispose();
        expect(port.terminate).toHaveBeenCalledOnce();
    });

    it("falls back when a worker fails and keeps later searches usable", async () => {
        const port = fakeWorker();
        const fallback = vi.fn(() => [result]);
        const client = createCatalogSearchClient(() => port as unknown as Worker, async () => ({ searchCatalogEntities: fallback }));
        const search = client.search("test");
        port.onerror?.();
        await expect(search).resolves.toEqual([result]);
        await expect(client.search("other", 3)).resolves.toEqual([result]);
        expect(fallback).toHaveBeenLastCalledWith("other", 3);
        expect(port.terminate).toHaveBeenCalledOnce();
        client.dispose();
    });

    it("surfaces an error when neither the worker index nor fallback metadata loads", async () => {
        const port = fakeWorker();
        vi.mocked(ensureGlobalSearchMeta).mockResolvedValueOnce(false);
        const client = createCatalogSearchClient(() => port as unknown as Worker);

        const search = client.search("test");
        port.onmessage?.({ data: { id: 1, error: "Catalog search failed" } } as MessageEvent<CatalogSearchResponse>);
        await expect(search).rejects.toThrow("Catalog search is temporarily unavailable");
        expect(searchCatalogEntities).not.toHaveBeenCalled();
        client.dispose();
    });

    it("retries on a fresh worker after both paths failed offline", async () => {
        const offline = fakeWorker();
        const online = fakeWorker();
        const makeWorker = vi.fn<() => Worker>()
            .mockReturnValueOnce(offline as unknown as Worker)
            .mockReturnValueOnce(online as unknown as Worker);
        const client = createCatalogSearchClient(makeWorker, async () => { throw new Error("Offline"); });

        const first = client.search("test");
        offline.onmessage?.({ data: { id: 1, error: "Catalog search failed" } } as MessageEvent<CatalogSearchResponse>);
        await expect(first).rejects.toThrow("Catalog search is temporarily unavailable");

        const retry = client.search("test");
        offline.onerror?.(); // A late error from the old worker must not abort the retry.
        online.onmessage?.({ data: { id: 2, results: [result] } } as MessageEvent<CatalogSearchResponse>);
        await expect(retry).resolves.toEqual([result]);
        client.dispose();
    });

    it("retries fallback metadata after reconnecting without worker support", async () => {
        const client = createCatalogSearchClient(() => { throw new Error("Worker unavailable"); });
        vi.mocked(ensureGlobalSearchMeta).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
        vi.mocked(searchCatalogEntities).mockReturnValueOnce([result]);

        await expect(client.search("test")).rejects.toThrow("Catalog search is temporarily unavailable");
        await expect(client.search("test")).resolves.toEqual([result]);
        client.dispose();
    });

    it("rejects outstanding work on disposal without loading the fallback", async () => {
        const port = fakeWorker();
        const fallback = vi.fn(async () => ({ searchCatalogEntities: () => [result] }));
        const client = createCatalogSearchClient(() => port as unknown as Worker, fallback);
        const search = client.search("test");
        client.dispose();
        await expect(search).rejects.toThrow("closed");
        await expect(client.search("later")).rejects.toThrow("closed");
        expect(fallback).not.toHaveBeenCalled();
    });

    it("uses the fallback when worker construction is unavailable", async () => {
        const client = createCatalogSearchClient(() => { throw new Error("unavailable"); },
            async () => ({ searchCatalogEntities: () => [result] }));
        await expect(client.search("test")).resolves.toEqual([result]);
        client.dispose();
    });
});
