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
        const encoded = await encodeSharedBuild(payload);
        const url = await buildSharedBuildUrl(payload);
        expect(url).toContain("/Tenno-Hub/#/build-planner?b=");
        expect(parseSharedBuildFromHash(url.slice(url.indexOf("#/")))).toBe(encoded);
    });

    it("supports omitted optional fields", async () => {
        const minimal: SharedBuildPayloadV1 = { v: 1, w: "weapon", a: 0, c: false, e: true, ms: [null] };
        await expect(decodeSharedBuild(await encodeSharedBuild(minimal))).resolves.toEqual(minimal);
    });

    it("rejects malformed, corrupted, and unknown-version codes safely", async () => {
        await expect(decodeSharedBuild("not-a-code")).resolves.toBeNull();
        await expect(decodeSharedBuild("x1.aGVsbG8")).resolves.toBeNull();
        await expect(decodeSharedBuild("u1.%%%invalid%%%")).resolves.toBeNull();
        const encoded = await encodeSharedBuild(payload);
        const corrupted = `${encoded.slice(0, -1)}${encoded.endsWith("a") ? "b" : "a"}`;
        await expect(decodeSharedBuild(corrupted)).resolves.toBeNull();
        expect(parseSharedBuildFromHash("#/dashboard?b=ignored")).toBe("ignored");
    });
});
