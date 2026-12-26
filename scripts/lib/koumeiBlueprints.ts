import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { auditBlueprintRoutes, publishedBlueprintOffer } from "./auditWarframeBlueprintRoutes";
import type { OfficialRow } from "./officialDropTables";

export const koumeiBlueprints = [
    { stem: "", label: "Koumei", cost: 165 },
    { stem: "Chassis", label: "Koumei Chassis", cost: 55 },
    { stem: "Helmet", label: "Koumei Neuroptics", cost: 55 },
    { stem: "Systems", label: "Koumei Systems", cost: 55 },
] as const;

export const FATE_PEARL = "items:/Lotus/Types/Items/MiscItems/ShrineFragment";

const official: SourceEvidence = {
    source: "official",
    dataset: "Warframe Update 37: Koumei & the Five Fates",
    field: "Shrine Defense on Saya's Visions (Earth) and Offer Fate Pearls shop at Koumei's Shrine",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/37-0-0",
    confidence: "verified",
};
const wiki: SourceEvidence = {
    source: "warframe-wiki",
    dataset: "Warframe Wiki: Koumei acquisition",
    field: "Koumei blueprint drops and Fate Pearl shrine costs (165 main, 55 per component)",
    sourceUrl: "https://wiki.warframe.com/w/Koumei",
    confidence: "verified",
};
const pearlWiki: SourceEvidence = {
    source: "warframe-wiki",
    dataset: "Warframe Wiki: Fate Pearl",
    field: "Koumei's Shrine Fate Pearl checklist",
    sourceUrl: "https://wiki.warframe.com/w/Fate_Pearl",
    confidence: "verified",
};
const suffix = (id: string) => createHash("sha256").update(id).digest("hex").slice(0, 24);

export function reconcileKoumeiBlueprints(
    routes: readonly AcquisitionRoute[],
    recipes: Buffer,
    rows: readonly OfficialRow[],
    officialHash: string,
) {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<string, { resultType?: string; excludeFromMarket?: boolean }>;
    const ids = new Set<string>();
    const additions: AcquisitionRoute[] = [];
    for (const entry of koumeiBlueprints) {
        const path = "/Lotus/Types/Recipes/WarframeRecipes/Koumei" + entry.stem + "Blueprint";
        const id = "items:" + path;
        const result = entry.stem
            ? "/Lotus/Types/Recipes/WarframeRecipes/Koumei" + entry.stem + "Component"
            : "/Lotus/Powersuits/Koumei/Koumei";
        if (exported[path]?.resultType !== result || !exported[path]?.excludeFromMarket) {
            throw new Error("Review Koumei recipe: " + id);
        }
        const current = routes.filter((r) => r.rewardItemId === id);
        if (current.some((r) => !["data:node/earth/sayas-visions", "data:vendor/cetus/koumei-shrine"].includes(r.sourceId))) {
            throw new Error("Review Koumei sources: " + id);
        }
        const published = rows.filter((r) => r.sourceId === "data:node/earth/sayas-visions" && r.label === entry.label + " Blueprint");
        const mission = current.filter((r) => r.sourceId === "data:node/earth/sayas-visions");
        if (published.length !== 1 || published[0]?.gameMode !== "Shrine Defense" || published[0].rotation !== undefined
            || Math.abs(published[0].chance - 0.0409) > 1e-9 || mission.length !== 1) {
            throw new Error("Review Koumei mission drop: " + id);
        }
        ids.add(id);
        const route = mission[0]!;
        const dropEvidence: SourceEvidence = {
            source: "official",
            dataset: "Warframe official drop tables",
            recordKey: officialHash,
            field: entry.label + " Blueprint, Saya's Visions Shrine Defense",
            sourceUrl: "https://www.warframe.com/droptables",
            confidence: "verified",
        };
        additions.push(AcquisitionRouteSchema.parse({
            ...route,
            sourceKind: "mission",
            rewardAlias: { ...route.rewardAlias, value: `${entry.label} Blueprint` },
            context: { tableId: route.context.tableId, nodeId: route.sourceId, gameMode: "Shrine Defense", isEvent: false, locationLabel: "Saya's Visions, Earth" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: published[0]!.chance, semantics: "table-slot" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "quest", id: PR.ONCE_AWAKE }, { kind: "quest", id: PR.SAYA_VIGIL }],
            availability: "available",
            evidence: [
                ...route.evidence.filter((e) => e.dataset !== official.dataset && e.dataset !== dropEvidence.dataset
                    && e.field !== "One item per named published blueprint or component slot"),
                dropEvidence,
                official,
            ],
        }));
        additions.push(AcquisitionRouteSchema.parse({
            id: "route:koumei-shrine-exchange/" + suffix(id),
            rewardItemId: id,
            rewardAlias: {
                value: entry.label + " Blueprint",
                scope: "exact-source",
                sourceDataset: official.dataset,
                rationale: "Koumei's Shrine in Cetus exchanges Fate Pearls for this blueprint.",
                evidence: official,
            },
            sourceId: "data:vendor/cetus/koumei-shrine",
            sourceKind: "vendor",
            context: {
                vendorId: "data:vendor/cetus/koumei-shrine",
                locationLabel: "Koumei's Shrine, Cetus",
                variant: "Offer Fate Pearls",
            },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "known",
            inputs: [{ itemId: FATE_PEARL, count: entry.cost }],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "quest", id: PR.ONCE_AWAKE }, { kind: "quest", id: PR.SAYA_VIGIL }],
            availability: "available",
            evidence: [official, wiki, pearlWiki],
        }));
    }
    return [...routes.filter((r) => !ids.has(r.rewardItemId)), ...additions];
}

export function auditKoumeiBlueprints(
    routes: readonly AcquisitionRoute[],
    recipes: Buffer,
    rows: readonly OfficialRow[],
    officialHash: string,
) {
    auditBlueprintRoutes("Koumei", routes, koumeiBlueprints.map(({ stem }) => `items:/Lotus/Types/Recipes/WarframeRecipes/Koumei${stem}Blueprint`),
        scoped => reconcileKoumeiBlueprints(scoped, recipes, rows, officialHash),
        (expected, shipped) => expected.sourceKind === "vendor"
            ? publishedBlueprintOffer(expected, shipped, "Koumei's Shrine", { "Fate Pearl": FATE_PEARL }) : expected);
}
