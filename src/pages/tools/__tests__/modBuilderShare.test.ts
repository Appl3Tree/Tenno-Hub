import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    buildSharedBuildUrl,
    decodeSharedBuild,
    encodeSharedBuild,
    parseSharedBuildFromHash,
    type SharedBuildPayloadV1,
} from "../modBuilderShare";

const payload: SharedBuildPayloadV1 = {
    v: 1,
    w: "/Lotus/Weapons/Tenno/LongGuns/Braton/Braton Prime?x=✓",
    a: 2,
    c: true,
    e: false,
    ve: "electricity",
    vb: 0.56,
    inc: { "1": "tier/one?✓", "5": "tier-five" },
    sp: ["madurai", "", "naramon"],
    ms: [["/Mods/Heavy Caliber", 8], null, ["special/✓", 10]],
    ex: ["/Mods/Exilus", 5],
    ar: ["Arcane\u0026Rank", 3],
    f: "Corpus & Infested",
    el: 180,
    spMode: true,
    hl: "weak spot/頭",
    obj: "timeToKill",
};

beforeEach(() => {
    vi.unstubAllGlobals();
});

describe("mod builder share codec", () => {
    it("round-trips through compressed deflate when the native stream is available", async () => {
        const encoded = await encodeSharedBuild(payload);
        if (typeof CompressionStream === "undefined") {
            expect(encoded.startsWith("u1.")).toBe(true);
            return;
        }
        expect(encoded.startsWith("z1.")).toBe(true);
        await expect(decodeSharedBuild(encoded)).resolves.toEqual(payload);
    });

    it("round-trips through the uncompressed browser/node fallback", async () => {
        vi.stubGlobal("CompressionStream", undefined);
        vi.stubGlobal("DecompressionStream", undefined);
        const encoded = await encodeSharedBuild(payload);
        expect(encoded.startsWith("u1.")).toBe(true);
        await expect(decodeSharedBuild(encoded)).resolves.toEqual(payload);
    });

    it("generates and parses a GitHub Pages hash URL", async () => {
        vi.stubGlobal("window", { location: new URL("https://example.test/Tenno-Hub/?version=old&private=synthetic#/dashboard") });
        const url = new URL(await buildSharedBuildUrl(payload));
        expect(url.pathname).toBe("/Tenno-Hub/");
        expect(url.search).toBe("");
        await expect(decodeSharedBuild(parseSharedBuildFromHash(url.hash)!)).resolves.toEqual(payload);
    });

    it("supports omitted optional fields", async () => {
        const minimal: SharedBuildPayloadV1 = { v: 1, w: "weapon", a: 0, c: false, e: true, ms: [null] };
        await expect(decodeSharedBuild(await encodeSharedBuild(minimal))).resolves.toEqual(minimal);
    });

    it("round-trips optional melee stance slot st and accepts null", async () => {
        const withStance: SharedBuildPayloadV1 = {
            ...payload,
            st: ["/Lotus/Weapons/Tenno/Melee/MeleeTrees/CrimsonDervishMeleeTree", 3],
        };
        await expect(decodeSharedBuild(await encodeSharedBuild(withStance))).resolves.toEqual(withStance);
        const withNullStance: SharedBuildPayloadV1 = { ...payload, st: null };
        await expect(decodeSharedBuild(await encodeSharedBuild(withNullStance))).resolves.toEqual(withNullStance);
    });

    it("rejects malformed, corrupted, and unknown-version codes safely", async () => {
        await expect(decodeSharedBuild("not-a-code")).resolves.toBeNull();
        await expect(decodeSharedBuild("x1.aGVsbG8")).resolves.toBeNull();
        await expect(decodeSharedBuild("u1.%%%invalid%%%")).resolves.toBeNull();
        const encoded = await encodeSharedBuild(payload);
        const corrupted = `${encoded.slice(0, -1)}${encoded.endsWith("a") ? "b" : "a"}`;
        await expect(decodeSharedBuild(corrupted)).resolves.toBeNull();
        await expect(decodeSharedBuild(`u1.${"A".repeat(8_200)}`)).resolves.toBeNull();
        expect(parseSharedBuildFromHash("#/dashboard?b=ignored")).toBe("ignored");
    });

    it("aborts decompression of a deflate bomb before allocating >16 KiB", async () => {
        if (typeof CompressionStream === "undefined" || typeof DecompressionStream === "undefined") {
            return;
        }
        const rawZeros = new Uint8Array(100 * 1024);
        const compressedStream = new Blob([rawZeros])
            .stream()
            .pipeThrough(new CompressionStream("deflate-raw"));
        const reader = compressedStream.getReader();
        const chunks: Uint8Array[] = [];
        let compressedLen = 0;
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value);
            compressedLen += value.byteLength;
        }
        const compressedBytes = new Uint8Array(compressedLen);
        let offset = 0;
        for (const chunk of chunks) {
            compressedBytes.set(chunk, offset);
            offset += chunk.byteLength;
        }
        expect(compressedBytes.byteLength).toBeLessThan(500);

        const base64Url = Buffer.from(compressedBytes)
            .toString("base64")
            .replace(/\+/g, "-")
            .replace(/\//g, "_")
            .replace(/=+$/g, "");
        const bombCode = `z1.${base64Url}`;
        expect(bombCode.length).toBeLessThan(8_192);

        const cancelSpy = vi.spyOn(ReadableStreamDefaultReader.prototype, "cancel");
        await expect(decodeSharedBuild(bombCode)).resolves.toBeNull();
        expect(cancelSpy).toHaveBeenCalled();
    });

    it("rejects out-of-range ranks, vb extremes, and oversized arrays or strings", async () => {
        const encodeRawUnchecked = (obj: unknown): string => {
            const base64 = Buffer.from(JSON.stringify(obj), "utf8")
                .toString("base64")
                .replace(/\+/g, "-")
                .replace(/\//g, "_")
                .replace(/=+$/g, "");
            return `u1.${base64}`;
        };

        const longStr = "x".repeat(257);
        const invalidPayloads: unknown[] = [
            { ...payload, ms: [["/Mods/Serration", 21]] },
            { ...payload, st: ["/Mods/Crimson Dervish", 21] },
            { ...payload, st: [longStr, 3] },
            { ...payload, ex: ["/Mods/Exilus", 21] },
            { ...payload, ar: ["/Arcane/Merciless", 21] },
            { ...payload, vb: 1e308 },
            { ...payload, vb: 1.01 },
            { ...payload, vb: -0.01 },
            { ...payload, a: 17 },
            { ...payload, el: 0 },
            { ...payload, el: 10_000 },
            { ...payload, ms: Array.from({ length: 9 }, () => null) },
            { ...payload, sp: Array.from({ length: 9 }, () => "madurai") },
            {
                ...payload,
                inc: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [String(i), "opt"])),
            },
            { ...payload, w: longStr },
            { ...payload, f: longStr },
            { ...payload, ve: longStr },
            { ...payload, ex: [longStr, 5] },
            { ...payload, ar: [longStr, 5] },
            { ...payload, ms: [[longStr, 5]] },
            { ...payload, sp: [longStr] },
            { ...payload, inc: { "1": longStr } },
            { ...payload, inc: { [longStr]: "opt" } },
        ];

        for (const bad of invalidPayloads) {
            await expect(decodeSharedBuild(encodeRawUnchecked(bad))).resolves.toBeNull();
        }
    });
});
