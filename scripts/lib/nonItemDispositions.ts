export type NonItemCandidate = {
    id: string; name: string | null; categories: string[]; inCatalog: boolean; roles: string[];
    routeIds: string[]; recipeIds: string[]; dependentCount: number;
};
type UpstreamEntity = { uniqueName?: string; name?: string; category?: string };

/** Only exact catalog-only entities and explicitly reviewed legacy quest keys qualify. Any item role keeps
 * the identity in the acquisition queue for individual review. */
export function buildNonItemDispositions(items: readonly NonItemCandidate[], raw: readonly UpstreamEntity[],
    isInventoryItem: (id: string) => boolean) {
    const byId = new Map(raw.filter(row => row.uniqueName).map(row => ["items:" + row.uniqueName, row]));
    return items.flatMap(item => {
        const legacyQuestKeys: Record<string, { name: string; category: string }> = {
            "items:/Lotus/Types/Keys/FairyQuest/FairyQuestKeyChain": { name: "The Silver Grove", category: "Quests" },
            "items:/Lotus/Types/Keys/FairyQuestKeyBlueprint": { name: "Blueprint", category: "Components" },
        };
        const legacy = legacyQuestKeys[item.id];
        if (legacy) {
            const source = byId.get(item.id);
            if (!item.inCatalog || isInventoryItem(item.id) || item.roles.length !== 1 || item.roles[0] !== "catalog"
                || item.routeIds.length || item.recipeIds.length || item.dependentCount || source?.name !== legacy.name)
                throw new Error("Review legacy Silver Grove identity: " + item.id);
            return [{ id: item.id, name: item.name, status: "verified" as const, disposition: "internal legacy quest key",
                evidence: { sourcePath: "external/warframe-items/raw/All.json", recordPath: source.uniqueName,
                    category: legacy.category, sourceUrl: "https://wiki.warframe.com/w/The_Silver_Grove?oldid=2827553" },
                rationale: "The current quest starts through the quest interface and requires Apothic blueprints. The legacy quest key and its blueprint are non-inventory records.",
                nextAction: "Recheck if the quest gains a player-facing key or blueprint." }];
        }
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
