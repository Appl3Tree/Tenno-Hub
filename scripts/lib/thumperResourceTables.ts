import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./researchFingerprint";

const sourceRates: Record<string, number> = {
    "data:resourcebyavatar/tusk-thumper": 0.1668,
    "data:resourcebyavatar/tusk-thumper-bull": 0.2502,
    "data:resourcebyavatar/tusk-thumper-doma": 0.3336,
    "data:resourcebyavatar/narmer-thumper": 0.1668,
    "data:resourcebyavatar/narmer-thumper-bull": 0.2502,
    "data:resourcebyavatar/narmer-thumper-doma": 0.3336,
};
const design = { source: "official" as const, dataset: "Warframe Rebalance: Open World Economies",
    sourceUrl: "https://forums.warframe.com/topic/1250412-warframe-rebalance-open-world-economies/",
    field: "Announced Thumper multi-resource drop system", confidence: "verified" as const };
const counterpart = { source: "official" as const, dataset: "Warframe Update 31.1: Echoes of War",
    sourceUrl: "https://forums.warframe.com/topic/1299619-update-3110-echoes-of-war/",
    field: "Narmer Thumpers share counterpart drop tables", confidence: "verified" as const };
// Exact catalog identities matched to the published tier list and current feed.
const resourceTiers: Record<string, "common" | "uncommon" | "rare"> = {
    "items:/Lotus/Types/Items/Fish/Eidolon/FishParts/DayCommonFishAPartItem": "common",
    "items:/Lotus/Types/Items/Fish/Eidolon/FishParts/BothCommonFishAPartItem": "common",
    "items:/Lotus/Types/Items/Fish/Eidolon/FishParts/DayCommonFishBPartItem": "common",
    "items:/Lotus/Types/Items/Fish/Eidolon/FishParts/DayCommonFishCPartItem": "common",
    "items:/Lotus/Types/Items/Fish/Eidolon/FishParts/BothCommonFishBPartItem": "common",
    "items:/Lotus/Types/Items/Gems/Eidolon/CommonOreAItem": "common",
    "items:/Lotus/Types/Items/Gems/Eidolon/CommonGemAItem": "common",
    "items:/Lotus/Types/Items/Gems/Eidolon/CommonGemBItem": "common",
    "items:/Lotus/Types/Items/Gems/Eidolon/UncommonGemAItem": "common",
    "items:/Lotus/Types/Gameplay/Eidolon/Resources/GrokdrulItem": "common",
    "items:/Lotus/Types/Gameplay/Eidolon/Resources/IraditeItem": "common",
    "items:/Lotus/Types/Gameplay/Eidolon/Resources/EidolonFruitItem": "common",
    "items:/Lotus/Types/Gameplay/Eidolon/Resources/NistlebrushItem": "common",
    "items:/Lotus/Types/Items/Fish/Eidolon/FishParts/DayUncommonFishBPartItem": "uncommon",
    "items:/Lotus/Types/Items/Fish/Eidolon/FishParts/DayUncommonFishAPartItem": "uncommon",
    "items:/Lotus/Types/Items/Fish/Eidolon/FishParts/BothUncommonFishAPartItem": "uncommon",
    "items:/Lotus/Types/Items/Fish/Eidolon/FishParts/BothUncommonFishBPartItem": "uncommon",
    "items:/Lotus/Types/Items/Gems/Eidolon/UncommonOreAItem": "uncommon",
    "items:/Lotus/Types/Items/Gems/Eidolon/RareGemAItem": "uncommon",
    "items:/Lotus/Types/Items/Fish/Eidolon/FishParts/BothRareFishAPartItem": "rare",
    "items:/Lotus/Types/Items/Fish/Eidolon/FishParts/NightRareFishAPartItem": "rare",
    "items:/Lotus/Types/Items/Fish/Eidolon/FishParts/NightRareFishBPartItem": "rare",
    "items:/Lotus/Types/Items/Gems/Eidolon/RareOreAItem": "rare",
    "items:/Lotus/Types/Items/Gems/Eidolon/EidolonGemAItem": "rare",
    "items:/Lotus/Types/Items/Gems/Eidolon/EidolonGemBItem": "rare",
};
const plainsAccess = { source: "official" as const, dataset: "Warframe Update 24.6: Plains of Eidolon Remaster",
    sourceUrl: "https://forums.warframe.com/topic/1079621-plains-of-eidolon-remaster-update-2460/",
    field: "Tusk Thumper variants in the Plains", confidence: "verified" as const };
const narmerAccess = { source: "official" as const, dataset: "Warframe Update 31: The New War",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/31-0-0",
    field: "Narmer Bounties unlock after The New War and occur in daytime Cetus", confidence: "verified" as const };
const reason = "The source lists a multi-drop resource table. Its displayed percentage does not establish the chance of receiving this resource on one defeat.";

/** The flat feed percentages sum to 400%, 600% or 800%. They cannot be
 * interpreted as independent per-defeat probabilities for these multi-drop tables. */
export function reconcileThumperResourceTables(routes: readonly AcquisitionRoute[]) {
    const crosswalk: { routeId: string; sourceId: string; itemId: string; beforeFingerprint: string; beforeChance: AcquisitionRoute["chance"] }[] = [];
    const updated = routes.map(route => {
        const rate = sourceRates[route.sourceId];
        if (rate === undefined) return route;
        if (route.sourceKind !== "enemy" || (route.chance.kind === "known"
            && (route.chance.semantics !== "independent-roll" || Math.abs(route.chance.value - rate) > 1e-8)))
            throw new Error("Review changed Thumper resource rate: " + JSON.stringify([route.id, route.sourceId, route.sourceKind, route.chance, rate]));
        crosswalk.push({ routeId: route.id, sourceId: route.sourceId, itemId: route.rewardItemId,
            beforeFingerprint: researchFingerprint(route), beforeChance: route.chance });
        const tier = resourceTiers[route.rewardItemId];
        const variant = route.sourceId.endsWith("-doma") ? "Doma" : route.sourceId.endsWith("-bull") ? "Bull" : "";
        // The announced tiers and current feed must agree before access is classified.
        const supported = Boolean(tier && (variant === "Doma" || tier === "common" || (variant === "Bull" && tier === "uncommon")));
        const narmer = route.sourceId.includes("/narmer-");
        const name = (narmer ? "Narmer" : "Tusk") + " Thumper" + (variant ? " " + variant : "");
        const identity = { source: "maintainer" as const, dataset: "Thumper resource identity crosswalk",
            recordPath: route.rewardItemId.slice("items:".length), field: "Exact resource identity in the announced tier and current feed",
            sourceUrl: design.sourceUrl, confidence: "verified" as const };
        return { ...route, context: { ...route.context, stageLabel: supported
                ? (narmer ? "Select a Narmer Bounty in daytime Cetus and search for " : "Search the Plains for ") + name
                : "Resource drops" },
            ...(supported ? { availability: "available" as const,
                prerequisitesDisposition: variant ? "partially-known" as const : "known" as const, prerequisites: [] } : {}),
            chance: { kind: "unknown" as const, reason, reasonCode: "unresolved" as const },
            evidence: [...route.evidence, design, ...(narmer ? [counterpart] : []),
                ...(supported ? [identity, narmer ? narmerAccess : plainsAccess] : [])] };
    });
    return { routes: updated, crosswalk: crosswalk.sort((a, b) => a.routeId.localeCompare(b.routeId, "en")) };
}

export function buildThumperResourceReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => Object.hasOwn(sourceRates, r.sourceId) && r.evidence.some(e => e.dataset === design.dataset))
        .sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|thumper-resources", itemId: r.rewardItemId,
            sourceId: r.sourceId, routeIds: [r.id], fingerprint: researchFingerprint([r]),
            scope: "thumper-resource-table", status: "in progress",
            nextAction: "Verify resource membership, per-defeat selection probabilities and quantities against current evidence.",
        }));
}

const THUMPER_SECONDARY_SOURCES = new Set([
    "data:enemydrop/tusk-thumper-bull",
    "data:enemydrop/tusk-thumper-doma",
    "data:enemydrop/narmer-thumper-bull",
    "data:enemydrop/narmer-thumper-doma",
]);

function isPromotedPrimaryThumperRoute(route: AcquisitionRoute): boolean {
    return route.evidence.some(e => e.source === "official" && e.dataset === "Digital Extremes published drop tables"
        && e.confidence === "verified" && e.locator === route.context.tableId)
        && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Module:DropTables/data"
            && e.confidence === "verified");
}

export function auditThumperResourceTables(routes: readonly AcquisitionRoute[]) {
    const selected = routes.filter(r => Object.hasOwn(sourceRates, r.sourceId));
    if (selected.length === 144 && selected.every(isPromotedPrimaryThumperRoute)) {
        if (selected.some(r => r.availability !== "available" || r.chance.kind !== "unknown" || r.chance.reasonCode !== "unresolved")) {
            throw new Error("Invalid promoted primary Thumper resource route.");
        }
        const secondary = routes.filter(r => THUMPER_SECONDARY_SOURCES.has(r.sourceId)
            && r.context.tableId?.startsWith("Sigil Drops by Source :: ") && isPromotedPrimaryThumperRoute(r));
        if (secondary.length !== 16 || secondary.some(r => r.availability !== "available")) {
            throw new Error("Review promoted primary Thumper secondary resource coverage: " + secondary.length);
        }
        return;
    }
    if (selected.length !== 152) throw new Error("Review Thumper resource table coverage: " + selected.length);
    if (selected.filter(r => r.availability === "available").length !== 114)
        throw new Error("Review supported Thumper resource access.");
    for (const r of selected) {
        if (r.chance.kind !== "unknown" || r.chance.reasonCode !== "unresolved"
            || !r.evidence.some(e => e.dataset === design.dataset)
            || (r.sourceId.includes("/narmer-") && !r.evidence.some(e => e.dataset === counterpart.dataset)))
            throw new Error("Invalid Thumper resource correction: " + r.id);
    }
}
