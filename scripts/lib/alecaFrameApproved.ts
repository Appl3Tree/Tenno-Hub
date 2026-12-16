import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import type { AcquisitionRoute, NormalizedFarmingData } from "../../src/domain/items/normalizedFarmingData";
import { buildLocalRelicIndex } from "../../src/domain/items/alecaFrameRelicIndex";

export const APPROVED_SNAPSHOT = "scripts/data/alecaframe-approved.v1.json.gz";

// This is a maintainer build input. The archive and personal inventory are never inputs to CI.
export async function readApprovedAlecaFrame(root: string): Promise<NormalizedFarmingData> {
    const compressed = await readFile(path.join(root, APPROVED_SNAPSHOT));
    const metadata = JSON.parse(await readFile(path.join(root, `${APPROVED_SNAPSHOT}.meta.json`), "utf8")) as {
        snapshotSha256: string; archiveSha256: string; redistribution: string;
    };
    if (metadata.redistribution !== "written-permission-confirmed-by-maintainer"
        || createHash("sha256").update(compressed).digest("hex") !== metadata.snapshotSha256) {
        throw new Error("The approved AlecaFrame snapshot does not match its permission and checksum record.");
    }
    const data = JSON.parse(gunzipSync(compressed).toString("utf8")) as NormalizedFarmingData;
    if (data.schemaVersion !== 2 || !data.items?.length || !data.recipes?.length || !data.acquisitionRoutes?.length
        || !data.sources?.length || data.sources.some((source) => source.source !== "alecaframe"
            || source.licenseDisposition !== "permitted" || source.sha256 !== metadata.archiveSha256)) {
        throw new Error("The approved AlecaFrame build input is missing or invalid. Restore it or run the maintainer refresh.");
    }
    return data;
}

export function encodeApprovedAlecaFrame(data: NormalizedFarmingData): Buffer {
    return gzipSync(JSON.stringify({
        ...data,
        sources: data.sources.map((source) => ({ ...source, licenseDisposition: "permitted" })),
    }), { level: 9 });
}

export function canonicalAlecaFrameSourceId(route: AcquisitionRoute): string {
    if (route.sourceId.startsWith("data:node/")) return route.sourceId;
    const relic = route.sourceKind === "relic" && route.context.baseRelicId
        ? route.context.variant?.match(/^(Lith|Meso|Neo|Axi)\s+([A-Za-z0-9]+)\b/i) : null;
    if (relic) return `data:relic/${relic[1]!.toLowerCase()}/${relic[2]!.toLowerCase()}`;
    const tail = route.sourceId.replace(/^alecaframe:/i, "").toLowerCase().replace(/[^a-z0-9._/-]+/g, "-");
    return `data:alecaframe-${tail || "unknown"}`;
}

export function projectApprovedAlecaFrame(data: NormalizedFarmingData, routes: AcquisitionRoute[]) {
    const items = data.items.map(({ catalogId, lotusPath, displayName, kind, categories, aliases, evidence }) => ({
        catalogId, lotusPath, displayName, kind, categories,
        aliases: [...new Set(aliases.map((alias) => alias.value))],
        source: "alecaframe" as const,
        evidence: [...new Set(evidence.map(({ dataset, field }) => JSON.stringify([dataset, field ?? null])))].map((entry) => JSON.parse(entry) as [string, string | null]),
    }));
    const sources: Record<string, { id: string; label: string; type: "drop" | "crafting" | "vendor" | "other" }> = {};
    for (const route of routes) {
        const id = route.sourceId;
        if (sources[id]) continue;
        const label = route.context.locationLabel ?? route.context.variant ?? route.context.vendorId
            ?? route.sourceKind.replace(/-/g, " ");
        sources[id] = { id, label, type: route.sourceKind === "vendor" || route.sourceKind === "market" ? "vendor"
            : route.sourceKind === "crafting" ? "crafting" : "drop" };
    }
    return {
        items,
        recipes: data.recipes,
        relics: buildLocalRelicIndex(data.items, data.acquisitionRoutes),
        sources: Object.fromEntries(Object.entries(sources).sort(([a], [b]) => a.localeCompare(b))),
    };
}
