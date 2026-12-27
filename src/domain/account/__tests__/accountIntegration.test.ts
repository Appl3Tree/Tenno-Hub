import { describe, expect, it } from "vitest";
import { parseProfileImportText, parseWarframeStatApiProfile } from "../../../utils/profileImport";
import { mergeAccountObservations, normalizeProfileStanding, readExtendedDate, readProfileObservations } from "../profileObservations";
import { getDailyAllowanceProgress } from "../dailyAllowances";
import { isChallengeProgressComplete, resolveChallengeIdentity } from "../challengeIdentity";
import { getNightwaveProgress } from "../nightwaveProgress";
import type { Nightwave } from "../../../lib/worldStateCache";
import { PROFILE_SYNDICATES } from "../../syndicates/accountRegistry";
import { SY } from "../../ids/syndicateIds";
import { makeDefaultState, mergeProgressPackIntoState, ProgressPackSchemaV2 } from "../../../store/progressPack";

const fixture = {
    AccountId: { $oid: "synthetic-account-a" },
    DisplayName: "Test Tenno",
    PlayerLevel: 10,
    Affiliations: [
        { Tag: "TauFornaxSyndicate", Title: 4, Standing: 141_500 },
        { Tag: "HighMoonSyndicate", Title: 4, Standing: 150_000 },
        { Tag: "NewLokaSyndicate", Title: -2, Standing: -20_000 },
        { Tag: "RadioLegionIntermission14Syndicate", Title: 58, Standing: 0 },
        { Tag: "RadioLegionIntermission16Syndicate", Title: 31, Standing: 0 },
        { Tag: "FutureSyndicate", Title: 1, Standing: 10 }
    ],
    DailyAffiliation: 10_000, DailyAffiliationGlaive: 21_000, DailyAffiliationTaufornax: 15_000, DailyFocus: 250_000,
    Missions: [{ Tag: "TauNode102", Completes: 1 }, { Tag: "FutureNode", Completes: 2, Tier: 6 }],
    ChallengeProgress: [{ Name: "Own1Sentinel", Progress: 1 }, { Name: "FutureChallenge", Progress: 0 }],
    PlayerSkills: { LPP_SPACE: 12, LPP_DRIFTER: 3, LPS_PILOTING: 5 },
    LoadOutInventory: { XPInfo: [{ ItemType: "/unknown/test", XP: 500_000 }] }
};

describe("account profile integration", () => {
    it("persists every supported statistics group and preserves omitted groups on reimport", () => {
        const totals = {
            CiphersFailed: 1, CiphersSolved: 2, CipherTime: 3, DestroyCount: 4, FishCount: 5,
            Deaths: 6, Rating: 7, HealCount: 8, Income: 9, InvasionEventCorpusScore: 10,
            InvasionEventGrineerScore: 11, MeleeKills: 12, MissionsDumped: 13, MissionsFailed: 14,
            MissionsInterrupted: 15, MissionsQuit: 16, MissionsCompleted: 17, TimePlayedSec: 18,
            PickupCount: 19, PlayerLevel: 20, Rank: 21, ReviveCount: 22, PvpGamesPendingMask: 23,
            PvpPveGamesPendingMask: 24, FomorianEventScore: 25, OlliesCrashCourseScore: 26
        };
        const weapons = { type: "weapon", equipTime: 1, headshots: 2, hits: 3, assists: 4, kills: 5, xp: 6, fired: 7 };
        const enemies = { type: "enemy", executions: 1, headshots: 2, assists: 3, kills: 4, deaths: 5, captures: 6 };
        const abilities = { type: "ability", used: 1 };
        const scans = { type: "scan", scans: 2 };
        const missions = { type: "mission", highScore: 3 };
        const pvp = { type: "pvp", suitDeaths: 1, suitKills: 2, weaponKills: 3 };
        const parsed = parseProfileImportText(JSON.stringify({
            Results: [{ AccountId: { $oid: "synthetic-stats" } }],
            Stats: { ...totals, Weapons: [weapons], Enemies: [enemies], Abilities: [abilities],
                Scans: [scans], Missions: [missions], PVP: [pvp], Races: { race: { highScore: 4 } } }
        }));
        const first = mergeAccountObservations(undefined, parsed.accountObservations!);
        const second = mergeAccountObservations(first, readProfileObservations(
            { AccountId: { $oid: "synthetic-stats" } }, { Deaths: 0 }, "warframe-profile"
        ));
        const state = makeDefaultState();
        state.accountObservations = second;
        const stats = ProgressPackSchemaV2.parse(JSON.parse(JSON.stringify(state))).accountObservations?.statistics;
        const row = ({ type, ...values }: { type: string; [key: string]: string | number }) => ({ type, values });
        expect(stats).toEqual({
            totals: { ...totals, Deaths: 0 }, equipment: [row(weapons)], enemies: [row(enemies)],
            abilities: [row(abilities)], scans: [row(scans)], missions: [row(missions)],
            pvp: [row(pvp)], races: [{ type: "race", values: { highScore: 4 } }]
        });
    });

    it("retains the reported Focus school and equipped configuration indexes through packs", () => {
        const parsed = parseProfileImportText(JSON.stringify({
            LoadOutPreset: { FocusSchool: "AP_POWER", s: { ItemId: { $oid: "suit" }, mod: 2 },
                l: { ItemId: { $oid: "gun" }, mod: 9 } },
            LoadOutInventory: {
                Suits: [{ ItemId: { $oid: "suit" }, ItemType: "/Lotus/Suits/Test" }],
                LongGuns: [{ ItemId: { $oid: "gun" }, ItemType: "/Lotus/Weapons/Test" }]
            }
        }));
        const observations = mergeAccountObservations(undefined, parsed.accountObservations!);
        expect(observations.focusSchool).toBe("AP_POWER");
        expect(observations.equipped?.[0].configurationIndex).toBe(2);
        expect(observations.equipped?.[1].configurationIndex).toBe(9);
        const state = makeDefaultState();
        state.accountObservations = observations;
        const restored = ProgressPackSchemaV2.parse(JSON.parse(JSON.stringify(state))).accountObservations;
        expect(restored?.focusSchool).toBe("AP_POWER");
        expect(restored?.equipped?.[0].configurationIndex).toBe(2);
        expect(restored?.equipped?.[1].configurationIndex).toBe(9);
        expect(mergeAccountObservations(observations, readProfileObservations(
            { LoadOutPreset: { FocusSchool: "UNKNOWN" } }, undefined, "warframe-profile"
        )).focusSchool).toBe("AP_POWER");
    });

    it("preserves reported alliance membership and provenance across partial imports and packs", () => {
        const first = mergeAccountObservations(undefined,
            readProfileObservations({ AllianceId: { $oid: "synthetic-alliance" } }, undefined, "warframe-profile"));
        const merged = mergeAccountObservations(first, readProfileObservations({}, undefined, "alecaframe"));
        expect(merged.metadata?.allianceId).toBe("synthetic-alliance");
        expect(merged.provenance?.["metadata.allianceId"]?.source).toBe("warframe-profile");
        const state = makeDefaultState();
        state.accountObservations = merged;
        expect(ProgressPackSchemaV2.parse(JSON.parse(JSON.stringify(state))).accountObservations?.metadata?.allianceId)
            .toBe("synthetic-alliance");
        expect(mergeAccountObservations(merged, readProfileObservations({ AllianceId: null }, undefined, "warframe-profile"))
            .metadata?.allianceId).toBeNull();
        expect(readProfileObservations({ AllianceId: {} }, undefined, "warframe-profile").metadata?.allianceId).toBeUndefined();
    });
    it("joins reported preset slots to unique inventory instances without creating ownership", () => {
        const profile = {
            LoadOutPreset: { s: { ItemId: { $oid: "suit-instance" } }, l: { ItemId: { $oid: "ambiguous" } } },
            LoadOutInventory: {
                Suits: [{ ItemId: { $oid: "suit-instance" }, ItemType: "/Lotus/Suits/Test", XP: 123, Polarized: 2 }],
                LongGuns: [1, 2].map(() => ({ ItemId: { $oid: "ambiguous" }, ItemType: "/Lotus/Weapons/Test" }))
            }
        };
        const parsed = parseProfileImportText(JSON.stringify(profile));
        expect(parsed.accountObservations?.equipped).toEqual([
            { slot: "suit", itemType: "/Lotus/Suits/Test", xp: 123, polarized: 2, focusLens: undefined }
        ]);
        expect(parsed.modCounts).toBeUndefined();
        expect(JSON.stringify(parsed.accountObservations?.equipped)).not.toContain("suit-instance");
        const state = makeDefaultState();
        state.accountObservations = mergeAccountObservations(undefined, parsed.accountObservations!);
        expect(ProgressPackSchemaV2.parse(JSON.parse(JSON.stringify(state))).accountObservations?.equipped)
            .toEqual([{ slot: "suit", itemType: "/Lotus/Suits/Test", xp: 123, polarized: 2 }]);
    });
    it("retains explicit mission tiers and counts Tier 1 clears as both Normal and Steel Path", () => {
        const parsed = parseProfileImportText(JSON.stringify({ Missions: [
            { Tag: "TauNode102", Completes: 1, Tier: 1 },
            { Tag: "TauNode104", Completes: 1 }
        ] }));
        expect(parsed.accountObservations?.missions?.[0].tier).toBe(1);
        expect(parsed.completedNodeIds).toHaveLength(2);
        expect(parsed.completedSteelPathNodeIds).toEqual(["node:mr/fornax/assassination"]);
    });
    it.each([fixture, { Results: [fixture], Stats: { Weapons: [{ type: "test", kills: 2 }] } }])(
        "parses wrapped and unwrapped profiles", value => {
            const parsed = parseProfileImportText(JSON.stringify(value));
            expect(parsed.accountObservations?.accountId).toBe("synthetic-account-a");
            expect(parsed.syndicates.map(s => s.id)).toContain(SY.FORNAX_ALLIANCE);
            expect(parsed.syndicates.find(s => s.id === SY.CLEAVING_GLAIVE)?.rank).toBe(4);
            expect(parsed.syndicates.find(s => s.id === SY.FORNAX_ALLIANCE)).toMatchObject({
                standing: 500, standingKnown: true, standingSource: "wiki-coordinate"
            });
            expect(parsed.syndicates.find(s => s.id === SY.FORNAX_ALLIANCE)?.rawStanding).toBe(141_500);
            expect(parsed.syndicates.find(s => s.id === SY.NEW_LOKA)?.standingKnown).toBe(false);
            expect(parsed.accountObservations?.affiliations?.filter(a => a.kind === "nightwave")).toHaveLength(2);
            expect(parsed.accountObservations?.affiliations?.at(-1)?.kind).toBe("unknown");
            expect(parsed.accountObservations?.missions?.[1].tier).toBe(6);
            expect(parsed.completedNodeIds).toContain("node:mr/fornax/assassination");
            expect(parsed.mastery.mastered["/unknown/test"]).toBeUndefined();
            expect(parsed.intrinsics?.railjack.LPS_PILOTING).toBe(5);
        });
    it("normalizes the normalized adapter without combining historical seasons", () => {
        const parsed = parseWarframeStatApiProfile({ displayName: "Test", masteryRank: null,
            syndicates: [{ name: "Fornax Alliance", title: 4, standing: 142_000 },
                { name: "RadioLegionIntermission99Syndicate", title: 80, standing: 0 }],
            dailyFocus: 0, xpInfo: [{ type: "/unknown/test", xp: 20 }] });
        expect(parsed.masteryRank).toBeNull();
        expect(parsed.syndicates).toHaveLength(1);
        expect(parsed.accountObservations?.affiliations?.[1].kind).toBe("nightwave");
        expect(parsed.accountObservations?.dailyAllowances?.DailyFocus).toBe(0);
    });
    it("distinguishes missing, invalid, empty and explicit zero values", () => {
        const parsed = parseProfileImportText(JSON.stringify({ PlayerLevel: 0, Affiliations: [],
            Missions: [], ChallengeProgress: [{ Name: "Own1Sentinel", Progress: null }],
            DailyFocus: 0, DailyAffiliation: "bad", LoadOutInventory: { XPInfo: [{ ItemType: "/bad", XP: null }] } }));
        expect(parsed.masteryRank).toBe(0);
        expect(parsed.accountObservations?.affiliations).toEqual([]);
        expect(parsed.accountObservations?.dailyAllowances).toEqual({ DailyFocus: 0 });
        expect(parsed.challenges?.progress).toEqual({});
        expect(parsed.mastery.xpByItem).toEqual({});
    });
    it("decodes Extended JSON dates and retains fractional statistics", () => {
        expect(readExtendedDate({ $date: { $numberLong: "1767225600000" } })).toBe("2026-01-01T00:00:00.000Z");
        expect(readExtendedDate({ $date: { $numberLong: "invalid" } })).toBeUndefined();
        const observed = readProfileObservations({ AccountId: { $oid: "test" },
            Created: { $date: { $numberLong: "1767225600000" } }, Alignment: { Alignment: 0.5, Wisdom: 2 }
        }, { CipherTime: 1.25 }, "warframe-profile");
        expect(observed.metadata).toMatchObject({ createdAt: "2026-01-01T00:00:00.000Z", alignmentValue: 0.5 });
        expect(observed.statistics?.totals.CipherTime).toBe(1.25);
    });
    it("retains unresolved challenges and only updates verified catalog IDs", () => {
        const parsed = parseProfileImportText(JSON.stringify({ Results: [fixture] }));
        expect(resolveChallengeIdentity("Own1Sentinel")).toBeTruthy();
        expect(parsed.accountObservations?.challenges?.[1]).toMatchObject({ name: "FutureChallenge", progress: 0 });
        expect(parsed.accountObservations?.challenges?.[1].id).toBeUndefined();
        expect(Object.keys(parsed.challenges?.progress ?? {})).toHaveLength(1);
    });
    it("requires a verified threshold or explicit completion", () => {
        expect(isChallengeProgressComplete({ uniqueName: "x" }, { x: 1 }, {})).toBe(false);
        expect(isChallengeProgressComplete({ uniqueName: "x", requiredCount: 5 }, { x: 4 }, {})).toBe(false);
        expect(isChallengeProgressComplete({ uniqueName: "x", requiredCount: 5 }, { x: 5 }, {})).toBe(true);
        expect(isChallengeProgressComplete({ uniqueName: "x" }, {}, { x: true })).toBe(true);
    });
    it("preserves raw negative and maximum rank coordinates without inventing a balance", () => {
        // Boundaries from the public export and independently documented Tau rank tables.
        expect(normalizeProfileStanding(SY.ARBITERS_OF_HEXIS, 5, 278_313)).toBe(38_313);
        expect(normalizeProfileStanding(SY.CEPHALON_SUDA, 5, 276_204)).toBe(36_204);
        expect(normalizeProfileStanding(SY.STEEL_MERIDIAN, 5, 293_406)).toBe(53_406);
        expect(normalizeProfileStanding(SY.NEW_LOKA, -2, -71_000)).toBe(-44_000);
        expect(normalizeProfileStanding(SY.RED_VEIL, -2, -27_000)).toBe(0);
        expect(normalizeProfileStanding(SY.STEEL_MERIDIAN, 5, 300_000)).toBe(60_000);
        expect(normalizeProfileStanding(SY.STEEL_MERIDIAN, -2, -30_000)).toBe(-3_000);
        expect(normalizeProfileStanding(SY.STEEL_MERIDIAN, -1, -12_000)).toBe(-7_000);
        expect(normalizeProfileStanding(SY.STEEL_MERIDIAN, 0, -2_000)).toBe(-2_000);
        expect(normalizeProfileStanding(SY.STEEL_MERIDIAN, 0, 2_000)).toBe(2_000);
        expect(normalizeProfileStanding(SY.STEEL_MERIDIAN, 4, 141_000)).toBe(0);
        expect(normalizeProfileStanding(SY.STEEL_MERIDIAN, 4, 5)).toBeUndefined();
        expect(normalizeProfileStanding(SY.KAHLS_GARRISON, 5, 250_000)).toBeUndefined();
        expect(normalizeProfileStanding(SY.FORNAX_ALLIANCE, 4, 141_500)).toBe(500);
        expect(normalizeProfileStanding(SY.CLEAVING_GLAIVE, 4, 142_500)).toBe(1_500);
    });
    it("recognizes all registered tags and keeps seasonal identifiers distinct", () => {
        const rows = PROFILE_SYNDICATES.map(d => ({ Tag: d.tags[0], Title: 0, Standing: 0 }));
        expect(readProfileObservations({ Affiliations: rows }, undefined, "warframe-profile").affiliations?.every(a => a.kind === "syndicate")).toBe(true);
        expect(PROFILE_SYNDICATES).toHaveLength(23);
        expect(PROFILE_SYNDICATES.some(d => d.id === SY.OPERATIONAL_SUPPLY)).toBe(true);
    });
    it("matches the active World State tag even when a historical season has a higher rank", () => {
        const rows = readProfileObservations(fixture, undefined, "warframe-profile").affiliations;
        const world: Nightwave = { season: 18, tag: "Radio Legion Intermission16 Syndicate", phase: 0,
            expiry: "2026-12-17T00:00:00Z", activeChallenges: [], possibleChallenges: [] };
        const now = Date.parse("2026-12-16T12:00:00Z");
        expect(getNightwaveProgress(rows, world, now).active?.rank).toBe(31);
        expect(getNightwaveProgress(rows, world, now).historical[0].rank).toBe(58);
        expect(getNightwaveProgress(rows, { ...world, tag: "Unknown" }, now).active).toBeUndefined();
        expect(getNightwaveProgress(rows, world, now + 86_400_000).active).toBeUndefined();
    });
    it("calculates bounded allowance estimates with separate Focus cap", () => {
        const observed = readProfileObservations(fixture, undefined, "warframe-profile");
        const rows = getDailyAllowanceProgress(observed, 10, new Date("2026-12-16T12:00:00Z"));
        expect(rows.find(r => r.key === "DailyFocus")).toMatchObject({ cap: 300_000, earned: 50_000 });
        expect(rows.find(r => r.key === "DailyAffiliationGlaive")).toMatchObject({ remaining: 21_000, cap: null, earned: null });
        expect(rows.find(r => r.key === "DailyAffiliationTaufornax")).toMatchObject({ remaining: 15_000, cap: null, earned: null });
        expect(rows[0].resetsAt).toBe("2026-12-17T00:00:00.000Z");
        expect(getDailyAllowanceProgress(observed, 10, new Date("2027-01-01T00:00:00Z"))[0].stale).toBe(true);
        expect(getDailyAllowanceProgress(observed, null)).toEqual([]);
    });
    it("rejects mismatched identities and preserves missing sections", () => {
        const a = readProfileObservations(fixture, undefined, "warframe-profile");
        const b = readProfileObservations({ AccountId: { $oid: "synthetic-account-b" } }, undefined, "warframe-profile");
        expect(() => mergeAccountObservations(a, b)).toThrow(/different account/);
        expect(mergeAccountObservations(a, readProfileObservations({}, undefined, "warframestat")).missions).toEqual(a.missions);
    });
    it("preserves missing statistic groups and allowance timestamps on partial imports", () => {
        const first = readProfileObservations({ DailyFocus: 0 }, {
            Weapons: [{ type: "test", kills: 1 }], Enemies: [{ type: "enemy", kills: 2 }]
        }, "warframe-profile", new Date("2026-12-15T00:00:00Z"));
        const next = readProfileObservations({ DailyAffiliation: 100 }, {
            Weapons: []
        }, "warframe-profile", new Date("2026-12-16T00:00:00Z"));
        const merged = mergeAccountObservations(first, next);
        expect(merged.statistics?.equipment).toEqual([]);
        expect(merged.statistics?.enemies).toHaveLength(1);
        expect(merged.dailyAllowances?.DailyFocus).toBe(0);
        expect(getDailyAllowanceProgress(merged, 10, new Date("2026-12-16T12:00:00Z"))
            .find(row => row.key === "DailyFocus")?.stale).toBe(true);
    });
    it("retains per-field provenance across partial imports and pack restoration", () => {
        const first = mergeAccountObservations(undefined, readProfileObservations({ DailyFocus: 0 }, {
            Enemies: [{ type: "enemy", kills: 2 }]
        }, "warframe-profile", new Date("2026-12-15T00:00:00Z")));
        const merged = mergeAccountObservations(first, readProfileObservations({ DailyAffiliation: 100 }, {
            Weapons: []
        }, "warframestat", new Date("2026-12-16T00:00:00Z")));
        expect(merged.provenance?.["dailyAllowances.DailyFocus"]).toEqual({ source: "warframe-profile", importedAt: "2026-12-15T00:00:00.000Z" });
        expect(merged.provenance?.["statistics.equipment"]?.source).toBe("warframestat");
        expect(merged.provenance?.["statistics.enemies"]?.source).toBe("warframe-profile");
        const state = makeDefaultState();
        state.accountObservations = merged;
        expect(ProgressPackSchemaV2.parse(JSON.parse(JSON.stringify(state))).accountObservations?.provenance).toEqual(merged.provenance);
    });
    it("round trips observations and vendor evidence through a progress pack", () => {
        const state = makeDefaultState();
        state.accountObservations = readProfileObservations(fixture, undefined, "warframe-profile");
        state.vendorAcquisitionEvidence = { "test::item": true };
        state.vendorEvidenceMigrated = true;
        const pack = ProgressPackSchemaV2.parse(JSON.parse(JSON.stringify(state)));
        const restored = mergeProgressPackIntoState(makeDefaultState(), pack);
        expect(restored.accountObservations).toEqual(state.accountObservations);
        expect(restored.vendorAcquisitionEvidence).toEqual(state.vendorAcquisitionEvidence);
        expect(restored.vendorEvidenceMigrated).toBe(true);
        expect(ProgressPackSchemaV2.safeParse({ ...state, accountObservations: {
            source: "warframe-profile", importedAt: "2026-12-16T00:00:00Z", affiliations: "invalid"
        } }).success).toBe(false);
    });
    it("handles large statistics arrays without truncation", () => {
        const stats = { Scans: Array.from({ length: 5000 }, (_, i) => ({ type: "entity-" + i, scans: i })) };
        const observed = readProfileObservations({}, stats, "warframe-profile");
        expect(observed.statistics?.scans).toHaveLength(5000);
        expect(observed.statistics?.scans[4999].values.scans).toBe(4999);
    });
});
