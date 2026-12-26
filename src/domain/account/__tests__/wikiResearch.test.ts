import { describe, expect, it } from "vitest";
import { getCodexScanDisposition, getCodexScanProgress, getCodexScanRequirement } from "../codexRequirements";
import { FORNAX_ENTRY, CLEAVING_GLAIVE_ENTRY } from "../../catalog/syndicates/vendorEntries/tau";

describe("Wiki-backed account reference data", () => {
    it("prefers exact enemy paths and labels name-based matches", () => {
        expect(getCodexScanRequirement("/Lotus/Types/Enemies/Grineer/AIWeek/MinigunBombard"))
            .toMatchObject({ scans: 5, match: "verified-alias" });
        expect(getCodexScanRequirement("/Lotus/Types/Enemies/Grineer/AIWeek/Avatars/HeavyFemaleGrineerAvatar"))
            .toMatchObject({ scans: 5, match: "path" });
        expect(getCodexScanDisposition("/Lotus/Types/Enemies/Grineer/AIWeek/Avatars/HeavyFemaleGrineerAvatar")).toBe("exact-path");
        expect(getCodexScanProgress("/Lotus/Types/Enemies/Grineer/AIWeek/MinigunBombard", 4)).toBe("incomplete");
        expect(getCodexScanProgress("/Lotus/Types/Enemies/Grineer/AIWeek/MinigunBombard", 5)).toBe("complete");
        expect(getCodexScanProgress("/unknown", 100)).toBe("unknown");
        expect(getCodexScanRequirement("/unknown")).toBeUndefined();
    });

    it("records Tau sacrifices, vendor prices and weekly exchange costs", () => {
        const vendor = (entry: typeof FORNAX_ENTRY, id: string) => entry.vendors?.find(v => v.id === id)?.offerings ?? [];
        expect(CLEAVING_GLAIVE_ENTRY.rankUps.find(r => r.rank === 5)).toMatchObject({
            costs: expect.arrayContaining([
                { kind: "item", name: "Distilled Lashali", qty: 75 },
                { kind: "currency", name: "Bits", amount: 200_000 }
            ])
        });
        expect(vendor(FORNAX_ENTRY, "vyathan").find(o => o.name === "Rain & Shine Right Gauntlet Blueprint"))
            .toMatchObject({ rankRequired: 3, costs: [{ kind: "standing", amount: 5_000 }] });
        const queenOfSuns = vendor(FORNAX_ENTRY, "helamek").find(o => o.name === "Queen Of Suns Decoration");
        expect(queenOfSuns).toMatchObject({ detailsUnverified: true, costs: [{ kind: "currency", name: "Chips", amount: 2_000 }] });
        expect(queenOfSuns?.rankRequired).toBeUndefined();
        expect(vendor(FORNAX_ENTRY, "helamek").find(o => o.name === "Plat Flip Emote"))
            .toMatchObject({ detailsUnverified: true, costs: [{ kind: "currency", name: "Chips", amount: 1_000_000 }] });
        expect(vendor(FORNAX_ENTRY, "natahgasa")).toHaveLength(0);
        const catulastRelics = vendor(CLEAVING_GLAIVE_ENTRY, "catulast").filter(o => o.name.endsWith("Relic"));
        expect(catulastRelics).toHaveLength(22);
        expect(catulastRelics.map(o => o.name)).toEqual(expect.arrayContaining(["Lith N27 Relic", "Lith O8 Relic", "Neo D11 Relic"]));
        expect(vendor(CLEAVING_GLAIVE_ENTRY, "catulast").find(o => o.quantityGranted === 15))
            .toMatchObject({ repeatable: true, costs: [{ kind: "item", name: "Distilled Lashali", qty: 225 }] });
    });
});
