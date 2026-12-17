import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";
import { NITAIN_ID } from "./nitainCredOffering";

const beacon = "items:/Lotus/Types/Restoratives/Consumable/AssassinBaitD";
const enemies = [
    { slug: "zealoid-prelate", label: "Zealoid Prelate", wiki: "Zealoid_Prelate" },
    { slug: "wolf-of-saturn-six", label: "Wolf of Saturn Six", wiki: "Wolf_of_Saturn_Six" },
];

/** Reconcile the named enemy views to the official resource roll. The Wolf
 * route explicitly uses a beacon, whose purchase is documented separately. */
export function reconcileNitainSources(routes: readonly AcquisitionRoute[], official: readonly OfficialRow[],
    sourceSha256: string, catalog: Readonly<Record<string, unknown>>) {
    if (!catalog[beacon]) throw new Error("Wolf Beacon identity changed.");
    const replacements = new Map<string, AcquisitionRoute>(), removed = new Set<string>();
    const crosswalk: Array<{ originalId: string; originalSourceId: string; fingerprint: string; canonicalId: string }> = [];
    const wiki = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Nitain Extract",
        sourceUrl: "https://wiki.warframe.com/w/Nitain_Extract", field: "Enemy resource quantity and chance", confidence: "verified" as const };
    const update = { source: "official" as const, dataset: "Warframe Update 43.5",
        sourceUrl: "https://www.warframe.com/en/patch-notes/pc/43-5-0", field: "Permanent Wolf Beacon offering", confidence: "verified" as const };
    for (const enemy of enemies) {
        const sourceId = "data:resourcebyavatar/" + enemy.slug;
        const rows = official.filter(r => r.section === "Resource Drops by Source" && r.sourceId === sourceId && r.label === "Nitain Extract");
        if (!rows.length || rows.some(r => Math.abs(r.chance - 0.0258) > 1e-9 || r.trigger !== 0.05))
            throw new Error("Nitain official drop changed: " + enemy.slug);
        const target = routes.filter(r => r.rewardItemId === NITAIN_ID && r.sourceId === sourceId);
        const legacy = routes.filter(r => r.rewardItemId === NITAIN_ID && r.sourceId === "data:enemydrop/" + enemy.slug);
        if (target.length !== 1 || legacy.length !== 1) throw new Error("Nitain enemy views changed: " + enemy.slug);
        const current = target[0]!, donor = legacy[0]!;
        if (current.sourceKind !== "enemy" || donor.sourceKind !== "enemy" || current.chance.kind !== "conditional"
            || current.chance.value !== 0.0258 || current.chance.trigger.kind !== "known" || current.chance.trigger.value !== 0.05
            || donor.chance.kind !== "unknown" || current.costs.length || donor.costs.length) throw new Error("Nitain enemy facts changed.");
        const isWolf = enemy.slug === "wolf-of-saturn-six";
        const evidence = [...current.evidence, wiki,
            { source: "official" as const, dataset: "Official Nitain resource drops", recordKey: sourceSha256,
                sourceUrl: "https://www.warframe.com/droptables", field: "5% resource roll, 2.58% conditional selection", confidence: "verified" as const },
            { source: "warframe-wiki" as const, dataset: "Warframe Wiki: " + enemy.label,
                sourceUrl: "https://wiki.warframe.com/w/" + enemy.wiki,
                field: isWolf ? "Wolf Beacon summon restrictions" : "Exequias assassination location", confidence: "verified" as const },
            ...donor.evidence];
        replacements.set(current.id, { ...current, quantityMin: 1, quantityMax: 1,
            context: { ...current.context, enemyId: sourceId, locationLabel: isWolf ? "Wolf of Saturn Six via Wolf Beacon" : "Exequias, Deimos",
                ...(isWolf ? { variant: "Wolf Beacon summon" } : { nodeId: "data:node/deimos/exequias" }) },
            inputDisposition: isWolf ? "known" : "none", inputs: isWolf ? [{ itemId: beacon, count: 1 }] : [],
            costsDisposition: "none", prerequisitesDisposition: "partially-known",
            prerequisites: isWolf ? [{ kind: "other", id: "activity_assassin_spawn_eligible" }]
                : [{ kind: "node", id: "node:mr/deimos/exequias" }],
            availability: "available", evidence });
        removed.add(donor.id);
        crosswalk.push({ originalId: donor.id, originalSourceId: donor.sourceId, fingerprint: researchFingerprint(donor), canonicalId: current.id });
    }
    const offers = routes.filter(r => r.rewardItemId === beacon && r.sourceId === "data:nightwave/cred-offerings");
    if (offers.length !== 1) throw new Error("Wolf Beacon offering changed.");
    const offer = offers[0]!;
    replacements.set(offer.id, { ...offer, context: { rotation: "Nightwave Cred Offerings", availabilityWindow: "Permanent offering" },
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        costsDisposition: "known", costs: [{ currencyId: "currency:nightwave-cred", amount: 50 }],
        prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: "activity_nightwave" }],
        availability: "available", evidence: [...offer.evidence, update, { source: "warframe-wiki", dataset: "Warframe Wiki: Wolf Beacon",
            sourceUrl: "https://wiki.warframe.com/w/Wolf_Beacon", field: "One beacon for 50 Cred", confidence: "verified" }] });
    return { routes: routes.filter(r => !removed.has(r.id)).map(r => replacements.get(r.id) ?? r),
        report: { schemaVersion: 1, sourceSha256, crosswalk: crosswalk.sort((a, b) => a.originalId.localeCompare(b.originalId)) } };
}
