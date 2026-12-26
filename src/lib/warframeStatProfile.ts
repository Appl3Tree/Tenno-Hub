import { readResponseTextWithLimit } from "./importBounds";

export type WarframeStatProfile = Record<string, unknown> & { displayName: string };

export function getWarframeStatProfileUrl(accountId: string): string {
    const id = accountId.trim();
    return id ? `https://api.warframestat.us/profile/${encodeURIComponent(id)}` : "";
}

export async function fetchWarframeStatProfile(
    accountId: string,
    fetchFn: typeof fetch = fetch,
): Promise<WarframeStatProfile> {
    const id = accountId.trim();
    if (!id) throw new Error("Account ID is required.");

    const response = await fetchFn(getWarframeStatProfileUrl(id));
    if (!response.ok) throw new Error(`API returned ${response.status} ${response.statusText}`);
    const rawText = await readResponseTextWithLimit(response, "WarframeStatus profile response");
    const profile: unknown = JSON.parse(rawText);
    if (!profile || typeof profile !== "object" || Array.isArray(profile) ||
        !("displayName" in profile) || typeof profile.displayName !== "string" || !profile.displayName.trim()) {
        throw new Error("WarframeStatus returned an invalid profile.");
    }
    const record = profile as Record<string, unknown>;
    const rawId = record.AccountId ?? record.accountId;
    const returnedId = typeof rawId === "string" ? rawId :
        rawId && typeof rawId === "object" && "$oid" in rawId && typeof rawId.$oid === "string" ? rawId.$oid : undefined;
    if (returnedId && returnedId.toLowerCase() !== id.toLowerCase()) {
        throw new Error("WarframeStatus returned a different account.");
    }
    // Bind the response to the requested ID for account-isolation checks on import.
    return { ...record, displayName: profile.displayName, accountId: returnedId ?? id };
}
