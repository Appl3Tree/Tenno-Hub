import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";

const sourceId = "data:relic/meso/d1";
const forma = "items:/Lotus/Types/Recipes/Components/FormaBlueprint";
const rates = {
    intact: [0.2533, 0.11], exceptional: [0.2333, 0.13],
    flawless: [0.20, 0.17], radiant: [0.1667, 0.20],
};

/** The official rows label both slots 2X. The Forma Wiki identifies the common
 * slot as one blueprint and the uncommon slot as two; preserve both rolls. */
export function reconcileMesoD1Forma(routes: readonly AcquisitionRoute[], official: readonly OfficialRow[], sourceSha256: string) {
    const replacements = new Map<string, AcquisitionRoute[]>();
    const generated = new Set<string>();
    for (const [refinement, [common, uncommon]] of Object.entries(rates)) {
        const rows = official.filter(r => r.section === "Relics" && r.sourceId === sourceId
            && r.refinement === refinement && r.label === "2X Forma Blueprint");
        const close = (a: number, b: number) => Math.abs(a - b) < 1e-6;
        if (rows.length !== 2 || !rows.some(r => close(r.chance, common)) || !rows.some(r => close(r.chance, uncommon))) {
            throw new Error("Meso D1 official Forma slots changed: " + refinement);
        }
        const matches = routes.filter(r => r.sourceId === sourceId && r.rewardItemId === forma
            && r.context.refinement === refinement);
        const original = matches.filter(r => !r.id.startsWith("route:meso-d1-forma/"));
        if (original.length !== 1 || matches.length > 2) throw new Error("Ambiguous Meso D1 route: " + refinement);
        const base = original[0]!;
        const oneId = "route:meso-d1-forma/" + refinement + "/one";
        if (matches.some(r => r.id !== base.id && r.id !== oneId)) throw new Error("Unexpected Meso D1 route.");
        generated.add(oneId);
        const wiki = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Forma",
            field: "Common 1X and uncommon 2X Forma Blueprint bundles", sourceUrl: "https://wiki.warframe.com/w/Forma",
            confidence: "verified" as const };
        const evidence = [...base.evidence.filter(e => e.dataset !== wiki.dataset && e.dataset !== "Meso D1 official slot labels"),
            wiki, { source: "official" as const, dataset: "Meso D1 official slot labels", recordKey: sourceSha256,
                field: "Two Forma slots; original labels both 2X", sourceUrl: "https://www.warframe.com/droptables",
                confidence: "verified" as const }];
        const make = (quantity: number, chance: number): AcquisitionRoute => ({
            ...base, id: quantity === 1 ? oneId : base.id,
            rewardAlias: { ...base.rewardAlias, value: quantity === 1 ? "Forma Blueprint" : "2X Forma Blueprint" },
            quantityMin: quantity, quantityMax: quantity, chance: { kind: "known", value: chance, semantics: "table-slot" }, evidence,
        });
        replacements.set(base.id, [make(1, common), make(2, uncommon)]);
    }
    return routes.flatMap(route => replacements.get(route.id) ?? (generated.has(route.id) ? [] : [route]));
}
