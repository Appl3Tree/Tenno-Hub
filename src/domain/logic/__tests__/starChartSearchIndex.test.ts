import { describe, expect, it } from "vitest";
import {
    buildStarChartSearchIndex,
    isEndlessStarChartMission,
    normalizeStarChartQuery,
    searchStarChart,
} from "../starChartSearchIndex";

describe("starChartSearchIndex", () => {
    const entries = buildStarChartSearchIndex([
        {
            id: "node:mr/earth/lith",
            name: "Lith",
            region: "Earth",
            missionType: "Defense",
            faction: "Grineer",
            items: ["Lith A14", "Vitality"],
            resources: ["Ferrite", "Neurodes"],
            endless: true,
        },
        {
            id: "node:mr/hollvania/kobinn-west",
            name: "Köbinn West",
            region: "Höllvania",
            missionType: "Legacyte Harvest",
            faction: "Techrot",
            aliases: ["Legacyte Harvest"],
            items: ["Arcane Bellicose"],
            resources: ["Höllars", "Techrot Chitin"],
            endless: true,
        },
        {
            id: "node:mr/perita/silicate",
            name: "Silica",
            region: "Perita",
            missionType: "Engineer Defense",
            faction: "Sump Dazannah",
            items: ["Sensate Rounds"],
            resources: ["Distilled Lashali"],
            endless: false,
        },
    ]);

    it("normalizes diacritics and punctuation so Höllvania / Köbinn match plain ASCII queries", () => {
        expect(normalizeStarChartQuery("Köbinn West (Höllvania)")).toBe("kobinn west hollvania");
        const hits = searchStarChart(entries, { query: "kobinn hollvania bellicose" });
        expect([...hits]).toEqual(["node:mr/hollvania/kobinn-west"]);
    });

    it("matches dropped items, relics, resources, and live World State text", () => {
        const live = new Map<string, readonly string[]>([
            ["node:mr/perita/silicate", ["Omnia Fissure", "Steel Path Incursion"]],
        ]);
        expect([...searchStarChart(entries, { query: "neurodes lith a14" })]).toEqual(["node:mr/earth/lith"]);
        expect([...searchStarChart(entries, { query: "omnia fissure" }, { live })]).toEqual(["node:mr/perita/silicate"]);
    });

    it("honors endlessOnly, incompleteOnly, wantedOnly, and liveOnly filters", () => {
        const context = {
            complete: {
                "node:mr/earth/lith": true,
                "node:mr/hollvania/kobinn-west": false,
                "node:mr/perita/silicate": false,
            },
            wanted: new Set(["node:mr/hollvania/kobinn-west"]),
            live: new Map<string, readonly string[]>([["node:mr/earth/lith", ["Void Fissure"]]]),
        };

        expect([...searchStarChart(entries, { query: "", endlessOnly: true })]).toEqual([
            "node:mr/earth/lith",
            "node:mr/hollvania/kobinn-west",
        ]);
        expect([...searchStarChart(entries, { query: "", incompleteOnly: true }, context)]).toEqual([
            "node:mr/hollvania/kobinn-west",
            "node:mr/perita/silicate",
        ]);
        expect([...searchStarChart(entries, { query: "", wantedOnly: true }, context)]).toEqual([
            "node:mr/hollvania/kobinn-west",
        ]);
        expect([...searchStarChart(entries, { query: "", liveOnly: true }, context)]).toEqual([
            "node:mr/earth/lith",
        ]);
    });

    it("distinguishes endless modes from non-endless Engineer Defense, Mobile Defense, Shrine Defense, and Faceoff", () => {
        expect(isEndlessStarChartMission("Defense")).toBe(true);
        expect(isEndlessStarChartMission("Void Cascade")).toBe(true);
        expect(isEndlessStarChartMission("Racket")).toBe(true);
        expect(isEndlessStarChartMission("Mayhem")).toBe(true);
        expect(isEndlessStarChartMission("Sandstorm Survival")).toBe(true);
        expect(isEndlessStarChartMission("Harvest")).toBe(true);
        expect(isEndlessStarChartMission("Engineer Defense")).toBe(false);
        expect(isEndlessStarChartMission("Mobile Defense")).toBe(false);
        expect(isEndlessStarChartMission("Shrine Defense")).toBe(false);
        expect(isEndlessStarChartMission("Faceoff")).toBe(false);
    });
});
