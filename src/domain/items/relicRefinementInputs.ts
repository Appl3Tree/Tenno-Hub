import familiesJson from "../../data/_generated/farming-relic-refinement-families.v1.auto.json";
import type { AcquisitionInputOption } from "../logic/sharedRequirementEngine";

type Family = [string, string, string, string];
export const VOID_TRACES_ID = "items:/Lotus/Types/Items/MiscItems/VoidTearDrop";
const traces = [0, 25, 50, 100] as const;

export function refinementOptionsForFamily(family: Family, itemId: string): AcquisitionInputOption[] {
    const target = family.indexOf(itemId);
    if (target < 1) return [];
    return family.slice(0, target).map((input, index) => ({
        outputQuantity: 1,
        inputs: [{ itemId: input, count: 1 }, { itemId: VOID_TRACES_ID, count: traces[target]! - traces[index]! }],
    }));
}

let familiesByItem: Map<string, Family> | undefined;
export function getRelicRefinementInputOptions(itemId: string): AcquisitionInputOption[] | undefined {
    if (!familiesByItem) {
        familiesByItem = new Map();
        for (const family of familiesJson as Family[]) for (const id of family.slice(1)) familiesByItem.set(id, family);
    }
    const family = familiesByItem.get(itemId);
    return family ? refinementOptionsForFamily(family, itemId) : undefined;
}
