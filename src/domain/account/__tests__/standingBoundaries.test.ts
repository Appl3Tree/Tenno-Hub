import { describe, expect, it } from "vitest";
import { SY } from "../../ids/syndicateIds";
import { PROFILE_SYNDICATES } from "../../syndicates/accountRegistry";
import { normalizeProfileStanding, readProfileObservations, mergeAccountObservations, syndicatesFromObservations } from "../profileObservations";
import { makeDefaultState, ProgressPackSchemaV2 } from "../../../store/progressPack";
import { readEquippedHeavyObservation, readEquippedObservations, readSlotPolarities } from "../equippedObservations";

describe("standing coordinate boundaries", () => {
    const intervals = [
        [1, 5_000, 27_000], [2, 27_000, 71_000], [3, 71_000, 141_000],
        [4, 141_000, 240_000], [5, 240_000, 372_000]
    ];
    for (const definition of PROFILE_SYNDICATES.filter(d => d.model === "standing")) {
        it(`checks published boundaries for ${definition.id}`, () => {
            expect(normalizeProfileStanding(definition.id, 0, 0)).toBe(0);
            expect(normalizeProfileStanding(definition.id, 0, 5_000)).toBe(5_000);
            for (const [rank, min, max] of intervals.filter(([rank]) => rank <= definition.maxRank)) {
                expect(normalizeProfileStanding(definition.id, rank, min)).toBe(0);
                expect(normalizeProfileStanding(definition.id, rank, max)).toBe(max - min);
                expect(normalizeProfileStanding(definition.id, rank, min + 1)).toBe(1);
                expect(normalizeProfileStanding(definition.id, rank, min - 1)).toBeUndefined();
                expect(normalizeProfileStanding(definition.id, rank, max + 1)).toBeUndefined();
            }
            if (definition.minRank < 0) {
                expect(normalizeProfileStanding(definition.id, -2, -71_000)).toBe(-44_000);
                expect(normalizeProfileStanding(definition.id, -2, -27_000)).toBe(0);
                expect(normalizeProfileStanding(definition.id, -1, -12_000)).toBe(-7_000);
                expect(normalizeProfileStanding(definition.id, 0, -5_000)).toBe(-5_000);
                expect(normalizeProfileStanding(definition.id, -2, -71_001)).toBeUndefined();
            }
            expect(normalizeProfileStanding(definition.id, 99, 0)).toBeUndefined();
            expect(normalizeProfileStanding(definition.id, 1, NaN)).toBeUndefined();
            expect(normalizeProfileStanding(definition.id, 1, undefined)).toBeUndefined();
        });
    }
    it("handles rankless Simaris separately and rejects non-standing models", () => {
        expect(normalizeProfileStanding(SY.CEPHALON_SIMARIS, 0, 125_000)).toBe(125_000);
        expect(normalizeProfileStanding(SY.CEPHALON_SIMARIS, 0, 125_001)).toBeUndefined();
        expect(normalizeProfileStanding(SY.CEPHALON_SIMARIS, 1, 1)).toBeUndefined();
        expect(normalizeProfileStanding(SY.NIGHTCAP, 1, 1)).toBeUndefined();
        const [state] = syndicatesFromObservations([{ tag: "LibrarySyndicate", kind: "syndicate", rank: 0, rawStanding: 123 }]);
        expect(state).toMatchObject({ standing: 123, rawStanding: 123, standingSource: "rankless-wiki" });
    });
    it("maps documented slot polarities and rejects incomplete or conflicting representations", () => {
        expect(readSlotPolarities([{ Slot: 0, Value: "AP_ATTACK" }, { Slot: 7, Value: "AP_UNIVERSAL" }]))
            .toEqual([{ slot: 0, polarity: "madurai" }, { slot: 7, polarity: "omni" }]);
        expect(readSlotPolarities([{ Slot: 0, Value: "AP_ATTACK" }, { Slot: 0, Value: "AP_POWER" }])).toBeUndefined();
        expect(readSlotPolarities([{ Slot: 1, Value: "UNKNOWN" }])).toBeUndefined();
        expect(readSlotPolarities([{ Slot: 99, Value: "AP_POWER" }])).toBeUndefined();
        const equipped = readEquippedObservations({ l: { ItemId: { $oid: "test" }, mod: 1 } }, {
            LongGuns: [{ ItemId: { $oid: "test" }, ItemType: "/Lotus/Weapons/Test",
                Polarity: [{ Slot: 0, Value: "AP_ATTACK" }] }]
        });
        const state = makeDefaultState();
        state.accountObservations = { source: "warframe-profile", importedAt: "2026-12-16T00:00:00Z", equipped };
        expect(ProgressPackSchemaV2.parse(JSON.parse(JSON.stringify(state))).accountObservations?.equipped?.[0].slotPolarities)
            .toEqual([{ slot: 0, polarity: "madurai" }]);
    });
    it("retains purchased and unknown configuration indices through profile parsing and backup restore", () => {
        const suit = { ItemId: { $oid: "suit" }, ItemType: "/Lotus/Powersuits/Mag/Mag" };
        const weapon = { ItemId: { $oid: "weapon" }, ItemType: "/Lotus/Weapons/Test" };
        const heavy = { ItemId: { $oid: "heavy" }, ItemType: "/Lotus/Weapons/HeavyTest" };
        const preset = { s: { ItemId: suit.ItemId, mod: 5 }, l: { ItemId: weapon.ItemId, mod: null }, h: { ItemId: heavy.ItemId, mod: 101 } };
        const inventory = { Suits: [suit], LongGuns: [weapon], SpaceGuns: [heavy] };
        const state = makeDefaultState();
        state.accountObservations = {
            source: "warframe-profile",
            importedAt: "2026-12-16T00:00:00Z",
            equipped: readEquippedObservations(preset, inventory),
            heavyEquipped: readEquippedHeavyObservation(preset, inventory),
        };
        const restored = ProgressPackSchemaV2.parse(JSON.parse(JSON.stringify(state))).accountObservations;
        expect(restored?.equipped).toEqual([
            { slot: "suit", itemType: suit.ItemType, configurationIndex: 5 },
            { slot: "primary", itemType: weapon.ItemType },
        ]);
        expect(restored?.heavyEquipped).toEqual({ slot: "heavy", itemType: heavy.ItemType, configurationIndex: 101 });
    });
    it("retains reported metadata and provenance through reconciliation and a pack", () => {
        const first = mergeAccountObservations(undefined, readProfileObservations({ GuildId: { $oid: "synthetic-guild" }, PlatformNames: ["PC"],
            DeathMarks: ["synthetic-mark"], DeathSquadable: false, Harvestable: true, TitleType: "example" },
        { GuildName: "Synthetic clan" }, "warframe-profile"));
        const second = readProfileObservations({}, {}, "warframe-profile");
        const merged = mergeAccountObservations(first, second);
        const state = makeDefaultState();
        state.accountObservations = merged;
        const restored = ProgressPackSchemaV2.parse(JSON.parse(JSON.stringify(state))).accountObservations;
        expect(restored?.metadata).toMatchObject({ guildId: "synthetic-guild", platformNames: ["PC"],
            deathMarks: ["synthetic-mark"], deathSquadable: false, harvestable: true,
            titleType: "example", statisticsGuildName: "Synthetic clan" });
        expect(restored?.provenance?.["metadata.guildId"]?.source).toBe("warframe-profile");
    });
});
