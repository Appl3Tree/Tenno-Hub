import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { SY } from "../../src/domain/ids/syndicateIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { auditBlueprintRoutes, publishedBlueprintOffer } from "./auditWarframeBlueprintRoutes";
import type { OfficialRow } from "./officialDropTables";

export const templeBlueprints = [
    { stem: "", label: "Temple", cost: 195 },
    { stem: "Chassis", label: "Temple Chassis", cost: 65 },
    { stem: "Helmet", label: "Temple Neuroptics", cost: 65 },
    { stem: "Systems", label: "Temple Systems", cost: 65 },
] as const;

export const BEATING_HEARTSTRINGS = "items:/Lotus/Types/Gameplay/1999Wf/Resources/1999ResourceDefense";

const rotationChances: Record<string, number> = {
    A: 0.0097,
    B: 0.0198,
    C: 0.0423,
};

const official: SourceEvidence = {
    source: "official",
    dataset: "Warframe Update 38.5: Techrot Encore",
    field: "Stage Defense at Solstice Square (Höllvania) and Flare Varleon Beating Heartstrings shop",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/38-5-0",
    confidence: "verified",
};
const wiki: SourceEvidence = {
    source: "warframe-wiki",
    dataset: "Warframe Wiki: Temple acquisition",
    field: "Solstice Square rotations and Flare Varleon Beating Heartstrings prices (195 main, 65 per component)",
    sourceUrl: "https://wiki.warframe.com/w/Temple",
    confidence: "verified",
};
const heartstringsWiki: SourceEvidence = {
    source: "warframe-wiki",
    dataset: "Warframe Wiki: Beating Heartstrings",
    field: "Flare Varleon blueprint checklist",
    sourceUrl: "https://wiki.warframe.com/w/Beating_Heartstrings",
    confidence: "verified",
};
const suffix = (id: string) => createHash("sha256").update(id).digest("hex").slice(0, 24);

export function reconcileTempleBlueprints(
    routes: readonly AcquisitionRoute[],
    recipes: Buffer,
    rows: readonly OfficialRow[],
    officialHash: string,
) {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<string, { resultType?: string; excludeFromMarket?: boolean }>;
    const ids = new Set<string>();
    const additions: AcquisitionRoute[] = [];
    for (const entry of templeBlueprints) {
        const path = "/Lotus/Types/Recipes/WarframeRecipes/Temple" + entry.stem + "Blueprint";
        const id = "items:" + path;
        const result = entry.stem
            ? "/Lotus/Types/Recipes/WarframeRecipes/Temple" + entry.stem + "Component"
            : "/Lotus/Powersuits/Temple/Temple";
        if (exported[path]?.resultType !== result || !exported[path]?.excludeFromMarket) {
            throw new Error("Review Temple recipe: " + id);
        }
        const current = routes.filter((r) => r.rewardItemId === id);
        if (current.some((r) => !["data:node/hollvania/solstice-square", "data:vendor/hollvania/flare"].includes(r.sourceId))) {
            throw new Error("Review Temple sources: " + id);
        }
        ids.add(id);
        for (const rotation of ["A", "B", "C"] as const) {
            const expectedChance = rotationChances[rotation]!;
            const published = rows.filter((r) => r.sourceId === "data:node/hollvania/solstice-square"
                && r.label === entry.label + " Blueprint" && r.rotation === rotation);
            const matches = current.filter((r) => r.sourceId === "data:node/hollvania/solstice-square" && r.context.rotation === rotation);
            if (published.length !== 1 || Math.abs(published[0]!.chance - expectedChance) > 1e-6 || matches.length !== 1) {
                throw new Error("Review Temple Stage Defense drop: " + id + " rot " + rotation);
            }
            const route = matches[0]!;
            const dropEvidence: SourceEvidence = {
                source: "official",
                dataset: "Warframe official drop tables",
                recordKey: officialHash,
                field: `${entry.label} Blueprint, Solstice Square Rotation ${rotation}`,
                sourceUrl: "https://www.warframe.com/droptables",
                confidence: "verified",
            };
            additions.push(AcquisitionRouteSchema.parse({
                ...route,
                sourceKind: "mission",
                rewardAlias: { ...route.rewardAlias, value: `${entry.label} Blueprint` },
                context: { tableId: route.context.tableId, nodeId: route.sourceId, rotation, gameMode: "Stage Defense", isEvent: false, locationLabel: "Solstice Square, Höllvania" },
                quantityMin: 1,
                quantityMax: 1,
                chance: { kind: "known", value: published[0]!.chance, semantics: "table-slot" },
                inputDisposition: "none",
                inputs: [],
                costsDisposition: "none",
                costs: [],
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "quest", id: PR.THE_HEX }],
                availability: "available",
                evidence: [
                    ...route.evidence.filter((e) => e.dataset !== official.dataset && e.dataset !== dropEvidence.dataset
                        && e.field !== "One item per named published blueprint or component slot"),
                    dropEvidence,
                    official,
                ],
            }));
        }
        additions.push(AcquisitionRouteSchema.parse({
            id: "route:flare-temple-exchange/" + suffix(id),
            rewardItemId: id,
            rewardAlias: {
                value: entry.label + " Blueprint",
                scope: "exact-source",
                sourceDataset: official.dataset,
                rationale: "Flare Varleon in Höllvania Central Mall exchanges Beating Heartstrings for this blueprint.",
                evidence: official,
            },
            sourceId: "data:vendor/hollvania/flare",
            sourceKind: "vendor",
            context: {
                vendorId: "data:vendor/hollvania/flare",
                locationLabel: "Flare Varleon, Höllvania Central Mall",
                variant: "Exchange Beating Heartstrings",
            },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "known",
            inputs: [{ itemId: BEATING_HEARTSTRINGS, count: entry.cost }],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "quest", id: PR.THE_HEX }, { kind: "syndicate-rank", id: SY.THE_HEX, minimum: 5 }],
            availability: "available",
            evidence: [official, wiki, heartstringsWiki],
        }));
    }
    return [...routes.filter((r) => !ids.has(r.rewardItemId)), ...additions];
}

export function auditTempleBlueprints(
    routes: readonly AcquisitionRoute[],
    recipes: Buffer,
    rows: readonly OfficialRow[],
    officialHash: string,
) {
    auditBlueprintRoutes("Temple", routes, templeBlueprints.map(({ stem }) => `items:/Lotus/Types/Recipes/WarframeRecipes/Temple${stem}Blueprint`),
        scoped => reconcileTempleBlueprints(scoped, recipes, rows, officialHash),
        (expected, shipped) => expected.sourceKind === "vendor"
            ? publishedBlueprintOffer(expected, shipped, "Flare", { "Beating Heartstrings": BEATING_HEARTSTRINGS }) : expected);
}
