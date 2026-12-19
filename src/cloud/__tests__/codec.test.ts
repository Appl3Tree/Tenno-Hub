import { describe, expect, it } from "vitest";
import { makeDefaultState, ProgressPackSchemaV2, replaceProgressPackState } from "../../store/progressPack";
import { CHUNK_CHARACTERS, decodeCloudState, encodeCloudState, MAX_CLOUD_BYTES } from "../codec";

describe("cloud progress serialization", () => {
    it("round trips progress and legacy extras through chunks and backups", () => {
        const state = makeDefaultState();
        state.player.displayName = "Tenno";
        state.inventory.counts["items:/Lotus/Test"] = 7;
        state.progressExtras = { "wfpt:resetChecklist": JSON.stringify({ completed: ["test"] }) };
        state.modBuilder = { savedBuilds: [], ownedModNames: ["Serration"] };
        const decoded = decodeCloudState(encodeCloudState(state));
        expect(decoded.player.displayName).toBe("Tenno");
        expect(decoded.inventory.counts["items:/Lotus/Test"]).toBe(7);
        expect(decoded.modBuilder).toEqual(state.modBuilder);
        expect(decoded.progressExtras).toEqual(state.progressExtras);
        const pack = ProgressPackSchemaV2.parse(JSON.parse(JSON.stringify(state)));
        expect(replaceProgressPackState(pack).progressExtras).toEqual(state.progressExtras);
    });
    it("keeps surrogate pairs intact at chunk boundaries", () => {
        const state = makeDefaultState();
        state.player.displayName = "a".repeat(CHUNK_CHARACTERS) + "🎮".repeat(20);
        const chunks = encodeCloudState(state);
        expect(chunks.length).toBeGreaterThan(1);
        expect(chunks.every(c => c.length <= CHUNK_CHARACTERS)).toBe(true);
        expect(decodeCloudState(chunks).player.displayName).toBe(state.player.displayName);
    });
    it("rejects oversized and invalid data", () => {
        const state = makeDefaultState();
        state.player.displayName = "a".repeat(MAX_CLOUD_BYTES);
        expect(() => encodeCloudState(state)).toThrow("6 MiB");
        expect(() => decodeCloudState([])).toThrow();
        expect(() => decodeCloudState(["{}"])).toThrow();
        expect(() => decodeCloudState([JSON.stringify({ meta: { schemaVersion: 2 } })])).toThrow("could not be read");
    });
});
