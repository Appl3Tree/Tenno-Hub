import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { PR } from "../../src/domain/ids/prereqIds";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

const scorch = "mods:/Lotus/Upgrades/Mods/Pistol/DualStat/FireEventPistolMod";
const seeker = "mods:/Lotus/Upgrades/Mods/Pistol/WeaponPunctureDepthMod";
const retribution = "mods:/Lotus/Upgrades/Mods/Warframe/AvatarRevengeDamageMelee";
const steadfast = "mods:/Lotus/Upgrades/CosmeticEnhancers/Utility/NoCostCastChanceOnCast";
const specs = [
    { source: "data:node/sedna/tikoloshe", id: scorch, label: "Scorch", chance: .086, tier: 0 },
    { source: "data:node/mars/tyana-pass", id: steadfast, label: "Arcane Steadfast", chance: .0528, tier: 0 },
    ...[4,6].flatMap(tier => [ { id: seeker, label: "Seeker" }, { id: retribution, label: "Retribution" } ]
        .map(mod => ({ ...mod, source: "data:node/duviri/endless-tier-" + tier, chance: tier === 4 ? .0149 : .0103, tier })))
];
const official: SourceEvidence = { source: "official", dataset: "Identified mod reward tables",
    sourceUrl: "https://www.warframe.com/droptables", field: "Named mission and Circuit tier reward slots", confidence: "verified" };
const circuit: SourceEvidence = { source: "official", dataset: "Warframe Update 33: Circuit",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/33-0-0", field: "Randomized weekly Normal Circuit tiers", confidence: "verified" };
const tyana: SourceEvidence = { source: "official", dataset: "Warframe Update 32.3: Tyana Pass",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/32-3-0", field: "Mirror Defense and Heart of Deimos access", confidence: "verified" };

const otak = "data:vendor/deimos/otak";
const tyanaNode = "data:node/mars/tyana-pass";
const fragmentEvidence: SourceEvidence = { ...tyana, field: "Guaranteed rotation and Citrine Remnant fragment rewards" };
const fragmentInputs = [
    { itemId: "items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal", count: 60 },
    { itemId: "items:/Lotus/Types/Items/MiscItems/LastWishItems/RedCrystal", count: 60 }
];
const otakEvidence: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Otak",
    sourceUrl: "https://wiki.warframe.com/w/Otak", field: "Arcane Steadfast exchange for 60 of each crystal fragment", confidence: "verified" };
const steadfastEvidence: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Arcane Steadfast",
    sourceUrl: "https://wiki.warframe.com/w/Arcane_Steadfast", field: "Otak exchange and fragment costs", confidence: "verified" };

export function reconcileIdentifiedModRewards(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const replacements = new Map<string, AcquisitionRoute>();
    for (const spec of specs) {
        const published = rows.filter(r => r.section === "Missions" && r.sourceId === spec.source && r.label === spec.label);
        const matches = routes.filter(r => r.sourceId === spec.source && r.rewardItemId === spec.id);
        if (published.length !== 1 || matches.length !== 1 || Math.abs(published[0]!.chance - spec.chance) > 1e-9)
            throw new Error("Identified mod reward changed: " + spec.source + "/" + spec.label);
        const r = matches[0]!;
        const common: AcquisitionRoute = { ...r, quantityMin: 1, quantityMax: 1, inputDisposition: "none", inputs: [],
            costsDisposition: "none", costs: [], evidence: [...r.evidence, official] };
        if (spec.tier) {
            replacements.set(r.id, { ...common, sourceKind: "circuit", availability: "available",
                context: { tableId: "circuit/normal/tier-" + spec.tier, difficulty: "Normal", locationLabel: "The Circuit, Duviri",
                    availabilityWindow: "Weekly reward track", stageLabel: "Tier " + spec.tier,
                    variant: "Randomized when the weekly track is generated. Earn the reward by reaching its tier when it appears on the track." },
                prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: PR.ACTIVITY_CIRCUIT }],
                evidence: [...common.evidence, circuit] });
        } else if (spec.id === steadfast) {
            replacements.set(r.id, { ...common, availability: "available",
                context: { nodeId: spec.source, gameMode: "Mirror Defense", isEvent: false, rotation: "C",
                    locationLabel: "Tyana Pass, Mars", variant: "Complete a Mirror Defense rotation." },
                prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }],
                evidence: [...common.evidence, tyana] });
        } else {
            replacements.set(r.id, { ...common, availability: "unknown", context: { ...r.context,
                variant: "The published table is labeled Event. Current access to this event version is unverified." },
                prerequisitesDisposition: "unknown" });
        }
    }
    const template = routes.find(r => r.sourceId === "data:node/mars/tyana-pass" && r.rewardItemId === steadfast);
    if (!template || routes.some(r => r.sourceId === otak && r.rewardItemId === steadfast))
        throw new Error("Arcane Steadfast exchange template changed.");
    const exchange: AcquisitionRoute = { ...template, id: "route:arcane-steadfast/otak", sourceId: otak, sourceKind: "vendor",
        rewardAlias: { value: "Arcane Steadfast", scope: "exact-source", sourceDataset: steadfastEvidence.dataset,
            rationale: "Otak exchanges the equippable Arcane for Belric and Rania fragments.", evidence: steadfastEvidence },
        context: { vendorId: otak, locationLabel: "Otak, Necralisk" }, quantityMin: 1, quantityMax: 1,
        chance: { kind: "known", value: 1, semantics: "guaranteed" }, inputDisposition: "known", inputs: fragmentInputs,
        costsDisposition: "none", costs: [], prerequisitesDisposition: "partially-known",
        prerequisites: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }], availability: "available", evidence: [otakEvidence, steadfastEvidence] };
    if (routes.some(r => fragmentInputs.some(f => f.itemId === r.rewardItemId) && r.sourceId === tyanaNode))
        throw new Error("Tyana fragment routes already exist.");
    const fragments: AcquisitionRoute[] = fragmentInputs.flatMap(({ itemId }, index) => {
        const name = index === 0 ? "Belric Crystal Fragment" : "Rania Crystal Fragment";
        const alias = { value: name, scope: "exact-source" as const, sourceDataset: fragmentEvidence.dataset,
            rationale: "Tyana Pass awards this crystal fragment for defending the crystals or collecting remnants.", evidence: fragmentEvidence };
        const base: AcquisitionRoute = { ...template, rewardItemId: itemId, rewardAlias: alias, sourceId: tyanaNode,
            sourceKind: "mission", inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            context: { nodeId: tyanaNode, gameMode: "Mirror Defense", isEvent: false, difficulty: "Normal",
                locationLabel: "Tyana Pass, Mars", stageLabel: "Completed rotation",
                variant: "Defend both crystals to complete a rotation." },
            chance: { kind: "known", value: 1, semantics: "guaranteed" }, quantityMin: 5, quantityMax: 5,
            prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }],
            availability: "available", evidence: [fragmentEvidence] };
        return [
            { ...base, id: "route:tyana-fragment/" + index + "/rotation" },
            ...(["Normal", "Steel Path"] as const).map(difficulty => ({
                ...base, id: "route:tyana-fragment/" + index + "/remnants-" + difficulty.toLowerCase().replace(" ", "-"),
                context: { ...base.context, difficulty, stageLabel: "Citrine's Remnants",
                    variant: "Collect 50 Citrine's Remnants. Fragment type alternates between Belric and Rania." },
                quantityMin: difficulty === "Normal" ? 5 : 7, quantityMax: difficulty === "Normal" ? 5 : 7,
                chance: { kind: "conditional" as const, value: 1, semantics: "independent-roll" as const,
                    condition: "The next alternating fragment reward is " + name + ".",
                    trigger: { kind: "unknown" as const, reason: "The awarded type depends on the collection sequence." } },
                prerequisites: [...base.prerequisites, ...(difficulty === "Steel Path"
                    ? [{ kind: "steel-path" as const, id: PR.ACTIVITY_STEEL_PATH }] : [])]
            }))
        ];
    });
    return routes.map(r => replacements.get(r.id) ?? r).concat(exchange, fragments);
}
export function buildIdentifiedModReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => specs.some(s => s.id === r.rewardItemId && s.source === r.sourceId) || r.sourceId === otak && r.rewardItemId === steadfast
        || r.id.startsWith("route:tyana-fragment/"))
        .sort((a,b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|" + r.id + "|identified-mod-reward", itemId: r.rewardItemId, sourceId: r.sourceId,
            routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "identified-mod-reward",
            status: "in progress", nextAction: "Verify other acquisition methods and event availability."
        }));
}
export function auditIdentifiedModRewards(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const exchanges = routes.filter(r => r.sourceId === otak && r.rewardItemId === steadfast);
    if (exchanges.length !== 1 || JSON.stringify(exchanges[0]!.inputs) !== JSON.stringify(fragmentInputs)
        || exchanges[0]!.sourceKind !== "vendor" || exchanges[0]!.chance.kind !== "known"
        || exchanges[0]!.chance.value !== 1) throw new Error("Invalid Arcane Steadfast exchange.");
    for (const [index, fragment] of fragmentInputs.entries()) {
        const found = routes.filter(r => r.rewardItemId === fragment.itemId && r.sourceId === tyanaNode);
        if (found.length !== 3 || !found.some(r => r.context.stageLabel === "Completed rotation" && r.quantityMin === 5 && r.chance.kind === "known")
            || !["Normal", "Steel Path"].every(d => found.some(r => r.context.difficulty === d
                && r.context.stageLabel === "Citrine's Remnants" && r.quantityMin === (d === "Normal" ? 5 : 7)
                && r.chance.kind === "conditional" && (d !== "Steel Path" || r.prerequisites.some(p => p.id === PR.ACTIVITY_STEEL_PATH)))))
            throw new Error("Invalid Tyana fragment routes: " + index);
    }
    for (const spec of specs) {
        const found = routes.filter(r => r.sourceId === spec.source && r.rewardItemId === spec.id);
        const r = found[0];
        if (found.length !== 1 || !r || r.quantityMin !== 1 || r.quantityMax !== 1 || r.chance.kind !== "known"
            || Math.abs(r.chance.value - spec.chance) > 1e-9
            || (spec.tier ? r.sourceKind !== "circuit" || r.context.stageLabel !== "Tier " + spec.tier
                : spec.id === steadfast ? r.context.gameMode !== "Mirror Defense" || !r.prerequisites.some(p => p.id === PR.HEART_OF_DEIMOS)
                    : r.context.isEvent !== true || r.availability !== "unknown"))
            throw new Error("Invalid identified mod reward: " + spec.label);
        if (rows.filter(x => x.section === "Missions" && x.sourceId === spec.source && x.label === spec.label && Math.abs(x.chance - spec.chance) < 1e-9).length !== 1)
            throw new Error("Identified mod table changed: " + spec.label);
    }
}
