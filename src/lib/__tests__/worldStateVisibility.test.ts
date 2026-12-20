import { describe, expect, it } from "vitest";
import { PR } from "../../domain/ids/prereqIds";
import type { WorldStateData } from "../worldStateCache";
import { filterWorldStateNodeContent } from "../worldStateVisibility";

function makeWorldData(): WorldStateData {
    return {
        apiTimestamp: "2026-12-19T12:00:00.000Z",
        alertsApiTimestamp: "2026-12-19T12:00:00.000Z",
        buildLabel: "2026.12.19",
        alerts: [
            {
                id: "tau-alert",
                activation: "2026-12-19T10:00:00.000Z",
                expiry: "2026-12-19T14:00:00.000Z",
                node: "Survival (Fornax)",
                nodeRegion: "tau",
                missionType: "Survival",
                faction: "Fornax Drowners",
                reward: "Moonflesh",
                credits: 0,
                items: ["Moonflesh"],
            },
        ],
        cetusCycle: null,
        vallisCycle: null,
        cambionCycle: null,
        zarimanCycle: { id: "z1", expiry: "2026-12-19T13:00:00.000Z", state: "corpus", isCorpus: true },
        earthCycle: null,
        duviriCycle: { state: "anger", expiry: "2026-12-19T13:00:00.000Z", choices: [] },
        nightwave: null,
        sortie: null,
        archonHunt: null,
        fissures: [],
        invasions: [],
        events: [],
        voidTrader: null,
        voidTraders: [],
        vaultTrader: null,
        dailyDeals: [],
        syndicateMissions: [],
        archimedeas: [
            { tag: "CT_LAB", endDate: "2026-12-21T00:00:00.000Z", expired: false, variants: [] },
            { tag: "CT_HEX", endDate: "2026-12-21T00:00:00.000Z", expired: false, variants: [] },
        ],
        arbitration: null,
        kuva: [],
        sentientOutposts: null,
        steelPath: null,
        constructionProgress: null,
        calendar: { days: [], season: "Winter" },
        faceoffBonus: { active: true },
        flashSales: [],
        globalUpgrades: [],
        news: [],
    };
}

describe("worldStateVisibility spoilerProtection", () => {
    it("gates Tau, Duviri, Zariman, CT_LAB, CT_HEX, calendar, and faceoffBonus when spoilerProtection is true", () => {
        const filtered = filterWorldStateNodeContent(makeWorldData(), {}, true);
        expect(filtered.alerts).toHaveLength(0);
        expect(filtered.duviriCycle).toBeNull();
        expect(filtered.zarimanCycle).toBeNull();
        expect(filtered.archimedeas).toHaveLength(0);
        expect(filtered.calendar).toBeNull();
        expect(filtered.faceoffBonus).toBeNull();
    });

    it("reveals Zariman, Deep Archimedea, and Temporal Archimedea as their quests are completed", () => {
        const filtered = filterWorldStateNodeContent(
            makeWorldData(),
            {
                [PR.ANGELS_ZARIMAN]: true,
                [PR.WHISPERS_WALL]: true,
                [PR.THE_HEX]: true,
            },
            true,
        );
        expect(filtered.zarimanCycle).not.toBeNull();
        expect(filtered.archimedeas.map((a) => a.tag)).toEqual(["CT_LAB", "CT_HEX"]);
        expect(filtered.calendar).not.toBeNull();
        expect(filtered.faceoffBonus).not.toBeNull();
    });

    it("shows all content unlocked when spoilerProtection is false", () => {
        const filtered = filterWorldStateNodeContent(makeWorldData(), {}, false);
        expect(filtered.alerts).toHaveLength(1);
        expect(filtered.duviriCycle).not.toBeNull();
        expect(filtered.zarimanCycle).not.toBeNull();
        expect(filtered.archimedeas).toHaveLength(2);
        expect(filtered.calendar).not.toBeNull();
        expect(filtered.faceoffBonus).not.toBeNull();
    });
});
