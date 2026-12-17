export type NonItemCandidate = {
    id: string; name: string | null; categories: string[]; inCatalog: boolean; roles: string[];
    routeIds: string[]; recipeIds: string[]; dependentCount: number;
};
type UpstreamEntity = { uniqueName?: string; name?: string; category?: string };

/** Only exact, catalog-only enemy and node entities qualify. Any item role keeps
 * the identity in the acquisition queue for individual review. */
export function buildNonItemDispositions(items: readonly NonItemCandidate[], raw: readonly UpstreamEntity[],
    isInventoryItem: (id: string) => boolean) {
    const byId = new Map(raw.filter(row => row.uniqueName).map(row => ["items:" + row.uniqueName, row]));
    return items.flatMap(item => {
        if (!item.inCatalog || item.categories.length !== 1 || !["Enemy", "Node"].includes(item.categories[0]!)
            || item.roles.length !== 1 || item.roles[0] !== "catalog" || item.routeIds.length
            || item.recipeIds.length || item.dependentCount || isInventoryItem(item.id)) return [];
        const source = byId.get(item.id);
        if (!source || source.category !== item.categories[0] || !source.name
            || source.name.toLowerCase() !== item.name?.toLowerCase()) return [];
        const category = source.category as "Enemy" | "Node";
        return [{ id: item.id, name: item.name, status: "verified" as const,
            disposition: category === "Enemy" ? "non-item enemy entity" : "non-item Star Chart node",
            evidence: { sourcePath: "external/warframe-items/raw/All.json", recordPath: source.uniqueName,
                category, sourceUrl: "https://github.com/WFCD/warframe-items/blob/63945b254a005924b225d6c2f5638b00eb6d78a4/data/json/All.json" },
            rationale: "The exact upstream record is an entity, with no inventory, reward, recipe or input role in the audited graph.",
            nextAction: "Recheck if the upstream category or acquisition graph changes." }];
    });
}
