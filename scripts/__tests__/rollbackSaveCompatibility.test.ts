import { describe, expect, it } from "vitest";
import { z } from "zod";
import { migrateToUserStateV2 } from "../../src/store/migrations";

/**
 * Exact baseline f277f0b6 UserStateV2 envelope shape used to prove that a save
 * written by the overhauled release can still be read cleanly if the live
 * deployment is ever rolled back to f277f0b6.
 */
const BaselineF277f0b6UserStateV2Schema = z
    .object({
        meta: z.object({
            schemaVersion: z.literal(2),
            createdAtIso: z.string(),
            updatedAtIso: z.string(),
        }),
        player: z
            .object({
                platform: z.string(),
                displayName: z.string(),
                masteryRank: z.number().nullable(),
                accountId: z.string().optional(),
            })
            .passthrough(),
        inventory: z
            .object({
                credits: z.number(),
                platinum: z.number(),
                counts: z.record(z.string(), z.number()),
            })
            .passthrough(),
        goals: z.array(
            z
                .object({
                    id: z.string(),
                    type: z.string(),
                    catalogId: z.string().optional(),
                    qty: z.number().optional(),
                })
                .passthrough(),
        ),
        missions: z
            .object({
                completesByTag: z.record(z.string(), z.number()),
                nodeCompleted: z.record(z.string(), z.boolean()).optional(),
                steelPathNodeCompleted: z.record(z.string(), z.boolean()).optional(),
            })
            .passthrough(),
        mastery: z
            .object({
                xpByItem: z.record(z.string(), z.number()),
                mastered: z.record(z.string(), z.boolean()),
            })
            .passthrough(),
        worldState: z
            .object({
                doneInvasions: z.array(z.string()),
                doneWorldStateActivityInstances: z.array(z.string()).optional(),
            })
            .passthrough()
            .optional(),
        accountObservations: z.record(z.string(), z.unknown()).optional(),
    })
    .passthrough();

describe("forward and rollback save-data compatibility", () => {
    it("upgrades legacy f277f0b6 Duviri orphan node keys without losing any player progress", () => {
        const legacySave = {
            meta: {
                schemaVersion: 2 as const,
                createdAtIso: "2026-03-01T00:00:00.000Z",
                updatedAtIso: "2026-12-20T00:00:00.000Z",
            },
            player: {
                platform: "PC",
                displayName: "TennoTester",
                masteryRank: 25,
                accountId: "51c925bd1a4d80502e000099",
            },
            ui: { activePage: "dashboard" },
            prereqs: { completed: { awakening: true } },
            inventory: {
                credits: 1_250_000,
                platinum: 140,
                counts: { "items:/Lotus/Types/Items/MiscItems/OrokinCell": 9 },
            },
            syndicates: [],
            dailyTasks: [],
            goals: [
                {
                    id: "g-1",
                    type: "item",
                    catalogId: "items:/Lotus/Weapons/Tenno/Shotgun/DoubleBarrelShotgun",
                    qty: 1,
                    isActive: true,
                },
            ],
            mastery: {
                xpByItem: { "items:/Lotus/Powersuits/Mag/MagPrime": 900_000 },
                mastered: { "items:/Lotus/Powersuits/Mag/MagPrime": true },
                overLevelMastered: {},
            },
            missions: {
                completesByTag: { SolNode16: 4 },
                nodeCompleted: {
                    "node:duviri/circuit": true,
                    "node:duviri/isleweaver": true,
                },
                steelPathNodeCompleted: {
                    "node:duviri/circuit": true,
                },
            },
            challenges: { progressByName: {}, completed: {} },
            intrinsics: { railjack: {}, drifter: {} },
            worldState: {
                doneInvasions: [],
                doneWorldStateActivityInstances: ["calendar:0:1"],
            },
        };

        const migrated = migrateToUserStateV2(legacySave);
        expect(migrated).not.toBeNull();
        expect(migrated!.inventory.credits).toBe(1_250_000);
        expect(migrated!.missions.nodeCompleted?.["node:mr/duviri/the-circuit"]).toBe(true);
        expect(migrated!.missions.steelPathNodeCompleted?.["node:mr/duviri/the-circuit"]).toBe(true);
        expect(migrated!.goals).toHaveLength(1);
    });

    it("keeps candidate UserStateV2 payloadswith new optional fields parse-compatible with baseline f277f0b6 on rollback", () => {
        const candidateSave = migrateToUserStateV2({
            meta: {
                schemaVersion: 2 as const,
                createdAtIso: "2026-03-01T00:00:00.000Z",
                updatedAtIso: "2026-12-21T08:00:00.000Z",
            },
            player: {
                platform: "PC",
                displayName: "TennoTester",
                masteryRank: 25,
                accountId: "51c925bd1a4d80502e000099",
            },
            ui: { activePage: "world_state" },
            prereqs: { completed: { awakening: true } },
            inventory: {
                credits: 2_500_000,
                platinum: 200,
                counts: { "items:/Lotus/Types/Items/MiscItems/OrokinCell": 12 },
            },
            syndicates: [],
            dailyTasks: [],
            goals: [
                {
                    id: "g-1",
                    type: "item",
                    catalogId: "items:/Lotus/Weapons/Tenno/Shotgun/DoubleBarrelShotgun",
                    qty: 1,
                    priority: 1,
                    isActive: true,
                },
            ],
            mastery: {
                xpByItem: { "items:/Lotus/Powersuits/Mag/MagPrime": 900_000 },
                mastered: { "items:/Lotus/Powersuits/Mag/MagPrime": true },
                overLevelMastered: {},
            },
            missions: {
                completesByTag: { SolNode16: 4 },
                nodeCompleted: { "node:mr/duviri/the-circuit": true },
                steelPathNodeCompleted: { "node:mr/duviri/the-circuit": true },
            },
            challenges: { progressByName: {}, completed: {} },
            intrinsics: { railjack: {}, drifter: {} },
            worldState: {
                doneInvasions: [],
                doneWorldStateActivityInstances: [
                    "descendia:41001004:normal:floor:7",
                    "calendar:v2:winter:2:2026-12-21:0:challenge",
                ],
            },
            accountObservations: {
                accountId: "51c925bd1a4d80502e000099",
                importedAt: "2026-12-21T08:00:00.000Z",
                metadata: { presetName: "Endgame" },
                equipped: [
                    {
                        slot: "primary",
                        uniqueName: "/Lotus/Weapons/Tenno/Bows/Omicrus/OmicrusPlayerWep",
                        xp: 1_200_000,
                        polarizedCount: 2,
                        features: { hasCatalyst: true, hasExilus: true, hasArcaneAdapter: true, rawMask: 35 },
                        slotPolarities: [{ slot: 0, polarity: "madurai" }],
                    },
                ],
                heavyEquipped: {
                    slot: "heavy",
                    uniqueName: "/Lotus/Weapons/Tenno/Archwing/Primary/ThanoTechArchLongGun/ThanoTechLongGun",
                },
            },
        });

        expect(candidateSave).not.toBeNull();
        const baselineParse = BaselineF277f0b6UserStateV2Schema.safeParse(JSON.parse(JSON.stringify(candidateSave)));
        expect(baselineParse.success).toBe(true);
        if (baselineParse.success) {
            expect(baselineParse.data.inventory.credits).toBe(2_500_000);
            expect(baselineParse.data.goals[0]?.catalogId).toBe(
                "items:/Lotus/Weapons/Tenno/Shotgun/DoubleBarrelShotgun",
            );
            expect(baselineParse.data.mastery.mastered["items:/Lotus/Powersuits/Mag/MagPrime"]).toBe(true);
        }
    });
});
