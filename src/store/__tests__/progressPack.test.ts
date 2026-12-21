import { describe, expect, it, vi } from "vitest";
import {
    mergeProgressPackIntoState,
    makeDefaultState,
    ProgressPackSchemaV2,
    replaceProgressPackState,
} from "../progressPack";
import { migrateStarChartNodeCompletionAliases, migrateToUserStateV2 } from "../migrations";
import { PR } from "../../domain/ids/prereqIds";
import { useTrackerStore } from "../store";

describe("progress pack inventory serialization", () => {
    it("preserves separate item and blueprint inventory IDs through migration and backup round-trip", () => {
        const outputId = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeHelmetComponent";
        const blueprintId = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeHelmetBlueprint";
        const state = makeDefaultState();
        state.inventory.counts[outputId] = 2;
        state.inventory.counts[blueprintId] = 1;
        state.inventory.modRanks = { "/Lotus/Upgrades/Mods/Serration": 10 };
        state.inventory.arcaneRanks = { "/Lotus/Upgrades/Mods/PrimaryMerciless": { "5": 1 } };
        state.prereqs.completed[PR.VORS_PRIZE] = true;
        state.goals = [{
            id: "rhino-neuroptics-output",
            type: "item",
            catalogId: outputId,
            qty: 1,
            isActive: true,
            createdAtIso: "2026-12-14T00:00:00.000Z",
            updatedAtIso: "2026-12-14T00:00:00.000Z",
        }];

        const migrated = migrateToUserStateV2(JSON.parse(JSON.stringify(state)) as unknown)!;
        expect(migrated.inventory.counts).toMatchObject({ [outputId]: 2, [blueprintId]: 1 });
        expect(migrated.goals[0]?.catalogId).toBe(outputId);
        expect(migrated.inventory.modRanks).toEqual({ "/Lotus/Upgrades/Mods/Serration": 10 });
        expect(migrated.inventory.arcaneRanks).toEqual({ "/Lotus/Upgrades/Mods/PrimaryMerciless": { "5": 1 } });
        expect(migrated.prereqs.completed[PR.VORS_PRIZE]).toBe(true);

        const pack = ProgressPackSchemaV2.parse(JSON.parse(JSON.stringify(migrated)) as unknown);
        const restored = replaceProgressPackState(pack);
        expect(restored.inventory.counts).toMatchObject({ [outputId]: 2, [blueprintId]: 1 });
        expect(restored.goals[0]?.catalogId).toBe(outputId);
        expect(restored.inventory.modRanks).toEqual({ "/Lotus/Upgrades/Mods/Serration": 10 });
        expect(restored.inventory.arcaneRanks).toEqual({ "/Lotus/Upgrades/Mods/PrimaryMerciless": { "5": 1 } });
    });

    it("preserves saved Heat, Gas, and Strain Infection assumptions through profile export and restore", () => {
        const source = makeDefaultState();
        source.modBuilder = {
            ownedModNames: [],
            savedBuilds: [{
                id: "gas-annulus-build",
                name: "Gas annulus",
                weaponUniqueName: "/Lotus/Weapons/TestWeapon",
                weaponName: "Test Weapon",
                slotModUniqueNames: [],
                slotPolarities: [],
                weaponRank: 30,
                hasCatalyst: false,
                hasExilus: false,
                createdAt: "2026-11-16T00:00:00.000Z",
                plannerConfig: {
                    goal: "timeToKill",
                    targetStartsWithHeat: true,
                    externalVigilanteSetModCount: 3,
                    externalGladiatorSetModCount: 2,
                    externalNiraSetModCount: 2,
                    strainInfectionCystsAtImpact: 8,
                    externalHeatElementalDamageBonusPercent: 90,
                    externalHeatFactionDamageBonusPercent: 55,
                    target: {
                        enabled: true,
                        faction: "Grineer",
                        headshotRatePercent: 35,
                        useCustomStats: true,
                        baseStats: { health: 1000, shields: 0, overguard: 0, armor: 0 },
                        scaleByLevel: false,
                        scalingFaction: "grineer",
                        baseLevel: 1,
                        currentLevel: 30,
                        toxinBypassesShields: true,
                        nearbyEnemyCount: 2,
                        nearbyGasOuterEnemyCount: 7,
                        statusImmunities: [],
                    },
                },
            }],
        };

        const parsed = ProgressPackSchemaV2.parse(JSON.parse(JSON.stringify(source)));
        const restored = replaceProgressPackState(parsed);

        expect(restored.modBuilder?.savedBuilds[0].plannerConfig?.target).toMatchObject({
            headshotRatePercent: 35,
            nearbyEnemyCount: 2,
            nearbyGasOuterEnemyCount: 7,
        });
        expect(restored.modBuilder?.savedBuilds[0].plannerConfig).toMatchObject({
            targetStartsWithHeat: true,
            externalVigilanteSetModCount: 3,
            externalGladiatorSetModCount: 2,
            externalNiraSetModCount: 2,
            strainInfectionCystsAtImpact: 8,
            externalHeatElementalDamageBonusPercent: 90,
            externalHeatFactionDamageBonusPercent: 55,
        });
    });

    it("preserves rotation-scoped event completions and legacy IDs through a Progress Pack", () => {
        const source = makeDefaultState();
        source.worldState = {
            doneInvasions: ["invasion-1"],
            doneNightwaveChallenges: ["nightwave-18-week-2"],
            doneEvents: ["legacy-event-id"],
            doneEventInstances: ["event%3Athermia%3A2026-11-03T00%3A00%3A00.000Z"],
            doneWorldStateActivityInstances: [],
        };

        const parsed = ProgressPackSchemaV2.parse(source);
        const restored = mergeProgressPackIntoState(makeDefaultState(), parsed);

        expect(restored.worldState).toEqual(source.worldState);
    });

    it("accepts older World State progress without event-instance keys", () => {
        const pack = ProgressPackSchemaV2.parse({
            ...makeDefaultState(),
            worldState: { doneInvasions: ["invasion-old"], doneEvents: ["event-old"] },
        });

        expect(pack.worldState).toMatchObject({ doneInvasions: ["invasion-old"], doneEvents: ["event-old"] });
        expect(pack.worldState).not.toHaveProperty("doneEventInstances");
    });

    it("deduplicates World State completion records and preserves legacy event IDs during migration", () => {
        const state = makeDefaultState();
        state.worldState = {
            doneInvasions: ["invasion-1", "invasion-1"],
            doneNightwaveChallenges: ["nightwave-1", "nightwave-1"],
            doneEvents: ["legacy-event"],
            doneEventInstances: ["rotation-event", "rotation-event"],
        };

        const migrated = migrateToUserStateV2(state)!;

        expect(migrated.worldState).toEqual({
            doneInvasions: ["invasion-1"],
            doneNightwaveChallenges: ["nightwave-1"],
            doneEvents: ["legacy-event"],
            doneEventInstances: ["rotation-event"],
            doneWorldStateActivityInstances: [],
        });
    });

    it("migrates the legacy Steel Path Circuit alias without losing completed progress", () => {
        const state = makeDefaultState();
        state.prereqs.completed = {
            activity_circuit_sp: true,
            activity_circuit_steel_path: false,
        };

        const migrated = migrateToUserStateV2(state);

        expect(migrated?.prereqs.completed.activity_circuit_steel_path).toBe(true);
        expect(migrated?.prereqs.completed).not.toHaveProperty("activity_circuit_sp");
    });

    it("keeps existing Vor's Prize completion valid after tracking its Awakening predecessor", () => {
        const state = makeDefaultState();
        state.prereqs.completed[PR.VORS_PRIZE] = true;

        const migrated = migrateToUserStateV2(state);
        expect(migrated?.prereqs.completed[PR.AWAKENING]).toBe(true);

        const merged = mergeProgressPackIntoState(makeDefaultState(), {
            prereqs: { completed: { [PR.VORS_PRIZE]: true } },
        });
        expect(merged.prereqs.completed[PR.AWAKENING]).toBe(true);
    });

    it("migrates the retired Tau series completion into its older chapters, not later Eris Mortem", () => {
        const legacyState = makeDefaultState();
        legacyState.prereqs.completed[PR.TAU_PROLOGUE] = true;

        const migrated = migrateToUserStateV2(legacyState)!;
        expect(migrated.prereqs.completed[PR.TAU_PROLOGUE_LUA]).toBe(true);
        expect(migrated.prereqs.completed[PR.TAU_PROLOGUE_VESSEL]).toBe(true);
        expect(migrated.prereqs.completed).not.toHaveProperty(PR.TAU_PROLOGUE_ERIS_MORTEM);
        expect(migrated.prereqs.completed).not.toHaveProperty(PR.TAU_PROLOGUE);

        const imported = mergeProgressPackIntoState(makeDefaultState(), {
            prereqs: { completed: { [PR.TAU_PROLOGUE]: true } },
        });
        expect(imported.prereqs.completed[PR.TAU_PROLOGUE_LUA]).toBe(true);
        expect(imported.prereqs.completed[PR.TAU_PROLOGUE_VESSEL]).toBe(true);
        expect(imported.prereqs.completed).not.toHaveProperty(PR.TAU_PROLOGUE_ERIS_MORTEM);
        expect(imported.prereqs.completed).not.toHaveProperty(PR.TAU_PROLOGUE);
    });

    it("preserves explicit chapter progress when migrating a legacy Tau series key", () => {
        const merged = mergeProgressPackIntoState(makeDefaultState(), {
            prereqs: {
                completed: {
                    [PR.TAU_PROLOGUE]: true,
                    [PR.TAU_PROLOGUE_LUA]: false,
                },
            },
        });
        expect(merged.prereqs.completed[PR.TAU_PROLOGUE_LUA]).toBe(false);
        expect(merged.prereqs.completed[PR.TAU_PROLOGUE_VESSEL]).toBe(true);
    });

    it("replaces local progress from a backup instead of retaining post-backup inventory", () => {
        const current = makeDefaultState();
        current.inventory.counts["items:/Lotus/Types/Items/MiscItems/AddedAfterBackup"] = 1;

        const backup = makeDefaultState();
        backup.meta.createdAtIso = "2026-01-01T00:00:00.000Z";
        backup.inventory.counts = {
            "items:/Lotus/Types/Items/MiscItems/BackupItem": 2,
        };
        const parsed = ProgressPackSchemaV2.parse(backup);
        const restored = replaceProgressPackState(parsed);

        expect(restored.inventory.counts).toEqual({
            "items:/Lotus/Types/Items/MiscItems/BackupItem": 2,
        });
        expect(restored.inventory.counts).not.toHaveProperty(
            "items:/Lotus/Types/Items/MiscItems/AddedAfterBackup",
        );
        expect(restored.meta.createdAtIso).toBe(backup.meta.createdAtIso);
    });

    it("accepts and merges modRanks and arcaneRanks from a progress pack", () => {
        const current = makeDefaultState();
        current.inventory.modRanks = {
            "/Lotus/Upgrades/Mods/ExistingMod": 3,
        };
        current.inventory.arcaneRanks = {
            "/Lotus/Upgrades/Mods/ExistingArcane": { "1": 1 },
        };

        const incoming = {
            ...makeDefaultState(),
            inventory: {
                credits: 100,
                platinum: 5,
                counts: {
                    "mods:/Lotus/Upgrades/Mods/NewMod": 4,
                },
                modRanks: {
                    "/Lotus/Upgrades/Mods/NewMod": 8,
                },
                modRankCounts: {
                    "/Lotus/Upgrades/Mods/NewMod": { "0": 2, "8": 1 },
                },
                modUnknownRankCounts: {
                    "/Lotus/Upgrades/Mods/NewMod": 1,
                },
                arcaneRanks: {
                    "/Lotus/Upgrades/Mods/NewArcane": { "0": 2, "5": 1 },
                },
                arcaneUnknownRankCounts: {
                    "/Lotus/Upgrades/Mods/NewArcane": 1,
                },
                customRivens: [],
                alecaFrameUnresolvedRecords: [{
                    path: "/Lotus/Types/Items/MiscItems/Unresolved",
                    kind: "item",
                    sourceSections: ["MiscItems"],
                    quantity: 4,
                    reason: "No exact canonical catalog match.",
                }],
            },
        };

        const parsed = ProgressPackSchemaV2.parse(incoming);
        const merged = mergeProgressPackIntoState(current, parsed);

        expect(merged.inventory.modRanks).toEqual({
            "/Lotus/Upgrades/Mods/ExistingMod": 3,
            "/Lotus/Upgrades/Mods/NewMod": 8,
        });
        expect(merged.inventory.arcaneRanks).toEqual({
            "/Lotus/Upgrades/Mods/ExistingArcane": { "1": 1 },
            "/Lotus/Upgrades/Mods/NewArcane": { "5": 1 },
        });
        expect(merged.inventory.modUnknownRankCounts).toEqual({
            "/Lotus/Upgrades/Mods/NewMod": 1,
        });
        expect(merged.inventory.arcaneUnknownRankCounts).toEqual({
            "/Lotus/Upgrades/Mods/NewArcane": 1,
        });
        expect(merged.inventory.alecaFrameUnresolvedRecords).toEqual(incoming.inventory.alecaFrameUnresolvedRecords);
    });

    it("preserves modRanks and arcaneRanks during migration normalization", () => {
        const iso = "2026-04-03T00:00:00.000Z";
        const migrated = migrateToUserStateV2({
            meta: {
                schemaVersion: 2,
                createdAtIso: iso,
                updatedAtIso: iso,
            },
            player: {
                platform: "PC",
                accountId: "",
                displayName: "Tester",
                masteryRank: 30,
            },
            ui: {
                activePage: "imports",
                expandedGoalNodes: {},
            },
            prereqs: {
                completed: {},
            },
            inventory: {
                credits: 0,
                platinum: 0,
                counts: {},
                modRanks: {
                    "/Lotus/Upgrades/Mods/Serration": 10,
                },
                arcaneRanks: {
                    "/Lotus/Upgrades/Mods/ArcaneMerciless": { "3": 2, "5": 1 },
                },
                modUnknownRankCounts: {
                    "/Lotus/Upgrades/Mods/Serration": 2,
                },
                arcaneUnknownRankCounts: {
                    "/Lotus/Upgrades/Mods/ArcaneMerciless": 1,
                },
                customRivens: [],
                alecaFrameUnresolvedRecords: [{
                    path: "/Lotus/Types/Items/MiscItems/Unresolved",
                    kind: "item",
                    sourceSections: ["MiscItems"],
                    quantity: 2,
                    reason: "No exact canonical catalog match.",
                }],
            },
            syndicates: [],
            dailyTasks: [],
            resetChecklist: undefined,
            goals: [],
            mastery: {
                xpByItem: {},
                mastered: {},
                overLevelMastered: {},
            },
            missions: {
                completesByTag: {},
            },
        });

        expect(migrated?.inventory.modRanks).toEqual({
            "/Lotus/Upgrades/Mods/Serration": 10,
        });
        expect(migrated?.inventory.arcaneRanks).toEqual({
            "/Lotus/Upgrades/Mods/ArcaneMerciless": { "5": 1 },
        });
        expect(migrated?.inventory.modUnknownRankCounts).toEqual({
            "/Lotus/Upgrades/Mods/Serration": 2,
        });
        expect(migrated?.inventory.arcaneUnknownRankCounts).toEqual({
            "/Lotus/Upgrades/Mods/ArcaneMerciless": 1,
        });
        expect(migrated?.inventory.alecaFrameUnresolvedRecords).toEqual([{
            path: "/Lotus/Types/Items/MiscItems/Unresolved",
            kind: "item",
            sourceSections: ["MiscItems"],
            quantity: 2,
            reason: "No exact canonical catalog match.",
        }]);
    });
    it("preserves sparse inventory fields and rank quantities on a full restore", () => {
        const source = makeDefaultState();
        source.inventory = {
            credits: 20, platinum: 0,
            counts: { "items:/Lotus/Types/Items/MiscItems/TestItem": 2 },
            arcaneRankCounts: { "/Lotus/Upgrades/Mods/TestArcane": { "2": 1 } }
        };
        const parsed = ProgressPackSchemaV2.parse(JSON.parse(JSON.stringify(source)));
        expect(replaceProgressPackState(parsed).inventory).toEqual(source.inventory);
    });

    it("migrates legacy Duviri node completion aliases on store migration and ProgressPack restore while staying rollback-compatible", () => {
        const legacyPack = makeDefaultState();
        legacyPack.missions = {
            completesByTag: { SolNode238: 4 },
            nodeCompleted: {
                "node:duviri/circuit": true,
                "node:mr/duviri/the-duviri-experience": true,
                "node:mr/duviri/the-lone-story": true,
                "node:mr/earth/e-prime": true,
            },
            steelPathNodeCompleted: {
                "node:duviri/circuit": true,
            },
        };
        legacyPack.worldState = {
            doneInvasions: [],
            doneNightwaveChallenges: [],
            doneEvents: [],
            doneEventInstances: [],
            doneWorldStateActivityInstances: [
                "descendia:w41@2026-12-28T00:00:00.000Z:normal:full",
                "calendar:Winter:2:4:0",
            ],
        };

        const migrated = migrateToUserStateV2(JSON.parse(JSON.stringify(legacyPack)) as unknown)!;
        expect(migrated.missions?.nodeCompleted).toEqual({
            "node:mr/duviri/the-circuit": true,
            "node:duviri/experience": true,
            "node:duviri/lone_story": true,
            "node:mr/earth/e-prime": true,
        });
        expect(migrated.missions?.steelPathNodeCompleted).toEqual({
            "node:mr/duviri/the-circuit": true,
        });

        const parsed = ProgressPackSchemaV2.parse(JSON.parse(JSON.stringify(legacyPack)));
        const restored = replaceProgressPackState(parsed);
        expect(restored.missions?.nodeCompleted?.["node:mr/duviri/the-circuit"]).toBe(true);
        expect(restored.missions?.nodeCompleted?.["node:duviri/circuit"]).toBeUndefined();

        // Rollback rehearsal: exported post-overhaul state still validates under ProgressPackSchemaV2 without unknown required fields
        const rollbackParsed = ProgressPackSchemaV2.parse(JSON.parse(JSON.stringify(restored)));
        expect(rollbackParsed.meta.schemaVersion).toBe(2);
        expect(rollbackParsed.worldState?.doneWorldStateActivityInstances).toContain("descendia:w41@2026-12-28T00:00:00.000Z:normal:full");
        expect(migrateStarChartNodeCompletionAliases(undefined)).toEqual({});
    });

    it("reorders goal priorities and restores removed goals through Zustand store actions", () => {
        const values = new Map<string, string>();
        vi.stubGlobal("localStorage", {
            getItem: (key: string) => values.get(key) ?? null,
            setItem: (key: string, value: string) => {
                values.set(key, value);
            },
            removeItem: (key: string) => {
                values.delete(key);
            },
        });
        const before = structuredClone(useTrackerStore.getState().state);
        try {
            const base = makeDefaultState();
            const g1 = {
                id: "goal-a",
                type: "item" as const,
                catalogId: "items:/Lotus/Types/Items/MiscItems/OrokinCell",
                qty: 3,
                isActive: true,
                priority: 2,
                createdAtIso: "2026-12-20T00:00:00.000Z",
                updatedAtIso: "2026-12-20T00:00:00.000Z",
            };
            const g2 = {
                id: "goal-b",
                type: "item" as const,
                catalogId: "items:/Lotus/Types/Items/MiscItems/Neurode",
                qty: 2,
                isActive: true,
                priority: 1,
                createdAtIso: "2026-12-20T00:00:00.000Z",
                updatedAtIso: "2026-12-20T00:00:00.000Z",
            };
            base.goals = [g1, g2];
            useTrackerStore.getState().restoreProgressPackJson(JSON.stringify(base));

            useTrackerStore.getState().reorderGoalPriority("goal-b", "goal-a");
            const reordered = useTrackerStore.getState().state.goals;
            expect(reordered.map((g) => g.id)).toEqual(["goal-b", "goal-a"]);
            expect(reordered[0]?.priority).toBeGreaterThan(reordered[1]?.priority ?? 0);

            useTrackerStore.getState().removeGoal("goal-b");
            expect(useTrackerStore.getState().state.goals.map((g) => g.id)).toEqual(["goal-a"]);

            useTrackerStore.getState().restoreRemovedGoal(g2, 0);
            expect(useTrackerStore.getState().state.goals.map((g) => g.id)).toEqual(["goal-b", "goal-a"]);
        } finally {
            useTrackerStore.getState().restoreProgressPackJson(JSON.stringify(before));
            vi.unstubAllGlobals();
        }
    });

    it("rejects null/primitive structural fields and strips unexpected nested keys without crashing selectors", () => {
        const values = new Map<string, string>();
        vi.stubGlobal("localStorage", {
            getItem: (key: string) => values.get(key) ?? null,
            setItem: (key: string, value: string) => {
                values.set(key, value);
            },
            removeItem: (key: string) => {
                values.delete(key);
            },
        });
        const before = structuredClone(useTrackerStore.getState().state);
        try {
            const meta = {
                schemaVersion: 2,
                createdAtIso: "2026-12-20T00:00:00.000Z",
                updatedAtIso: "2026-12-20T00:00:00.000Z",
            };
            const malformedPacks: unknown[] = [
                { meta, mastery: null },
                { meta, dailyTasks: "invalid" },
                { meta, goals: [null] },
                {
                    meta,
                    inventory: {
                        credits: 0,
                        platinum: 0,
                        counts: {},
                        customRivens: [null],
                    },
                },
            ];

            for (const malformed of malformedPacks) {
                expect(ProgressPackSchemaV2.safeParse(malformed).success).toBe(false);
                const raw = JSON.stringify(malformed);
                expect(useTrackerStore.getState().importProgressPackJson(raw).ok).toBe(false);
                expect(useTrackerStore.getState().restoreProgressPackJson(raw).ok).toBe(false);
            }

            // Downstream store state remains intact and non-null
            const current = useTrackerStore.getState().state;
            expect(current.mastery).toBeDefined();
            expect(current.mastery.mastered).toBeTypeOf("object");
            expect(Array.isArray(current.dailyTasks)).toBe(true);
            expect(Array.isArray(current.goals)).toBe(true);
            expect(() => useTrackerStore.getState().getTodayTasks()).not.toThrow();

            // Unexpected keys on player, prereqs, and worldState are stripped cleanly
            const withExtraKeys = {
                ...makeDefaultState(),
                player: {
                    platform: "PC",
                    accountId: "",
                    displayName: "Tenno",
                    masteryRank: 12,
                    unexpectedPlayerFlag: "strip-me",
                },
                prereqs: {
                    completed: { [PR.VORS_PRIZE]: true },
                    unexpectedPrereqField: 123,
                },
                worldState: {
                    doneInvasions: ["inv-1"],
                    unexpectedWorldField: { nested: true },
                },
            };
            expect(useTrackerStore.getState().restoreProgressPackJson(JSON.stringify(withExtraKeys)).ok).toBe(true);
            const sanitized = useTrackerStore.getState().state;
            expect(sanitized.player).not.toHaveProperty("unexpectedPlayerFlag");
            expect(sanitized.prereqs).not.toHaveProperty("unexpectedPrereqField");
            expect(sanitized.worldState).not.toHaveProperty("unexpectedWorldField");
            expect(sanitized.prereqs.completed[PR.AWAKENING]).toBe(true);
        } finally {
            useTrackerStore.getState().restoreProgressPackJson(JSON.stringify(before));
            vi.unstubAllGlobals();
        }
    });
});
