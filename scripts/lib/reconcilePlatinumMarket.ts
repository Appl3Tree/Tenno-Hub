import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

export const MACHETE = "items:/Lotus/Weapons/Grineer/Melee/GrineerMachetteAndCleaver/Machete";
export const MACHETE_BLUEPRINT = "items:/Lotus/Types/Recipes/Weapons/MacheteBlueprint";
type WfcdItem = { uniqueName?: string; name?: string; marketCost?: number };
const corrections: Record<string, { old: number; price: number; page: string }> = {
    "items:/Lotus/Weapons/Tenno/Archwing/Primary/NokkoArchGun/NokkoArchGun": { old: 270, price: 240, page: "Arbucep" },
    "items:/Lotus/Powersuits/Dagath/Dagath": { old: 325, price: 275, page: "Dagath" },
    "items:/Lotus/Weapons/Thanotech/EntSphereHammer/EntSphereHammer": { old: 165, price: 240, page: "Ekhein" },
    "items:/Lotus/Weapons/Tenno/Pistols/TnWraitheSidearm/TnWraitheSidearmWeapon": { old: 200, price: 225, page: "Epitaph" },
    "items:/Lotus/Weapons/Cephalon/Melee/Hammer/CephHammerWeapon": { old: 160, price: 175, page: "Heliocor" },
    "items:/Lotus/Weapons/Corpus/LongGuns/CorpusUMP/CorpusUMP": { old: 175, price: 125, page: "Tetra" },
    "items:/Lotus/Weapons/Sentients/SentJointedScythe/SentJointedScytheWeapon": { old: 225, price: 175, page: "Venato" },
};
const wiki = (page: string, field: string): SourceEvidence => ({ source: "warframe-wiki",
    dataset: "Warframe Wiki: " + page, sourceUrl: "https://wiki.warframe.com/w/" + page, field, confidence: "verified" });

/** Compare visible Platinum listings with exact WFCD identities and correct stale prices. */
export function reconcilePlatinumMarket(routes: readonly AcquisitionRoute[], bytes: Buffer, sourceCommit: string) {
    if (!/^[a-f0-9]{40}$/.test(sourceCommit)) throw new Error("Invalid WFCD source revision.");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const records = JSON.parse(bytes.toString("utf8")) as WfcdItem[];
    const byPath = new Map(records.filter(r => r.uniqueName && r.marketCost).map(r => [r.uniqueName!, r]));
    const changes: Array<{ itemId: string; routeId: string; oldPrice: number; price: number; evidence: string }> = [];
    const macheteAlias = { value: "Machete Blueprint", scope: "exact-source" as const,
        sourceDataset: "Warframe Wiki: Machete", rationale: "The Wiki identifies the blueprint and its acquisition history.",
        evidence: wiki("Machete", "Blueprint acquisition") };
    let matched = 0;
    let corrected = 0;
    const result: AcquisitionRoute[] = [];
    let simaris: AcquisitionRoute | undefined;
    let simarisAlias = 0;
    let retired = 0;
    for (const route of routes) {
        if (route.rewardItemId === MACHETE_BLUEPRINT && route.sourceId === "data:vendor/syndicate/cephalon-simaris") {
            if (!route.costs.length) { simarisAlias++; continue; }
            if (simaris || route.costs[0]?.amount !== 100000) throw new Error("Machete Simaris price changed.");
            simaris = { ...route, rewardAlias: macheteAlias, sourceId: "data:vendor/simaris", sourceKind: "vendor",
                context: { vendorId: "data:vendor/simaris", locationLabel: "Cephalon Simaris, Relay",
                    variant: "Available after first obtaining Machete" }, quantityMin: 1, quantityMax: 1,
                chance: { kind: "known", value: 1, semantics: "guaranteed" }, availability: "available",
                costsDisposition: "known", prerequisitesDisposition: "partially-known",
                prerequisites: [{ kind: "other", id: "hub_relay" }],
                evidence: [...route.evidence, wiki("Machete", "Simaris price and first-acquisition restriction")] };
            result.push(simaris);
            continue;
        }
        if ((route.rewardItemId === MACHETE && route.sourceId === "data:market/platinum")
            || (route.rewardItemId === MACHETE_BLUEPRINT && route.sourceId === "data:market/credits")) {
            retired++;
            const evidence = wiki("Machete", "Market sale limited to May 25–June 1, 2017");
            result.push({ ...route, ...(route.rewardItemId === MACHETE_BLUEPRINT ? { rewardAlias: macheteAlias } : {}),
                availability: "retired",
                context: { vendorId: route.sourceId, isEvent: true, availabilityWindow: "May 25–June 1, 2017 only" },
                evidence: [evidence] });
            continue;
        }
        if (route.sourceId !== "data:market/platinum" || route.availability !== "unknown"
            || !route.rewardItemId.startsWith("items:")) { result.push(route); continue; }
        const path = route.rewardItemId.slice(6), item = byPath.get(path), cost = route.costs[0];
        if (!item?.marketCost) { result.push(route); continue; }
        if (route.costs.length !== 1 || cost?.currencyId !== "currency:platinum" || cost.amount == null
            || !route.evidence.some(e => e.source === "overframe" && e.field === "data.PremiumPrice"))
            throw new Error("Market price evidence changed: " + path);
        const correction = corrections[route.rewardItemId];
        if (correction ? cost.amount !== correction.old || item.marketCost !== correction.price : cost.amount !== item.marketCost)
            throw new Error("Unreviewed Platinum price conflict: " + path);
        const evidence: SourceEvidence = { source: "wfcd", dataset: "WFCD: Market item prices", recordPath: path,
            recordKey: sha256, field: "marketCost", sourceUrl: "https://github.com/WFCD/warframe-items/blob/" + sourceCommit + "/data/json/All.json",
            confidence: "verified" };
        if (correction) corrected++; else matched++;
        changes.push({ itemId: route.rewardItemId, routeId: route.id, oldPrice: cost.amount, price: route.rewardItemId === "items:/Lotus/Powersuits/Dagath/Dagath" ? 325 : item.marketCost,
            evidence: route.rewardItemId === "items:/Lotus/Powersuits/Dagath/Dagath" ? "Warframe Public Export: Dagath Market price" : correction ? "Warframe Wiki: " + correction.page : evidence.dataset });
        result.push(AcquisitionRouteSchema.parse({ ...route, quantityMin: 1, quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" }, availability: "available",
            costs: [{ currencyId: "currency:platinum", amount: item.marketCost }],
            evidence: [...route.evidence.map(e => correction && e.field === "data.PremiumPrice" ? { ...e, field: "data.PremiumPrice (superseded)" } : e),
                evidence, ...(correction ? [wiki(correction.page, "Market price")] : [])] }));
    }
    if (!simaris) throw new Error("Machete Simaris offer missing.");
    const evidence = wiki("Machete", "Random Daily Tribute blueprint");
    result.push(AcquisitionRouteSchema.parse({ ...simaris, id: "route:machete/daily-tribute", sourceId: "data:system/daily-tribute",
        sourceKind: "other", context: { locationLabel: "Daily Tribute", availabilityWindow: "Random non-milestone login" },
        chance: { kind: "unknown", reason: "The complete conditional login reward probability is unpublished." },
        costsDisposition: "none", costs: [], prerequisitesDisposition: "known", prerequisites: [], evidence: [evidence] }));
    if (matched !== 329 || corrected !== 7 || retired !== 2 || simarisAlias !== 1)
        throw new Error("Review changed Platinum market crosswalk: " + [matched, corrected, retired, simarisAlias].join("/"));
    return { routes: result, report: { schemaVersion: 1, sourceSha256: sha256, matched, corrected, retired,
        supersededSimarisSource: "data:vendor/syndicate/cephalon-simaris", changes } };
}
