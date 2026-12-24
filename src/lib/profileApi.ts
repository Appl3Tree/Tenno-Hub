import { parseProfileViewingData } from "../utils/profileImport";
import { getOfficialProfileProxyUrl } from "./warframeProxy";

export type OfficialProfileViewingData = {
    raw: string;
    displayName: string;
    masteryRank: number;
};

/** Fetch and validate the same official profile payload used by the manual JSON page. */
export async function fetchOfficialProfileViewingData(
    endpoint: string,
    fetchFn: typeof fetch = fetch,
): Promise<OfficialProfileViewingData> {
    const url = new URL(endpoint);
    url.searchParams.set("_", String(Date.now()));

    const response = await fetchFn(url.toString(), {
        cache: "no-store",
        headers: { Accept: "application/json" },
    });
    if (!response.ok) {
        throw new Error(`Warframe profile API returned ${response.status} ${response.statusText}`);
    }

    const raw = await response.text();
    const profile = parseProfileViewingData(raw);
    if (!profile.displayName) {
        throw new Error("The official profile response did not identify a player.");
    }
    if (profile.masteryRank === null) {
        throw new Error("The official profile response did not include a valid Mastery Rank.");
    }

    return {
        raw,
        displayName: profile.displayName,
        masteryRank: profile.masteryRank,
    };
}

/** Fetch official DE getProfileViewingData.php through the configured Cloudflare Worker proxy. */
export async function fetchOfficialProfileViaProxy(
    platform: unknown,
    accountId: string,
    options?: {
        proxyBaseUrl?: string;
        fetchFn?: typeof fetch;
    },
): Promise<OfficialProfileViewingData> {
    const id = accountId.trim();
    if (!id) {
        throw new Error("Account ID is required.");
    }
    const endpoint = getOfficialProfileProxyUrl(platform, id, options?.proxyBaseUrl);
    if (!endpoint) {
        throw new Error("Warframe API proxy URL is not configured.");
    }
    return fetchOfficialProfileViewingData(endpoint, options?.fetchFn ?? fetch);
}
