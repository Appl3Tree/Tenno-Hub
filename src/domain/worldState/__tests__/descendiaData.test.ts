import { describe, expect, it } from "vitest";
import partialWorldStateFixture from "../../../lib/__tests__/fixtures/world-state-2026-11-11.json";
import complete21Fixture from "../../../lib/__tests__/fixtures/world-state-descendia-21-floors.json";
import synthetic4ModFixture from "../../../lib/__tests__/fixtures/world-state-descendia-synthetic-4mod.json";
import {
    DESCENDIA_EVIDENCE_SOURCES,
    EXPECTED_DESCENDIA_FLOOR_COUNT,
    cleanDescendiaIdentifier,
    normalizeDescendia,
    resolveDescendiaModifier,
    resolveDescendiaObjective,
} from "../descendiaData";

describe("descendiaData normalization", () => {
    it("normalizes the complete 21-floor WFCD rotation with ordered 1..21 coverage and clean checkpoint/reward metadata", () => {
        const rotation = normalizeDescendia(complete21Fixture.descendia);
        expect(rotation).not.toBeNull();
        if (!rotation) return;

        expect(rotation.seed).toBe(2512983008);
        expect(rotation.expectedFloorCount).toBe(EXPECTED_DESCENDIA_FLOOR_COUNT);
        expect(rotation.observedFloorCount).toBe(21);
        expect(rotation.isComplete21FloorSet).toBe(true);
        expect(rotation.missingFloorIndices).toEqual([]);
        expect(rotation.duplicateFloorIndices).toEqual([]);
        expect(rotation.floors.map((floor) => floor.index)).toEqual(
            Array.from({ length: 21 }, (_, idx) => idx + 1),
        );
        expect(rotation.chapters.map((chapter) => ({
            chapter: chapter.chapter,
            floorRange: chapter.floorRange,
            checkpointFloor: chapter.checkpointFloor,
            count: chapter.floors.length,
        }))).toEqual([
            { chapter: 1, floorRange: [1, 7], checkpointFloor: 7, count: 7 },
            { chapter: 2, floorRange: [8, 14], checkpointFloor: 14, count: 7 },
            { chapter: 3, floorRange: [15, 21], checkpointFloor: 21, count: 7 },
        ]);

        for (const floor of rotation.floors) {
            expect(floor.hasSourceGap).toBe(false);
            expect(floor.rawWarnings).toEqual([]);
            expect(floor.objectiveTitle).not.toMatch(/^D\s*T_/);
            expect(floor.penanceTitle).not.toBe("Wisp");
            expect(floor.penanceTitle).not.toBe("Harrow");
            expect(floor.penanceTitle).not.toBe("Devil");
            if (floor.arenaLabel !== null) {
                expect(floor.arenaLabel).not.toContain(".level");
                expect(floor.arenaLabel).not.toContain("/Lotus/");
            }
        }

        const floor1 = rotation.floors[0];
        expect(floor1).toMatchObject({
            index: 1,
            chapter: 1,
            normalEnemyLevel: 65,
            steelPathEnemyLevel: 165,
            objectiveKey: "DT_EXTERMINATE",
            objectiveTitle: "Exterminate",
            penanceKey: "JadeGuardian",
            penanceTitle: "Eximus Cabal: Jade Guardian",
            arenaLabel: "Arena Peach",
            checkpoint: null,
            rewardTier: null,
        });
        expect(floor1.modifiers.map((mod) => ({ id: mod.id, kind: mod.kind, label: mod.label }))).toEqual([
            { id: "penance:jade_guardian", kind: "penance", label: "Eximus Cabal: Jade Guardian" },
            { id: "enemy_spec:drekar_grineer_sealab", kind: "enemy_spec", label: "Drekar Grineer (Sealab)" },
        ]);

        const floor7 = rotation.floors[6];
        expect(floor7.normalEnemyLevel).toBe(72);
        expect(floor7.steelPathEnemyLevel).toBe(172);
        expect(floor7.objectiveTitle).toBe("Sanctuary / Oblivion Encounter");
        expect(floor7.penanceTitle).toContain("Marie Leroux");
        expect(floor7.arenaLabel).toBe("Marie's Sanctuary");
        expect(floor7.modifiers).toEqual([]);
        expect(floor7.checkpoint).toMatchObject({
            checkpointNumber: 1,
            hostName: "Marie Leroux",
            nodeTag: "SolNode254",
            nodeName: "Marie's Sanctuary",
            role: "sanctuary_blessing",
        });
        expect(floor7.checkpoint?.knownBlessings?.map((blessing) => blessing.name)).toEqual(
            expect.arrayContaining(["Holy Roller", "Angelic Balm"]),
        );

        const floor8 = rotation.floors[7];
        expect(floor8.modifiers).toHaveLength(3);
        expect(floor8.modifiers.map((mod) => mod.id)).toEqual([
            "penance:rocket_spawn",
            "penance:rockets_only",
            "enemy_spec:frontier_grineer",
        ]);

        const floor14 = rotation.floors[13];
        expect(floor14.normalEnemyLevel).toBe(79);
        expect(floor14.steelPathEnemyLevel).toBe(179);
        expect(floor14.penanceTitle).toContain("Lyon Allard");
        expect(floor14.arenaLabel).toBe("Lyon's Sanctuary");
        expect(floor14.checkpoint).toMatchObject({
            checkpointNumber: 2,
            hostName: "Lyon Allard",
            nodeTag: "SolNode255",
            nodeName: "Lyon's Sanctuary",
            role: "sanctuary_blessing",
        });
        expect(floor14.checkpoint?.knownBlessings?.map((blessing) => blessing.name)).toEqual(
            expect.arrayContaining(["Ascendant Penance", "Flowing Slayer"]),
        );

        const floor19 = rotation.floors[18];
        expect(floor19.modifiers.map((mod) => mod.id)).toEqual([
            "penance:grenade_spawn",
            "penance:grenades_only",
            "enemy_spec:orokin_corrupted",
        ]);

        const floor20 = rotation.floors[19];
        expect(floor20.normalEnemyLevel).toBe(85);
        expect(floor20.steelPathEnemyLevel).toBe(185);
        expect(floor20.rewardTier).toMatchObject({
            tierId: "triple_arcane",
            label: "Infernum 20 Triple Arcane Reward",
            repeatable: false,
            dropTableNames: [
                "The Descendia: Infernum 20 Triple Arcane Rewards",
                "The Descendia: Infernum 20 Triple Arcane Rewards (Steel Path)",
            ],
        });

        const floor21 = rotation.floors[20];
        expect(floor21.normalEnemyLevel).toBe(86);
        expect(floor21.steelPathEnemyLevel).toBe(186);
        expect(floor21.penanceTitle).toContain("Roathe's Oblivion");
        expect(floor21.arenaLabel).toBe("Roathe's Oblivion");
        expect(floor21.checkpoint).toMatchObject({
            checkpointNumber: 3,
            hostName: "Roathe",
            protoframeLabel: "Uriel Protoframe",
            nodeTag: "SolNode256",
            nodeName: "Roathe's Oblivion",
            role: "final_boss",
        });
        expect(floor21.rewardTier).toMatchObject({
            tierId: "roathe_boss",
            repeatable: true,
        });
        expect(floor21.rewardTier?.notableItems).toHaveLength(8);
        expect(floor21.rewardTier?.notableItems.map((item) => item.name)).toEqual(
            expect.arrayContaining([
                "Uriel Chassis Blueprint",
                "Uriel Neuroptics Blueprint",
                "Uriel Systems Blueprint",
                "Vinquibus Blueprint",
            ]),
        );
    });

    it("preserves all 4 distinct modifiers on Infernum 10, sorts out-of-order floors, and keeps 0-modifier & repeated-challenge floors intact (WS-DESC-DETAIL)", () => {
        const rotation = normalizeDescendia(synthetic4ModFixture);
        expect(rotation).not.toBeNull();
        if (!rotation) return;

        expect(rotation.id).toBe("synthetic-ws-desc-detail-4mod");
        expect(rotation.isComplete21FloorSet).toBe(true);
        expect(rotation.floors.map((floor) => floor.index)).toEqual(
            Array.from({ length: 21 }, (_, idx) => idx + 1),
        );

        const floor10 = rotation.floors.find((floor) => floor.index === 10);
        expect(floor10).toBeDefined();
        expect(floor10?.objectiveTitle).toBe("Survival");
        expect(floor10?.modifiers).toHaveLength(4);
        expect(floor10?.modifiers.map((mod) => ({
            id: mod.id,
            kind: mod.kind,
            label: mod.label,
            isKnownEffect: mod.isKnownEffect,
        }))).toEqual([
            {
                id: "penance:arbitration_drones",
                kind: "penance",
                label: "Arbitration Drones",
                isKnownEffect: true,
            },
            {
                id: "penance:laser_limbo",
                kind: "penance",
                label: "Laser Limbo",
                isKnownEffect: true,
            },
            {
                id: "penance:fiery_trail",
                kind: "penance",
                label: "Fiery Trail",
                isKnownEffect: true,
            },
            {
                id: "enemy_spec:entrati_lab_murmur",
                kind: "enemy_spec",
                label: "Entrati Lab Murmur",
                isKnownEffect: true,
            },
        ]);
        expect(new Set(floor10?.modifiers.map((mod) => mod.effectDescription)).size).toBe(4);

        const floor1 = rotation.floors[0];
        expect(floor1.checkpoint).toBeNull();
        expect(floor1.modifiers).toEqual([]);
        expect(floor1.objectiveTitle).toBe("Precipice Race");

        const laserLimboFloors = rotation.floors.filter((floor) => floor.penanceTitle === "Laser Limbo");
        expect(laserLimboFloors.map((floor) => floor.index)).toEqual([3, 16]);
    });

    it("normalizes raw Digital Extremes Descents[0] shape identically to WFCD shape", () => {
        const rawDePayload = {
            Descents: [
                {
                    _id: { $oid: "68aa00112233445566778899" },
                    Activation: { $date: { $numberLong: "1787529600000" } },
                    Expiry: { $date: { $numberLong: "1788134400000" } },
                    RandSeed: 2512983008,
                    Challenges: [
                        {
                            Index: 8,
                            Type: "DT_NETRACELLS",
                            Challenge: "RocketsOnly",
                            Level: "/Lotus/Levels/DevilTower/ArenaMango.level",
                            Specs: ["/Lotus/Types/Game/EnemySpecs/Tau/CoHForestGrineerFairy"],
                            Auras: [
                                "/Lotus/Types/Scripts/Tau/CoH/Complications/RocketSpawnAura",
                                "/Lotus/Types/Scripts/Tau/CoH/Complications/RocketsOnlyAura",
                            ],
                        },
                        {
                            Index: 21,
                            Type: "DT_PROTOFRAME",
                            Challenge: "Devil",
                            Level: "/Lotus/Levels/DevilTower/BossArenaUriel.level",
                            Specs: [],
                            Auras: [],
                        },
                    ],
                },
            ],
        };

        const rotation = normalizeDescendia(rawDePayload);
        expect(rotation).not.toBeNull();
        expect(rotation?.id).toBe("68aa00112233445566778899");
        expect(rotation?.seed).toBe(2512983008);
        expect(rotation?.activation).toBe("2026-08-24T00:00:00.000Z");
        expect(rotation?.expiry).toBe("2026-08-31T00:00:00.000Z");
        expect(rotation?.floors[0].modifiers.map((mod) => mod.id)).toEqual([
            "penance:rocket_spawn",
            "penance:rockets_only",
            "enemy_spec:frontier_grineer",
        ]);
        expect(rotation?.floors[1].checkpoint?.hostName).toBe("Roathe");
    });

    it("reports exact missing floor indices on the partial 2-floor fixture (world-state-2026-11-11.json)", () => {
        const rotation = normalizeDescendia(partialWorldStateFixture.descendia);
        expect(rotation).not.toBeNull();
        if (!rotation) return;

        expect(rotation.isComplete21FloorSet).toBe(false);
        expect(rotation.observedFloorCount).toBe(2);
        expect(rotation.duplicateFloorIndices).toEqual([]);
        expect(rotation.missingFloorIndices).toEqual(
            Array.from({ length: 19 }, (_, idx) => idx + 3),
        );
        expect(rotation.floors[0]).toMatchObject({
            index: 1,
            objectiveTitle: "Precipice Race",
            penanceTitle: "Precipice Time Trial",
            arenaLabel: "Arena Coconut",
            modifiers: [],
        });
        expect(rotation.floors[1]).toMatchObject({
            index: 2,
            objectiveTitle: "Infested Salvage",
            penanceTitle: "Narmer Deacons",
            arenaLabel: "Arena Grape",
        });
        expect(rotation.floors[1].modifiers.map((mod) => mod.label)).toEqual([
            "Narmer Deacons",
            "Entrati Lab Murmur",
        ]);
        expect(rotation.floors[1].rewardTier?.tierId).toBe("common_resources");
    });

    it("deduplicates duplicate floor indices, skips malformed entries, and flags source gaps transparently", () => {
        const rotation = normalizeDescendia({
            id: "dup-and-malformed",
            activation: "2026-11-09T00:00:00.000Z",
            expiry: "2026-11-16T00:00:00.000Z",
            seed: 99,
            challenges: [
                null,
                "invalid",
                { index: -1, typeKey: "DT_RACE", challengeKey: "BasicRace" },
                { index: "not-a-number", typeKey: "DT_RACE", challengeKey: "BasicRace" },
                {
                    index: 4,
                    typeKey: "DT_SABOTAGE_HIVE",
                    challengeKey: "ShockingLeech",
                    auras: [{ name: "Shocking Leech Enhancement Aura" }, null, { name: "" }],
                    specs: [],
                },
                {
                    index: 4,
                    typeKey: "DT_EXTERMINATE",
                    challengeKey: "MineField",
                    auras: [],
                    specs: [],
                },
            ],
        });

        expect(rotation).not.toBeNull();
        if (!rotation) return;

        expect(rotation.observedFloorCount).toBe(1);
        expect(rotation.isComplete21FloorSet).toBe(false);
        expect(rotation.duplicateFloorIndices).toEqual([4]);
        expect(rotation.missingFloorIndices).toHaveLength(20);
        expect(rotation.missingFloorIndices).not.toContain(4);
        expect(rotation.floors[0].objectiveKey).toBe("DT_SABOTAGE_HIVE");
        expect(rotation.floors[0].modifiers).toHaveLength(1);
        expect(rotation.floors[0].hasSourceGap).toBe(true);
        expect(rotation.floors[0].rawWarnings.some((msg) => msg.includes("Duplicate floor index 4"))).toBe(true);
        expect(rotation.floors[0].rawWarnings.some((msg) => msg.includes("malformed penance modifier"))).toBe(true);
    });

    it("cleans unseen future objective, penance, and modifier keys into readable labels with isKnownEffect === false", () => {
        const futureObjective = resolveDescendiaObjective(undefined, "D T_ V O I D_ T E M P E S T");
        expect(futureObjective).toEqual({
            objectiveKey: "DT_VOID_TEMPEST",
            objectiveTitle: "Void Tempest",
            objectiveHelp: expect.stringContaining("Uncatalogued Descendia floor objective"),
            isKnownObjective: false,
        });

        const futureAura = resolveDescendiaModifier(
            {
                name: "Co H Quantum GravityCollapse Enhancement Aura",
                uniqueName: "/Lotus/Types/Scripts/Tau/CoH/Complications/CoHQuantumGravityCollapseEnhancementAura",
            },
            "penance",
        );
        expect(futureAura).toMatchObject({
            id: "penance:quantum_gravity_collapse",
            kind: "penance",
            label: "Quantum Gravity Collapse",
            isKnownEffect: false,
        });
        expect(futureAura?.effectDescription).toContain("not yet verified");

        const futureSpec = resolveDescendiaModifier(
            "/Lotus/Types/Game/EnemySpecs/Tau/CoHSentientCarrioniteSpec",
            "enemy_spec",
        );
        expect(futureSpec).toMatchObject({
            id: "enemy_spec:sentient_carrionite",
            kind: "enemy_spec",
            label: "Sentient Carrionite",
            isKnownEffect: false,
        });

        expect(cleanDescendiaIdentifier("N C_ Solar Eclipse Aura")).toBe("Solar Eclipse");
    });

    it("returns null for null, malformed, explicitly expired, or post-reset inputs", () => {
        expect(normalizeDescendia(null)).toBeNull();
        expect(normalizeDescendia(undefined)).toBeNull();
        expect(normalizeDescendia("descendia")).toBeNull();
        expect(normalizeDescendia({})).toBeNull();
        expect(normalizeDescendia({ challenges: "not-an-array" })).toBeNull();

        expect(
            normalizeDescendia({
                ...partialWorldStateFixture.descendia,
                expired: true,
            }),
        ).toBeNull();

        expect(
            normalizeDescendia({
                ...partialWorldStateFixture.descendia,
                active: false,
            }),
        ).toBeNull();

        const oneMsBeforeReset = Date.parse("2026-11-15T23:59:59.999Z");
        const exactResetBoundary = Date.parse("2026-11-16T00:00:00.000Z");
        expect(normalizeDescendia(partialWorldStateFixture.descendia, { nowMs: oneMsBeforeReset })).not.toBeNull();
        expect(normalizeDescendia(partialWorldStateFixture.descendia, { nowMs: exactResetBoundary })).toBeNull();
        expect(
            normalizeDescendia(partialWorldStateFixture.descendia, {
                nowMs: exactResetBoundary,
                includeExpired: true,
            }),
        ).not.toBeNull();

        expect(DESCENDIA_EVIDENCE_SOURCES.length).toBeGreaterThanOrEqual(6);
    });
});
