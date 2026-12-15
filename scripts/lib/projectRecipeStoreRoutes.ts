import { createHash } from "node:crypto";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

type RecipeIdentity = { id: string; path: string; source: string; displayName: string; raw?: unknown };

/** Project a blueprint's evidence to its exact StoreItems inventory wrapper. */
export function projectRecipeStoreRoutes(routes: AcquisitionRoute[], records: RecipeIdentity[]): AcquisitionRoute[] {
    const byPath = new Map(records.filter((r) => r.source === "items").map((r) => [r.path, r]));
    const compact = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
    const wrappers = new Map<string, { id: string; evidence: SourceEvidence }>();
    for (const record of byPath.values()) {
        if (!record.path.startsWith("/Lotus/StoreItems/Types/Recipes/") || !/Blueprint$/i.test(record.path)) continue;
        const base = byPath.get(record.path.replace("/Lotus/StoreItems/", "/Lotus/"));
        const leaf = record.path.split("/").at(-1)!;
        if (!base || compact(leaf) !== compact(record.displayName) || compact(leaf) !== compact(base.displayName)) continue;
        const raw = record.raw as { rawWfcd?: unknown; rawAlecaFrame?: unknown } | undefined;
        const evidence: SourceEvidence = {
            source: raw?.rawWfcd ? "wfcd" : raw?.rawAlecaFrame ? "alecaframe" : "public-export",
            dataset: "Tenno-Hub canonical catalog", recordPath: record.path,
            field: "exact blueprint StoreItems path correspondence", confidence: "verified",
        };
        wrappers.set(base.id, { id: record.id, evidence });
    }
    return routes.flatMap((route) => {
        const wrapper = wrappers.get(route.rewardItemId);
        if (!wrapper) return [];
        const id = "store-blueprint:" + createHash("sha256").update(JSON.stringify([route.id, wrapper.id])).digest("hex").slice(0, 24);
        return [{ ...route, id, rewardItemId: wrapper.id, evidence: [...route.evidence, wrapper.evidence] }];
    });
}
