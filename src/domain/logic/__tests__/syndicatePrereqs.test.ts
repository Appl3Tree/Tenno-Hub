import { describe, expect, it } from "vitest";
import { deriveCompletedMap } from "../syndicatePrereqs";
import { PR } from "../../ids/prereqIds";

describe("deriveCompletedMap profile proofs", () => {
    it("derives quests and unlocks from operator, alignment, Steel Path, nodes, intrinsics, and mastered quest items", () => {
        const merged = deriveCompletedMap(
            {},
            [],
            12,
            {
                "node:mr/zariman/everview-arc": true,
                "node:mr/deimos/effervo": true,
                "node:mr/hollvania/solstice-square": true,
                "node:mr/duviri/the-circuit": true,
                "node:mr/earth/sover-strait": true,
                "node:mr/lua/apollo": true,
                "node:mr/kuva-fortress/pago": true,
            },
            {},
            {},
            {
                source: "warframestat",
                importedAt: "2026-12-19T12:00:00.000Z",
                metadata: { unlockedOperator: true, unlockedAlignment: true },
                intrinsicPools: { LPP_DRIFTER: 10 },
            },
            { "node:mr/phobos/roche": true },
            { LPS_DRIFT_RIDING: 5 },
            {
                "items:/Lotus/Powersuits/Excalibur/ExcaliburUmbra": true,
                "items:/Lotus/Weapons/Tenno/Bows/Omicrus/OmicrusPlayerWep": true,
                "items:/Lotus/Weapons/Tenno/Grimoire/TnGrimoire": true,
                "items:/Lotus/Weapons/Corpus/Melee/Glaive/CrpGhostCatcherGlaive/CrpGhostCatcherGlaive": true,
                "items:/Lotus/Weapons/Tenno/Melee/Swords/StalkerTwo/StalkerTwoSmallSword": true,
                "items:/Lotus/Weapons/Orokin/BallasSword/BallasSwordWeapon": true,
            },
        );

        expect(merged[PR.SECOND_DREAM]).toBe(true);
        expect(merged[PR.WAR_WITHIN]).toBe(true);
        expect(merged[PR.ACTIVITY_STEEL_PATH]).toBe(true);
        expect(merged[PR.ANGELS_ZARIMAN]).toBe(true);
        expect(merged[PR.WHISPERS_WALL]).toBe(true);
        expect(merged[PR.THE_HEX]).toBe(true);
        expect(merged[PR.DUVIRI_PARADOX]).toBe(true);
        expect(merged[PR.SYSTEM_PROXIMA_ACCESS]).toBe(true);
        expect(merged[PR.JUNCTION_EARTH_LUA]).toBe(true);
        expect(merged[PR.KUVA_FORTRESS_ACCESS]).toBe(true);
        expect(merged[PR.SACRIFICE]).toBe(true);
        expect(merged[PR.NEW_WAR]).toBe(true);
        expect(merged[PR.DEADLOCK_PROTOCOL]).toBe(true);
        expect(merged[PR.CHIMERA_PROLOGUE]).toBe(true);
    });

    it("never overwrites explicit manual toggles (including manual false)", () => {
        const merged = deriveCompletedMap(
            { [PR.SECOND_DREAM]: false, [PR.SACRIFICE]: false },
            [],
            20,
            {},
            {},
            {},
            {
                source: "warframestat",
                importedAt: "2026-12-19T12:00:00.000Z",
                metadata: { unlockedOperator: true },
            },
            {},
            {},
            { "items:/Lotus/Powersuits/Excalibur/ExcaliburUmbra": true },
        );

        expect(merged[PR.SECOND_DREAM]).toBe(false);
        expect(merged[PR.SACRIFICE]).toBe(false);
    });
});
