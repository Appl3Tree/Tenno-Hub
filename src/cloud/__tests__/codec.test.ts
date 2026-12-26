import { describe, expect, it } from "vitest";
import { PR } from "../../domain/ids/prereqIds";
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
        const extraPayload = "a".repeat(CHUNK_CHARACTERS) + "🎮".repeat(20);
        state.progressExtras = { "wfpt:resetChecklist": extraPayload };
        const chunks = encodeCloudState(state);
        expect(chunks.length).toBeGreaterThan(1);
        expect(chunks.every(c => c.length <= CHUNK_CHARACTERS)).toBe(true);
        expect(decodeCloudState(chunks).progressExtras?.["wfpt:resetChecklist"]).toBe(extraPayload);
    });

    it("migrates known valid V1 cloud snapshots (including legacy inventory.items and validated extras) without losing progress", () => {
        const v1Snapshot = {
            meta: {
                schemaVersion: 1,
                createdAtIso: "2025-05-01T00:00:00.000Z",
                updatedAtIso: "2025-05-02T00:00:00.000Z",
            },
            player: {
                platform: "PC",
                displayName: "LegacyTenno",
                masteryRank: 18,
            },
            ui: {
                activePage: "systems",
            },
            prereqs: {
                completed: {
                    [PR.VORS_PRIZE]: true,
                },
            },
            inventory: {
                items: {
                    credits: 12_500,
                    platinum: 45,
                    "items:/Lotus/Types/Items/MiscItems/OrokinCell": 9,
                },
            },
            dailyTasks: {
                task1: {
                    id: "task1",
                    dateYmd: "2025-05-02",
                    label: "Sortie",
                    isDone: true,
                },
            },
            progressExtras: { "wfpt:syndicateOwned:ostron": "[\"a\"]" },
            worldState: { doneInvasions: ["inv-v1"] },
        };

        const decoded = decodeCloudState([JSON.stringify(v1Snapshot)]);
        expect(decoded.meta.schemaVersion).toBe(2);
        expect(decoded.player.displayName).toBe("LegacyTenno");
        expect(decoded.player.masteryRank).toBe(18);
        expect(decoded.ui.activePage).toBe("handbook");
        expect(decoded.ui.expandedGoalNodes).toEqual({});
        expect(decoded.prereqs.completed[PR.VORS_PRIZE]).toBe(true);
        expect(decoded.prereqs.completed[PR.AWAKENING]).toBe(true);
        expect(decoded.inventory.credits).toBe(12_500);
        expect(decoded.inventory.platinum).toBe(45);
        expect(decoded.inventory.counts["items:/Lotus/Types/Items/MiscItems/OrokinCell"]).toBe(9);
        expect(decoded.dailyTasks).toHaveLength(1);
        expect(decoded.progressExtras).toEqual({ "wfpt:syndicateOwned:ostron": "[\"a\"]" });
        expect(decoded.worldState?.doneInvasions).toEqual(["inv-v1"]);
    });

    it("migrates on the approved projection and strips unapproved root or nested keys", () => {
        const base = makeDefaultState();
        const rawWithExtras = {
            ...base,
            unexpectedRootField: { secret: "drop-me" },
            meta: { ...base.meta, unexpectedMetaField: "drop-me" },
            player: { ...base.player, unexpectedPlayerField: "drop-me" },
            ui: { ...base.ui, unexpectedUiField: "drop-me" },
            prereqs: { ...base.prereqs, unexpectedPrereqField: "drop-me" },
            alecaFrameProgress: {
                importedAtIso: "2026-12-01T00:00:00.000Z",
                weeklyGuildVaultBonusInfo: [{ tier: 1, arbitraryUnprojectedSecret: "strip-me" }],
            },
        };

        const decoded = decodeCloudState([JSON.stringify(rawWithExtras)]) as unknown as Record<string, unknown>;
        expect(decoded).not.toHaveProperty("unexpectedRootField");
        expect(decoded.meta).not.toHaveProperty("unexpectedMetaField");
        expect(decoded.player).not.toHaveProperty("unexpectedPlayerField");
        expect(decoded.ui).not.toHaveProperty("unexpectedUiField");
        expect(decoded.prereqs).not.toHaveProperty("unexpectedPrereqField");
        expect(JSON.stringify(decoded.alecaFrameProgress ?? {})).not.toContain("arbitraryUnprojectedSecret");
    });

    it("rejects partial, unrecognized, oversized, and disallowed nested cloud snapshots instead of silently emptying", () => {
        const oversized = makeDefaultState();
        oversized.player.displayName = "a".repeat(MAX_CLOUD_BYTES);
        expect(() => encodeCloudState(oversized)).toThrow("6 MiB");
        expect(() => decodeCloudState([])).toThrow("Invalid cloud data chunks");
        expect(() => decodeCloudState(["{}"])).toThrow("Unsupported cloud progress schema");
        expect(() => decodeCloudState([JSON.stringify({ unrecognized: true })])).toThrow("Unsupported cloud progress schema");
        expect(() => decodeCloudState([JSON.stringify({ meta: { schemaVersion: 3, createdAtIso: "2026-01-01T00:00:00Z", updatedAtIso: "2026-01-01T00:00:00Z" } })]))
            .toThrow("Unsupported cloud progress schema");

        // Partial V2 snapshots missing V2 essentials must be rejected, never emptied
        expect(() => decodeCloudState([JSON.stringify({ meta: { schemaVersion: 2 } })])).toThrow("schema validation");
        const missingInventory: Record<string, unknown> = { ...makeDefaultState() };
        delete missingInventory.inventory;
        expect(() => decodeCloudState([JSON.stringify(missingInventory)])).toThrow("schema validation");

        const missingMastery: Record<string, unknown> = { ...makeDefaultState() };
        delete missingMastery.mastery;
        expect(() => decodeCloudState([JSON.stringify(missingMastery)])).toThrow("schema validation");

        // Partial V1 missing player/ui/prereqs must be rejected
        expect(() => decodeCloudState([JSON.stringify({
            meta: { schemaVersion: 1, createdAtIso: "2025-01-01T00:00:00Z", updatedAtIso: "2025-01-01T00:00:00Z" },
            player: { platform: "PC", displayName: "", masteryRank: null },
        })])).toThrow("schema validation");

        // Disallowed nested values must be rejected
        const badDisplayName = makeDefaultState();
        badDisplayName.player.displayName = "x".repeat(300);
        expect(() => decodeCloudState([JSON.stringify(badDisplayName)])).toThrow("schema validation");

        const badMasteryRank = makeDefaultState();
        badMasteryRank.player.masteryRank = -1;
        expect(() => decodeCloudState([JSON.stringify(badMasteryRank)])).toThrow("schema validation");

        const baseUi = makeDefaultState();
        const badPage = { ...baseUi, ui: { ...baseUi.ui, activePage: "not_a_valid_page" } };
        expect(() => decodeCloudState([JSON.stringify(badPage)])).toThrow("schema validation");

        const badWorldCategory = { ...baseUi, ui: { ...baseUi.ui, hiddenWorldStateCategories: ["unknown_cat"] } };
        expect(() => decodeCloudState([JSON.stringify(badWorldCategory)])).toThrow("schema validation");

        const badPlannerGoal = makeDefaultState();
        badPlannerGoal.modBuilder = {
            ownedModNames: [],
            savedBuilds: [{
                id: "b1",
                name: "Build",
                weaponUniqueName: "/Lotus/Weapons/Tenno/Rifle/Braton",
                weaponName: "Braton",
                slotModUniqueNames: [],
                slotPolarities: [],
                weaponRank: 30,
                hasCatalyst: false,
                hasExilus: false,
                createdAt: "2026-01-01T00:00:00.000Z",
                plannerConfig: { goal: "invalidGoal" as "burst" },
            }],
        };
        expect(() => decodeCloudState([JSON.stringify(badPlannerGoal)])).toThrow("schema validation");

        const conflictingIdentity = makeDefaultState();
        conflictingIdentity.player.accountId = "synthetic-account-a";
        conflictingIdentity.accountObservations = {
            source: "warframe-profile",
            importedAt: "2026-01-01T00:00:00.000Z",
            accountId: "synthetic-account-b",
        };
        expect(() => decodeCloudState([JSON.stringify(conflictingIdentity)])).toThrow("account identity");
    });
});
