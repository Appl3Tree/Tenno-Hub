import { isDeepStrictEqual } from "node:util";
import { sha256SourceText } from "./sourceTextHash";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import snapshot from "../data/acquisition-overhaul/tenno-lab-warframe-blueprints.v1.json";
import { auditBlueprintRoutes, blueprintAuditCorpus, withBlueprintReceipt } from "./auditWarframeBlueprintRoutes";
import { readPinnedRouteEvidence } from "./verifiedPrimaryPayoutRoutes";

type Recipe = { resultType?: string; excludeFromMarket?: boolean; creditsCost?: number };
const research: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Research",
    recordKey: "revision:" + snapshot.researchRevision, field: "Tenno Lab Warframe research and replication",
    sourceUrl: "https://wiki.warframe.com/w/Research?oldid=" + snapshot.researchRevision, confidence: "verified" };

/** Replace generic Dojo projections with the specific lab and replication price. */
export function reconcileTennoLabWarframeBlueprints(routes: readonly AcquisitionRoute[], recipeBytes: Buffer) {
    const recipes = JSON.parse(recipeBytes.toString("utf8")) as Record<string, Recipe>;
    const sha = sha256SourceText(recipeBytes);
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
        const price: SourceEvidence = { source: "fandom-wiki", dataset: "Fandom archive: Tenno Lab replication",
            field: "Main blueprint replication price of " + entry.replicationCredits + " Credits",
            sourceUrl: entry.priceEvidence, locator: entry.page + " > Acquisition (Tenno Lab)",
            authorityLabel: "Fandom archive", confidence: "verified" };
        const exportEvidence: SourceEvidence = { source: "public-export", dataset: "Warframe Public Export: Tenno Lab blueprint identity",
            recordPath: entry.itemId.slice("items:".length), recordKey: sha, field: "Exact blueprint result and Market exclusion", confidence: "verified" };
        const extra: SourceEvidence[] = [{ source: "warframe-wiki", dataset: "Warframe Wiki: Research/Tenno Lab",
            recordKey: "revision:2775248", field: entry.name + " Tenno Lab blueprint replication",
            sourceUrl: "https://wiki.warframe.com/w/Research/Tenno_Lab?oldid=2775248",
            sourceRevision: "2775248", locator: "Research/Tenno Lab > Warframes",
            authorityLabel: "Warframe Wiki", confidence: "verified" }];
        if (entry.name === "Nezha Blueprint") extra.push({ source: "fandom-wiki", dataset: "Fandom archive: Nezha",
            recordKey: "revision:2661646", field: "35,000 Credits for Tenno Lab replication; 100,000 was the former Market price",
            sourceUrl: "https://warframe.fandom.com/wiki/Nezha?oldid=2661646",
            sourceRevision: "2661646", locator: "Nezha > Acquisition & Patch History (Update 19.0)",
            authorityLabel: "Fandom archive", confidence: "verified" });
        const evidence = [research, wiki, price, exportEvidence, ...extra];
        const datasets = new Set(evidence.map(e => e.dataset));
        updates.set(route.id, { ...route, sourceId: "data:clan/tenno-lab", rewardAlias: { ...route.rewardAlias, value: entry.name },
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

function pinnedModuleReceipt(title: string, revision: number, page: string, field: string): SourceEvidence | undefined {
    const module = blueprintAuditCorpus.getLuaModule("warframe_wiki", title);
    if (module?.resolvedTitle !== title || module.revid !== revision || !module.sha256
        || module.permanentUrl !== `https://wiki.warframe.com/w/${title}?oldid=${revision}`) return;
    return { source: "warframe-wiki", dataset: `Warframe Wiki: ${title}`, recordKey: module.sha256,
        sourceUrl: module.permanentUrl, sourceRevision: `revid:${revision}`, retrievedAt: module.retrievedAtUtc,
        locator: `${title}#${page}`, field, authorityLabel: "Warframe Wiki", confidence: "verified" };
}

function publishedTennoLabBlueprint(route: AcquisitionRoute, shipped: AcquisitionRoute): AcquisitionRoute {
    const entry = snapshot.entries.find(entry => entry.itemId === route.rewardItemId)!;
    const labTitle = "Module:Research/data", priceTitle = "Module:Blueprints/data";
    const lab = blueprintAuditCorpus.getParsedLuaModule<{ Research?: Record<string, { Lab?: string; ReplicationCost?: number }> }>(
        "warframe_wiki", labTitle)?.Research?.[entry.page];
    const blueprint = blueprintAuditCorpus.getParsedLuaModule<{ Suits?: Record<string, { Name?: string; BPCost?: number }> }>(
        "warframe_wiki", priceTitle)?.Suits?.[entry.page];
    const error = `Review pinned Tenno Lab replication: ${entry.itemId}`;
    // Research.Credits is a clan contribution; the player's purchase is the blueprint BPCost.
    if (lab?.Lab !== "Tenno" || blueprint?.Name !== entry.name || blueprint.BPCost !== entry.replicationCredits
        || (lab.ReplicationCost !== undefined && lab.ReplicationCost !== blueprint.BPCost)) throw new Error(error);
    const membership = pinnedModuleReceipt(labTitle, 2707762, entry.page, `${entry.name} — Tenno Lab`);
    const price = pinnedModuleReceipt(priceTitle, 2830333, entry.page, `${entry.name} — ${blueprint.BPCost.toLocaleString("en-US")} Credits (BPCost)`);
    if (!membership || !price || ![membership, price].every(proof => shipped.evidence.some(e => isDeepStrictEqual(e, proof)))) throw new Error(error);
    return { ...route, context: { vendorId: "data:clan/tenno-lab", variant: "Replicate after clan research" },
        rewardAlias: { ...route.rewardAlias, sourceDataset: membership.dataset, evidence: membership } };
}

export function auditTennoLabWarframeBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer) {
    auditBlueprintRoutes("Tenno Lab blueprint", routes, snapshot.entries.map(({ itemId }) => itemId), scoped => {
        const expected = reconcileTennoLabWarframeBlueprints(scoped, recipes);
        if (expected.length !== snapshot.entries.length + 1) throw new Error("Unexpected Tenno Lab blueprint acquisition.");
        return expected;
    }, (expected, shipped) => {
        if (expected.sourceKind === "clan") return publishedTennoLabBlueprint(expected, shipped);
        const proof = readPinnedRouteEvidence(blueprintAuditCorpus, "Nezha/Main", "Acquisition", text =>
            /^Prior to \{\{ver\|19\}\}, Nezha's main blueprint could be purchased from the \[\[Market\]\] for \{\{cc\|100,000\}\}[^\n]+$/m.exec(text)?.[0]);
        if (!proof || proof.sourceRevision !== "revid:2827549") throw new Error("Review pinned Nezha historical Market sale.");
        return withBlueprintReceipt({ ...expected, context: { vendorId: "data:market/credits", stageLabel: "Before Update 19.0",
            availabilityWindow: "Before Update 19.0" }, prerequisitesDisposition: "none", evidence: [] }, proof);
    });
}
