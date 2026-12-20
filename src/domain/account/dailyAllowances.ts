import type { AccountObservations } from "./profileObservations";

// The raw response does not carry a trustworthy capture time. Values are shown
// as estimates because the profile does not establish the capture time.
const labels: Record<string, string> = {
    DailyAffiliation: "Relay factions",
    DailyAffiliationCetus: "Ostron",
    DailyAffiliationQuills: "The Quills",
    DailyAffiliationSolaris: "Solaris United",
    DailyAffiliationVentkids: "Ventkids",
    DailyAffiliationVox: "Vox Solaris",
    DailyAffiliationEntrati: "Entrati",
    DailyAffiliationNecraloid: "Necraloid",
    DailyAffiliationZariman: "The Holdfasts",
    DailyAffiliationCavia: "Cavia",
    DailyAffiliationHex: "The Hex",
    DailyAffiliationKahl: "Kahl's Garrison",
    DailyAffiliationGlaive: "Cleaving Glaive",
    DailyAffiliationTaufornax: "Fornax Alliance",
    DailyFocus: "Focus Lenses"
};

export type DailyAllowanceProgress = {
    key: string;
    label: string;
    remaining: number;
    cap: number | null;
    earned: number | null;
    fraction: number | null;
    resetsAt: string;
    stale: boolean;
    importedAt: string;
};

export function getDailyAllowanceProgress(snapshot: AccountObservations | undefined, masteryRank: number | null, now = new Date()): DailyAllowanceProgress[] {
    if (!snapshot?.dailyAllowances || masteryRank === null || !Number.isSafeInteger(masteryRank) || masteryRank < 0) return [];
    const rank = masteryRank;
    const resetsAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();
    return Object.entries(snapshot.dailyAllowances).flatMap(([key, remaining]) => {
        // Normalized API keys and special systems need independent cap rules.
        const label = labels[key];
        const importedAt = snapshot.dailyAllowancesImportedAt?.[key] ?? snapshot.importedAt;
        const imported = new Date(importedAt);
        const stale = !Number.isFinite(imported.getTime()) || imported.toISOString().slice(0, 10) !== now.toISOString().slice(0, 10);
        if (!label || !Number.isSafeInteger(remaining) || remaining < 0) return [];
        // Tau's allowance rules have no verified cap in the current data.
        const estimatedCap = key === "DailyFocus" ? 250_000 + 5_000 * rank : 16_000 + 500 * rank;
        const cap = key === "DailyAffiliationGlaive" || key === "DailyAffiliationTaufornax" || remaining > estimatedCap
            ? null : estimatedCap;
        const earned = cap === null ? null : cap - remaining;
        return [{ key, label, remaining, cap, earned, fraction: cap === null ? null : earned! / cap, resetsAt, stale, importedAt }];
    });
}
