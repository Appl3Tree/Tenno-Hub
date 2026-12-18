import { describe, expect, it, vi } from "vitest";
import { createCatalogSearchClient, type CatalogSearchResponse } from "../catalogSearchClient";
import type { SearchEntityResult } from "../globalSearch";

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
    it("matches out-of-order worker responses to their requests", async () => {
        const port = fakeWorker();
        const client = createCatalogSearchClient(() => port as unknown as Worker);
        const first = client.search("first");
        const second = client.search("second", 4);
        expect(port.postMessage.mock.calls.map(([request]) => request)).toEqual([
            { id: 1, query: "first", limit: 12 }, { id: 2, query: "second", limit: 4 },
        ]);
        port.onmessage?.({ data: { id: 2, results: [result] } } as MessageEvent<CatalogSearchResponse>);
        port.onmessage?.({ data: { id: 1, results: [] } } as MessageEvent<CatalogSearchResponse>);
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
