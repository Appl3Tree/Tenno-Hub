import challenges from "../../data/_generated/challenges-lean.auto.json";

const byName = new Map<string, Set<string>>();
for (const [key, entry] of Object.entries(challenges)) {
    if (!entry.uniqueName) continue;
    for (const alias of [key, entry.uniqueName, entry.uniqueName.replace(/^\/Lotus\/Types\/Challenges\//, "")]) {
        const matches = byName.get(alias) ?? new Set<string>();
        matches.add(entry.uniqueName);
        byName.set(alias, matches);
    }
}

export function resolveChallengeIdentity(name: string): string | undefined {
    const matches = byName.get(name);
    return matches?.size === 1 ? [...matches][0] : undefined;
}

export function isChallengeProgressComplete(
    challenge: { uniqueName: string; requiredCount?: number },
    progress: Record<string, number>,
    completed: Record<string, boolean>
): boolean {
    if (completed[challenge.uniqueName] === true) return true;
    if (completed[challenge.uniqueName] === false) return false;
    const value = progress[challenge.uniqueName];
    if (value === undefined) return false;
    if (challenge.requiredCount === undefined) return false;
    if (challenge.requiredCount > 0) return value >= challenge.requiredCount;
    return value > 0;
}
