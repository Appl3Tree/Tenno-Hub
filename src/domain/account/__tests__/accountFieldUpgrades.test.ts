import { describe, expect, it } from "vitest";
import { getDailyAllowanceProgress } from "../dailyAllowances";
import {
    decodeEquipmentFeatures,
    readEquippedHeavyObservation,
    readEquippedObservations,
    readSlotPolarities,
} from "../equippedObservations";
import { mergeAccountObservations, readProfileObservations } from "../profileObservations";
import {
    formatAccountStatisticName,
    formatFocusLensDetails,
    formatMissionStatisticName,
    formatNightwaveSeasonName,
    isInternalWeaponTriggerPath,
} from "../accountProfileFormatters";
import { parseAlecaFrameRiven } from "../../rivenFingerprint";
import {
    missionTagToNodeId,
    parseProfileImportText,
    parseProfileViewingData,
    parseWarframeStatApiProfile,
} from "../../../utils/profileImport";
import { sanitizeGoogleDriveLink } from "../../../lib/googleDrive";
import { makeDefaultState, ProgressPackSchemaV2 } from "../../../store/progressPack";

describe("account field upgrades & daily allowance rules", () => {
    it("computes Simaris, Conclave, Necraloid, and Focus caps while keeping Kahl's Garrison capless", () => {
        const importedNow = new Date("2026-12-20T06:00:00.000Z");
        const snapshot = readProfileObservations(
            {
                DailyAffiliationKahl: 105,
                DailyAffiliationLibrary: 12_000,
                DailyAffiliationPvp: 20_000,
                DailyAffiliationNecraloid: 18_500,
                DailyFocus: 300_000,
            },
            undefined,
            "warframe-profile",
            importedNow,
        );

        const mr = 20;
        const rows = getDailyAllowanceProgress(snapshot, mr, new Date("2026-12-20T12:00:00.000Z"));
        const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));

        expect(byKey.DailyAffiliationKahl).toMatchObject({
            label: "Kahl's Garrison",
            remaining: 105,
            cap: null,
            earned: null,
            fraction: null,
            stale: false,
        });

        expect(byKey.DailyAffiliationLibrary).toMatchObject({
            label: "Cephalon Simaris",
            remaining: 12_000,
            cap: 26_000,
            earned: 14_000,
        });
        expect(byKey.DailyAffiliationLibrary?.fraction).toBeCloseTo(14_000 / 26_000, 6);

        expect(byKey.DailyAffiliationPvp).toMatchObject({
            label: "Conclave",
            remaining: 20_000,
            cap: 26_000,
            earned: 6_000,
        });
        expect(byKey.DailyAffiliationPvp?.fraction).toBeCloseTo(6_000 / 26_000, 6);

        expect(byKey.DailyAffiliationNecraloid).toMatchObject({
            label: "Necraloid",
            remaining: 18_500,
            cap: 26_000,
            earned: 7_500,
        });

        expect(byKey.DailyFocus).toMatchObject({
            label: "Focus Lenses",
            remaining: 300_000,
            cap: 350_000,
            earned: 50_000,
        });
    });

    it("normalizes warframestat dailyStanding keys for Simaris, Conclave, and Kahl", () => {
        const snapshot = readProfileObservations(
            {
                dailyStanding: {
                    simaris: 5_000,
                    conclave: 16_000,
                    kahl: 45,
                },
                dailyFocus: 100_000,
            },
            undefined,
            "warframestat",
            new Date("2026-12-20T08:00:00.000Z"),
        );

        const rows = getDailyAllowanceProgress(snapshot, 10, new Date("2026-12-20T12:00:00.000Z"));
        expect(rows.find((r) => r.key === "DailyAffiliationLibrary")).toMatchObject({
            label: "Cephalon Simaris",
            cap: 21_000,
            earned: 16_000,
        });
        expect(rows.find((r) => r.key === "DailyAffiliationPvp")).toMatchObject({
            label: "Conclave",
            cap: 21_000,
            earned: 5_000,
        });
        expect(rows.find((r) => r.key === "DailyAffiliationKahl")).toMatchObject({
            label: "Kahl's Garrison",
            cap: null,
            earned: null,
        });
        expect(rows.find((r) => r.key === "DailyFocus")).toMatchObject({
            cap: 300_000,
            earned: 200_000,
        });
    });

    it("formats Nightwave Intermission 14..16 and generalizes future Nora's Mix volumes", () => {
        expect(formatNightwaveSeasonName("RadioLegionIntermission14Syndicate")).toBe(
            "Nightwave: Nora's Mix Vol. 10",
        );
        expect(formatNightwaveSeasonName("RadioLegionIntermission15Syndicate")).toBe(
            "Nightwave: Nora's Mix Vol. 11",
        );
        expect(formatNightwaveSeasonName("RadioLegionIntermission16Syndicate")).toBe(
            "Nightwave: Nora's Mix Vol. 12",
        );
        expect(formatNightwaveSeasonName("RadioLegionIntermission18Syndicate")).toBe(
            "Nightwave: Nora's Mix Vol. 14",
        );
        expect(formatNightwaveSeasonName("RadioLegionIntermission16Syndicate", 15)).toBe(
            "Nightwave · Season 15",
        );
    });

    it("resolves EventNode, SettlementNode, TauNode, CrewBattleNode, ClanNode, and SolNode via Star Chart & ExportRegions", () => {
        const indexEndurance = formatMissionStatisticName("EventNode763");
        expect(indexEndurance).toContain("The Index: Endurance");
        expect(indexEndurance).not.toContain("Event Sector");

        expect(formatMissionStatisticName("SettlementNode12")).toBe("Monolith (Phobos)");
        expect(formatMissionStatisticName("TauNode155")).toBe("Coral (Perita)");
        expect(formatMissionStatisticName("TauNode155_HM")).toBe("Coral (Perita) (Steel Path)");
        expect(formatMissionStatisticName("CrewBattleNode556")).toContain("Free Flight");
        expect(formatMissionStatisticName("ClanNode2")).toBe("Coba (Earth)");
        expect(formatMissionStatisticName("ClanNode24")).toBe("Sechura (Pluto)");
        expect(formatMissionStatisticName("ClanNode25")).toBe("Hieracon (Pluto)");
        expect(formatMissionStatisticName("SolNode100")).toBe("Elara (Jupiter)");
    });

    it("decodes Focus Lens school, tier label, and conversion percentages", () => {
        expect(formatFocusLensDetails("/Lotus/Upgrades/Focus/AttackLens")).toEqual({
            label: "Madurai Lens",
            school: "Madurai",
            conversionPct: 1.25,
        });
        expect(formatFocusLensDetails("/Lotus/Upgrades/Focus/PowerLensGreater")).toEqual({
            label: "Greater Zenurik Lens",
            school: "Zenurik",
            conversionPct: 1.75,
        });
        expect(formatFocusLensDetails("/Lotus/Upgrades/Focus/TacticLensOstron")).toEqual({
            label: "Eidolon Naramon Lens",
            school: "Naramon",
            conversionPct: 2.25,
        });
        expect(formatFocusLensDetails("/Lotus/Upgrades/Focus/WardLensLua")).toEqual({
            label: "Lua Unairu Lens",
            school: "Unairu",
            conversionPct: 3.25,
        });
        expect(formatFocusLensDetails("/Lotus/Types/Items/MiscItems/FocusLensLua")).toEqual({
            label: "Lua Lens",
            school: null,
            conversionPct: 3.25,
        });
    });

    it("identifies internal weapon trigger and environment kill paths without flagging real equipment", () => {
        expect(isInternalWeaponTriggerPath("/Lotus/Objects/GrnExplodingBarrel")).toBe(true);
        expect(isInternalWeaponTriggerPath("/Lotus/Types/Friendly/Pets/NeutralStanceStaggerDamageTrigger")).toBe(true);
        expect(isInternalWeaponTriggerPath("/Lotus/Types/Gameplay/ScriptTrigger")).toBe(true);
        expect(isInternalWeaponTriggerPath("/Lotus/Types/Game/HackFinisher")).toBe(true);
        expect(isInternalWeaponTriggerPath("/Lotus/Objects/DestructibleFan")).toBe(true);
        expect(isInternalWeaponTriggerPath("/EE/Types/Game/WeaponRadialImpactBehavior")).toBe(true);
        expect(isInternalWeaponTriggerPath("/Lotus/Types/Projectiles/CorrosiveProjectile")).toBe(true);
        expect(isInternalWeaponTriggerPath("/Lotus/Types/Game/HeatElement")).toBe(true);
        expect(isInternalWeaponTriggerPath("/Lotus/Weapons/BlastTrigger")).toBe(true);

        expect(isInternalWeaponTriggerPath("/Lotus/Weapons/Tenno/Bows/Omicrus/OmicrusPlayerWep")).toBe(false);
        expect(isInternalWeaponTriggerPath("/Lotus/Powersuits/Pagemaster/Pagemaster")).toBe(false);
        expect(isInternalWeaponTriggerPath("/Lotus/Weapons/Thanotech/EntratiWristGun/EntratiWristGunWeapon")).toBe(false);
    });

    it("labels Totals Rank distinctly from Mastery Rank", () => {
        const playerLevelLabel = formatAccountStatisticName("PlayerLevel", "totals");
        const rankLabel = formatAccountStatisticName("Rank", "totals");
        expect(playerLevelLabel).toBe("Mastery Rank");
        expect(rankLabel).not.toBe("Mastery Rank");
        expect(rankLabel).toContain("Not Mastery");
    });

    it("captures preset name, heavy weapon, upgrade features, infestation date, skillTree, and xpCacheExpiryDate while passing ProgressPackSchemaV2.safeParse", () => {
        const rawProfile = {
            AccountId: { $oid: "synthetic-upgrade-account" },
            XpCacheExpiryDate: { $date: { $numberLong: "1767225600000" } },
            LoadOutPreset: {
                n: "Steel Path Cascade\uE005",
                s: { ItemId: { $oid: "suit-1" }, mod: 0 },
                l: { ItemId: { $oid: "gun-1" }, mod: 1 },
                h: { ItemId: { $oid: "heavy-1" }, mod: 2 },
            },
            LoadOutInventory: {
                Suits: [
                    {
                        ItemId: { $oid: "suit-1" },
                        ItemType: "/Lotus/Powersuits/Pagemaster/Pagemaster",
                        XP: 900_000,
                        Polarized: 3,
                        Features: 35,
                        InfestationDate: { $date: { $numberLong: "1766000000000" } },
                    },
                ],
                LongGuns: [
                    {
                        ItemId: { $oid: "gun-1" },
                        ItemType: "/Lotus/Weapons/Tenno/Bows/Omicrus/OmicrusPlayerWep",
                        XP: 450_000,
                        Polarized: 4,
                        Features: 33,
                        SkillTree: "/Lotus/Upgrades/Evolutions/Incarnon PerkTree",
                    },
                ],
                SpaceGuns: [
                    {
                        ItemId: { $oid: "heavy-1" },
                        ItemType: "/Lotus/Weapons/Tenno/Archwing/Primary/ThanoTechArchLongGun/ThanoTechArchLongGun",
                        XP: 450_000,
                        Polarized: 2,
                        Features: 1,
                    },
                ],
            },
        };

        const equipped = readEquippedObservations(rawProfile.LoadOutPreset, rawProfile.LoadOutInventory);
        expect(equipped).toHaveLength(2);
        expect(equipped?.[0]).toMatchObject({
            slot: "suit",
            features: 35,
            infestationDate: "2025-12-17T19:33:20.000Z",
        });
        expect(decodeEquipmentFeatures(equipped?.[0]?.features)).toEqual({
            hasCatalystOrReactor: true,
            hasExilusAdapter: true,
            hasArcaneAdapter: true,
        });
        expect(equipped?.[1]).toMatchObject({
            slot: "primary",
            features: 33,
            skillTree: "/Lotus/Upgrades/Evolutions/Incarnon PerkTree",
        });
        expect(decodeEquipmentFeatures(equipped?.[1]?.features)).toEqual({
            hasCatalystOrReactor: true,
            hasExilusAdapter: false,
            hasArcaneAdapter: true,
        });

        const heavy = readEquippedHeavyObservation(rawProfile.LoadOutPreset, rawProfile.LoadOutInventory);
        expect(heavy).toMatchObject({
            slot: "heavy",
            configurationIndex: 2,
            polarized: 2,
            features: 1,
        });
        expect(JSON.stringify(heavy)).not.toContain("heavy-1");

        const observed = mergeAccountObservations(
            undefined,
            readProfileObservations(rawProfile, undefined, "warframe-profile", new Date("2026-12-20T00:00:00.000Z")),
        );
        expect(observed.metadata?.presetName).toBe("Steel Path Cascade");
        expect(observed.metadata?.xpCacheExpiryDate).toBe("2026-01-01T00:00:00.000Z");
        expect(observed.heavyEquipped?.slot).toBe("heavy");

        const state = makeDefaultState();
        state.accountObservations = observed;
        const parsedPack = ProgressPackSchemaV2.safeParse(JSON.parse(JSON.stringify(state)));
        expect(parsedPack.success).toBe(true);
        if (parsedPack.success) {
            expect(parsedPack.data.accountObservations?.metadata?.presetName).toBe("Steel Path Cascade");
            expect(parsedPack.data.accountObservations?.metadata?.xpCacheExpiryDate).toBe("2026-01-01T00:00:00.000Z");
            expect(parsedPack.data.accountObservations?.heavyEquipped).toMatchObject({
                slot: "heavy",
                configurationIndex: 2,
                polarized: 2,
                features: 1,
            });
            expect(parsedPack.data.accountObservations?.equipped?.[0]).toMatchObject({
                slot: "suit",
                features: 35,
                infestationDate: "2025-12-17T19:33:20.000Z",
            });
            expect(parsedPack.data.accountObservations?.equipped?.[1]).toMatchObject({
                slot: "primary",
                features: 33,
                skillTree: "/Lotus/Upgrades/Evolutions/Incarnon PerkTree",
            });
        }
    });

    it("never leaks Object.prototype Function references from toString or constructor keys", async () => {
        const assertNoFunctions = (value: unknown, seen = new Set<unknown>()): void => {
            expect(typeof value).not.toBe("function");
            if (!value || typeof value !== "object" || seen.has(value)) return;
            seen.add(value);
            if (Array.isArray(value)) {
                for (const item of value) assertNoFunctions(item, seen);
                return;
            }
            for (const key of Object.keys(value)) {
                assertNoFunctions((value as Record<string, unknown>)[key], seen);
            }
        };

        // 1. Polarity[].Value with "toString" and "constructor"
        expect(readSlotPolarities([{ Slot: 0, Value: "toString" }])).toBeUndefined();
        expect(readSlotPolarities([{ Slot: 0, Value: "constructor" }])).toBeUndefined();

        // 2. Missions[].Tag and DailyAffiliation* / dailyStanding with "toString" and "constructor"
        for (const protoKey of ["toString", "constructor"]) {
            expect(missionTagToNodeId(protoKey)).toBeNull();

            const rawImported = parseProfileViewingData(
                JSON.stringify({
                    Results: [
                        {
                            DisplayName: "ProtoCheck",
                            PlayerLevel: 10,
                            Missions: [
                                { Tag: protoKey, Completes: 5, Tier: 1 },
                                { Tag: "SolNode100", Completes: 2 },
                            ],
                            LoadOutPreset: {
                                l: { ItemId: { $oid: "gun-1" }, mod: 0 },
                            },
                            LoadOutInventory: {
                                LongGuns: [
                                    {
                                        ItemId: { $oid: "gun-1" },
                                        ItemType: "/Lotus/Weapons/Tenno/Rifle/Braton",
                                        XP: 450_000,
                                        Polarity: [{ Slot: 0, Value: protoKey }],
                                    },
                                ],
                            },
                        },
                    ],
                }),
            );
            assertNoFunctions(rawImported);
            expect(Object.hasOwn(rawImported.missions.completesByTag, protoKey)).toBe(false);
            expect(rawImported.completedNodeIds).toEqual(["node:mr/jupiter/elara"]);
            expect(rawImported.accountObservations?.equipped?.[0]?.slotPolarities).toBeUndefined();

            const wsImported = parseWarframeStatApiProfile({
                displayName: "ProtoCheck",
                masteryRank: 10,
                dailyStanding: {
                    [protoKey]: 12_000,
                    simaris: 8_000,
                },
                missions: [
                    { nodeKey: protoKey, completes: 3, tier: 1 },
                    { nodeKey: "SolNode100", completes: 1 },
                ],
            });
            assertNoFunctions(wsImported);
            expect(wsImported.accountObservations?.dailyAllowances).toEqual({
                DailyAffiliationLibrary: 8_000,
            });
            expect(Object.hasOwn(wsImported.missions.completesByTag, protoKey)).toBe(false);

            // 3. Riven fingerprint pol and attribute Tag with "toString" and "constructor"
            const { record } = await parseAlecaFrameRiven(
                {
                    UpgradeFingerprint: JSON.stringify({
                        compat: "/Lotus/Weapons/Tenno/Rifle/Braton",
                        lvl: 8,
                        lvlReq: 10,
                        rerolls: 1,
                        pol: protoKey,
                        buffs: [{ Tag: protoKey, Value: 100_000 }],
                    }),
                },
                "/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare",
                "rivens:/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare",
                0,
            );
            assertNoFunctions(record);
            expect(record.polarity).toBe("");
        }
    });

    it("enforces the 25 MiB profile import limit and restricts Google Drive sync URLs to https Drive/Docs hosts", () => {
        const oversized = `{"DisplayName":"${"a".repeat(25 * 1024 * 1024 + 64)}"}`;
        expect(() => parseProfileViewingData(oversized)).toThrow(/25 MiB/);
        expect(() => parseProfileImportText(oversized)).toThrow(/25 MiB/);

        expect(sanitizeGoogleDriveLink("https://drive.google.com/file/d/abc123/view")).toBe(
            "https://drive.google.com/file/d/abc123/view",
        );
        expect(sanitizeGoogleDriveLink("https://docs.google.com/document/d/abc123/edit")).toBe(
            "https://docs.google.com/document/d/abc123/edit",
        );
        expect(sanitizeGoogleDriveLink("javascript:alert(1)")).toBeNull();
        expect(sanitizeGoogleDriveLink("http://drive.google.com/file/d/abc123/view")).toBeNull();
        expect(sanitizeGoogleDriveLink("https://evil.example.com/drive.google.com")).toBeNull();
        expect(sanitizeGoogleDriveLink("https://drive.google.com.evil.example.com/file")).toBeNull();
    });
});
