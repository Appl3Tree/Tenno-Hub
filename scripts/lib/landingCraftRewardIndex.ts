import { readFileSync } from "node:fs";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { RequirementRecipe } from "../../src/domain/logic/sharedRequirementEngine";
import type { OfficialRow } from "./officialDropTables";
import { dataSourceId } from "./normalizedAcquisitionRoutes";

const prefix = "/Lotus/Types/Recipes/LandingCraftRecipes/";
const craft = [
    { name: "Xiphos", path: "Gyroscope", parent: "GyroscopeShip" },
    { name: "Scimitar", path: "BlueSky", parent: "BlueSkyShip" },
    { name: "Parallax", path: "ZarimanShip", parent: "ZarimanShip" },
    { name: "Mantis", path: "Mantys", parent: "InsectShip" },
    { name: "Nightwave", path: "NightwaveShip", parent: "NoraShip" },
];
const parts = ["Avionics", "Engines", "Fuselage"] as const;
function craftPartPaths(ship: typeof craft[number], part: typeof parts[number]) {
    const stem = ship.path === "NightwaveShip" ? "NoraShip" : ship.path;
    const suffix = ship.path === "Mantys" ? { Avionics: "StarChart", Engines: "PowerCore", Fuselage: "Exoskeleton" }[part] : part;
    const base = prefix + ship.path + "/" + stem + suffix;
    return { component: base + "Component", blueprint: base + "Blueprint" };
}
const exportUrl = "https://github.com/calamity-inc/warframe-public-export-plus/blob/770729f942d238a431d9e75df816730dfaf30c1c/ExportRecipes.json";
type ExportRecipe = { resultType: string; num: number; buildPrice: number; buildTime: number;
    consumeOnUse: boolean; ingredients: Array<{ ItemType: string; ItemCount: number }> };

export function readLandingCraftExports(): Record<string, unknown> {
    return JSON.parse(readFileSync(new URL("../../external/warframe-public-export-plus/raw/ExportRecipes.json", import.meta.url), "utf8"));
}

/** Link a published drop to the consumed blueprint, using the exported resultType. */
export function buildLandingCraftRewardIndex(raw: unknown, exports = readLandingCraftExports()) {
    const result = new Map<string, { id: string; componentId: string; evidence: SourceEvidence; enemySources: Set<string> }>();
    if (!Array.isArray(raw)) return result;
    for (const record of raw) {
        if (!record || typeof record !== "object" || typeof record.uniqueName !== "string"
            || !Array.isArray(record.parentUniqueNames) || !Array.isArray(record.drops)) continue;
        for (const ship of craft) for (const part of parts) {
            const { component, blueprint } = craftPartPaths(ship, part);
            const recipe = exports[blueprint] as ExportRecipe | undefined;
            const name = (ship.name + " " + part + " Blueprint").toLowerCase();
            if (record.uniqueName !== component || !record.parentUniqueNames.includes("/Lotus/Types/Items/Ships/" + ship.parent)
                || recipe?.resultType !== component || recipe.consumeOnUse !== true) continue;
            const drops = record.drops.filter((drop: { type?: unknown }) =>
                typeof drop?.type === "string" && drop.type.toLowerCase() === name);
            if (!drops.length) continue;
            const enemySources = new Set<string>(drops.flatMap((drop: { location?: unknown }) =>
                typeof drop.location === "string" ? [dataSourceId(["enemyDrop", drop.location])] : []));
            result.set(name, { id: "items:" + blueprint, componentId: "items:" + component, enemySources, evidence: {
                source: "public-export", dataset: "Warframe Public Export Plus: ExportRecipes.json", recordPath: blueprint,
                field: "resultType and consumeOnUse, cross-checked against WFCD drops.type", sourceUrl: exportUrl, confidence: "verified",
            } });
        }
    }
    return result;
}

export function resolveLandingCraftReward(name: string, row: OfficialRow, index: ReturnType<typeof buildLandingCraftRewardIndex>) {
    const entry = index.get(name.trim().toLowerCase());
    if (!entry) return null;
    const cache = row.section === "Missions" && row.gameMode === "Caches" && row.rotation === "C";
    const enemy = row.section === "Blueprint/Item Drops by Source" && entry.enemySources.has(row.sourceId);
    return cache || enemy ? { id: entry.id, evidence: entry.evidence } : null;
}

/** Move only explicitly named blueprint drops away from their crafted outputs. */
export function reconcileLandingCraftBlueprints(routes: AcquisitionRoute[], index: ReturnType<typeof buildLandingCraftRewardIndex>) {
    return routes.map(route => {
        if (route.sourceId === "data:nightwave/cred-offerings" && route.sourceKind === "nightwave") {
            const names: Record<string, string> = {
                NoraShipBlueprint: "Nightwave Landing Craft Blueprint",
                NoraShipAvionicsBlueprint: "Nightwave Avionics Blueprint",
                NoraShipEnginesBlueprint: "Nightwave Engines Blueprint",
                NoraShipFuselageBlueprint: "Nightwave Fuselage Blueprint",
            };
            const stem = route.rewardItemId.match(/\/NightwaveShip\/(NoraShip(?:Avionics|Engines|Fuselage)?)(?:Component|Blueprint)$/)?.[1];
            const name = stem ? names[stem + "Blueprint"] ?? names[stem] : undefined;
            if (name) {
                const itemId = route.rewardItemId.replace(/Component$/, "Blueprint");
                const evidence: SourceEvidence[] = [
                    { source: "official", dataset: "Warframe Update 43.5", recordKey: "Permanent Cred Offerings",
                        field: "permanent Nightwave landing craft blueprints", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/43-5-0", confidence: "verified" },
                    { source: "warframe-wiki", dataset: "Warframe Wiki: Nightwave Offerings", recordKey: name,
                        field: "always available, 35 Cred", sourceUrl: "https://wiki.warframe.com/w/Nightwave/Offerings", confidence: "verified" },
                ];
                return { ...route, rewardItemId: itemId, rewardAlias: { ...route.rewardAlias, value: name, sourceDataset: evidence[1]!.dataset,
                    rationale: "The permanent Cred Offering names the consumed landing craft blueprint.", evidence: evidence[1]! },
                    context: { rotation: "Nightwave Cred Offerings", availabilityWindow: "Permanent offering" },
                    quantityMin: 1, quantityMax: 1, chance: { kind: "known" as const, value: 1, semantics: "guaranteed" as const },
                    costsDisposition: "known" as const, costs: [{ currencyId: "currency:nightwave-cred", amount: 35 }],
                    prerequisitesDisposition: "known" as const, prerequisites: [{ kind: "other" as const, id: "activity_nightwave" }],
                    availability: "available" as const, evidence: [...route.evidence, ...evidence] };
            }
        }
        const entry = index.get(route.rewardAlias.value.trim().toLowerCase());
        if (!entry || route.rewardItemId !== entry.componentId) return route;
        const cache = route.sourceKind === "mission" && route.context.gameMode === "Caches" && route.context.rotation === "C";
        const enemy = route.sourceKind === "enemy" && entry.enemySources.has(route.sourceId);
        if (!cache && !enemy) return route;
        return { ...route, rewardItemId: entry.id, rewardAlias: { ...route.rewardAlias, evidence: entry.evidence },
            evidence: [...route.evidence, entry.evidence] };
    });
}

/** Attach the documented container mechanics to the exact published Mantis drops. */
export function reconcileLandingCraftContainerRoutes(routes: AcquisitionRoute[]): AcquisitionRoute[] {
    const sources: Record<string, string> = {
        "data:enemydrop/rare-orokin-storage-container": "MantysStarChartBlueprint",
        "data:enemydrop/forgotten-grineer-storage-container": "MantysPowerCoreBlueprint",
        "data:enemydrop/rare-grineer-storage-container": "MantysPowerCoreBlueprint",
        "data:enemydrop/rare-corpus-storage-container": "MantysExoskeletonBlueprint",
    };
    return routes.map(route => {
        const blueprint = sources[route.sourceId];
        if (!blueprint || route.sourceKind !== "enemy"
            || route.rewardItemId !== "items:" + prefix + "Mantys/" + blueprint
            || !route.evidence.some(e => e.source === "official" && e.recordKey === "Blueprint/Item Drops by Source")) return route;
        const evidence: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Mantis",
            recordKey: "Acquisition", field: "container blueprint drops", sourceUrl: "https://wiki.warframe.com/w/Mantis", confidence: "verified" };
        return { ...route, quantityMin: 1, quantityMax: 1, inputDisposition: "none", inputs: [],
            costsDisposition: "none", costs: [], availability: "available", evidence: [...route.evidence, evidence] };
    });
}

/** Compile the consumed component blueprints from the pinned public export. */
export function buildLandingCraftRecipes(catalog: Readonly<Record<string, unknown>>, exports = readLandingCraftExports()): RequirementRecipe[] {
    const index: RequirementRecipe[] = [];
    for (const ship of craft) for (const part of parts) {
        const { component, blueprint } = craftPartPaths(ship, part);
        const recipe = exports[blueprint] as ExportRecipe | undefined;
        if (!recipe || recipe.resultType !== component || recipe.consumeOnUse !== true || !Number.isSafeInteger(recipe.num)
            || recipe.num < 1 || !Array.isArray(recipe.ingredients) || !catalog["items:" + component] || !catalog["items:" + blueprint]) {
            throw new Error("Landing craft recipe changed: " + blueprint);
        }
        const ingredients = recipe.ingredients.map(part => {
            const itemId = "items:" + part.ItemType;
            if (!catalog[itemId] || !Number.isSafeInteger(part.ItemCount) || part.ItemCount < 1) throw new Error("Unknown landing craft ingredient: " + itemId);
            return { itemId, count: part.ItemCount };
        });
        index.push({ id: "public-export:" + blueprint, outputItemId: "items:" + component, outputQuantity: recipe.num,
            ingredients, blueprints: [{ itemId: "items:" + blueprint, count: 1, consumption: "consumed" }],
            buildCredits: recipe.buildPrice, buildTimeSeconds: recipe.buildTime });
    }
    return index;
}
