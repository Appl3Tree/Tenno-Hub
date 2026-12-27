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

const COUNT_TOKEN = /\|\s*COUNT\s*\||<\s*COUNT\s*>|&lt;\s*COUNT\s*&gt;|\{\s*(?:\d+|COUNT)(?:\s*:[^}]+)?\s*\}|%(?:\d+\$)?\d*[diu]|\bN\s*\/\s*A\b/gi;

export function publishedChallengeThreshold(value: unknown): number | undefined {
    return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

export function localizeChallengeText(text: string | undefined, threshold: number | undefined): string {
    return (text ?? "")
        .replace(/\|(?:OPEN|CLOSE)_COLOR\|/gi, "")
        .replace(COUNT_TOKEN, () => threshold?.toLocaleString() ?? "(threshold not published)")
        .replace(/\s+/g, " ")
        .trim();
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
    const threshold = publishedChallengeThreshold(challenge.requiredCount);
    return threshold !== undefined && value >= threshold;
}
