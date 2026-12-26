import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { readIndependentRegionalBossCellPayouts, readIndependentSalvageContainerPayouts } from "../lib/independentRegionalEnemyResources";
import { buildRegionalBossResourceRoutes } from "../lib/regionalBossResourceRoutes";
import { findRegionalBossCellPayout } from "../lib/passBRouteOpportunityBridge";
import pools from "../data/region-resource-pools.v1.json";
import { parseOfficialDropTables, type OfficialRow } from "../lib/officialDropTables";
import { loadOnlineAcquisitionCorpus, parseDeDropTablesHtml, type DeOfficialCorpusManifest } from "../lib/onlineAcquisitionCorpus";
import { readPublishedRegionalResourceTables } from "../lib/regionalResourceDropTables";

const corpus = loadOnlineAcquisitionCorpus(".cache/online-acquisition-corpus");
const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.current.v1.json.gz")).toString("utf8")) as {
    sha256: string; rows: OfficialRow[];
};
const cellId = "items:/Lotus/Types/Items/MiscItems/OrokinCell";
const input = { corpus, officialRows: official.rows, officialSha256: official.sha256,
    resolveRewardCandidateIds: (name: string) => name === "Orokin Cell" ? [cellId] : [] };

const header = (name: string, odds: string) => `<tr><th>${name}</th><th>Resource Drop Chance: ${odds}%</th></tr>`;
const slot = (name: string, odds: string) => `<tr><td>${name}</td><td>${odds}</td></tr>`;
function readFixture(table: string, anchor = "resourceByAvatar") {
    const html = `<h3 id="${anchor}">Resource Drops by Source</h3><table>${table}</table>`;
    const sha256 = createHash("sha256").update(html).digest("hex");
    const manifest: DeOfficialCorpusManifest = { ...corpus.getDeManifest()!,
        dropTables: { ...corpus.getDeManifest()!.dropTables, sha256 } };
    const { rows } = parseOfficialDropTables(html);
    return readPublishedRegionalResourceTables({ getDeManifest: () => manifest,
        getDeDropRows: () => parseDeDropTablesHtml(html).rows }, rows, sha256)!;
}

describe("Complete DE Resource Drops by Source windows", () => {
    const name = "Common Grineer Storage Container";
    const source = "data:resourcebyavatar/common-grineer-storage-container";
    const common = header(name, "25.00") + slot("Region Resource", "Very Common (77.44%)");
    const ground = common + slot("Nav Coordinate", "Uncommon (22.56%)");

    it("coalesces duplicate whole windows but not an identical first slot from a sibling table", () => {
        const windows = readFixture(ground + ground + common + slot("Oxium", "Uncommon (22.56%)"))(source, name);
        expect(windows?.map(window => [window.triggerChance, window.printedCopies, window.rows.map(row => row.rawItemCell)])).toEqual([
            [.25, 2, ["Region Resource", "Nav Coordinate"]], [.25, 1, ["Region Resource", "Oxium"]],
        ]);
    });

    it("rejects a different DE section identity or a neighboring same-slug header", () => {
        expect(readFixture(ground, "resourceByDrop")(source, name)).toBeNull();
        const sibling = header("Common Grineer Storage Container!", "25.00") + slot("Region Resource", "Very Common (77.44%)");
        expect(readFixture(ground + sibling)(source, name)).toBeNull();
    });

    it("does not mistake adjacent payouts for one mutually exclusive table after the header resets", () => {
        const boss = "General Sargas Ruk";
        const bossHeader = header(boss, "100.00");
        const split = bossHeader + slot("Region Resource", "Very Common (97.42%)") + bossHeader + slot("Orokin Cell", "Rare (2.58%)");
        const windows = readFixture(split)("data:resourcebyavatar/general-sargas-ruk", boss);
        expect(windows?.map(window => window.rows.map(row => row.rawItemCell))).toEqual([["Region Resource"], ["Orokin Cell"]]);
    });

    it("retains the published Salvage container table odds without pretending Railjack tables are regional", () => {
        const readTables = readPublishedRegionalResourceTables(corpus, official.rows, official.sha256)!;
        const windows = readTables(source, name)!;
        const ground = windows.find(window => window.triggerChance === .25)!;
        expect(ground).toMatchObject({ printedCopies: 2, rows: [
            { rowIndex: 0, sourceDropChanceText: "Resource Drop Chance: 25.00%", rarityAndChanceCell: "Very Common (77.44%)" },
            { rowIndex: 1, rawItemCell: "Nav Coordinate", rarityAndChanceCell: "Uncommon (22.56%)" },
        ] });
        expect(windows.filter(window => window.triggerChance === 1).map(({ rows }) => rows[0]!.rawItemCell).sort())
            .toEqual(["Carbides", "Cubic Diodes"]);
    });
});

describe("Independent Orokin Cell boss scope", () => {
    it.each([
        ["Lt Lech Kril", "lt-lech-kril", "Ceres", "data:node/ceres/exta", "SolNode144", .0201],
        ["Captain Vor", "captain-vor", "Ceres", "data:node/ceres/exta", "SolNode144", .0201],
        ["General Sargas Ruk", "general-sargas-ruk", "Saturn", "data:node/saturn/tethys", "SolNode32", .0201],
        ["Lephantis", "lephantis", "Deimos", "data:node/deimos/magnacidium", "SolNode712", .01],
    ] as const)("keeps both printed slots for %s tied to one exact mission", (sourceHeader, enemy, locationLabel, nodeId, nodeTag, rate) => {
        const payouts = readIndependentRegionalBossCellPayouts(input).filter(payout =>
            payout.sourceId === `data:resourcebyavatar/${enemy}` && payout.evidence.nodeId === nodeId);
        expect(payouts).toHaveLength(2);
        const direct = payouts.find(payout => payout.slotIndex === 1)!;
        const regional = payouts.find(payout => payout.slotIndex === 0)!;
        expect(direct).toMatchObject({ sourceHeader, rewardItemId: cellId, quantityMin: 1, quantityMax: 1, chance: .0258, triggerChance: 1,
            evidence: { locationLabel, nodeId, mission: { locator: `Module:Missions/data :: MissionDetails (${nodeTag})` } } });
        expect(regional).toMatchObject({ rewardItemId: cellId, quantityMin: 1, quantityMax: 1, triggerChance: 1,
            evidence: { locationLabel, nodeId, selection: { excerpt: expect.stringContaining(`| ${locationLabel} || {{Resource|Orokin Cell}} || 1x`) } } });
        expect(regional.chance).toBeCloseTo(.9742 * rate, 12);
        expect(direct.evidence.selection).toBeUndefined();
        expect(direct.evidence.table.map(({ excerpt }) => excerpt)).toEqual([
            `Resource Drops by Source | ${sourceHeader} | Resource Drop Chance: 100.00% | Region Resource — Very Common (97.42%)`,
            `Resource Drops by Source | ${sourceHeader} | Resource Drop Chance: 100.00% | Orokin Cell — Rare (2.58%)`,
        ]);
    });

    it("keeps the direct Cell at the original Mars and Mercury encounters without inventing a regional Cell", () => {
        const payouts = readIndependentRegionalBossCellPayouts(input)
            .filter(payout => payout.evidence.regionId === "planet:mars" || payout.evidence.regionId === "planet:mercury");
        expect(payouts.map(payout => [payout.sourceId, payout.evidence.nodeId, payout.slotIndex, payout.chance])).toEqual([
            ["data:resourcebyavatar/lt-lech-kril", "data:node/mars/war", 1, .0258],
            ["data:resourcebyavatar/captain-vor", "data:node/mercury/tolstoj", 1, .0258],
        ]);
    });

    it("permits neither the aggregate quote nor the right odds at the wrong encounter", () => {
        const sourceId = "data:resourcebyavatar/captain-vor";
        const sourceRows = official.rows.filter(row => row.sourceId === sourceId && row.section === "Resource Drops by Source");
        const catalog = Object.fromEntries(Object.values(pools.ids).map(path => [`items:/Lotus/Types/${path}`, {}]));
        const cells = buildRegionalBossResourceRoutes(sourceRows, catalog).routes.filter(route => route.rewardItemId === cellId);
        const proof = readIndependentRegionalBossCellPayouts(input);
        const direct = cells.find(route => route.context.variant === "Direct Orokin Cell slot")!;
        const regional = cells.find(route => route.id.endsWith("/regional"))!;
        expect(findRegionalBossCellPayout(direct, proof)).toMatchObject({ slotIndex: 1, triggerChance: 1, chance: .0258 });
        expect(findRegionalBossCellPayout(regional, proof)).toMatchObject({ slotIndex: 0, triggerChance: 1,
            evidence: { selection: { locator: "Region Resource#Calculated_Drop_Chances" } } });
        if (direct.chance.kind !== "conditional") throw new Error("Expected the published direct slot");
        expect(findRegionalBossCellPayout({ ...direct, chance: { ...direct.chance, value: .0258 + .9742 * .0201 } }, proof)).toBeUndefined();
        expect(findRegionalBossCellPayout({ ...regional, context: { ...regional.context, nodeId: "data:node/mercury/tolstoj" } }, proof)).toBeUndefined();
    });

    it("does not count either slot if the independently normalized source window is incomplete", () => {
        const sourceId = "data:resourcebyavatar/lephantis";
        const region = official.rows.find(row => row.sourceId === sourceId && row.label === "Region Resource")!;
        expect(readIndependentRegionalBossCellPayouts({ ...input, officialRows: [region] })).toEqual([]);
    });
});

describe("Independent named Salvage container scope", () => {
    it("requires the regional label on an exact gallery entry, not just a generic Grineer container", () => {
        const payouts = readIndependentSalvageContainerPayouts({ ...input,
            resolveRewardCandidateIds: label => label === "Salvage" ? ["items:/Lotus/Types/Items/MiscItems/Salvage"] : [] });
        expect(payouts.map(payout => [payout.sourceId, payout.evidence.locationLabel])).toEqual([
            ["data:resourcebyavatar/dusty-storage-container", "Mars"],
            ["data:resourcebyavatar/dusty-storage-crate", "Mars"],
            ["data:resourcebyavatar/polished-storage-container", "Kuva Fortress"],
            ["data:resourcebyavatar/polished-storage-crate", "Kuva Fortress"],
        ]);
        const dusty = payouts[0]!;
        expect(dusty).toMatchObject({ triggerChance: .25, quantityMin: 75, quantityMax: 150, evidence: {
            membership: { excerpt: "File:DustyStorageContainer.png|Dusty Container<br />([[Mars]])" },
            selection: { excerpt: "| Mars || {{Resource|Salvage}} || 75-150x || Common || 75.88%" },
            outerRoll: { excerpt: expect.stringContaining("Resource Drop Chance: 25.00% | Region Resource — Very Common (77.44%)") },
            containerTable: { excerpt: expect.stringContaining("{{#expr: 0.25 * 0.7744 * 100}}") },
        } });
        expect(dusty.chance).toBeCloseTo(.7744 * .7588, 12);
    });
});
