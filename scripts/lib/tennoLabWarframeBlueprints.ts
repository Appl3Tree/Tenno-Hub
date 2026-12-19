import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import snapshot from "../data/acquisition-overhaul/tenno-lab-warframe-blueprints.v1.json";

type Recipe = { resultType?: string; excludeFromMarket?: boolean; creditsCost?: number };
const research: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Research",
    recordKey: "revision:" + snapshot.researchRevision, field: "Tenno Lab Warframe research and replication",
    sourceUrl: "https://wiki.warframe.com/w/Research?oldid=" + snapshot.researchRevision, confidence: "verified" };

/** Replace generic Dojo projections with the specific lab and replication price. */
export function reconcileTennoLabWarframeBlueprints(routes: readonly AcquisitionRoute[], recipeBytes: Buffer) {
    const recipes = JSON.parse(recipeBytes.toString("utf8")) as Record<string, Recipe>;
    const sha = createHash("sha256").update(recipeBytes).digest("hex");
    if (snapshot.schemaVersion !== 1 || snapshot.entries.length !== 5) throw new Error("Review Tenno Lab blueprint cohort.");
    const updates = new Map<string, AcquisitionRoute>(), additions: AcquisitionRoute[] = [];
    for (const entry of snapshot.entries) {
        const recipe = recipes[entry.itemId.slice("items:".length)];
        const matches = routes.filter(r => r.rewardItemId === entry.itemId && r.sourceKind === "clan");
        const route = matches[0];
        if (!route || matches.length !== 1 || !["data:dojo/research", "data:clan/tenno-lab"].includes(route.sourceId)
            || recipe?.resultType !== entry.result || recipe.excludeFromMarket !== true
            || (entry.name !== "Nezha Blueprint" && recipe.creditsCost !== entry.replicationCredits)
            || (entry.name === "Nezha Blueprint" && recipe.creditsCost !== 100000))
            throw new Error("Review Tenno Lab blueprint: " + entry.itemId);
        const wiki: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Tenno Lab Warframe blueprint",
            recordKey: "revision:" + entry.revision, field: "Exact main blueprint researched in the Tenno Lab",
            sourceUrl: "https://wiki.warframe.com/w/" + entry.page + "?oldid=" + entry.revision, confidence: "verified" };
        const price: SourceEvidence = { source: "maintainer", dataset: "Warplan Tool: Tenno Lab replication",
            field: "Main blueprint replication price of " + entry.replicationCredits + " Credits",
            sourceUrl: entry.priceEvidence, confidence: "inferred" };
        const exportEvidence: SourceEvidence = { source: "public-export", dataset: "Warframe Public Export: Tenno Lab blueprint identity",
            recordPath: entry.itemId.slice("items:".length), recordKey: sha, field: "Exact blueprint result and Market exclusion", confidence: "verified" };
        const extra: SourceEvidence[] = entry.name === "Volt Blueprint" ? [{ source: "official", dataset: "Warframe: How to Earn Volt",
            field: "Volt blueprints are replicated in the Tenno Lab", sourceUrl: "https://www.warframe.com/en/news/como-obtener-a-volt-en-warframe", confidence: "verified" }] : [];
        if (entry.name === "Nezha Blueprint") extra.push({ source: "warframe-wiki", dataset: "Warframe Wiki Japan: Nezha",
            field: "35,000 Credits for Tenno Lab replication; 100,000 was the former Market price",
            sourceUrl: "https://wikiwiki.jp/warframe/NEZHA", confidence: "verified" });
        const evidence = [research, wiki, price, exportEvidence, ...extra];
        const datasets = new Set(evidence.map(e => e.dataset));
        updates.set(route.id, { ...route, sourceId: "data:clan/tenno-lab",
            context: { locationLabel: "Tenno Lab, Clan Dojo", variant: "Replicate after the clan researches this blueprint" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none", inputs: [], costsDisposition: "known", costs: [{ currencyId: "currency:credits", amount: entry.replicationCredits }],
            prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: "system_clan_dojo_access" },
                { kind: "clan-research", id: "clan_research_" + entry.page.toLowerCase() }],
            availability: "available", evidence: [...route.evidence.filter(e => !datasets.has(e.dataset)), ...evidence] });
        if (entry.name === "Nezha Blueprint") {
            const historical: SourceEvidence = { ...wiki, dataset: "Warframe Wiki: Nezha historical Market",
                field: "Nezha main blueprint formerly sold for 100,000 Credits before Update 19" };
            additions.push(AcquisitionRouteSchema.parse({ id: "route:nezha-legacy-market-blueprint",
                rewardItemId: entry.itemId, rewardAlias: { value: entry.name, scope: "exact-source", sourceDataset: historical.dataset,
                    rationale: "The Wiki documents the former Market sale of the main blueprint.", evidence: historical },
                sourceId: "data:market/credits", sourceKind: "market", context: { vendorId: "data:market/credits", isEvent: true,
                    availabilityWindow: "Before Update 19.0" }, quantityMin: 1, quantityMax: 1,
                chance: { kind: "known", value: 1, semantics: "guaranteed" }, inputDisposition: "none", inputs: [],
                costsDisposition: "known", costs: [{ currencyId: "currency:credits", amount: 100000 }],
                prerequisitesDisposition: "known", prerequisites: [], availability: "retired", evidence: [historical] }));
        }
    }
    return [...routes.filter(r => r.id !== "route:nezha-legacy-market-blueprint").map(r => updates.get(r.id) ?? r), ...additions];
}

export function auditTennoLabWarframeBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer) {
    const expected = reconcileTennoLabWarframeBlueprints(routes, recipes), actual = new Map(routes.map(r => [r.id, r]));
    for (const route of expected) if (JSON.stringify(route) !== JSON.stringify(actual.get(route.id)))
        throw new Error("Tenno Lab blueprint acquisition changed: " + route.rewardItemId);
}
