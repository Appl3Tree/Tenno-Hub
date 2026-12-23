import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { OMNI_FORMA_ID } from "./omniFormaMarket";
import { OPERATIONAL_SUPPLY_SOURCE } from "./reconcileOperationalSupply";
import { BARO_FORMA_SOURCE } from "./reconcileFormaActivities";

export const OMNI_FORMA_BLUEPRINT = "items:/Lotus/Types/Recipes/Components/FormaAuraBlueprint";
export const CLAN_INITIATIVES = "data:activity/clan-weekly-initiatives";
const wiki = (page: string, field: string): SourceEvidence => ({ source: "warframe-wiki",
    dataset: "Warframe Wiki: " + page, sourceUrl: "https://wiki.warframe.com/w/" + page, field, confidence: "verified" });
const official = (hash: string): SourceEvidence => ({ source: "official", dataset: "Official Omni Forma rewards",
    sourceUrl: "https://www.warframe.com/droptables", recordKey: hash, field: "Reward identity and chance", confidence: "verified" });

/** Reconcile built and blueprint rewards using their exact official labels. */
export function reconcileOmniFormaSources(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], hash: string): AcquisitionRoute[] {
    const specs = [
        { source: "data:transient/arbitrations", label: "Omni Forma Blueprint", rotation: "A", chance: .01 },
        { source: "data:transient/arbitrations", label: "Omni Forma Blueprint", rotation: "B", chance: .02 },
        { source: "data:transient/arbitrations", label: "Omni Forma Blueprint", rotation: "C", chance: .045 },
        { source: "data:transient/temporal-archimedea-silver-rewards", label: "Omni Forma Blueprint", chance: .0365 },
        { source: "data:transient/temporal-archimedea-gold-rewards", label: "Omni Forma", chance: .0709 },
        { source: "data:transient/temporal-archimedea-legendary-rewards", label: "Omni Forma", chance: .112 },
        { source: "data:transient/the-descendia-rare-rewards-steel-path", label: "Omni Forma Blueprint", chance: .1936 },
        { source: "data:transient/the-icebind-crested-frozen-chests", label: "Omni Forma", chance: .1, rotation: "A" },
        { source: "data:additionalitembyavatar/void-surplus", label: "Omni Forma", chance: .025 },
    ];
    const replacements = new Map<string, AcquisitionRoute>();
    for (const spec of specs) {
        const itemId = spec.label.endsWith("Blueprint") ? OMNI_FORMA_BLUEPRINT : OMNI_FORMA_ID;
        const matches = routes.filter(r => r.rewardItemId === itemId && r.sourceId === spec.source
            && (!spec.rotation || r.context.rotation === spec.rotation));
        const published = rows.filter(r => r.sourceId === spec.source && r.label === spec.label
            && (!spec.rotation || r.rotation === spec.rotation));
        const r = matches[0];
        if (matches.length !== 1 || published.length !== 1 || !r || Math.abs(published[0]!.chance - spec.chance) > 1e-9
            || r.chance.kind === "unknown" || Math.abs(r.chance.value - spec.chance) > 1e-9)
            throw new Error("Omni Forma reward changed: " + spec.source + "/" + (spec.rotation ?? ""));
        let updated: AcquisitionRoute = { ...r, quantityMin: 1, quantityMax: 1, availability: "available",
            evidence: [...r.evidence, official(hash)] };
        if (spec.source === "data:transient/arbitrations") {
            updated = { ...updated, sourceKind: "other", context: { ...r.context, locationLabel: "Arbitrations",
                availabilityWindow: "Hourly alert; endless AABBCCCC rotations" }, prerequisitesDisposition: "partially-known",
                prerequisites: [{ kind: "other", id: "activity_arbitrations" }],
                evidence: [...updated.evidence, wiki("Arbitrations", "Unlock and rotation schedule")] };
        } else if (spec.source.includes("temporal-archimedea")) {
            const tier = spec.source.includes("legendary") ? "Elite pool C, 37 Research Points"
                : spec.source.includes("gold") ? "Pool B, 20 Research Points or 31 in Elite" : "Pool A, 5 or 10 Research Points";
            updated = { ...updated, sourceKind: "other", context: { ...r.context, locationLabel: "Kaya, Höllvania Central Mall",
                availabilityWindow: "Weekly research reward", variant: tier },
                prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "quest", id: "quest_the_hex" },
                    { kind: "syndicate-rank", id: "syndicate_hex_rank5" }],
                evidence: [...updated.evidence, wiki("Temporal_Archimedea", "Research tiers and weekly claim conditions")] };
        } else if (spec.source.includes("descendia")) {
            updated = { ...updated, sourceKind: "other", context: { ...r.context, locationLabel: "The Descendia, Dark Refractory",
                availabilityWindow: "Weekly Steel Path reward", variant: "Infernum 21 reward pool" },
                prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "quest", id: "quest_the_old_peace" },
                    { kind: "steel-path", id: "activity_steel_path" }],
                evidence: [...updated.evidence, wiki("The_Descendia", "Steel Path weekly reward and access")] };
        } else if (spec.source.includes("icebind")) {
            updated = { ...updated, sourceKind: "other", context: { ...r.context, locationLabel: "Yuvan Peak, Earth",
                availabilityWindow: "Weekly Cryobells", variant: "Frozen Key and Elite Deep or Temporal Archimedea access" },
                prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "quest", id: "quest_angels_of_the_zariman" },
                    { kind: "quest", id: "quest_whispers_in_the_walls" }],
                evidence: [...updated.evidence, wiki("The_Icebind", "Frozen Key and Archimedea access")] };
        } else {
            updated = { ...updated, sourceId: BARO_FORMA_SOURCE, sourceKind: "vendor",
                context: { vendorId: BARO_FORMA_SOURCE, locationLabel: "Baro Ki'Teer, Relay", availabilityWindow: "Once per Baro visit" },
                costsDisposition: "known", costs: [{ currencyId: "currency:credits", amount: 50000 }],
                prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: "hub_relay" }],
                chance: { kind: "known", value: .025, semantics: "table-slot" },
                evidence: [...updated.evidence, wiki("Baro_Ki%27Teer", "Void Surplus cost, limit and reward table")] };
        }
        replacements.set(r.id, AcquisitionRouteSchema.parse(updated));
    }
    if (routes.some(r => r.rewardItemId === OMNI_FORMA_ID && r.sourceId === BARO_FORMA_SOURCE))
        throw new Error("Duplicate Omni Forma Void Surplus source.");
    const template = routes.find(r => r.rewardItemId === OMNI_FORMA_ID && r.id === "route:omni-forma/market-three")!;
    if (!template) throw new Error("Omni Forma template missing.");
    const make = (id: string, itemId: string, sourceId: string, kind: AcquisitionRoute["sourceKind"], evidence: SourceEvidence,
        details: Partial<AcquisitionRoute>): AcquisitionRoute => AcquisitionRouteSchema.parse({ ...template,
            id: "route:omni-forma/" + id, rewardItemId: itemId, sourceId, sourceKind: kind,
            rewardAlias: { value: itemId === OMNI_FORMA_ID ? "Omni Forma" : "Omni Forma Blueprint", scope: "exact-source",
                sourceDataset: evidence.dataset, rationale: "The source names the exact built or blueprint reward.", evidence },
            context: {}, quantityMin: 1, quantityMax: 1, chance: { kind: "unknown", reason: "The selection weight is not published." },
            costsDisposition: "none", costs: [], prerequisitesDisposition: "partially-known", prerequisites: [],
            availability: "available", evidence: [evidence], ...details });
    const additions = [
        make("calendar-blueprint", OMNI_FORMA_BLUEPRINT, "data:activity/1999-calendar", "other", wiki("1999_Calendar", "Random monthly prize"),
            { context: { locationLabel: "Pom-2 PC", availabilityWindow: "Monthly prizes within the current season",
                variant: "Complete a To Do challenge and select the offered prize" }, prerequisitesDisposition: "known",
                prerequisites: [{ kind: "quest", id: "quest_the_hex" }] }),
        make("clan-weekly", OMNI_FORMA_ID, CLAN_INITIATIVES, "other", wiki("Clan_Weekly_Initiatives", "Tier 4 personal reward"),
            { context: { locationLabel: "Clan menu", availabilityWindow: "Weekly personal rewards", rotation: "Tier 4",
                variant: "Reach 100% personal progress by completing missions with clanmates" },
                prerequisites: [{ kind: "other", id: "system_clan_dojo_access" }],
                evidence: [wiki("Clan_Weekly_Initiatives", "Tier 4 personal reward"), { source: "official", dataset: "Warframe Update 42: Clan Weekly Initiatives",
                    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/42-0-0", field: "Weekly personal reward pool", confidence: "verified" }] }),
        make("operational-supply", OMNI_FORMA_ID, OPERATIONAL_SUPPLY_SOURCE, "vendor", wiki("Operational_Supply", "Champion offer and dual currency price"),
            { context: { vendorId: "data:vendor/cetus/nakak/operational-supply", locationLabel: "Nakak, Cetus", isEvent: true,
                availabilityWindow: "Operation: Plague Star", variant: "Rank 3: Champion, limit one" },
                costsDisposition: "known", costs: [{ currencyId: "currency:standing/operational-supply", amount: 5000 },
                    { currencyId: "currency:credits", amount: 10000 }], chance: { kind: "known", value: 1, semantics: "guaranteed" },
                prerequisites: [{ kind: "syndicate-rank", id: "syndicate_operational_supply_rank3" }], availability: "unknown" }),
    ];
    const historical = wiki("Omni_Forma", "Historical built Omni Forma rewards");
    const retired = { availability: "retired" as const, chance: { kind: "known" as const, value: 1, semantics: "guaranteed" as const } };
    additions.push(
        make("calendar-built-retired", OMNI_FORMA_ID, "data:activity/1999-calendar", "other", historical,
            { ...retired, context: { locationLabel: "1999 Calendar", availabilityWindow: "Before Hotfix 38.5.2",
                variant: "Superseded built prize" }, prerequisites: [{ kind: "quest", id: "quest_the_hex" }] }),
        make("intermission-retired", OMNI_FORMA_ID, "data:nightwave/intermission-i/rank-14", "nightwave", historical,
            { ...retired, context: { locationLabel: "Nightwave: Intermission I", rotation: "Rank 14" } }),
        make("noras-mix-retired", OMNI_FORMA_ID, "data:nightwave/noras-mix-5/rank-26", "nightwave", historical,
            { ...retired, context: { locationLabel: "Nora's Mix Vol. 5", rotation: "Rank 26" } }),
        make("hostile-mergers-retired", OMNI_FORMA_ID, "data:operation/hostile-mergers/mission-3", "event", historical,
            { ...retired, context: { locationLabel: "Operation: Hostile Mergers", isEvent: true, variant: "Mission 3" } }),
    );
    if (additions.some(a => routes.some(r => r.id === a.id)))
        throw new Error("Duplicate Omni Forma progression source.");
    const activeTargets = new Set(
        additions
            .filter(a => a.availability !== "retired")
            .map(a => `${a.rewardItemId}|${a.sourceId}`),
    );
    return routes
        .filter(r => !activeTargets.has(`${r.rewardItemId}|${r.sourceId}`))
        .map(r => replacements.get(r.id) ?? r)
        .concat(additions);
}
