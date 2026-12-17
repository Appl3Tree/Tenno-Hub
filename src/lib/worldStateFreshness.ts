/** A timed offer is actionable only while its source snapshot and window are current. */
export const WORLD_STATE_MAX_AGE_MS = 15 * 60 * 1000;
export function isFreshTimedWorldStateEntry(
    entry: { active?: boolean; activation?: string; expiry?: string; observedAt?: string } | null | undefined,
    now = Date.now(),
): boolean {
    if (!entry?.active || !entry.observedAt || !entry.activation || !entry.expiry) return false;
    const observed = Date.parse(entry.observedAt);
    const start = Date.parse(entry.activation);
    const end = Date.parse(entry.expiry);
    return [observed, start, end].every(Number.isFinite) && observed <= now + 60_000
        && now - observed <= WORLD_STATE_MAX_AGE_MS && start <= now && now < end;
}
