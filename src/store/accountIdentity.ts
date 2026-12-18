type IdentityState = { player?: { accountId?: unknown } | null; accountObservations?: { accountId?: unknown } | null };

const identity = (value: unknown) => typeof value === "string" ? value.trim().toLowerCase() : "";

/** Both locations describe the same Warframe account. Reject inconsistent backups before mutation. */
export function getAccountIdentity(state: IdentityState): string {
    for (const value of [state.player?.accountId, state.accountObservations?.accountId]) {
        if (value !== undefined && value !== null && typeof value !== "string") throw new Error("Invalid account identity in this progress data.");
    }
    const player = identity(state.player?.accountId);
    const observed = identity(state.accountObservations?.accountId);
    if (player && observed && player !== observed) throw new Error("Conflicting account identities in this progress data.");
    return player || observed;
}

export function assertAccountMerge(current: IdentityState, incoming: IdentityState, requireKnownPair = false): void {
    const a = getAccountIdentity(current);
    const b = getAccountIdentity(incoming);
    if (a && b && a !== b) throw new Error("This data belongs to a different account. Use a separate profile or replace the full backup.");
    if (requireKnownPair && Boolean(a) !== Boolean(b)) {
        throw new Error("Cannot safely merge an identity-less backup with an identified account. Use full replacement for legacy backups.");
    }
}
