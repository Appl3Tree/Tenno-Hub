/** Exact reward-definition IDs that grant an inventory resource.
 * Retain original IDs for imports and source reconciliation. WFCD lists these
 * separately from the corresponding resource records in Misc.json.
 */
export const SALVAGE_RESOURCE_ID = "items:/Lotus/Types/Items/MiscItems/Salvage";
const prefix = "items:/Lotus/Types/Items/MiscItems/";
const rewardDefinitions = new Map<string, string>([
    ...["Salvage1000JunctionReward", "Salvage450TutorialQuest", "Salvage500JunctionReward", "SalvageRaidTutorial"]
        .map(id => [prefix + id, SALVAGE_RESOURCE_ID] as const),
    ...["PolymerBundle240TutorialQuest", "PolymerBundleRaidTutorial"]
        .map(id => [prefix + id, prefix + "PolymerBundle"] as const),
]);

/** Search presents the inventory resource once. Reward definitions remain addressable. */
export function getResourceRewardInventoryId(id: string): string | null {
    return rewardDefinitions.get(id.startsWith("items:") ? id : "items:" + id) ?? null;
}
