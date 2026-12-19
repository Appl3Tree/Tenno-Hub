import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import snapshot from "../data/acquisition-overhaul/daily-tribute-weapon-blueprints.v1.json";

type Recipe = { resultType?: string; creditsCost?: number; excludeFromMarket?: boolean };
type Weapon = { productCategory?: string; variantType?: string };
const wiki: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Daily Tribute blueprint eligibility",
    recordKey: "revision:" + snapshot.wikiRevision, field: "Random unmastered Market weapon blueprint eligibility",
    sourceUrl: "https://wiki.warframe.com/w/Daily_Tribute?oldid=" + snapshot.wikiRevision, confidence: "verified" };

/** Eligible blueprints can be selected on a non-milestone login. Individual weights are unpublished. */
export function buildDailyTributeWeaponBlueprints(routes: readonly AcquisitionRoute[], recipeBytes: Buffer, weaponBytes: Buffer) {
    const recipes = JSON.parse(recipeBytes.toString("utf8")) as Record<string, Recipe>;
    const weapons = JSON.parse(weaponBytes.toString("utf8")) as Record<string, Weapon>;
    if (snapshot.schemaVersion !== 1 || snapshot.entries.length !== 135) throw new Error("Review Daily Tribute weapon pool.");
    return snapshot.entries.map(entry => {
        const recipe = recipes[entry.itemId.slice("items:".length)], weapon = weapons[entry.result];
        const market = routes.filter(r => r.rewardItemId === entry.itemId && r.sourceId === "data:market/credits");
        if (recipe?.resultType !== entry.result || !recipe.creditsCost || recipe.excludeFromMarket
            || weapon?.variantType !== "VT_NORMAL" || !["Melee", "Pistols", "LongGuns", "SpaceGuns", "SpaceMelee"].includes(weapon.productCategory ?? "")
            || market.length !== 1 || market[0]?.availability !== "available")
            throw new Error("Review Daily Tribute blueprint eligibility: " + entry.itemId);
        const marketEvidence = market[0]!.evidence.filter(e => e.source === "public-export" && e.dataset === "Warframe Public Export: ExportRecipes");
        if (!marketEvidence.length) throw new Error("Missing Market recipe evidence: " + entry.itemId);
        return AcquisitionRouteSchema.parse({
            id: "route:daily-tribute-weapon-blueprint/" + createHash("sha256").update(entry.itemId).digest("hex").slice(0, 24),
            rewardItemId: entry.itemId, sourceId: "data:system/daily-tribute", sourceKind: "other",
            rewardAlias: { value: entry.name, scope: "exact-source", sourceDataset: wiki.dataset,
                rationale: "The exact Market blueprint is eligible for the random Daily Tribute weapon pool.", evidence: wiki },
            context: { locationLabel: "Daily Tribute", availabilityWindow: "Random non-milestone login",
                variant: "Weapon not fully mastered; selected from eligible Market blueprints" },
            quantityMin: 1, quantityMax: 1,
            chance: { kind: "unknown", reasonCode: "not-published", reason: "Individual blueprint selection probability is unpublished." },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "known", prerequisites: [], availability: "available", evidence: [wiki, ...marketEvidence.map(e => ({ ...e, dataset: "Warframe Public Export: Daily Tribute eligibility recipes",
                field: "Market blueprint eligibility" }))],
        });
    });
}

export function auditDailyTributeWeaponBlueprints(routes: readonly AcquisitionRoute[], recipeBytes: Buffer, weaponBytes: Buffer) {
    const expected = buildDailyTributeWeaponBlueprints(routes, recipeBytes, weaponBytes);
    for (const route of expected) {
        const matches = routes.filter(r => r.id === route.id);
        if (matches.length !== 1 || JSON.stringify(matches[0]) !== JSON.stringify(route))
            throw new Error("Daily Tribute blueprint route changed: " + route.rewardItemId);
    }
}
