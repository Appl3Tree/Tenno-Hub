import { parseProfileViewingData } from "../utils/profileImport";
import type { WarframeStatProfile } from "./warframeStatProfile";
import { getOfficialProfileProxyUrl } from "./warframeProxy";

export type OfficialProfileViewingData = {
    raw: string;
    displayName: string;
    masteryRank: number;
};

export type ProxiedProfileResult =
    | {
        kind: "official";
        source: "kv-snapshot" | "warframe-official";
        snapshotUpdatedAt: string | null;
        raw: string;
        displayName: string;
        masteryRank: number;
    }
    | {
        kind: "warframestat";
        source: "warframestat-fallback";
        snapshotUpdatedAt: null;
        profile: WarframeStatProfile;
        displayName: string;
        masteryRank: number | null;
    };

function extractReturnedAccountId(record: Record<string, unknown>): string | undefined {
    const rawId = record.AccountId ?? record.accountId;
    if (typeof rawId === "string") return rawId;
    if (rawId && typeof rawId === "object" && "$oid" in rawId && typeof rawId.$oid === "string") {
        return rawId.$oid;
    }
    return undefined;
}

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

/**
 * Fetch profile data through the configured Cloudflare Worker proxy.
 * Returns official DE JSON (from Workers KV snapshot or live DE) when available,
 * or transparently returns the WarframeStatus fallback payload when no snapshot exists.
 */
export async function fetchProfileViaProxy(
    platform: unknown,
    accountId: string,
    options?: {
        proxyBaseUrl?: string;
        fetchFn?: typeof fetch;
    },
): Promise<ProxiedProfileResult> {
    const id = accountId.trim();
    if (!id) {
        throw new Error("Account ID is required.");
    }
    const endpoint = getOfficialProfileProxyUrl(platform, id, options?.proxyBaseUrl);
    if (!endpoint) {
        throw new Error("Warframe API proxy URL is not configured.");
    }

    const url = new URL(endpoint);
    url.searchParams.set("_", String(Date.now()));

    const fetchFn = options?.fetchFn ?? fetch;
    const response = await fetchFn(url.toString(), {
        cache: "no-store",
        headers: { Accept: "application/json" },
    });
    if (!response.ok) {
        throw new Error(`Warframe profile proxy returned ${response.status} ${response.statusText}`.trim());
    }

    const upstreamSource = response.headers.get("X-Upstream-Source");
    const snapshotUpdatedAt = response.headers.get("X-Snapshot-Updated-At") || null;
    const raw = await response.text();

    let parsedJson: unknown;
    try {
        parsedJson = JSON.parse(raw);
    } catch {
        throw new Error("Warframe profile proxy returned invalid JSON.");
    }

    const isOfficialPayload = Boolean(
        parsedJson
        && typeof parsedJson === "object"
        && !Array.isArray(parsedJson)
        && "Results" in parsedJson
        && Array.isArray(parsedJson.Results),
    );

    if (upstreamSource === "warframestat-fallback" || !isOfficialPayload) {
        if (
            !parsedJson || typeof parsedJson !== "object" || Array.isArray(parsedJson)
            || !("displayName" in parsedJson) || typeof parsedJson.displayName !== "string"
            || !parsedJson.displayName.trim()
        ) {
            throw new Error("Warframe profile proxy returned an unrecognized profile payload.");
        }
        const record = parsedJson as Record<string, unknown>;
        const returnedId = extractReturnedAccountId(record);
        if (returnedId && returnedId.toLowerCase() !== id.toLowerCase()) {
            throw new Error("WarframeStatus fallback returned a different account.");
        }
        const masteryRank = typeof record.masteryRank === "number" && Number.isFinite(record.masteryRank)
            ? record.masteryRank
            : null;
        return {
            kind: "warframestat",
            source: "warframestat-fallback",
            snapshotUpdatedAt: null,
            profile: { ...record, displayName: parsedJson.displayName, accountId: returnedId ?? id },
            displayName: parsedJson.displayName,
            masteryRank,
        };
    }

    const official = parseProfileViewingData(raw);
    if (!official.displayName) {
        throw new Error("The official profile response did not identify a player.");
    }
    if (official.masteryRank === null) {
        throw new Error("The official profile response did not include a valid Mastery Rank.");
    }
    return {
        kind: "official",
        source: upstreamSource === "kv-snapshot" ? "kv-snapshot" : "warframe-official",
        snapshotUpdatedAt,
        raw,
        displayName: official.displayName,
        masteryRank: official.masteryRank,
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
    const result = await fetchProfileViaProxy(platform, accountId, options);
    if (result.kind !== "official") {
        throw new Error("Proxy returned a WarframeStatus fallback instead of an official DE profile snapshot.");
    }
    return {
        raw: result.raw,
        displayName: result.displayName,
        masteryRank: result.masteryRank,
    };
}
