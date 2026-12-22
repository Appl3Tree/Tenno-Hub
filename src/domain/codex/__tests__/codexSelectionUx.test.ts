import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { PR } from "../../ids/prereqIds";
import {
    computeRangeToggledSelection,
    evaluateCodexItemState,
    pruneValidSelectedCids,
    type CodexPlayerSignals,
} from "../codexOwnership";
import type { CodexIndexEntry } from "../codexTypes";

const INDEX_PATH = path.resolve(process.cwd(), "public/data/codex-index.v1.auto.json.gz");

function makeSignals(overrides: Partial<CodexPlayerSignals> = {}): CodexPlayerSignals {
    return {
        hasEquipmentOrStockData: true,
        hasStockInventorySnapshot: true,
        hasModOrArcaneData: true,
        canonicalCounts: {},
        recordedZeroCids: new Set(),
        ownedModPaths: new Set(),
        ownedArcanePaths: new Set(),
        arcaneCopyCounts: {},
        masteredCids: new Set(),
        activeGoalCids: new Set(),
        pausedGoalCids: new Set(),
        completedPrereqs: {},
        spoilerProtection: false,
        ...overrides,
    };
}

describe("Codex selection UX, range toggling, cross-query persistence, and Orbiter Segment eligibility", () => {
    let entriesByCid: Map<string, CodexIndexEntry>;

    beforeAll(() => {
        const parsed = JSON.parse(zlib.gunzipSync(fs.readFileSync(INDEX_PATH)).toString("utf8")) as {
            entries: CodexIndexEntry[];
        };
        entriesByCid = new Map(parsed.entries.map((e) => [e.cid, e]));
    });

    it("preserves selected items across search/category filter changes and prunes only items that become owned or added to Goals", () => {
        const ashPrime = entriesByCid.get("items:/Lotus/Powersuits/Ninja/AshPrime")!;
        const vorunaPrime = entriesByCid.get("items:/Lotus/Powersuits/Werewolf/VorunaPrime")!;
        const glyph = [...entriesByCid.values()].find((e) => e.cat === "glyphs_sigils")!;

        const raw = new Set<string>([ashPrime.cid, vorunaPrime.cid, glyph.cid]);
        const kept = pruneValidSelectedCids(raw, entriesByCid, makeSignals());
        // Cosmetic glyph is pruned, both Warframes stay selected even when neither is in a narrowed search slice
        expect(kept.has(ashPrime.cid)).toBe(true);
        expect(kept.has(vorunaPrime.cid)).toBe(true);
        expect(kept.has(glyph.cid)).toBe(false);

        // Once Ash Prime is added to active Goals or owned, it auto-prunes while Voruna Prime remains selected
        const afterGoal = pruneValidSelectedCids(
            kept,
            entriesByCid,
            makeSignals({ activeGoalCids: new Set([ashPrime.cid]) }),
        );
        expect(afterGoal.has(ashPrime.cid)).toBe(false);
        expect(afterGoal.has(vorunaPrime.cid)).toBe(true);
    });

    it("supports Shift+Click range selection and deselection across ordered selectable CIDs", () => {
        const ordered = ["cid:a", "cid:b", "cid:c", "cid:d", "cid:e"];
        const validSet = new Set(["cid:a", "cid:b", "cid:d", "cid:e"]); // cid:c is owned/ineligible

        // Select cid:b normally, then Shift+Click cid:e -> selects b, d, e (skipping ineligible c)
        const step1 = computeRangeToggledSelection({
            currentSelected: new Set(),
            targetCid: "cid:b",
            anchorCid: null,
            shiftKey: false,
            orderedSelectableCids: ordered,
            isCidSelectable: (cid) => validSet.has(cid),
        });
        expect([...step1]).toEqual(["cid:b"]);

        const step2 = computeRangeToggledSelection({
            currentSelected: step1,
            targetCid: "cid:e",
            anchorCid: "cid:b",
            shiftKey: true,
            orderedSelectableCids: ordered,
            isCidSelectable: (cid) => validSet.has(cid),
        });
        expect([...step2].sort()).toEqual(["cid:b", "cid:d", "cid:e"]);

        // Shift+Click cid:d when cid:d is already selected -> deselects range from anchor cid:e..cid:d
        const step3 = computeRangeToggledSelection({
            currentSelected: step2,
            targetCid: "cid:d",
            anchorCid: "cid:e",
            shiftKey: true,
            orderedSelectableCids: ordered,
            isCidSelectable: (cid) => validSet.has(cid),
        });
        expect([...step3]).toEqual(["cid:b"]);
    });

    it("marks installed Void Relic Segment non-goal-eligible, Title-Cased, and Owned when Mars/Void Relic prereq is completed", () => {
        const voidRelicSegment = entriesByCid.get("items:/Lotus/Types/Items/ShipFeatureItems/VoidProjectionFeatureItem")!;
        expect(voidRelicSegment).toBeDefined();
        expect(voidRelicSegment.name).toBe("Void Relic Segment");
        expect(voidRelicSegment.goalEligible).toBe(false);

        const installedState = evaluateCodexItemState(
            voidRelicSegment,
            makeSignals({ completedPrereqs: { [PR.SEGMENT_VOID_RELIC]: true } }),
        );
        expect(installedState.ownership).toBe("owned");

        const voidTraces = entriesByCid.get("items:/Lotus/Types/Items/MiscItems/VoidTearDrop")!;
        expect(voidTraces).toBeDefined();
        expect(voidTraces.cat).toBe("resources");
        expect(voidTraces.goalEligible).toBe(false);
    });
});
