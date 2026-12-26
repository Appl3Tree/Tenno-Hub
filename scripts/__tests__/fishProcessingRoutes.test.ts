import { describe, expect, it } from "vitest";
import { buildFishProcessingRoutes } from "../lib/fishProcessingRoutes";
import { readWikiFishSpeciesDissection } from "../lib/wikiFishDissection";

const fish = "items:/Lotus/Types/Items/Fish/";
const scrap = "Solaris/FishParts/GenericFishScrapItem";
const meat = "Eidolon/FishParts/EidolonFishMeatItem";
const scales = "Eidolon/FishParts/EidolonFishScalesItem";
const catalog = (...ids: string[]) => Object.fromEntries(ids.map(id => [`${fish}${id}`, {}]));

const disputes = [
    ["Eidolon/BothCommonFishAItemMedium", meat, 4, 3, 2703409],
    ["Eidolon/DayCommonFishBItemLarge", meat, 4, 3, 2703419],
    ["Eidolon/DayCommonFishAItemMedium", scales, 2, 3, 2703407],
    ["Solaris/OrokinBothRareFishAItem", scrap, 1, 3, 2794685],
    ["Solaris/OrokinBothRareFishAMediumItem", scrap, 3, 4, 2794685],
    ["Solaris/SolarisCoolUncommonFishAMediumItem", scrap, 5, 4, 2703430],
    ["Solaris/SolarisCoolUncommonFishALargeItem", scrap, 7, 5, 2703430],
] as const;

function wikiLead(title: string, wikitext: string) {
    return { fullAcquisitionSections: [{ heading: "Lead", headingPath: "Lead", level: 0,
        anchor: "", locator: `${title}#Lead`, wikitext, plainText: "" }] };
}

describe("fish dissection", () => {
    it.each(disputes)("uses the corroborated species slot for %s, not the competing summary", (input, reward, quantity, competing, revision) => {
        const routes = buildFishProcessingRoutes(catalog(input, reward));
        expect(routes).toEqual([expect.objectContaining({
            inputs: [{ itemId: fish + input, count: 1 }], rewardItemId: fish + reward,
            quantityMin: quantity, quantityMax: quantity, costs: [],
            disagreements: [expect.objectContaining({ acceptedValue: String(quantity), competingValue: String(competing) })],
            evidence: expect.arrayContaining([expect.objectContaining({ source: "warframe-wiki", sourceRevision: `revid:${revision}` })]),
        })]);
    });

    it("offers Daughter's missing Flagellocanth recipes only for sizes whose exact IDs are in the catalog", () => {
        const small = "Deimos/InfestedRareAFishItem";
        const large = "Deimos/InfestedRareAFishItemLarge";
        const stemRoot = "Deimos/FishParts/DeimosInfestedFishFPartItem";
        const gill = "Deimos/FishParts/DeimosGenericOrokinFishPartItem";
        const routes = buildFishProcessingRoutes(catalog(small, large, stemRoot, gill));
        expect(routes.map(route => ({ reward: route.rewardItemId, input: route.inputs[0]?.itemId, quantity: route.quantityMin })))
            .toEqual([small, large].map(id => ({ reward: fish + stemRoot, input: fish + id, quantity: 1 })));
    });

    it("reads multiline hybrid species cells independently, with B/A/M rather than S/M/L", () => {
        const page = wikiLead("Aquapulmo", `{| class="wikitable"
|-
!Basic
!Adorned
!Magnificent
|-
|{{Resource|Benign Infested Tumor}} x2<br />{{Resource|Pustulent Cognitive Nodule}} x1
|{{Resource|Benign Infested Tumor}} x4<br />{{Resource|Pustulent Cognitive Nodule}} x1
|
{{Resource|Benign Infested Tumor}} x8<br />
{{Resource|Pustulent Cognitive Nodule}} x2
|}`);
        const cells = readWikiFishSpeciesDissection(page);
        expect(cells.filter(cell => cell.product === "Pustulent Cognitive Nodule").map(cell => [cell.grade, cell.sizeCode, cell.quantity]))
            .toEqual([["Basic", "B", 1], ["Adorned", "A", 1], ["Magnificent", "M", 2]]);
        expect(cells.find(cell => cell.grade === "Magnificent" && cell.product === "Pustulent Cognitive Nodule"))
            .toMatchObject({ locator: expect.stringContaining(".column[Magnificent]"), excerpt: "{{Resource|Pustulent Cognitive Nodule}} x2" });
    });

    it("does not treat standing rows or duplicated same-grade part counts as independent yields", () => {
        const table = `{| class="wikitable"
|-
!Basic
!Adorned
!Magnificent
|-
|{{sc|600}}
|{{sc|800}}
|{{sc|1,000}}
|-
|{{Resource|Scrap}} x4
|{{Resource|Scrap}} x6
|{{Resource|Scrap}} x8
|}`;
        const cells = readWikiFishSpeciesDissection(wikiLead("Synathid", table));
        expect(cells.map(cell => [cell.product, cell.sizeCode, cell.quantity])).toEqual([["Scrap", "B", 4], ["Scrap", "A", 6], ["Scrap", "M", 8]]);
        expect(readWikiFishSpeciesDissection(wikiLead("Synathid", table.replace(" x6", " x6<br />{{Resource|Scrap}} x7")))).toEqual([]);
    });
});
