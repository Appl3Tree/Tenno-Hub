import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";

export const siriusOrionBlueprints = [
    { stem: "", label: "Sirius & Orion", cost: 275 },
    { stem: "Chassis", label: "Sirius & Orion Chassis", cost: 90 },
    { stem: "Helmet", label: "Sirius & Orion Neuroptics", cost: 90 },
    { stem: "Systems", label: "Sirius & Orion Systems", cost: 90 },
] as const;

export const EMERALD_TALENT = "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/AshFavor";
export const CRIMSON_TALENT = "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/GarudaFavor";

const official: SourceEvidence = {
    source: "official",
    dataset: "Warframe Update 43: Jade Shadows: Constellations",
    field: "Quest completion main blueprint, Uranus Proxima Skirmish drops, and Pontis Tower exchanges",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/43-0-0",
    confidence: "verified",
};
const wiki: SourceEvidence = {
    source: "warframe-wiki",
    dataset: "Warframe Wiki: Sirius & Orion acquisition",
    field: "Quest reward, Scoria's Angel / The Kuva Wytch drops, and Hunhow Talent costs (275 main, 90 per component)",
    sourceUrl: "https://wiki.warframe.com/w/Sirius_%26_Orion",
    confidence: "verified",
};
const missions = ["data:node/uranus/scorias-angel", "data:node/uranus/the-kuva-wytch"] as const;

export function reconcileSiriusOrionBlueprints(
    routes: readonly AcquisitionRoute[],
    recipes: Buffer,
    rows: readonly OfficialRow[],
    officialHash: string,
) {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<string, { resultType?: string; excludeFromMarket?: boolean }>;
    const updates = new Map<string, AcquisitionRoute>();
    for (const entry of siriusOrionBlueprints) {
        const path = "/Lotus/Types/Recipes/WarframeRecipes/SiriusOrion" + entry.stem + "Blueprint";
        const id = "items:" + path;
        const result = entry.stem
            ? "/Lotus/Types/Recipes/WarframeRecipes/SiriusOrion" + entry.stem + "Component"
            : "/Lotus/Powersuits/SiriusOrion/SiriusSuit";
        if (exported[path]?.resultType !== result || !exported[path]?.excludeFromMarket) {
            throw new Error("Review Sirius & Orion recipe: " + id);
        }
        const current = routes.filter((r) => r.rewardItemId === id);
        const allowed = new Set<string>([
            ...missions,
            "data:vendor/uranus-proxima/hunhow",
            ...(entry.stem ? [] : ["data:quest/jade-shadows-constellations"]),
        ]);
        if (current.some((r) => !allowed.has(r.sourceId))) {
            throw new Error("Review Sirius & Orion sources: " + id);
        }
        for (const nodeId of missions) {
            const published = rows.filter((r) => r.sourceId === nodeId && r.label === entry.label + " Blueprint");
            const matches = current.filter((r) => r.sourceId === nodeId);
            if (published.length !== 1 || Math.abs(published[0]!.chance - 0.1429) > 1e-9 || matches.length !== 1) {
                throw new Error("Review Sirius & Orion mission drop: " + id + " " + nodeId);
            }
            const route = matches[0]!;
            const dropEvidence: SourceEvidence = {
                source: "official",
                dataset: "Warframe official drop tables",
                recordKey: officialHash,
                field: entry.label + " Blueprint, Uranus Proxima Skirmish",
                sourceUrl: "https://www.warframe.com/droptables",
                confidence: "verified",
            };
            updates.set(route.id, AcquisitionRouteSchema.parse({
                ...route,
                quantityMin: 1,
                quantityMax: 1,
                chance: { kind: "known", value: published[0]!.chance, semantics: "table-slot" },
                inputDisposition: "none",
                inputs: [],
                costsDisposition: "none",
                costs: [],
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "quest", id: PR.JADE_SHADOWS_CONSTELLATIONS }],
                availability: "available",
                evidence: [
                    ...route.evidence.filter((e) => e.dataset !== dropEvidence.dataset && e.dataset !== wiki.dataset),
                    dropEvidence,
                    wiki,
                ],
            }));
        }
        const vendorRoutes = current.filter((r) => r.sourceId === "data:vendor/uranus-proxima/hunhow");
        if (vendorRoutes.length !== 2) throw new Error("Review Sirius & Orion Hunhow routes: " + id);
        for (const route of vendorRoutes) {
            const currency = route.costs[0]?.currencyId;
            if ((currency !== EMERALD_TALENT && currency !== CRIMSON_TALENT) || route.costs[0]?.amount !== entry.cost) {
                throw new Error("Review Sirius & Orion Hunhow cost: " + id);
            }
            updates.set(route.id, AcquisitionRouteSchema.parse({
                ...route,
                quantityMin: 1,
                quantityMax: 1,
                chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "none",
                inputs: [],
                costsDisposition: "known",
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "quest", id: PR.JADE_SHADOWS_CONSTELLATIONS }],
                availability: "available",
                evidence: [
                    ...route.evidence.filter((e) => e.dataset !== official.dataset && e.dataset !== wiki.dataset),
                    official,
                    wiki,
                ],
            }));
        }
        if (!entry.stem) {
            const questRoutes = current.filter((r) => r.sourceId === "data:quest/jade-shadows-constellations");
            if (questRoutes.length !== 1) throw new Error("Review Sirius & Orion quest route: " + id);
            const route = questRoutes[0]!;
            updates.set(route.id, AcquisitionRouteSchema.parse({
                ...route,
                context: { ...route.context, locationLabel: "Jade Shadows: Constellations", availabilityWindow: "First quest completion" },
                quantityMin: 1,
                quantityMax: 1,
                chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "none",
                inputs: [],
                costsDisposition: "none",
                costs: [],
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "quest", id: PR.JADE_SHADOWS }],
                availability: "available",
                evidence: [
                    ...route.evidence.filter((e) => e.dataset !== official.dataset && e.dataset !== wiki.dataset),
                    official,
                    wiki,
                ],
            }));
        }
    }
    return routes.map((r) => updates.get(r.id) ?? r);
}

export function auditSiriusOrionBlueprints(
    routes: readonly AcquisitionRoute[],
    recipes: Buffer,
    rows: readonly OfficialRow[],
    officialHash: string,
) {
    const actual = new Map(routes.map((r) => [r.id, r]));
    for (const route of reconcileSiriusOrionBlueprints(routes, recipes, rows, officialHash)) {
        if (JSON.stringify(route) !== JSON.stringify(actual.get(route.id))) {
            throw new Error("Sirius & Orion acquisition changed: " + route.rewardItemId);
        }
    }
}
