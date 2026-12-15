/** Hardcoded mission keys are game records, not items players can farm. */
export function isInternalFarmingRecord(id: string, displayName?: string | null, sources: readonly string[] = []): boolean {
    return /^\[HC\]/i.test(displayName?.trim() ?? "")
        || id === "items:/Lotus/Types/Keys/1999Quest/1999QuestBaseKey"
        || sources.some((source) => source === "data:system/set-bonus-record" || source === "data:unobtainable/dev-only");
}
