import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./researchFingerprint";

type Entry = { itemId: string; name: string; revision: number; source: "tennobaum" | "gift"; window: string };
export type SolsticeRewards = { schemaVersion: number; tennobaumRevision: number; starDaysRevision: number;
    officialBroca: string; medicalDebtBond: string; currentBondCost: number; conflict: string; entries: Entry[] };
const wiki = (revision: number, field: string): SourceEvidence => ({ source: "warframe-wiki",
    dataset: "Warframe Wiki: Solstice rewards", sourceUrl: "https://wiki.warframe.com/w/index.php?oldid=" + revision,
    recordKey: "revision:" + revision, field, confidence: "verified" });
const id = (item: string, offer: string) => "route:solstice-reward/" + createHash("sha256").update(item + "|" + offer).digest("hex").slice(0, 24);

export function buildSolsticeRewards(existing: readonly AcquisitionRoute[],
    catalog: Readonly<Record<string, { displayName?: string | null }>>, research: SolsticeRewards): AcquisitionRoute[] {
    if (research.schemaVersion !== 1 || research.entries.length !== 5 || research.currentBondCost !== 4 || !research.conflict)
        throw new Error("Review Solstice reward evidence.");
    const occupied = new Set(existing.map(r => r.rewardItemId)), routes: AcquisitionRoute[] = [];
    for (const e of research.entries) {
        if (occupied.has(e.itemId) || catalog[e.itemId]?.displayName !== e.name || !e.revision)
            throw new Error("Review Solstice reward: " + e.itemId);
        const evidence = wiki(e.revision, "Original Solstice reward and availability");
        const base = { rewardItemId: e.itemId, rewardAlias: { value: e.name, scope: "exact-source" as const,
            sourceDataset: evidence.dataset, rationale: "Exact cosmetic named in the pinned acquisition section.", evidence },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known" as const, value: 1, semantics: "guaranteed" as const },
            inputDisposition: "none" as const, inputs: [], costsDisposition: "none" as const, costs: [],
            prerequisitesDisposition: "known" as const, prerequisites: [], availability: "retired" as const };
        const extra: SourceEvidence[] = e.name === "Broca Solstice Syandana"
            ? [{ source: "official", dataset: "Warframe Tennobaum 2025 Wrap-Up", sourceUrl: research.officialBroca,
                field: "2025 inbox reward and February 6 claim deadline", confidence: "verified" }]
            : e.source === "tennobaum" ? [wiki(research.tennobaumRevision, "Historical Tennobaum reward gallery")] : [];
        routes.push(AcquisitionRouteSchema.parse({ ...base, id: id(e.itemId, "historical"),
            sourceId: e.source === "tennobaum" ? "data:event/tennobaum" : "data:event/gift-from-the-lotus",
            sourceKind: "event", context: { isEvent: true, availabilityWindow: e.window }, evidence: [evidence, ...extra] }));
        if (e.name === "Kuva Solstice Cloak") routes.push(AcquisitionRouteSchema.parse({ ...base, id: id(e.itemId, "star-days"),
            sourceId: "data:vendor/fortuna/ticker", sourceKind: "vendor",
            context: { isEvent: true, availabilityWindow: "Star Days", locationLabel: "Ticker, Fortuna" },
            availability: "available", costsDisposition: "known", costs: [{ currencyId: research.medicalDebtBond, amount: research.currentBondCost }],
            prerequisites: [{ kind: "other", id: PR.HUB_FORTUNA }],
            evidence: [evidence, wiki(research.starDaysRevision, "Current Star Days table: 4 bonds; earlier dates list 5")] }));
    }
    return routes;
}

export function buildSolsticeRewardReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.id.startsWith("route:solstice-reward/")).map(r => ({
        key: r.rewardItemId + "|" + r.sourceId, itemId: r.rewardItemId, sourceId: r.sourceId, routeIds: [r.id],
        fingerprint: researchFingerprint([r]), scope: "solstice-reward", status: "in progress",
        nextAction: "Check future event returns and any other documented acquisition methods." }));
}
