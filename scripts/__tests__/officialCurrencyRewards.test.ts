import { describe, expect, it } from "vitest";
import { buildIndexCurrencyRewards, buildOfficialCurrencyRewards, parseOfficialCurrencyLabel } from "../lib/officialCurrencyRewards";
import { currencyRewardDisplayName, currencyRewardBucket, currencyRewardBucketPath, currencySourceForStarChartNode } from "../../src/domain/items/currencyRewardData";

const row = { section: "Missions", sourceId: "data:node/mars/ara", label: "3X 1,500 Credits Cache",
    chance: 0.25, rotation: "A", gameMode: "Capture", isEvent: false };
const sources = { [row.sourceId]: { label: "Mars - Ara" } };

describe("official currency rewards", () => {
    it("records Void Surplus Endo as a paid vendor roll", () => {
        const voidRow = { section: "Additional Item Drops by Source", sourceId: "data:additionalitembyavatar/void-surplus",
            label: "15000 Endo", chance: .02, trigger: 1 };
        const result = buildOfficialCurrencyRewards([voidRow], { [voidRow.sourceId]: { label: "Void Surplus" } });
        expect(result.rewards[0]).toMatchObject({ sourceId: "data:vendor/baro-ki-teer/void-surplus", sourceKind: "vendor",
            currencyId: "currency:endo", unitsPerBundle: 15000, availability: "rotational",
            costs: [{ currencyId: "currency:credits", amount: 50000 }],
            chance: { kind: "known", value: .02, semantics: "table-slot" } });
        expect(() => buildOfficialCurrencyRewards([{ ...voidRow, chance: .03 }],
            { [voidRow.sourceId]: { label: "Void Surplus" } })).toThrow("Void Surplus");
    });
    it("retains bundle multiplicity and rejects non-currency names", () => {
        expect(parseOfficialCurrencyLabel(row.label)).toEqual({ currencyId: "currency:credits", bundleCount: 3, unitsPerBundle: 1500 });
        expect(parseOfficialCurrencyLabel("400 Endo")).toEqual({ currencyId: "currency:endo", bundleCount: 1, unitsPerBundle: 400 });
        expect(parseOfficialCurrencyLabel("1 Credit Bundle")).toBeNull();
        expect(parseOfficialCurrencyLabel("0 Endo")).toBeNull();
    });
    it("deduplicates identical rows and withholds conflicting chances", () => {
        const same = buildOfficialCurrencyRewards([row, row], sources);
        expect(same.rewards).toHaveLength(2);
        expect(same.rewards.map(r => r.matchingSlot).sort()).toEqual([1, 2]);
        expect([...same.coveredRowIndexes]).toEqual([0, 1]);
        const other = { ...row, section: "Sorties", sourceId: "data:sortie" };
        const conflict = buildOfficialCurrencyRewards([other, { ...other, chance: 0.5 }], { "data:sortie": { label: "Sortie" } });
        expect(conflict.rewards).toHaveLength(0);
        expect(conflict.coveredRowIndexes.size).toBe(0);
    });
    it("preserves distinct rotations and conditional enemy table rolls", () => {
        const enemy = { section: "Mod Drops by Source", sourceId: "data:enemymod/test", label: "80 Endo",
            chance: 0.005, trigger: 0.03, tableFingerprint: "hash", sourceTableId: "table-a" };
        const result = buildOfficialCurrencyRewards([row, { ...row, rotation: "B" }, enemy,
            { ...enemy, sourceTableId: undefined }], { ...sources, [enemy.sourceId]: { label: "Test enemy" } });
        expect(result.rewards).toHaveLength(3);
        expect(result.rewards.find(r => r.currencyId === "currency:endo")).toMatchObject({
            context: { tableId: "official/Mod Drops by Source/data:enemymod/test/table-a" },
            chance: { kind: "conditional", value: 0.005, trigger: { kind: "known", value: 0.03 } },
        });
        expect(result.withheld).toBe(1);
    });
    it("uses stable source buckets and preserves Star Chart node identities", () => {
        expect(currencySourceForStarChartNode("node:mr/jupiter/io")).toBe("data:node/jupiter/io");
        expect(currencySourceForStarChartNode("node:mr/eris/mortem")).toBe("data:node/eris-mortem/mortem");
        expect(currencySourceForStarChartNode("node:junction_earth_mars")).toBeNull();
        const bucket = currencyRewardBucket(row.sourceId);
        expect(currencyRewardBucketPath(bucket)).toBe("data/currency-rewards/v1/" + String(bucket).padStart(2, "0") + ".json.gz");
        expect(() => currencyRewardBucketPath(32)).toThrow();
    });
});

it("maps Tau Bits to Credits while retaining the local display name", () => {
    const tau = { ...row, sourceId: "data:node/fornax/mayhem", label: "4X 10,000 Bits Cache", gameMode: "Mayhem" };
    const result = buildOfficialCurrencyRewards([tau, { ...tau, sourceId: row.sourceId }],
        { ...sources, [tau.sourceId]: { label: "Fornax - Mayhem" } });
    expect(result.rewards).toHaveLength(1);
    expect(result.rewards[0]).toMatchObject({ currencyId: "currency:credits", unitsPerBundle: 10000,
        bundleCount: 4, sourceLabel: tau.label });
    expect(currencyRewardDisplayName(result.rewards[0]!)).toBe("Bits");
    expect(result.rewards[0]!.evidence.some(e => e.dataset === "Warframe Update 45: Tau")).toBe(true);
    expect(currencyRewardDisplayName({ currencyId: "currency:credits", sourceLabel: row.label })).toBe("Credits");
    expect([...result.coveredRowIndexes]).toEqual([0]);
});
it("maps Höllars only in Höllvania to the shared Credits balance", () => {
    const hollvania = { ...row, sourceId: "data:node/hollvania/exterminate-scaldra", label: "10,000 Höllars Cache" };
    const result = buildOfficialCurrencyRewards([hollvania, { ...hollvania, sourceId: row.sourceId }],
        { ...sources, [hollvania.sourceId]: { label: "Höllvania" } });
    expect(result.rewards).toHaveLength(1);
    expect(result.rewards[0]).toMatchObject({ currencyId: "currency:credits", unitsPerBundle: 10000 });
    expect(currencyRewardDisplayName(result.rewards[0]!)).toBe("Höllars");
    expect(result.rewards[0]!.evidence.some(e => e.dataset === "Warframe Update 38: Warframe 1999")).toBe(true);
});
describe("Index wagers", () => {
    const base = "data:node/neptune/the-index-endurance";
    const wagers = [
        { risk: "low", returned: 105000, rotation: "A" },
        { risk: "medium", returned: 175000, rotation: "B" },
        { risk: "high", returned: 250000, rotation: "C" },
    ];
    const rows = ["", "-low-risk", "-medium-risk", "-high-risk"].flatMap(suffix =>
        wagers.map(w => ({ section: "Missions", sourceId: base + suffix,
            label: "Return: " + w.returned.toLocaleString("en-US"), chance: 1, rotation: w.rotation,
            gameMode: "Arena", isEvent: !!suffix })));
    const indexSources = { [base]: { label: "The Index: Endurance" } };
    it("consolidates repeated source rows into the three documented wager outcomes", () => {
        const result = buildIndexCurrencyRewards(rows, indexSources);
        expect(result.coveredRowIndexes.size).toBe(12);
        expect(result.rewards.map(r => [r.indexWager?.risk, r.indexWager?.entryCredits, r.unitsPerBundle]))
            .toEqual([["Low", 30000, 105000], ["Medium", 40000, 175000], ["High", 50000, 250000]]);
        expect(result.rewards.every(r => !r.context.rotation && r.indexWager?.payment === "once-per-match")).toBe(true);
        expect(buildOfficialCurrencyRewards(rows, indexSources).rewards).toHaveLength(3);
    });
    it("rejects incomplete or changed official contexts", () => {
        expect(() => buildIndexCurrencyRewards(rows.slice(1), indexSources)).toThrow();
        expect(() => buildIndexCurrencyRewards([{ ...rows[0]!, chance: 0.5 }, ...rows.slice(1)], indexSources)).toThrow();
    });
});

it("combines Hallowed Flame currency slots only within a complete rotation", () => {
    const sourceId = "data:transient/hallowed-flame-mission-caches";
    const slot = { section: "Dynamic Location Rewards", sourceId, label: "600 Endo", rotation: "C", chance: .1518 };
    const rows = [slot, slot, { ...slot, chance: .0553 }, { ...slot, label: "Argon Crystal", chance: .6411 }];
    const result = buildOfficialCurrencyRewards(rows, { [sourceId]: { label: "Hallowed Flame Mission Caches" } });
    expect(result.rewards).toHaveLength(1);
    expect(result.rewards[0]).toMatchObject({ publishedSlotChances: [.1518, .1518, .0553],
        chance: { value: expect.closeTo(.3589) }, context: { rotation: "C" } });
    expect([...result.coveredRowIndexes]).toEqual([0, 1, 2]);
    expect(() => buildOfficialCurrencyRewards(rows.slice(0, 3), {})).toThrow("cache table changed");
});

it("combines repeated currency slots in a complete resource cache rotation", () => {
    const sourceId = "data:node/mercury/terminus-caches";
    const row = { section: "Missions", sourceId, gameMode: "Caches", rotation: "B", label: "400 Endo", chance: .2 };
    const result = buildOfficialCurrencyRewards([row, { ...row, chance: .3 }, { ...row, label: "800 Endo", chance: .5 }],
        { [sourceId]: { label: "Mercury - Terminus (Caches)" } });
    expect(result.rewards).toHaveLength(2);
    expect(result.rewards.find(r => r.unitsPerBundle === 400)).toMatchObject({
        publishedSlotChances: [.2, .3], chance: { kind: "known", value: .5 } });
    expect([...result.coveredRowIndexes].sort()).toEqual([0, 1, 2]);
    expect(() => buildOfficialCurrencyRewards([row, row], {})).toThrow("cache currency table changed");
});

it("resolves chart cache variants to their official source", () => {
    expect(currencySourceForStarChartNode("node:mr/mercury/terminus-(caches)"))
        .toBe("data:node/mercury/terminus-caches");
    expect(currencySourceForStarChartNode("node:mr/eris/naeglar-(caches)"))
        .toBe("data:node/eris-mortem/naeglar-caches");
    expect(currencySourceForStarChartNode("node:mr/veil/h-2-cloud-(caches)"))
        .toBe("data:node/veil-proxima/h2-cloud-caches");
    expect(currencySourceForStarChartNode("node:mr/venus/orvin-haarc-(caches)"))
        .toBe("data:node/venus/orvinhaarc-caches");
    expect(currencySourceForStarChartNode("node:mr/earth/cervantes"))
        .toBe("data:node/earth/cervantes");
});
