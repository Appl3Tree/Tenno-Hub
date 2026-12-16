import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

/** Special frame acquisition methods documented by Digital Extremes and the Wiki. */
export function buildSpecialWarframeRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const routes: AcquisitionRoute[] = [];
    const official = (version: number, field: string) => ({
        source: "official" as const, dataset: `Warframe Update ${version}`, field,
        sourceUrl: `https://www.warframe.com/en/patch-notes/pc/${version}-0-0`, confidence: "verified" as const,
    });
    const add = (itemId: string, sourceId: string, sourceKind: "mission" | "vendor" | "quest",
        evidence: SourceEvidence, details: Partial<AcquisitionRoute> = {}) => {
        if (!catalog[itemId]) return;
        const key = `${itemId}|${sourceId}|${JSON.stringify(details.context ?? {})}|${JSON.stringify(details.inputs ?? [])}`;
        routes.push(AcquisitionRouteSchema.parse({
            id: `route:special-frame/${createHash("sha256").update(key).digest("hex").slice(0, 24)}`,
            rewardItemId: itemId, rewardAlias: { value: itemId.split("/").pop()!, scope: "exact-source",
                sourceDataset: evidence.dataset, rationale: "Exact component blueprint identity for the named Warframe.", evidence },
            sourceId, sourceKind, context: {}, quantityMin: 1, quantityMax: 1,
            chance: { kind: "unknown", reason: "The source does not specify the reward probability." },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "known", prerequisites: [], availability: "available", evidence: [evidence], ...details,
        }));
    };
    const bry = "items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/Brysko";
    for (const [part, hub, source] of [
        ["Helmet", "Lastbloom Lounge", "data:bounty/tau/lastbloom-lounge"],
        ["Systems", "Manifold 90-BF", "data:bounty/tau/manifold-90bf"],
        ["Chassis", "Elder Rustgarden", "data:bounty/tau/elder-rustgarden"],
    ] as const) {
        add(bry + part + "Blueprint", source, "mission", official(45, `Brysko: ${hub} bounty`),
            { context: { locationLabel: hub, gameMode: "Fornax Bounty" } });
    }
    for (const suffix of ["Blueprint", "HelmetBlueprint", "SystemsBlueprint", "ChassisBlueprint"]) {
        add(bry + suffix, "data:vendor/tau/takkatamma", "vendor", official(45, "Brysko: Takkatamma offerings"),
            { context: { vendorId: "takkatamma", locationLabel: "Lastbloom Lounge" },
                chance: { kind: "known", value: 1, semantics: "guaranteed" }, costsDisposition: "unknown",
                prerequisitesDisposition: "partially-known" });
    }
    add("items:/Lotus/Types/Recipes/WarframeRecipes/SiriusOrionBlueprint", "data:quest/jade-shadows-constellations", "quest",
        official(43, "Sirius & Orion quest acquisition"),
        { chance: { kind: "known", value: 1, semantics: "guaranteed" }, prerequisitesDisposition: "known" });
    const currencies = [
        "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/AshFavor",
        "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/GarudaFavor",
    ];
    for (const suffix of ["Blueprint", "ChassisBlueprint", "HelmetBlueprint", "SystemsBlueprint"]) {
        for (const currency of currencies) {
            if (!catalog[currency]) continue;
            add("items:/Lotus/Types/Recipes/WarframeRecipes/SiriusOrion" + suffix,
                "data:vendor/uranus-proxima/hunhow", "vendor", { source: "warframe-wiki", dataset: "Warframe Wiki: Hunhow",
                    field: "Sirius & Orion blueprint offerings and Talent costs", sourceUrl: "https://wiki.warframe.com/w/Hunhow", confidence: "verified" },
                { context: { vendorId: "hunhow", variant: currency.split("/").pop()! },
                    chance: { kind: "known", value: 1, semantics: "guaranteed" }, inputDisposition: "known",
                    inputs: [{ itemId: currency, count: suffix === "Blueprint" ? 275 : 90 }] });
        }
    }
    return routes;
}
