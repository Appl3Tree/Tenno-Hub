import { describe, expect, it } from "vitest";
import challenges from "../../../../external/browse-wf/challenges.json";
import dict from "../../../../external/overframe-gg/dict.json";
import lean from "../../../data/_generated/challenges-lean.auto.json";
import { isRecordUnresolvedReleaseHold } from "../../catalog/unreleasedCatalogRecords";
import { isChallengeProgressComplete, localizeChallengeText, publishedChallengeThreshold } from "../challengeIdentity";

type RawChallenge = {
    uniqueName: string;
    name?: string;
    description?: string;
    icon?: string;
    requiredCount?: number;
    hidden?: boolean;
};

function localize(value: string | undefined): string {
    if (!value) return "";
    if (!value.startsWith("/")) return value;
    return (dict as Record<string, unknown>)[value] as string ?? "";
}

describe("challenge progress copy", () => {
    it.each(["|COUNT|", "<COUNT>", "&lt;COUNT&gt;", "{0}", "%d", "N/A"])("resolves %s only when a numeric threshold is published", (token) => {
        expect(localizeChallengeText(`|OPEN_COLOR|Capture ${token}|CLOSE_COLOR| targets.`, 25)).toBe("Capture 25 targets.");
        expect(localizeChallengeText(`Capture ${token} targets.`, undefined)).toBe("Capture (threshold not published) targets.");
    });

    it("keeps historical completion evidence separate from unavailable numeric thresholds", () => {
        expect(publishedChallengeThreshold("N/A")).toBeUndefined();
        expect(publishedChallengeThreshold(0)).toBeUndefined();
        const hiddenThreshold = { uniqueName: "achievement", requiredCount: -1 };
        expect(isChallengeProgressComplete(hiddenThreshold, { achievement: 25 }, {})).toBe(false);
        expect(isChallengeProgressComplete(hiddenThreshold, {}, { achievement: true })).toBe(true);
        expect(isChallengeProgressComplete({ ...hiddenThreshold, requiredCount: 25 }, { achievement: 25 }, { achievement: false })).toBe(false);
    });
});

describe("challenges lean projection", () => {
    it("preserves every challenge field consumed by the Challenges page", () => {
        const source = challenges as Record<string, RawChallenge>;
        const projected = lean as Record<string, RawChallenge>;
        expect(Object.keys(projected).sort()).toEqual(Object.keys(source).sort());
        for (const [key, raw] of Object.entries(source)) {
            const actual = projected[key];
            expect(actual).toBeDefined();
            expect(actual?.uniqueName).toBe(raw.uniqueName);
            expect(actual?.name).toBe(localize(raw.name));
            expect(actual?.description).toBe(localize(raw.description));
            expect(actual?.icon).toBe(raw.icon);
            expect(actual?.requiredCount).toBe(raw.requiredCount);
            const hidden = raw.hidden === true || isRecordUnresolvedReleaseHold(raw.uniqueName);
            expect(actual?.hidden, raw.uniqueName).toBe(hidden ? true : undefined);
        }
    });
});
