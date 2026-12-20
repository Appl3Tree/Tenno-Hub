import { describe, expect, it } from "vitest";
import type { AccountObservations } from "../../../domain/account/profileObservations";
import {
    applyDailyAllowanceAutoChecks,
    getDailyAllowanceStatusByTask,
    makeDefault,
    togglePrimaryDailyTaskWithAllowance,
} from "../resetTrackerTime";

describe("Reset Tracker daily allowance integration", () => {
    const now = new Date("2026-12-19T15:00:00.000Z");

    it("shows remaining/cap badges and auto-checks zero-remaining tasks only within the current UTC reset window", () => {
        const currentObservations: AccountObservations = {
            source: "warframestat",
            importedAt: "2026-12-19T08:00:00.000Z",
            dailyAllowances: {
                DailyAffiliationCetus: 0,
                DailyAffiliationSolaris: 14_500,
            },
            dailyAllowancesImportedAt: {
                DailyAffiliationCetus: "2026-12-19T08:00:00.000Z",
                DailyAffiliationSolaris: "2026-12-19T08:00:00.000Z",
            },
        };

        const currentStatus = getDailyAllowanceStatusByTask(currentObservations, now);
        expect(currentStatus.standing_ostron?.label).toBe("Cap reached");
        expect(currentStatus.standing_solaris?.label).toBe("14,500 left");

        const initial = makeDefault(now);
        const autoChecked = applyDailyAllowanceAutoChecks(initial, currentStatus, now);
        expect(autoChecked.completedPrimaryDailyTaskIds).toContain("standing_ostron");
        expect(autoChecked.completedPrimaryDailyTaskIds).not.toContain("standing_solaris");

        // Stale (prior-day) import must never surface badges or auto-check tasks.
        const staleObservations: AccountObservations = {
            source: "warframestat",
            importedAt: "2026-12-18T23:59:00.000Z",
            dailyAllowances: { DailyAffiliationCetus: 0 },
            dailyAllowancesImportedAt: { DailyAffiliationCetus: "2026-12-18T23:59:00.000Z" },
        };
        const staleStatus = getDailyAllowanceStatusByTask(staleObservations, now);
        expect(staleStatus).toEqual({});
        const afterStale = applyDailyAllowanceAutoChecks(initial, staleStatus, now);
        expect(afterStale.completedPrimaryDailyTaskIds).toEqual([]);
    });

    it("preserves manual uncheck of an auto-checked zero-remaining task within the same reset window", () => {
        const observations: AccountObservations = {
            source: "warframestat",
            importedAt: "2026-12-19T08:00:00.000Z",
            dailyAllowances: { DailyAffiliationCetus: 0 },
            dailyAllowancesImportedAt: { DailyAffiliationCetus: "2026-12-19T08:00:00.000Z" },
        };
        const status = getDailyAllowanceStatusByTask(observations, now);
        const autoChecked = applyDailyAllowanceAutoChecks(makeDefault(now), status, now);
        expect(autoChecked.completedPrimaryDailyTaskIds).toContain("standing_ostron");

        const manuallyUnchecked = togglePrimaryDailyTaskWithAllowance(autoChecked, "standing_ostron", status, now);
        expect(manuallyUnchecked.completedPrimaryDailyTaskIds).not.toContain("standing_ostron");
        expect(manuallyUnchecked.dismissedAutoDailyTaskIds).toContain("standing_ostron");

        // Subsequent re-evaluation in the same reset window must not re-check it.
        const reapplied = applyDailyAllowanceAutoChecks(manuallyUnchecked, status, now);
        expect(reapplied.completedPrimaryDailyTaskIds).not.toContain("standing_ostron");
    });
});
