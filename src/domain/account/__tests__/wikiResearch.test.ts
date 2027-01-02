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
        expect(queenOfSuns).toMatchObject({ rankRequired: 0, costs: [{ kind: "currency", name: "Chips", amount: 2_000 }] });
        expect(queenOfSuns?.detailsUnverified).toBeUndefined();
        expect(vendor(FORNAX_ENTRY, "helamek").find(o => o.name === "Plat Flip Emote"))
            .toMatchObject({ rankRequired: 0, costs: [{ kind: "currency", name: "Chips", amount: 1_000_000 }] });
        const garvon = vendor(FORNAX_ENTRY, "garvon");
        expect(garvon.filter(o => o.name.startsWith("Trade-in:"))).toHaveLength(5);
        expect(garvon.find(o => o.name === "Fornax Alliance Ace Card"))
            .toMatchObject({ rankRequired: 0, repeatable: true, costs: [{ kind: "currency", name: "Chips", amount: 5_000 }] });
        const natahgasa = vendor(FORNAX_ENTRY, "natahgasa");
        expect(natahgasa).toHaveLength(24);
        expect(natahgasa.every(o => o.rankRequired === 5 && o.repeatable === true)).toBe(true);
        expect(natahgasa.map(o => o.name)).toEqual(expect.arrayContaining([
            "Veiled Riven Cipher", "Vosfor Cache", "20,000 Kuva", "Riven Splicer", "Omni Forma", "Umbra Forma",
            "3 Day Credit Booster", "Tauforged Crimson Archon Shard", "Emerald Archon Shard"
        ]));
        const catulast = vendor(CLEAVING_GLAIVE_ENTRY, "catulast");
        expect(catulast.filter(o => o.name.startsWith("Trade-in:"))).toHaveLength(6);
        expect(catulast.find(o => o.name === "Perita's Entomologist Honoria"))
            .toMatchObject({ rankRequired: 5, costs: [{ kind: "standing", amount: 5_000 }] });
        const catulastRelics = catulast.filter(o => o.name.endsWith("Relic"));
        expect(catulastRelics).toHaveLength(22);
        expect(catulastRelics.map(o => o.name)).toEqual(expect.arrayContaining(["Lith N27 Relic", "Lith O8 Relic", "Neo D11 Relic"]));
        expect(catulast.find(o => o.quantityGranted === 15))
            .toMatchObject({ rankRequired: 0, repeatable: true, costs: [{ kind: "item", name: "Distilled Lashali", qty: 225 }] });
    });
});
