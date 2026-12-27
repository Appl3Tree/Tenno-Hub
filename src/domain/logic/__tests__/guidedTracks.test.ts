import { describe, expect, it } from "vitest";
import { PR } from "../../ids/prereqIds";
import { TAU_PROLOGUE_PREREQUISITES } from "../spoilerRegionAccess";
import {
    BEGINNER_TRACK_STEPS,
    DEFAULT_GUIDED_TRACK_STATE,
    GUIDED_FOCUS_GOALS,
    GUIDED_TRACK_STORAGE_KEY,
    REDACTED_STORY_LABEL,
    RETURNING_PLAYER_ERAS,
    buildBeginnerTrackProgress,
    buildReturningPlayerDiff,
    getGuidedFocusGoal,
    getReturningPlayerEraDisplayLabel,
    loadGuidedTrackState,
    parseGuidedTrackState,
    resetGuidedTrackState,
    saveGuidedTrackState,
} from "../guidedTracks";

function createMemoryStorage(initial: Record<string, string> = {}) {
    const store = new Map<string, string>(Object.entries(initial));
    return {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
            store.set(key, value);
        },
        removeItem: (key: string) => {
            store.delete(key);
        },
        dump: () => Object.fromEntries(store.entries()),
    };
}

describe("guidedTracks — Beginner Track", () => {
    it("produces actionable nonblocking steps for an empty guest state", () => {
        const progress = buildBeginnerTrackProgress({}, true);

        expect(progress.totalCount).toBe(BEGINNER_TRACK_STEPS.length);
        expect(progress.completedCount).toBe(0);
        expect(progress.remainingCount).toBe(BEGINNER_TRACK_STEPS.length);
        expect(progress.percentComplete).toBe(0);
        expect(progress.nextStep?.prereqId).toBe(PR.AWAKENING);
        expect(progress.nextStep?.isRedacted).toBe(false);
        expect(progress.nextStep?.displayTitle).toBe("Awakening");
        expect(progress.nextStep?.prereqHref).toBe(`#/prereqs?focus=${PR.AWAKENING}&from=dashboard`);
    });

    it("redacts uncompleted spoiler chapters when spoilerProtection=true and preserves non-spoiler prerequisite links", () => {
        const progress = buildBeginnerTrackProgress({}, true);
        const secondDream = progress.steps.find((s) => s.prereqId === PR.SECOND_DREAM)!;
        const newWar = progress.steps.find((s) => s.prereqId === PR.NEW_WAR)!;
        const whispers = progress.steps.find((s) => s.prereqId === PR.WHISPERS_WALL)!;
        const theHex = progress.steps.find((s) => s.prereqId === PR.THE_HEX)!;
        const oldPeace = progress.steps.find((s) => s.prereqId === PR.THE_OLD_PEACE)!;

        const knownSafeGuestBlockers: readonly string[] = [
            PR.NATAH,
            PR.HUB_CETUS,
            PR.JUNCTION_URANUS_NEPTUNE,
            PR.JUNCTION_NEPTUNE_PLUTO,
            PR.HEART_OF_DEIMOS,
            PR.JUNCTION_SATURN_URANUS,
            PR.SYSTEM_RAILJACK_OWNED,
        ];

        for (const step of [secondDream, newWar, whispers, theHex, oldPeace]) {
            expect(step.isSpoiler).toBe(true);
            expect(step.isRedacted).toBe(true);
            expect(step.displayTitle).toBe(REDACTED_STORY_LABEL);
            expect(step.displaySummary).toContain(REDACTED_STORY_LABEL);
            expect(step.displaySummary).not.toMatch(/Second Dream|New War|Old Peace|Zariman|Höllvania|Lua/i);
            expect(knownSafeGuestBlockers).toContain(step.prerequisitePrereqId);
            expect(step.prerequisitePrereqId).not.toBe(PR.SEGMENT_PERSONAL_QUARTERS);
            expect(step.prerequisitePrereqId).not.toBe(PR.SYSTEM_ONKKO_VISITED);
            expect(step.prerequisitePrereqId).not.toBe(PR.SYSTEM_OPERATOR_AMP);
            expect(step.prereqHref).toBe(`#/prereqs?focus=${step.prerequisitePrereqId}&from=dashboard`);
            expect(step.handbookArticleId).toBeNull();
            expect(step.handbookHref).toBeNull();
        }
    });

    it("reveals spoiler chapters once their prerequisite or chapter is completed, or when spoilerProtection=false", () => {
        const afterSecondDreamPrereqs = buildBeginnerTrackProgress(
            { [PR.NATAH]: true, [PR.JUNCTION_URANUS_NEPTUNE]: true },
            true,
        );
        const secondDream = afterSecondDreamPrereqs.steps.find((s) => s.prereqId === PR.SECOND_DREAM)!;
        const warWithin = afterSecondDreamPrereqs.steps.find((s) => s.prereqId === PR.WAR_WITHIN)!;

        expect(secondDream.isRedacted).toBe(false);
        expect(secondDream.displayTitle).toBe("The Second Dream");
        expect(warWithin.isRedacted).toBe(true);
        expect([PR.JUNCTION_NEPTUNE_PLUTO, PR.SECOND_DREAM]).toContain(warWithin.prerequisitePrereqId);

        const completedNewWar = buildBeginnerTrackProgress({ [PR.NEW_WAR]: true }, true);
        const newWarStep = completedNewWar.steps.find((s) => s.prereqId === PR.NEW_WAR)!;
        expect(newWarStep.completed).toBe(true);
        expect(newWarStep.isRedacted).toBe(false);
        expect(newWarStep.displayTitle).toBe("The New War");

        const spoilersOff = buildBeginnerTrackProgress({}, false);
        expect(spoilersOff.steps.every((s) => !s.isRedacted)).toBe(true);
        const whispersStep = spoilersOff.steps.find((s) => s.prereqId === PR.WHISPERS_WALL)!;
        const hexStep = spoilersOff.steps.find((s) => s.prereqId === PR.THE_HEX)!;
        expect(whispersStep.displaySummary).toMatch(/Cavia Rank 5/i);
        expect(hexStep.displayTitle).toBe("The Hex");
        expect(hexStep.displaySummary).toMatch(/The Hex Rank 5/i);
        expect(hexStep.handbookArticleId).toBe("hex-relationships");
        expect(hexStep.handbookHref).toBe("#/handbook?article=hex-relationships&from=dashboard");
    });

    it("evaluates late-story reveal and prerequisite blockers against PREREQ_REGISTRY", () => {
        // Whispers in the Walls requires [PR.NEW_WAR, PR.HEART_OF_DEIMOS], not Angels of the Zariman alone.
        const onlyAngels = buildBeginnerTrackProgress({ [PR.ANGELS_ZARIMAN]: true }, true);
        expect(onlyAngels.steps.find((s) => s.prereqId === PR.WHISPERS_WALL)?.isRedacted).toBe(true);

        const newWarWithoutDeimos = buildBeginnerTrackProgress({ [PR.NEW_WAR]: true }, true);
        const whispersMissingDeimos = newWarWithoutDeimos.steps.find((s) => s.prereqId === PR.WHISPERS_WALL)!;
        expect(whispersMissingDeimos.isRedacted).toBe(true);
        expect(whispersMissingDeimos.prerequisitePrereqId).toBe(PR.HEART_OF_DEIMOS);

        const newWarAndDeimos = buildBeginnerTrackProgress(
            { [PR.NEW_WAR]: true, [PR.HEART_OF_DEIMOS]: true },
            true,
        );
        expect(newWarAndDeimos.steps.find((s) => s.prereqId === PR.WHISPERS_WALL)?.isRedacted).toBe(false);

        // The Hex requires [PR.THE_LOTUS_EATERS, PR.DUVIRI_PARADOX], while The Old Peace requires [PR.THE_LOTUS_EATERS].
        const onlyLotusEaters = buildBeginnerTrackProgress({ [PR.THE_LOTUS_EATERS]: true }, true);
        expect(onlyLotusEaters.steps.find((s) => s.prereqId === PR.THE_HEX)?.isRedacted).toBe(true);
        expect(onlyLotusEaters.steps.find((s) => s.prereqId === PR.THE_OLD_PEACE)?.isRedacted).toBe(false);

        const lotusAndDuviri = buildBeginnerTrackProgress(
            { [PR.THE_LOTUS_EATERS]: true, [PR.DUVIRI_PARADOX]: true },
            true,
        );
        expect(lotusAndDuviri.steps.find((s) => s.prereqId === PR.THE_HEX)?.isRedacted).toBe(false);
    });
});

describe("guidedTracks — Returning-Player Era Diff", () => {
    it("returns strictly newer milestones for each era with monotonically narrowing counts", () => {
        let previousCount = Number.POSITIVE_INFINITY;
        for (const era of RETURNING_PLAYER_ERAS) {
            const diff = buildReturningPlayerDiff(era.id, {}, false);
            expect(diff.era.id).toBe(era.id);
            expect(diff.milestones.length).toBeGreaterThan(0);
            expect(diff.milestones.length).toBeLessThan(previousCount);
            expect(diff.milestones.every((m) => m.eraOrder > era.order)).toBe(true);
            for (const milestone of diff.milestones) {
                expect(milestone.handbookHref).toBe(`#/handbook?article=${milestone.handbookArticleId}&from=dashboard`);
                expect(milestone.prereqHref).toMatch(/^#\/prereqs\?focus=/);
                expect(milestone.codexHref).toMatch(/^#\/codex\?update=\d+/);
            }
            previousCount = diff.milestones.length;
        }
    });

    it("enforces spoiler protection on returning-player era diff milestones", () => {
        const diffProtected = buildReturningPlayerDiff("pre-second-dream", {}, true);
        const hexMilestone = diffProtected.milestones.find((m) => m.id === "warframe-1999-hex-coda")!;
        const armorRework = diffProtected.milestones.find((m) => m.id === "damage-armor-rework")!;

        const whispersMilestone = diffProtected.milestones.find((m) => m.id === "whispers-netracells-archimedea")!;
        const tauMilestone = diffProtected.milestones.find((m) => m.id === "tau-frontier-prologue")!;
        expect(hexMilestone.isRedacted).toBe(true);
        expect(hexMilestone.displayTitle).toBe(REDACTED_STORY_LABEL);
        expect(hexMilestone.displaySummary).not.toMatch(/1999|Hex|Höllvania|Coda/i);
        expect([PR.NATAH, PR.HEART_OF_DEIMOS, PR.JUNCTION_SATURN_URANUS, PR.JUNCTION_URANUS_NEPTUNE]).toContain(hexMilestone.prereqId);
        expect(hexMilestone.handbookArticleId).toBeNull();
        expect(hexMilestone.handbookHref).toBeNull();
        expect(hexMilestone.codexHref).toBeNull();
        expect(whispersMilestone.isRedacted).toBe(true);
        expect(whispersMilestone.handbookArticleId).toBeNull();
        expect(whispersMilestone.codexHref).toBeNull();
        expect(tauMilestone.isRedacted).toBe(true);
        expect(tauMilestone.handbookHref).toBeNull();
        expect(tauMilestone.codexHref).toBeNull();

        expect(armorRework.isRedacted).toBe(false);
        expect(armorRework.displayTitle).toContain("Armor Cap");
        expect(armorRework.handbookHref).toBe("#/handbook?article=damage-modding&from=dashboard");
        expect(armorRework.codexHref).toBe("#/codex?update=36&from=dashboard");

        const diffRevealed = buildReturningPlayerDiff(
            "pre-second-dream",
            { [PR.THE_LOTUS_EATERS]: true, [PR.DUVIRI_PARADOX]: true },
            true,
            "handbook",
        );
        const revealedHex = diffRevealed.milestones.find((m) => m.id === "warframe-1999-hex-coda")!;
        expect(revealedHex.isRedacted).toBe(false);
        expect(revealedHex.displaySummary).toMatch(/The Hex Rank 5/i);
        expect(revealedHex.handbookArticleId).toBe("hex-relationships");
        expect(revealedHex.prereqHref).toBe(`#/prereqs?focus=${PR.THE_HEX}&from=handbook`);
        expect(revealedHex.handbookHref).toBe("#/handbook?article=hex-relationships&from=handbook");
        expect(revealedHex.codexHref).toBe("#/codex?update=38&from=handbook");
    });

    it("hides spoiler era labels while spoilerProtection=true and gates Duviri/Tau via spoilerRegionAccess", () => {
        for (const era of RETURNING_PLAYER_ERAS) {
            const label = getReturningPlayerEraDisplayLabel(era, {}, true);
            expect(label).not.toMatch(/Second Dream|New War|Zariman|Duviri|Whispers|Jade Shadows|1999|Old Peace|Tau/i);
        }

        const newWarEraDiff = buildReturningPlayerDiff("new-war-zariman", {}, true);
        expect(newWarEraDiff.eraDisplayLabel).toBe("Major Story Arc & Ship Hub (2021–2022)");

        const revealedNewWarEraDiff = buildReturningPlayerDiff(
            "new-war-zariman",
            { [PR.NEW_WAR]: true, [PR.ANGELS_ZARIMAN]: true },
            true,
        );
        expect(revealedNewWarEraDiff.eraDisplayLabel).toBe("New War & Zariman");

        // Duviri requires BOTH Saturn->Uranus Junction and The Duviri Paradox
        const junctionOnly = buildReturningPlayerDiff("new-war-zariman", { [PR.JUNCTION_SATURN_URANUS]: true }, true);
        expect(junctionOnly.milestones.find((m) => m.id === "duviri-circuit-genesis")?.isRedacted).toBe(true);

        const duviriUnlocked = buildReturningPlayerDiff(
            "new-war-zariman",
            { [PR.JUNCTION_SATURN_URANUS]: true, [PR.DUVIRI_PARADOX]: true },
            true,
        );
        expect(duviriUnlocked.milestones.find((m) => m.id === "duviri-circuit-genesis")?.isRedacted).toBe(false);

        // Tau requires all TAU_PROLOGUE_PREREQUISITES + PR.TAU_QUEST (not The Old Peace alone)
        const oldPeaceOnly = buildReturningPlayerDiff("jade-1999", { [PR.THE_OLD_PEACE]: true }, true);
        const tauHidden = oldPeaceOnly.milestones.find((m) => m.id === "tau-frontier-prologue")!;
        expect(tauHidden.isRedacted).toBe(true);
        expect(tauHidden.codexHref).toBeNull();

        const tauCompleted: Record<string, boolean> = { [PR.TAU_QUEST]: true };
        for (const prologueId of TAU_PROLOGUE_PREREQUISITES) {
            tauCompleted[prologueId] = true;
        }
        const tauUnlocked = buildReturningPlayerDiff("jade-1999", tauCompleted, true);
        const tauVisible = tauUnlocked.milestones.find((m) => m.id === "tau-frontier-prologue")!;
        expect(tauVisible.isRedacted).toBe(false);
        expect(tauVisible.codexHref).toBe("#/codex?update=45&from=dashboard");
    });
});

describe("guidedTracks — Focus Goals & Persistence", () => {
    it("provides nonblocking route suggestions for every focus goal", () => {
        expect(GUIDED_FOCUS_GOALS.length).toBeGreaterThanOrEqual(4);
        for (const goal of GUIDED_FOCUS_GOALS) {
            expect(getGuidedFocusGoal(goal.id).id).toBe(goal.id);
            expect(goal.suggestedRoutes.length).toBeGreaterThanOrEqual(3);
            expect(goal.suggestedRoutes.every((r) => r.href.startsWith("#/"))).toBe(true);
        }
    });

    it("gracefully falls back to defaults on invalid or corrupted localStorage and resets cleanly", () => {
        const corrupted = createMemoryStorage({ [GUIDED_TRACK_STORAGE_KEY]: "{not-valid-json" });
        expect(loadGuidedTrackState(corrupted)).toEqual(DEFAULT_GUIDED_TRACK_STATE);

        const invalidFields = parseGuidedTrackState({
            mode: "invalid",
            returningEraId: "unknown-era",
            focusGoalId: "bogus-goal",
            dismissedBanner: "yes",
        });
        expect(invalidFields).toEqual(DEFAULT_GUIDED_TRACK_STATE);

        const storage = createMemoryStorage();
        const saved = saveGuidedTrackState(
            {
                mode: "returning",
                returningEraId: "duviri-whispers",
                focusGoalId: "steel-path-prep",
                dismissedBanner: true,
            },
            storage,
        );
        expect(loadGuidedTrackState(storage)).toEqual(saved);

        const reset = resetGuidedTrackState(storage);
        expect(reset).toEqual(DEFAULT_GUIDED_TRACK_STATE);
        expect(storage.dump()[GUIDED_TRACK_STORAGE_KEY]).toBeUndefined();
    });
});
