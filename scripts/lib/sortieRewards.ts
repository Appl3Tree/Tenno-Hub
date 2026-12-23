import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { TIMED_BOOSTER_EFFECTS } from "../../src/domain/items/timedBoosterEffects";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

export const SORTIE_SOURCE = "data:sortie";
const identities: Record<string, { id: string; quantity: number; chance: number }> = {
    "Ayatan Anasa Sculpture": { id: "items:/Lotus/Types/Items/FusionTreasures/OroFusexF", quantity: 1, chance: .28 },
    "Forma": { id: "items:/Lotus/Types/Items/MiscItems/Forma", quantity: 1, chance: .025 },
    "Exilus Warframe Adapter": { id: "items:/Lotus/Types/Items/MiscItems/UtilityUnlocker", quantity: 1, chance: .025 },
    "Orokin Reactor Blueprint": { id: "items:/Lotus/Types/Recipes/Components/OrokinReactorBlueprint", quantity: 1, chance: .025 },
    "Orokin Catalyst Blueprint": { id: "items:/Lotus/Types/Recipes/Components/OrokinCatalystBlueprint", quantity: 1, chance: .025 },
    "6000X Kuva": { id: "items:/Lotus/Types/Items/MiscItems/Kuva", quantity: 6000, chance: .12 },
    "Rifle Riven Mod": { id: "mods:/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare", quantity: 1, chance: .07 },
    "Pistol Riven Mod": { id: "mods:/Lotus/Upgrades/Mods/Randomized/LotusPistolRandomModRare", quantity: 1, chance: .07 },
    "Shotgun Riven Mod": { id: "mods:/Lotus/Upgrades/Mods/Randomized/LotusShotgunRandomModRare", quantity: 1, chance: .022 },
    "Melee Riven Mod": { id: "mods:/Lotus/Upgrades/Mods/Randomized/PlayerMeleeWeaponRandomModRare", quantity: 1, chance: .098 },
    "Zaw Riven Mod": { id: "mods:/Lotus/Upgrades/Mods/Randomized/LotusModularMeleeRandomModRare", quantity: 1, chance: .01 },
    "Kitgun Riven Mod": { id: "mods:/Lotus/Upgrades/Mods/Randomized/LotusModularPistolRandomModRare", quantity: 1, chance: .01 },
};
const other = { "4000 Endo": .12, "Legendary Core": .0019, "Affinity Booster": .0327,
    "Resource Drop Chance Booster": .0327, "Mod Drop Chance Booster": .0327 };
const legendaryCoreId = "items:/Lotus/StoreItems/Upgrades/Mods/Fusers/LegendaryModFuser";
const sortieBoosters = TIMED_BOOSTER_EFFECTS.filter(e =>
    ["Affinity Booster", "Resource Drop Chance Booster", "Mod Drop Chance Booster"].includes(e.label));
const boosterDurationEvidence: SourceEvidence[] = [
    { source: "official", dataset: "Warframe Atlas Prime Update 25.8",
        sourceUrl: "https://www.warframe.com/en/patch-notes/pc/25-8-0",
        field: "Three-day Mod Drop Chance Booster replaces the Sortie Credit Booster", confidence: "verified" },
    { source: "fandom-wiki", dataset: "Fandom archive: Sortie rewards",
        recordKey: "revision:2656638", sourceRevision: "2656638", authorityLabel: "Fandom archive",
        locator: "Sortie > Rewards (3-day boosters)",
        sourceUrl: "https://warframe.fandom.com/wiki/Sortie?oldid=2656638",
        field: "Three-day Affinity, Mod Drop Chance and Resource Drop Chance boosters", confidence: "verified" },
];
export function normalizeSortieRows(rows: OfficialRow[]) {
    checkTable(rows);
    return rows.map(r => r.sourceId === SORTIE_SOURCE && (r.label === "Legendary Core" || sortieBoosters.some(e => e.label === r.label))
        ? { ...r, handledCurated: true as const } : r);
}
export const SORTIE_ACCESS: AcquisitionRoute["prerequisites"] = [
    { kind: "quest", id: "quest_the_war_within" }, { kind: "mastery", id: "mastery_rank_5" },
];
export const SORTIE_EVIDENCE: SourceEvidence[] = [
    { source: "official", dataset: "Sortie published reward table", sourceUrl: "https://www.warframe.com/droptables",
        field: "Daily completion reward chances and quantities", confidence: "verified" },
    { source: "official", dataset: "Warframe Update 35: Sortie access", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/35-0-0",
        field: "The War Within and Mastery Rank 5 requirements", confidence: "verified" },
    { source: "warframe-wiki", dataset: "Warframe Wiki: Sortie", sourceUrl: "https://wiki.warframe.com/w/Sortie",
        field: "Daily Sortie completion and Warframe eligibility", confidence: "verified" },
];
function checkTable(rows: readonly OfficialRow[]) {
    const actual = rows.filter(r => r.sourceId === SORTIE_SOURCE && r.section === "Sorties");
    const expected = { ...Object.fromEntries(Object.entries(identities).map(([label, spec]) => [label, spec.chance])), ...other };
    if (actual.length !== Object.keys(expected).length || new Set(actual.map(r => r.label)).size !== actual.length
        || actual.some(r => !(r.label in expected) || Math.abs(r.chance - expected[r.label]!) > 1e-9)
        || Math.abs(actual.reduce((n, r) => n + r.chance, 0) - 1) > .0001)
        throw new Error("Sortie reward table changed.");
}
export function reconcileSortie(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    checkTable(rows);
    const identityIds = new Set(Object.values(identities).map(s => s.id));
    const curatedOtherIds = new Set([
        legendaryCoreId,
        "mods:/Lotus/StoreItems/Upgrades/Mods/Fusers/LegendaryModFuser",
        "items:/Lotus/Upgrades/Mods/Fusers/LegendaryModFuser",
        "mods:/Lotus/Upgrades/Mods/Fusers/LegendaryModFuser",
        ...sortieBoosters.map(e => "items:" + e.path),
    ]);
    const sortieRoutes = routes.filter(r => r.sourceId === SORTIE_SOURCE);
    const unexpected = sortieRoutes.filter(
        r => !identityIds.has(r.rewardItemId) && !curatedOtherIds.has(r.rewardItemId),
    );
    const current = sortieRoutes.filter(r => identityIds.has(r.rewardItemId));
    const boosterIdSet = new Set(sortieBoosters.map(e => "items:" + e.path));
    const hasSortieBoosters = sortieRoutes.some(r => boosterIdSet.has(r.rewardItemId));
    if (
        unexpected.length > 0
        || new Set(current.map(r => r.rewardItemId)).size !== Object.keys(identities).length
        || (hasSortieBoosters && new Set(sortieRoutes.map(r => r.rewardItemId)).size !== Object.keys(identities).length + 4)
    ) {
        throw new Error("Sortie item routes changed");
    }
    const duplicateIdsToRemove = new Set<string>();
    const replacements = new Map<string, AcquisitionRoute>();
    for (const [label, spec] of Object.entries(identities)) {
        const matches = current
            .filter(r => r.rewardItemId === spec.id)
            .sort((a, b) => a.id.localeCompare(b.id));
        const r = matches[0];
        if (matches.length === 0 || !r || matches.some(m => m.sourceKind !== "mission" || m.chance.kind !== "known"
            || Math.abs(m.chance.value - spec.chance) > 1e-9)) {
            throw new Error("Sortie identity changed: " + label);
        }
        for (const dup of matches.slice(1)) duplicateIdsToRemove.add(dup.id);
        const mergedEvidence = [...matches.flatMap(m => m.evidence)];
        replacements.set(r.id, { ...r, rewardAlias: { ...r.rewardAlias, value: label },
            quantityMin: spec.quantity, quantityMax: spec.quantity,
            context: { tableId: "sortieRewards", locationLabel: "Sortie", availabilityWindow: "Daily reward",
                variant: "Complete all three missions with a rank 30 Warframe, or an eligible polarized frame at MR 30." },
            prerequisitesDisposition: "partially-known", prerequisites: SORTIE_ACCESS,
            availability: "available", evidence: [...mergedEvidence.filter(e => !SORTIE_EVIDENCE.some(s => s.dataset === e.dataset)), ...SORTIE_EVIDENCE] });
    }
    const template = current[0];
    if (!template) throw new Error("Missing Sortie route template.");
    const boosters = sortieBoosters.map(effect => {
        const id = "route:sortie/booster-" + effect.path.split("/").at(-1)!.toLowerCase();
        return AcquisitionRouteSchema.parse({ ...template, id, rewardItemId: "items:" + effect.path,
            rewardAlias: { value: effect.label, scope: "exact-source", sourceDataset: SORTIE_EVIDENCE[0]!.dataset,
                rationale: "The daily Sortie table grants this applied booster for three days.", evidence: SORTIE_EVIDENCE[0] },
            context: { tableId: "sortieRewards", locationLabel: "Sortie", availabilityWindow: "Daily reward",
                variant: "Complete all three missions with a rank 30 Warframe, or an eligible polarized frame at MR 30." },
            quantityMin: 1, quantityMax: 1, rewardDurationSeconds: 259200,
            chance: { kind: "known", value: .0327, semantics: "table-slot" },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: SORTIE_ACCESS, availability: "available",
            evidence: [...SORTIE_EVIDENCE, ...boosterDurationEvidence] });
    });
    const core = AcquisitionRouteSchema.parse({ ...template, id: "route:sortie/legendary-core",
        rewardItemId: legendaryCoreId,
        rewardAlias: { value: "Legendary Core", scope: "exact-source", sourceDataset: SORTIE_EVIDENCE[0]!.dataset,
            rationale: "The published Sortie reward is the fully ranked Legendary Core.", evidence: SORTIE_EVIDENCE[0] },
        context: { tableId: "sortieRewards", locationLabel: "Sortie", availabilityWindow: "Daily reward",
            variant: "Complete all three missions with a rank 30 Warframe, or an eligible polarized frame at MR 30." },
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: .0019, semantics: "table-slot" },
        inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
        prerequisitesDisposition: "partially-known", prerequisites: SORTIE_ACCESS, availability: "available",
        evidence: SORTIE_EVIDENCE });
    return routes
        .filter(r => !duplicateIdsToRemove.has(r.id) && !(r.sourceId === SORTIE_SOURCE && curatedOtherIds.has(r.rewardItemId)))
        .map(r => replacements.get(r.id) ?? r)
        .concat(boosters, core);
}
export function buildSortieReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.sourceId === SORTIE_SOURCE).sort((a,b) => a.id.localeCompare(b.id, "en")).map(r => ({
        key: r.rewardItemId + "|" + SORTIE_SOURCE + "|sortie-reward", itemId: r.rewardItemId, sourceId: SORTIE_SOURCE,
        routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "sortie-reward", status: "in progress",
        nextAction: "Verify other acquisition methods for this item."
    }));
}
export function auditSortie(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    checkTable(rows);
    const rebuilt = reconcileSortie(routes, rows);
    if (routes.filter(r => r.sourceId === SORTIE_SOURCE).length !== Object.keys(identities).length + sortieBoosters.length + 1)
        throw new Error("Incomplete Sortie rewards.");
    for (const r of routes.filter(r => r.sourceId === SORTIE_SOURCE)) {
        const match = rebuilt.find(x => x.id === r.id);
        if (!match || researchFingerprint(match) !== researchFingerprint(r)) throw new Error("Invalid Sortie route: " + r.id);
    }
}
