import { createHash } from "node:crypto";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import snapshot from "../data/acquisition-overhaul/credit-blueprint-certifications.v1.json";
import research from "../data/acquisition-overhaul/credit-weapon-blueprint-review-queue.v1.json";
import exceptions from "../data/acquisition-overhaul/credit-weapon-blueprint-exceptions.v1.json";

type Recipe = { creditsCost?: number; excludeFromMarket?: boolean; resultType?: string; consumeOnUse?: boolean; tradable?: boolean };

/** Record exact Market blueprint purchases and reusable blueprint identity. */
export function reconcileCreditBlueprintCertifications(routes: readonly AcquisitionRoute[], bytes: Buffer) {
    const recipes = JSON.parse(bytes.toString("utf8")) as Record<string, Recipe>;
    const sha = createHash("sha256").update(bytes).digest("hex");
    const updates = new Map<string, AcquisitionRoute>();
    const weaponEvidence = new Map(research.entries.map(e => [e.itemId, e]));
    const exceptionEvidence = new Map(exceptions.entries.map(e => [e.itemId, e]));
    if (snapshot.schemaVersion !== 1 || new Set(snapshot.entries.map(e => e.itemId)).size !== snapshot.entries.length) throw new Error("Review credit blueprint batch.");
    for (const entry of snapshot.entries) {
        const path = entry.itemId.slice("items:".length), recipe = recipes[path];
        const matches = routes.filter(r => r.rewardItemId === entry.itemId && !r.id.startsWith("route:daily-tribute-weapon-blueprint/"));
        const multiSources = "multiSources" in entry ? entry.multiSources : undefined;
        const route = matches.find(r => r.sourceId === "data:market/credits");
        if (multiSources && (JSON.stringify(matches.map(r => r.sourceId).sort()) !== JSON.stringify(multiSources)
            || matches.filter(r => r !== route).some(r => !r.evidence.some(e => e.source === "official"
                && ["Warframe Update 39: Junction completion rewards", "Warframe Hotfix 36.0.5", "Digital Extremes published drop tables"].includes(e.dataset)))))
            throw new Error("Review additional blueprint sources: " + entry.itemId);
        const consumed = "consumed" in entry && entry.consumed === true;
        if (consumed) {
            const proof = weaponEvidence.get(entry.itemId);
            const exception = "exceptionReviewed" in entry && entry.exceptionReviewed ? exceptionEvidence.get(entry.itemId) : undefined;
            if ("exceptionReviewed" in entry && entry.exceptionReviewed && (!exception || exception.revision !== entry.revision
                || exception.result !== entry.result || exception.price !== entry.price || !/\[\[market\]\]/i.test(exception.excerpt)
                || !/purchased/i.test(exception.excerpt))) throw new Error("Review exceptional blueprint evidence: " + entry.itemId);
            const title = entry.page.replaceAll("_", " ");
            const lines = proof?.acquisitionExcerpt?.split("\n").map(l => l.trim()).filter(Boolean) ?? [];
            if (!proof || (!multiSources && !exception && (!["certified", "ready for review"].includes(proof.status) || !proof.structuralCheck))
                || proof.revision !== entry.revision || proof.wikiTitle !== title || proof.result !== entry.result
                || proof.price !== entry.price || (exception ? false : multiSources ? !proof.acquisitionExcerpt?.includes("[[Market]]")
                    : lines[0] !== "The " + title + "'s blueprint can be purchased from the [[Market]].")
                || (!exception && !proof.acquisitionExcerpt?.includes("{{BuildAutomatic|type=Weapon}}")) || recipe?.tradable !== false)
                throw new Error("Review pinned weapon blueprint evidence: " + entry.itemId);
        }
        if ((!multiSources && matches.length !== 1) || !route || route.sourceId !== "data:market/credits" || route.rewardAlias.value !== entry.name
            || recipe?.creditsCost !== entry.price || recipe.excludeFromMarket || recipe.resultType !== entry.result
            || recipe.consumeOnUse !== ("consumed" in entry && entry.consumed === true) || route.costs.length !== 1 || route.costs[0]?.currencyId !== "currency:credits"
            || route.costs[0].amount !== entry.price || route.inputs.length || route.prerequisites.length
            || route.chance.kind !== "known" || route.chance.value !== 1 || route.quantityMin !== 1 || route.quantityMax !== 1
            || !route.evidence.some(e => e.source === "public-export" && e.recordPath === path && e.recordKey === sha))
            throw new Error("Review credit blueprint acquisition: " + entry.itemId);
        const evidence: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Credit blueprint acquisition",
            recordKey: "revision:" + entry.revision, field: "consumed" in entry && entry.consumed ? "Credit weapon blueprint Market price and acquisition" : "Reusable blueprint Market price and acquisition",
            sourceUrl: "https://wiki.warframe.com/w/" + entry.page + "?oldid=" + entry.revision, confidence: "verified" };
        updates.set(route.id, { ...route, prerequisitesDisposition: "known", prerequisites: [],
            evidence: [...route.evidence.filter(e => e.dataset !== evidence.dataset && e.dataset !== "Warframe Wiki: Weapon blueprint Mastery Rank"), evidence,
                ...("consumed" in entry && entry.consumed ? [{ source: "warframe-wiki" as const, dataset: "Warframe Wiki: Weapon blueprint Mastery Rank",
                    recordKey: "revision:2830371", field: "Mastery Rank applies to crafting and trading",
                    sourceUrl: "https://wiki.warframe.com/w/Mastery_Rank?oldid=2830371", confidence: "verified" as const }] : [])] });
    }
    return routes.map(r => updates.get(r.id) ?? r);
}

export function auditCreditBlueprintCertifications(routes: readonly AcquisitionRoute[], bytes: Buffer) {
    const expected = reconcileCreditBlueprintCertifications(routes, bytes);
    if (expected.some((r, i) => r !== routes[i] && JSON.stringify(r) !== JSON.stringify(routes[i])))
        throw new Error("Credit blueprint acquisition evidence changed.");
}
