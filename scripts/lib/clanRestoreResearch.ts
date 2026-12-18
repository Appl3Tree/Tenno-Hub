import { researchFingerprint } from "./researchFingerprint";
import { createHash } from "node:crypto";
import { CLAN_RESTORE_BLUEPRINTS } from "../../src/domain/items/clanRestoreBlueprints";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

type Recipe = { resultType?: string; num?: number; consumeOnUse?: boolean; excludeFromMarket?: boolean };

/** Replication buys the reusable blueprint, independently of its Foundry output. */
export function buildClanRestoreResearchRoutes(bytes: Buffer, catalog: Readonly<Record<string, { displayName?: string }>>) {
    const recipes = JSON.parse(bytes.toString("utf8")) as Record<string, Recipe>;
    const sha = createHash("sha256").update(bytes).digest("hex");
    return CLAN_RESTORE_BLUEPRINTS.map(b => {
        const recipe = recipes[b.path];
        if (!recipe || recipe.resultType !== b.outputPath || recipe.num !== b.quantity
            || recipe.consumeOnUse !== false || recipe.excludeFromMarket !== true
            || catalog[b.id]?.displayName !== b.displayName)
            throw new Error("Review Clan restore blueprint identity: " + b.path);
        const wiki = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: " + b.wiki,
            sourceUrl: "https://wiki.warframe.com/w/" + b.wiki,
            field: "Clan lab and reusable blueprint", confidence: "verified" as const };
        const price = { source: "maintainer" as const, dataset: "Warplan Tool: Clan restore blueprint",
            sourceUrl: "https://warplantool.com/resources/squad-" + b.slug + "-restore-"
                + (b.quantity === 100 ? "large" : "medium") + "-blueprint",
            field: "Lab and replication price by blueprint quantity", confidence: "inferred" as const };
        const exported = { source: "public-export" as const, dataset: "Warframe Public Export: Clan restore recipes",
            recordPath: b.path, recordKey: sha, field: "Reusable blueprint and output quantity",
            sourceUrl: "https://raw.githubusercontent.com/calamity-inc/warframe-public-export-plus/770729f942d238a431d9e75df816730dfaf30c1c/ExportRecipes.json",
            confidence: "verified" as const };
        return AcquisitionRouteSchema.parse({
            id: `route:clan-research/restore-${b.slug}-${b.quantity}`, rewardItemId: b.id,
            rewardAlias: { value: b.displayName, scope: "exact-source", sourceDataset: wiki.dataset,
                rationale: "Exact exported blueprint and output distinguish the Clan research variants.", evidence: wiki },
            sourceId: b.sourceId, sourceKind: "clan",
            context: { locationLabel: "Clan Dojo " + b.labLabel,
                variant: "Replicate after the clan completes this blueprint research." },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none", inputs: [], costsDisposition: "known",
            costs: [{ currencyId: "currency:credits", amount: b.quantity === 1 ? 5000 : 250000 }],
            prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "other", id: "system_clan_dojo_access" }],
            availability: "available", evidence: [wiki, price, exported],
        });
    });
}

export function buildClanRestoreReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.evidence.some(e => e.dataset === "Warframe Public Export: Clan restore recipes"))
        .sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|clan-restore-blueprint", routeIds: [r.id],
            itemId: r.rewardItemId, sourceId: r.sourceId, fingerprint: researchFingerprint([r]),
            scope: "clan-restore-blueprint", status: "in progress",
            nextAction: "Verify individual research prerequisites and alternative acquisition methods.",
        }));
}
