import { createHash } from "node:crypto";
import { FACTION_AUGMENT_RANKS } from "../../src/domain/catalog/syndicates/factionAugmentRanks";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import snapshot from "../data/wiki-normal-circuit-augments.v1.json";
import { researchFingerprint } from "./researchFingerprint";

type CatalogRecord = { id: string; displayName: string | null };
const normalize = (name: string) => name.normalize("NFKC").trim().toLowerCase();
const idFor = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 24);
const circuitSource = "data:node/duviri/endless-tier-7";
const enduring = "mods:/Lotus/Powersuits/Trapper/LevTrapAugmentCard";
const patch: SourceEvidence = { source: "official", dataset: "Warframe Update 33: Circuit",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/33-0-0", field: "Normal Circuit weekly reward selection", confidence: "verified" };

export function normalCircuitAugmentIdentities(catalog: Readonly<Record<string, CatalogRecord>>) {
    const byName = new Map<string, string[]>();
    for (const row of Object.values(catalog)) {
        if (!row.displayName || !row.id.startsWith("mods:/Lotus/Powersuits/")) continue;
        const key = normalize(row.displayName);
        byName.set(key, [...byName.get(key) ?? [], row.id]);
    }
    return snapshot.rewards.map(reward => {
        const ids = byName.get(normalize(reward.augment));
        if (ids?.length !== 1) throw new Error("Review Normal Circuit augment identity: " + reward.augment);
        return { ...reward, itemId: ids[0]! };
    });
}

function pageEvidence(reward: typeof snapshot.rewards[number]): SourceEvidence {
    return { source: "warframe-wiki", dataset: "Warframe Wiki: " + reward.wikiTitle,
        sourceUrl: "https://wiki.warframe.com/w/" + encodeURIComponent(reward.wikiTitle.replace(/ /g, "_")) + "?oldid=" + reward.wikiRevision,
        field: "Augment acquisition and weekly Circuit selection", confidence: "verified" };
}

export function buildNormalCircuitAugments(routes: readonly AcquisitionRoute[], catalog: Readonly<Record<string, CatalogRecord>>) {
    const added: AcquisitionRoute[] = [];
    for (const reward of normalCircuitAugmentIdentities(catalog)) {
        const existing = routes.filter(r => r.rewardItemId === reward.itemId);
        if (existing.some(r => r.sourceId === circuitSource && r.context.difficulty === "Normal"))
            throw new Error("Review existing Normal Circuit route: " + reward.augment);
        const evidence = pageEvidence(reward);
        const alias = { value: reward.augment, scope: "exact-source" as const, sourceDataset: evidence.dataset,
            rationale: "The named augment is the tier-seven reward for the selected weekly Warframe.", evidence };
        added.push(AcquisitionRouteSchema.parse({
            id: "route:normal-circuit-augment/" + idFor(reward.itemId), rewardItemId: reward.itemId, rewardAlias: alias,
            sourceId: circuitSource, sourceKind: "circuit",
            context: { tableId: "circuit/normal/augment-week-" + reward.week, difficulty: "Normal",
                locationLabel: "The Circuit, Duviri", availabilityWindow: "Weekly reward track", stageLabel: "Tier 7",
                rotation: "Week " + reward.week, variant: "Select " + reward.warframe + " in the weekly reward selection." },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: PR.DUVIRI_PARADOX }, { kind: "other", id: PR.ACTIVITY_CIRCUIT }],
            availability: "available", evidence: [patch, evidence],
        }));
        if (reward.itemId !== enduring) continue;
        const expectedVendors = new Set(
            reward.factions.map(offer => {
                const faction = FACTION_AUGMENT_RANKS.find(f => f.name === offer.name && f.title === offer.rank);
                return faction ? "data:vendor/syndicate/" + faction.slug : "";
            }),
        );
        if (existing.some(r => !expectedVendors.has(r.sourceId))) {
            throw new Error("Review existing Enduring Bastille routes.");
        }
        for (const offer of reward.factions) {
            const faction = FACTION_AUGMENT_RANKS.find(f => f.name === offer.name && f.title === offer.rank);
            if (!faction) throw new Error("Review augment faction: " + reward.augment + "/" + offer.name);
            const vendor = "data:vendor/syndicate/" + faction.slug;
            if (existing.some(r => r.sourceId === vendor)) continue;
            const rankEvidence: SourceEvidence = { ...evidence, dataset: "Warframe Wiki: Warframe Augment Mods",
                field: "Warframe augment purchase rank and Standing" };
            added.push(AcquisitionRouteSchema.parse({
                id: "route:normal-circuit-augment-vendor/" + idFor(reward.itemId + "|" + vendor),
                rewardItemId: reward.itemId, rewardAlias: { ...alias, value: reward.augment + " (" + reward.warframe + ")" },
                sourceId: vendor, sourceKind: "vendor", context: { vendorId: vendor, locationLabel: faction.name + " Syndicate" },
                quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "none", inputs: [], costsDisposition: "known",
                costs: [{ currencyId: "currency:standing/" + faction.slug, amount: 25000 }],
                prerequisitesDisposition: "known", prerequisites: [{ kind: "syndicate-rank", id: faction.rankId }],
                availability: "available", evidence: [rankEvidence, evidence],
            }));
        }
    }
    return added;
}

export function buildNormalCircuitAugmentReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.id.startsWith("route:normal-circuit-augment/") || r.id.startsWith("route:normal-circuit-augment-vendor/"))
        .sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|normal-circuit-augment", itemId: r.rewardItemId, sourceId: r.sourceId,
            routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "normal-circuit-augment",
            status: "in progress", nextAction: "Check all other acquisition methods and item-level completeness.",
        }));
}

export function auditNormalCircuitAugments(routes: readonly AcquisitionRoute[]) {
    const circuit = routes.filter(r => r.id.startsWith("route:normal-circuit-augment/"));
    if (circuit.length !== snapshot.rewards.length || new Set(circuit.map(r => r.rewardItemId)).size !== circuit.length)
        throw new Error("Normal Circuit augment inventory changed.");
    for (const reward of snapshot.rewards) {
        const found = circuit.filter(r => r.rewardAlias.value === reward.augment);
        const r = found[0];
        if (found.length !== 1 || !r || r.sourceId !== circuitSource || r.context.rotation !== "Week " + reward.week
            || r.context.stageLabel !== "Tier 7" || r.context.difficulty !== "Normal"
            || r.chance.kind !== "known" || r.chance.value !== 1 || r.quantityMin !== 1 || r.quantityMax !== 1
            || !r.evidence.some(e => e.sourceUrl?.endsWith("?oldid=" + reward.wikiRevision))
            || !r.prerequisites.some(p => p.id === PR.ACTIVITY_CIRCUIT))
            throw new Error("Invalid Normal Circuit augment: " + reward.augment);
        const vendors = routes.filter(v => v.rewardItemId === r.rewardItemId && v.sourceId.startsWith("data:vendor/syndicate/")
            && !v.sourceId.endsWith("/conclave"));
        for (const offer of reward.factions.filter(f => f.name !== "Conclave")) {
            const faction = FACTION_AUGMENT_RANKS.find(f => f.name === offer.name && f.title === offer.rank);
            const matches = vendors.filter(v => v.sourceId === "data:vendor/syndicate/" + faction?.slug);
            if (!faction || matches.length !== 1 || matches[0]!.costs[0]?.amount !== 25000
                || !matches[0]!.prerequisites.some(p => p.id === faction.rankId))
                throw new Error("Review Normal Circuit augment vendor: " + reward.augment + "/" + offer.name);
        }
        if (vendors.length !== reward.factions.filter(f => f.name !== "Conclave").length)
            throw new Error("Unexpected augment vendor: " + reward.augment);
    }
}
