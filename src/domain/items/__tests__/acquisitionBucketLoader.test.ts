import { createHash } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getActiveAcquisitionManifest, type ReadableAcquisitionManifest } from "../acquisitionAssetManifest";
import { clearAcquisitionBucketCacheForTests, loadVerifiedAcquisitionBucket } from "../acquisitionBucketLoader";
import { acquisitionBucketForId, acquisitionBucketPath } from "../acquisitionRouteBuckets";

function bucketFixtures(count: number) {
    const rewardIds = new Map<number, string>();
    for (let i = 0; rewardIds.size < count; i++) {
        const id = `items:/Lotus/Testing/BucketLoad${i}`;
        const bucket = acquisitionBucketForId(id);
        if (bucket < count && !rewardIds.has(bucket)) rewardIds.set(bucket, id);
    }
    const fixtures = Array.from({ length: count }, (_, bucket) => {
        const rewardItemId = rewardIds.get(bucket)!;
        const json = JSON.stringify({
            schemaVersion: 1,
            bucket,
            routes: [{ id: "second", rewardItemId }, { id: "first", rewardItemId }],
        });
        const gzip = gzipSync(json);
        const descriptor = {
            path: acquisitionBucketPath(bucket),
            sha256: createHash("sha256").update(gzip).digest("hex"),
            uncompressedSha256: createHash("sha256").update(json).digest("hex"),
            bytes: gzip.byteLength,
        };
        return { rewardItemId, json, gzip, descriptor };
    });
    const manifest: ReadableAcquisitionManifest = {
        ...getActiveAcquisitionManifest(),
        manifestVersion: "bucket-concurrency-fixture",
        assets: {
            ...getActiveAcquisitionManifest().assets,
            buckets: Object.fromEntries(fixtures.map(({ descriptor }, i) => [String(i).padStart(3, "0"), descriptor])),
        },
    };
    return {
        fixtures,
        load: (bucket: number) => loadVerifiedAcquisitionBucket(bucket, manifest),
        stubFetch(beforeResponse: (bucket: number) => void | Promise<void> = () => {}) {
            const fetch = vi.fn(async (url: string) => {
                const bucket = fixtures.findIndex(({ descriptor }) => url.endsWith(descriptor.path));
                if (bucket < 0) throw new Error(`Unexpected bucket URL ${url}`);
                await beforeResponse(bucket);
                return new Response(new Uint8Array(fixtures[bucket]!.gzip));
            });
            vi.stubGlobal("fetch", fetch);
            return fetch;
        },
    };
}

afterEach(() => {
    clearAcquisitionBucketCacheForTests();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe("verified acquisition bucket caching", () => {
    it("fetches, verifies and decodes each of 25 overlapping route buckets only once", async () => {
        const { fixtures, load, stubFetch } = bucketFixtures(25);
        const gate = new EventEmitter();
        const waitForRelease = once(gate, "release");
        const fetch = stubFetch(async () => { await waitForRelease; });
        const parse = vi.spyOn(JSON, "parse");
        const allBuckets = fixtures.map((_, bucket) => load(bucket));
        const overlapping = fixtures.map((_, bucket) => load(bucket));
        gate.emit("release");
        const [firstReads, secondReads] = await Promise.all([Promise.all(allBuckets), Promise.all(overlapping)]);
        for (let bucket = fixtures.length - 1; bucket >= 0; bucket--) {
            expect(firstReads[bucket]?.get(fixtures[bucket]!.rewardItemId)?.map(({ id }) => id)).toEqual(["first", "second"]);
            expect(secondReads[bucket]).toBe(firstReads[bucket]);
            expect(await load(bucket)).toBe(firstReads[bucket]);
        }
        const expectedJson = new Set(fixtures.map(({ json }) => json));
        const decoded = parse.mock.calls.map(([json]) => json).filter((json) => expectedJson.has(json));
        expect(decoded).toHaveLength(25);
        expect(new Set(decoded)).toEqual(expectedJson);
        expect(fetch).toHaveBeenCalledTimes(25);
    });

    it("evicts the oldest settled bucket only after the next bucket settles", async () => {
        const { load, fixtures, stubFetch } = bucketFixtures(49);
        const gate = new EventEmitter();
        const waitForRelease = once(gate, "release");
        const fetch = stubFetch(async (bucket) => { if (bucket === 48) await waitForRelease; });
        const warmed = [];
        for (let i = 0; i < 48; i++) warmed.push(await load(i));
        expect(await load(0)).toBe(warmed[0]);
        const pending = load(48);
        expect(load(48)).toBe(pending);
        const whilePending = await load(1);
        gate.emit("release");
        await pending;

        expect(whilePending).toBe(warmed[1]);
        expect(fetch).toHaveBeenCalledTimes(49);
        expect(await load(0)).toBe(warmed[0]);
        expect(await load(1)).toBe(warmed[1]);
        expect(await load(2)).not.toBe(warmed[2]);
        expect(fetch).toHaveBeenCalledTimes(50);
        expect(fetch.mock.lastCall?.[0]).toContain(fixtures[2]!.descriptor.path);
    });

    it("releases a failed load so the same bucket can recover", async () => {
        const { load, stubFetch } = bucketFixtures(1);
        const fetch = stubFetch();
        fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
        await expect(load(0)).rejects.toThrow("HTTP 503");
        expect((await load(0)).size).toBe(1);
        expect(fetch).toHaveBeenCalledTimes(2);
    });
});
