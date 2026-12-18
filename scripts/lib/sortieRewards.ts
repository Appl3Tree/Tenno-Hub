import { type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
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
    const current = routes.filter(r => r.sourceId === SORTIE_SOURCE);
    if (current.length !== Object.keys(identities).length) throw new Error("Sortie item routes changed.");
    const replacements = new Map<string, AcquisitionRoute>();
    for (const [label, spec] of Object.entries(identities)) {
        const matches = current.filter(r => r.rewardItemId === spec.id);
        const r = matches[0];
        if (matches.length !== 1 || !r || r.sourceKind !== "mission" || r.chance.kind !== "known"
            || Math.abs(r.chance.value - spec.chance) > 1e-9) throw new Error("Sortie identity changed: " + label);
        replacements.set(r.id, { ...r, rewardAlias: { ...r.rewardAlias, value: label },
            quantityMin: spec.quantity, quantityMax: spec.quantity,
            context: { tableId: "sortieRewards", locationLabel: "Sortie", availabilityWindow: "Daily reward",
                variant: "Complete all three missions with a rank 30 Warframe, or an eligible polarized frame at MR 30." },
            prerequisitesDisposition: "partially-known", prerequisites: SORTIE_ACCESS,
            availability: "available", evidence: [...r.evidence.filter(e => !SORTIE_EVIDENCE.some(s => s.dataset === e.dataset)), ...SORTIE_EVIDENCE] });
    }
    return routes.map(r => replacements.get(r.id) ?? r);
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
    for (const r of routes.filter(r => r.sourceId === SORTIE_SOURCE)) {
        const match = rebuilt.find(x => x.id === r.id);
        if (!match || researchFingerprint(match) !== researchFingerprint(r)) throw new Error("Invalid Sortie route: " + r.id);
    }
}
