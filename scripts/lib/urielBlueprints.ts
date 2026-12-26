import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { auditBlueprintRoutes, blueprintAuditCorpus, publishedBlueprintOffer, withBlueprintReceipt } from "./auditWarframeBlueprintRoutes";
import { readPinnedRouteEvidence } from "./verifiedPrimaryPayoutRoutes";
import type { OfficialRow } from "./officialDropTables";

export const urielBlueprints = [
    { stem: "", label: "Uriel", cost: 75, dropsFromBoss: false },
    { stem: "Chassis", label: "Uriel Chassis", cost: 25, dropsFromBoss: true },
    { stem: "Helmet", label: "Uriel Neuroptics", cost: 25, dropsFromBoss: true },
    { stem: "Systems", label: "Uriel Systems", cost: 25, dropsFromBoss: true },
] as const;

export const MAPHICA = "items:/Lotus/Types/Gameplay/Tau/Resources/CoHResourceRareItem";

const official: SourceEvidence = {
    source: "official",
    dataset: "Warframe Update 41: The Old Peace",
    field: "The Old Peace quest main blueprint, The Descendia Roathe boss component drops, and Roathe Maphica exchange",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/41-0-0",
    confidence: "verified",
};
const wiki: SourceEvidence = {
    source: "warframe-wiki",
    dataset: "Warframe Wiki: Uriel acquisition",
    field: "The Old Peace quest reward, Roathe's Oblivion Infernium 21 drops, and Roathe Maphica prices (75 main, 25 per component)",
    sourceUrl: "https://wiki.warframe.com/w/Uriel",
    confidence: "verified",
};
const maphicaWiki: SourceEvidence = {
    source: "warframe-wiki",
    dataset: "Warframe Wiki: Maphica",
    field: "Roathe blueprint Maphica checklist",
    sourceUrl: "https://wiki.warframe.com/w/Maphica",
    confidence: "verified",
};
const suffix = (id: string) => createHash("sha256").update(id).digest("hex").slice(0, 24);

export function reconcileUrielBlueprints(
    routes: readonly AcquisitionRoute[],
    recipes: Buffer,
    rows: readonly OfficialRow[],
    officialHash: string,
) {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<string, { resultType?: string; excludeFromMarket?: boolean }>;
    const ids = new Set<string>();
    const additions: AcquisitionRoute[] = [];
    for (const entry of urielBlueprints) {
        const path = "/Lotus/Types/Recipes/WarframeRecipes/Uriel" + entry.stem + "Blueprint";
        const id = "items:" + path;
        const result = entry.stem
            ? "/Lotus/Types/Recipes/WarframeRecipes/Uriel" + entry.stem + "Component"
            : "/Lotus/Powersuits/DemonFrame/DemonFrame";
        if (exported[path]?.resultType !== result || !exported[path]?.excludeFromMarket) {
            throw new Error("Review Uriel recipe: " + id);
        }
        const current = routes.filter((r) => r.rewardItemId === id);
        const allowed = new Set<string>([
            "data:vendor/roathe/la-cathedrale",
            ...(entry.dropsFromBoss ? ["data:transient/the-descendia-roathe"] : ["data:quest/the-old-peace"]),
        ]);
        if (current.some((r) => !allowed.has(r.sourceId))) {
            throw new Error("Review Uriel sources: " + id);
        }
        ids.add(id);
        const rewardAlias = {
            value: entry.label + " Blueprint",
            scope: "exact-source" as const,
            sourceDataset: official.dataset,
            rationale: "The Old Peace quest, The Descendia Roathe encounter, and Roathe's Maphica exchange identify this blueprint.",
            evidence: official,
        };
        if (entry.dropsFromBoss) {
            const published = rows.filter((r) => r.sourceId === "data:transient/the-descendia-roathe"
                && r.label === entry.label + " Blueprint");
            const matches = current.filter((r) => r.sourceId === "data:transient/the-descendia-roathe");
            if (published.length !== 1 || Math.abs(published[0]!.chance - 0.125) > 1e-9 || matches.length !== 1) {
                throw new Error("Review Uriel Descendia boss drop: " + id);
            }
            const route = matches[0]!;
            const dropEvidence: SourceEvidence = {
                source: "official",
                dataset: "Warframe official drop tables",
                recordKey: officialHash,
                field: `${entry.label} Blueprint, The Descendia (Roathe / Infernium 21)`,
                sourceUrl: "https://www.warframe.com/droptables",
                confidence: "verified",
            };
            additions.push(AcquisitionRouteSchema.parse({
                ...route,
                sourceKind: "mission",
                rewardAlias: { ...route.rewardAlias, value: `${entry.label} Blueprint` },
                context: {
                    ...route.context,
                    gameMode: "The Descendia",
                    stageLabel: "Defeat Roathe on Infernium 21",
                    isEvent: false,
                    locationLabel: "The Descendia (Dark Refractory)",
                },
                quantityMin: 1,
                quantityMax: 1,
                chance: { kind: "known", value: published[0]!.chance, semantics: "table-slot" },
                inputDisposition: "none",
                inputs: [],
                costsDisposition: "none",
                costs: [],
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "quest", id: PR.THE_OLD_PEACE }],
                availability: "available",
                evidence: [
                    ...route.evidence.filter((e) => e.dataset !== official.dataset && e.dataset !== dropEvidence.dataset
                        && e.field !== "One item per named published blueprint or component slot"),
                    dropEvidence,
                    official,
                ],
            }));
        } else {
            additions.push(AcquisitionRouteSchema.parse({
                id: "route:uriel-old-peace-quest/" + suffix(id),
                rewardItemId: id,
                rewardAlias,
                sourceId: "data:quest/the-old-peace",
                sourceKind: "quest",
                context: { locationLabel: "The Old Peace", availabilityWindow: "First quest completion" },
                quantityMin: 1,
                quantityMax: 1,
                chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "none",
                inputs: [],
                costsDisposition: "none",
                costs: [],
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "quest", id: PR.THE_LOTUS_EATERS }],
                availability: "available",
                evidence: [official, wiki],
            }));
        }
        additions.push(AcquisitionRouteSchema.parse({
            id: "route:roathe-uriel-exchange/" + suffix(id),
            rewardItemId: id,
            rewardAlias,
            sourceId: "data:vendor/roathe/la-cathedrale",
            sourceKind: "vendor",
            context: {
                vendorId: "data:vendor/roathe/la-cathedrale",
                locationLabel: "Roathe, La Cathédrale (Sanctum Anatomica)",
                variant: "Exchange Maphica",
            },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "known",
            inputs: [{ itemId: MAPHICA, count: entry.cost }],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "quest", id: PR.THE_OLD_PEACE }],
            availability: "available",
            evidence: [official, wiki, maphicaWiki],
        }));
    }
    return [...routes.filter((r) => !ids.has(r.rewardItemId)), ...additions];
}

export function auditUrielBlueprints(
    routes: readonly AcquisitionRoute[],
    recipes: Buffer,
    rows: readonly OfficialRow[],
    officialHash: string,
) {
    auditBlueprintRoutes("Uriel", routes, urielBlueprints.map(({ stem }) => `items:/Lotus/Types/Recipes/WarframeRecipes/Uriel${stem}Blueprint`),
        scoped => reconcileUrielBlueprints(scoped, recipes, rows, officialHash), (expected, shipped) => {
            if (expected.sourceKind === "vendor") return publishedBlueprintOffer(expected, shipped, "Roathe", { Maphica: MAPHICA });
            if (expected.sourceKind === "mission") return { ...expected, repeatability: "repeatable", context: {
                tableId: "transientRewards/The Descendia: Roathe/flat", gameMode: "The Descendia",
                stageLabel: "Defeat Roathe on Infernium 21", isEvent: false,
            } };
            const proof = readPinnedRouteEvidence(blueprintAuditCorpus, "The Old Peace", "Walkthrough > Retribution", text =>
                /^The quest concludes with an inbox message from the Lotus, which awards the \{\{WF\|Uriel\}\} main blueprint,[^\n]+$/m.exec(text)?.[0]);
            if (!proof || proof.sourceRevision !== "revid:2826665") throw new Error("Review pinned Old Peace blueprint reward.");
            return withBlueprintReceipt({ ...expected, context: { ...expected.context, stageLabel: "Quest completion inbox" }, repeatability: "one-time" }, proof);
        });
}
