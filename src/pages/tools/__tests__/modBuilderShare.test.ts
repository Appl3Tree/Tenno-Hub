import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadHtml } from "../../../test/htmlQuery";
import { SharedBuildNotice } from "../modBuilderPanels";
import {
    buildSharedBuildUrl,
    decodeSharedBuild,
    encodeSharedBuild,
    parseSharedBuildFromHash,
    type SharedBuildPayloadV1,
    type SharedBuildPayloadV2,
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

const v2: SharedBuildPayloadV2 = {
    v: 2, w: payload.w, a: 3, wr: 26, mr: 29, c: true, e: true, ve: "electricity", vb: 0.6,
    it: 4, inc: { "2": "some-evolution", "3": "other-evolution" },
    sp: ["madurai", "", "naramon"], stp: "unairu", exp: "vazarin",
    ms: [["/Mods/Pressure Point", 3], null, ["/Mods/Fever Strike", 5]],
    st: ["/Mods/Crimson Dervish", 2], ex: ["/Mods/Dispatch Overdrive", 4], ar: ["/Arcane/Melee Exposure", 3],
    arcaneStats: false, obj: "windowDps",
    target: {
        enabled: true, faction: "Corpus", enemyProfileId: "corpus-crewman", headshotRatePercent: 35,
        baseStats: { health: 2_000, shields: 300, overguard: 175, armor: 240 }, useCustomStats: true,
        scaleByLevel: true, scalingFaction: "corpus", baseLevel: 4, currentLevel: 100, isSteelPath: true,
        toxinBypassesShields: false, enemyShieldGateHitMode: "weakspot", statusImmunities: ["impact", "tau"],
    },
    cond: {
        conditionalMode: "custom", externalConditionalStacks: 3, externalStatusTypes: ["puncture", "tau"],
        targetStartsWithHeat: true, externalHeatElementalDamageBonusPercent: 60, meleeComboMultiplier: 3,
        targetDistanceMeters: 12, warframeArmor: 1400, warframeMaxEnergy: 400, warframeEnergyPercent: 93,
    },
};

function rawCode(payload: unknown, version: 1 | 2): string {
    return `u${version}.${Buffer.from(JSON.stringify(payload), "utf8").toString("base64url")}`;
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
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

    it("renders an explicit incomplete-scope notice after decoding a legacy code", async () => {
        const decoded = await decodeSharedBuild(rawCode(payload, 1));
        expect(decoded).toEqual(payload);
        const $ = loadHtml(renderToStaticMarkup(createElement(SharedBuildNotice, {
            version: decoded!.v, weaponName: "Braton Prime", hasMissingSelections: false,
            onDismiss: vi.fn(), onSaveCopy: vi.fn(),
        })));
        const notice = $("[role=status]").text();
        expect(notice).toContain("Legacy V1 link");
        expect(notice).toContain("weapon rank");
        expect(notice).toContain("custom target pools");
        expect(notice).toContain("conditional settings were not shared");
    });

    it("restores a V2 public build and scoring scenario, excluding account data at encoding time", async () => {
        await expect(decodeSharedBuild(await encodeSharedBuild(v2))).resolves.toEqual(v2);
        vi.stubGlobal("CompressionStream", undefined);
        vi.stubGlobal("DecompressionStream", undefined);
        const source = {
            ...v2, accountId: "private-account", inventory: { modRanks: { privateMod: 4 } }, savedBuilds: ["private history"],
            target: { ...v2.target, accountId: "nested-account" },
            cond: { ...v2.cond, optimizerOptions: { ownedModNames: ["private owned mod"] } },
        };
        const code = await encodeSharedBuild(source);
        expect(code.startsWith("u2.")).toBe(true);
        expect(JSON.parse(Buffer.from(code.slice(3), "base64url").toString("utf8"))).toEqual(v2);
        await expect(decodeSharedBuild(code)).resolves.toEqual(v2);
        await expect(encodeSharedBuild({ ...v2, ms: [["__riven_inventory_private", 8]] })).rejects.toThrow();
    });

    it("rejects oversized or out-of-range V2 fields before applying the build", async () => {
        const invalid = [
            { ...v2, wr: 41 }, { ...v2, exp: "x".repeat(257) },
            { ...v2, target: { ...v2.target, currentLevel: 10_000 } },
            { ...v2, target: { ...v2.target, baseStats: { ...v2.target.baseStats, health: 1e20 } } },
            { ...v2, cond: { ...v2.cond, externalStatusTypes: Array(33).fill("tau") } },
        ];
        for (const bad of invalid) await expect(decodeSharedBuild(rawCode(bad, 2))).resolves.toBeNull();
        await expect(decodeSharedBuild(rawCode(v2, 1))).resolves.toBeNull();
        await expect(decodeSharedBuild(`u2.${"A".repeat(8_190)}`)).resolves.toBeNull();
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
        const corrupted = `${encoded.slice(0, 3)}${encoded.slice(3, 6)}`;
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
        const cancelSpy = vi.spyOn(ReadableStreamDefaultReader.prototype, "cancel");
        for (const version of [1, 2]) {
            const bombCode = `z${version}.${base64Url}`;
            expect(bombCode.length).toBeLessThan(8_192);
            await expect(decodeSharedBuild(bombCode)).resolves.toBeNull();
        }
        expect(cancelSpy).toHaveBeenCalledTimes(2);
    });

    it("rejects out-of-range ranks, vb extremes, and oversized arrays or strings", async () => {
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
            await expect(decodeSharedBuild(rawCode(bad, 1))).resolves.toBeNull();
        }
    });
});
