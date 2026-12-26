// ===== FILE: src/domain/catalog/starChart/nodeDropSourceMap.ts =====

/**
 * Maps Star Chart nodes (node:...) to drop-table SourceIds (data:...).
 *
 * Canonical SourceId formats in this project (matches src/catalog/sources/sourceCatalog.ts):
 * - Node drops:        data:node/<planetToken>/<nodeToken>
 * - Mission rewards:   data:missionreward/<planetToken>/<nodeToken>
 * - Rotations:         data:missionreward/<planetToken>/<nodeToken>/rotationa|rotationb|rotationc
 *
 * IMPORTANT:
 * - Star chart node ids in nodes.ts are already tokenized (e.g. "vesper-strait-(caches)").
 * - We must NOT re-tokenize those strings, or punctuation stripping will collapse segments.
 * - For missionRewards-derived tokens, "(Caches)/(Extra)" suffixes are represented as "-caches"/"-extra"
 *   (because missionRewards keys look like "Vesper Strait (Caches)").
 */

import missionRewardsJson from "../../../../external/warframe-drop-data/raw/missionRewards.json";
import { FORNAX_ROUTES } from "./fornaxRotation";

function safeString(v: unknown): string | null {
    return typeof v === "string" && v.trim().length > 0 ? v.trim() : null;
}

function normalizeName(s: string): string {
    return s.trim().toLowerCase().replace(/\s+/g, " ");
}

function foldDiacritics(s: string): string {
    return (s ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
}

function normalizeNameNoPunct(s: string): string {
    const folded = foldDiacritics(s);
    return normalizeName(folded).replace(/[^a-z0-9 ]+/g, "").replace(/\s+/g, " ").trim();
}

function toTokenFromDisplay(s: string): string {
    // Only for display-ish strings coming from missionRewards.json keys.
    return normalizeNameNoPunct(s).replace(/\s+/g, "-");
}

function canonicalizeMrVariantSuffix(nodeToken: string): string {
    // node ids use "-(caches)" / "-(extra)" but drop-data tokenization produces "-caches" / "-extra"
    return String(nodeToken ?? "")
        .trim()
        .toLowerCase()
        .replace(/-\(caches\)$/i, "-caches")
        .replace(/-\(extra\)$/i, "-extra");
}

function baseNodeTokenFromVariant(nodeTokenCanonical: string): string {
    return String(nodeTokenCanonical ?? "")
        .trim()
        .toLowerCase()
        .replace(/-caches$/i, "")
        .replace(/-extra$/i, "");
}

type RotInfo = { hasA: boolean; hasB: boolean; hasC: boolean };
type MissionRewardsIndex = Record<string, Record<string, RotInfo>>;

/**
 * Tokenized lookup built from missionRewards.json keys (display-ish).
 *
 * index[planetToken][nodeToken] = {hasA,hasB,hasC} for exact node key (tokenized)
 * index[planetToken][baseNodeToken] = {hasA,hasB,hasC} for suffix-stripped base node (tokenized)
 */
const MR_INDEX: MissionRewardsIndex = (() => {
    const out: MissionRewardsIndex = Object.create(null);

    const rawJson = missionRewardsJson as unknown;
    const root: unknown = rawJson && typeof rawJson === "object" && !Array.isArray(rawJson)
        ? (rawJson as Record<string, unknown>).missionRewards ?? rawJson : rawJson;
    if (!root || typeof root !== "object" || Array.isArray(root)) return out;

    const stripNodeSuffix = (s: string): string => String(s ?? "").replace(/\s*\((Caches|Extra)\)\s*$/i, "");

    for (const [planetName, planetObj] of Object.entries(root as Record<string, unknown>)) {
        if (!planetObj || typeof planetObj !== "object") continue;

        const pTok = toTokenFromDisplay(String(planetName));
        if (!out[pTok]) out[pTok] = Object.create(null);

        for (const [nodeNameRaw, nodeObj] of Object.entries(planetObj as Record<string, unknown>)) {
            if (!nodeObj || typeof nodeObj !== "object") continue;

            const rewards = nodeObj && typeof nodeObj === "object" && !Array.isArray(nodeObj)
                ? (nodeObj as Record<string, unknown>).rewards : undefined;
            const hasA = Boolean(rewards && typeof rewards === "object" && Object.prototype.hasOwnProperty.call(rewards, "A"));
            const hasB = Boolean(rewards && typeof rewards === "object" && Object.prototype.hasOwnProperty.call(rewards, "B"));
            const hasC = Boolean(rewards && typeof rewards === "object" && Object.prototype.hasOwnProperty.call(rewards, "C"));

            const nodeTok = toTokenFromDisplay(String(nodeNameRaw));
            const baseTok = toTokenFromDisplay(stripNodeSuffix(String(nodeNameRaw)));

            const info: RotInfo = { hasA, hasB, hasC };

            out[pTok][nodeTok] = info;
            out[pTok][baseTok] = out[pTok][baseTok] ?? info;
        }
    }

    return out;
})();

/**
 * Optional explicit overrides/patches.
 * These are merged in (appended).
 */
export const STAR_CHART_NODE_TO_DROP_SOURCES: Record<string, string[]> = {
    "node:junction_earth_mars": [],
    "node:junction_saturn_uranus": []
};

function uniqStrings(xs: string[]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const x of xs) {
        const s = String(x ?? "").trim();
        if (!s) continue;
        if (seen.has(s)) continue;
        seen.add(s);
        out.push(s);
    }
    return out;
}

function dataNodeId(planetToken: string, nodeToken: string): string {
    const p = safeString(planetToken)?.toLowerCase() ?? "";
    const n = safeString(nodeToken)?.toLowerCase() ?? "";
    if (!p || !n) return "data:unknown";
    return `data:node/${p}/${n}`;
}

function dataMissionRewardId(
    planetToken: string,
    nodeToken: string,
    rotation?: "rotationa" | "rotationb" | "rotationc"
): string {
    const p = safeString(planetToken)?.toLowerCase() ?? "";
    const n = safeString(nodeToken)?.toLowerCase() ?? "";
    if (!p || !n) return "data:unknown";
    const base = `data:missionreward/${p}/${n}`;
    return rotation ? `${base}/${rotation}` : base;
}

function parseMrNodeId(nodeId: string): { planetToken: string; nodeTokenCanonical: string } | null {
    // Expected: node:mr/<planetToken>/<nodeToken...>
    // NOTE: nodes.ts uses tokenized ids already; treat them as tokens, not display strings.
    const s = String(nodeId ?? "").trim();
    if (!s.startsWith("node:mr/")) return null;

    const rest = s.slice("node:mr/".length);
    const parts = rest.split("/").filter((x) => x.length > 0);
    if (parts.length < 2) return null;

    const planetToken = String(parts[0]).trim().toLowerCase();
    const nodeTokenRaw = String(parts.slice(1).join("/")).trim().toLowerCase();

    if (!planetToken || !nodeTokenRaw) return null;

    // Convert "-(caches)" / "-(extra)" variants to drop-data token form.
    const nodeTokenCanonical = canonicalizeMrVariantSuffix(nodeTokenRaw);

    return { planetToken, nodeTokenCanonical };
}

export function getDropSourcesForStarChartNode(nodeId: string): string[] {
    const explicit = STAR_CHART_NODE_TO_DROP_SOURCES[String(nodeId)] ?? [];
    const route = Object.hasOwn(FORNAX_ROUTES, nodeId) ? FORNAX_ROUTES[nodeId] : undefined;
    if (route && route.rewardNodeId !== nodeId) {
        // Both directions use the same published standard reward pool. This
        // does not assign the base route's pickups, bounties, or event tables.
        const shared = getDropSourcesForStarChartNode(route.rewardNodeId).filter((sourceId) => sourceId.startsWith("data:missionreward/"));
        return uniqStrings([...shared, ...explicit]);
    }
    const mr = parseMrNodeId(nodeId);

    if (!mr) {
        return uniqStrings(explicit);
    }

    const { planetToken, nodeTokenCanonical } = mr;

    const out: string[] = [];

    // 1) Node source is the exact node token (including -caches/-extra)
    out.push(dataNodeId(planetToken, nodeTokenCanonical));

    const baseNodeToken = baseNodeTokenFromVariant(nodeTokenCanonical);

    // 1b) For caches nodes, also emit the data:caches/<planet>/<baseNode> source.
    // Items from warframe-items index cache drops under data:caches/... (not data:node/...-caches),
    // so the Caches tab needs this source to actually find its items.
    if (nodeTokenCanonical.endsWith("-caches")) {
        out.push(`data:caches/${planetToken}/${baseNodeToken}`);
    }

    // 2) Missionreward source and rotation sources.
    //
    // For (Extra) / Steel Path nodes: use the node-specific token so the source ID
    // matches the Steel Path bucket in dropMetaLookup (which no longer strips "(Extra)").
    //
    // For all other variants (including (Caches)): canonicalize to the base node token,
    // because missionRewards.json lists their rewards under the base node name.
    const mrToken = nodeTokenCanonical.endsWith("-extra") ? nodeTokenCanonical : baseNodeToken;

    // Only publish rotation references for a real table in this difficulty.
    const info = MR_INDEX[planetToken]?.[mrToken];
    if (info) out.push(dataMissionRewardId(planetToken, mrToken));
    if (info?.hasA) out.push(dataMissionRewardId(planetToken, mrToken, "rotationa"));
    if (info?.hasB) out.push(dataMissionRewardId(planetToken, mrToken, "rotationb"));
    if (info?.hasC) out.push(dataMissionRewardId(planetToken, mrToken, "rotationc"));

    out.push(...explicit);

    return uniqStrings(out);
}

