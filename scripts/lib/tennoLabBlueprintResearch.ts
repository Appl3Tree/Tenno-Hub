import snapshot from "../data/acquisition-overhaul/tenno-lab-warframe-blueprints.v1.json";

/** The five independently reviewed main blueprints have separate clan research unlocks. */
export function tennoLabWarframeBlueprintResearchId(itemId: string | null): string | undefined {
    const item = snapshot.entries.find(entry => entry.itemId === itemId);
    return item && `clan_research_${item.page.toLowerCase()}`;
}
