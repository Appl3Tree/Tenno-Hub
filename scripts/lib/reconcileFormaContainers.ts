import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { FORMA_ID } from "./reconcileFormaMarket";

export const LUA_FORMA_SOURCE = "data:resourcebyavatar/rare-orokin-storage-container-lua-music-puzzle";
const rareSource = "data:resourcebyavatar/rare-orokin-storage-container";
const containers = [
    { slug: "rare-orokin-storage-container", label: "Rare Orokin Storage Container" },
    { slug: "reinforced-orokin-storage-container", label: "Reinforced Orokin Storage Container" },
    { slug: "molted-cask", label: "Molted Cask", quest: "quest_angels_of_the_zariman" },
    { slug: "ancient-molted-cask", label: "Ancient Molted Cask", quest: "quest_angels_of_the_zariman" },
] as const;
const wiki = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Forma Containers",
    sourceUrl: "https://wiki.warframe.com/w/Storage_Container", field: "Container variants and Forma resource drops",
    confidence: "verified" as const };
const puzzleWiki = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Lua Music Puzzle",
    sourceUrl: "https://wiki.warframe.com/w/Orokin_Moon", field: "Music puzzle reward container",
    confidence: "verified" as const };

/** The rare-container heading includes the separate Lua puzzle roll.
 * Both rows are projected to distinct routes by reconcileFormaContainers. */
export function normalizeFormaContainerRows(rows: OfficialRow[]): OfficialRow[] {
    const matches = rows.filter(r => r.section === "Resource Drops by Source" && r.sourceId === rareSource && r.label === "Forma");
    if (matches.length !== 2 || !matches.some(r => r.chance === .5 && r.trigger === .25)
        || !matches.some(r => r.chance === 1 && r.trigger === 1)) throw new Error("Rare Orokin Forma table changed.");
    const handled = new Set(matches);
    return rows.map(r => handled.has(r) ? { ...r, handledCurated: true } : r);
}

/** The official table uses one label for a guaranteed rare container and the
 * Lua puzzle container. Preserve the two opportunities and their distinct access. */
export function reconcileFormaContainers(routes: readonly AcquisitionRoute[], official: readonly OfficialRow[], sha256: string): AcquisitionRoute[] {
    const replacements = new Map<string, AcquisitionRoute>();
    let puzzle: AcquisitionRoute | undefined;
    for (const container of containers) {
        const sourceId = "data:resourcebyavatar/" + container.slug;
        const matches = routes.filter(r => r.rewardItemId === FORMA_ID && r.sourceId === sourceId);
        const rows = official.filter(r => r.section === "Resource Drops by Source" && r.sourceId === sourceId && r.label === "Forma");
        const expected = sourceId === rareSource ? [[0.5, 0.25], [1, 1]] : [[1, 1]];
        if (matches.length !== 1 || rows.length !== expected.length || expected.some(([chance, trigger]) =>
            !rows.some(r => r.chance === chance && r.trigger === trigger)))
            throw new Error("Forma container source changed: " + sourceId);
        const original = matches[0]!;
        if (original.sourceKind !== "enemy" || original.quantityMin !== null)
            throw new Error("Forma container route changed: " + sourceId);
        const quest = "quest" in container ? container.quest : undefined;
        const evidence = [...original.evidence.filter(e => e.field !== "drop chance conflict"), wiki,
            { source: "official" as const, dataset: "Official Forma container resource drops", recordKey: sha256,
                sourceUrl: "https://www.warframe.com/droptables", field: "Guaranteed container resource roll",
                confidence: "verified" as const }];
        const direct: AcquisitionRoute = { ...original, sourceKind: "other", quantityMin: 1, quantityMax: 1,
            context: { tableId: original.context.tableId, locationLabel: container.label, variant: "On opening the container" },
            chance: { kind: "known", value: 1, semantics: "guaranteed" }, availability: "available",
            prerequisitesDisposition: quest ? "known" : "unknown",
            prerequisites: quest ? [{ kind: "quest", id: quest }] : [], evidence };
        replacements.set(original.id, direct);
        if (sourceId === rareSource) {
            if (routes.some(r => r.sourceId === LUA_FORMA_SOURCE)) throw new Error("Duplicate Lua puzzle source.");
            puzzle = { ...direct, id: "route:forma/lua-music-puzzle-container", sourceId: LUA_FORMA_SOURCE,
                context: { locationLabel: "Lua Music Puzzle", variant: "Puzzle reward container" },
                chance: { kind: "conditional", value: 0.5, semantics: "table-slot", condition: "Container resource roll",
                    trigger: { kind: "known", value: 0.25, semantics: "independent-roll" } },
                prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: "quest_the_second_dream" }],
                evidence: [...evidence.filter(e => e.field !== "Guaranteed container resource roll"),
                    { source: "official", dataset: "Official Forma container resource drops", recordKey: sha256,
                        sourceUrl: "https://www.warframe.com/droptables", field: "25% resource roll, 50% Forma selection",
                        confidence: "verified" }, puzzleWiki] };
        }
    }
    if (!puzzle) throw new Error("Lua Forma puzzle route missing.");
    return routes.map(r => replacements.get(r.id) ?? r).concat(puzzle);
}
