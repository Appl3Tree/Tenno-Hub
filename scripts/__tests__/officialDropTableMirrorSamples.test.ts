import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

type RawRecord = Record<string, unknown>;

const DROP_ROOT = path.resolve(process.cwd(), "external/warframe-drop-data/raw");

function readTable(file: string, key: string): unknown {
    const root: unknown = JSON.parse(readFileSync(path.join(DROP_ROOT, file), "utf8"));
    if (!root || typeof root !== "object" || Array.isArray(root)) return undefined;
    return (root as RawRecord)[key];
}

function records(value: unknown): RawRecord[] {
    return Array.isArray(value)
        ? value.filter((row): row is RawRecord => row !== null && typeof row === "object" && !Array.isArray(row))
        : [];
}

function chanceByName(rows: unknown, name: string): number | undefined {
    const row = records(rows).find((entry) => entry.itemName === name);
    return typeof row?.chance === "number" ? row.chance : undefined;
}

function rewardRowsByRefinement(relic: RawRecord): RawRecord[] {
    return records(relic.rewards);
}

/**
 * Bounded source check against the current Digital Extremes PC drop table,
 * checked 2026-12-14 (the page itself says last updated 2026-12-10).
 * The official table describes itself as non-comprehensive, so these fixtures
 * verify representative rows only; they do not establish mirror-wide parity.
 * Source: https://www.warframe.com/droptables
 */
describe("WFCD drop mirror against current official samples", () => {
    const missionRoot = readTable("missionRewards.json", "missionRewards") as RawRecord;
    const relicRows = records(readTable("relics.json", "relics"));

    it("matches representative mission rotation and boss tables", () => {
        const apollodorus = ((missionRoot.Mercury as RawRecord).Apollodorus as RawRecord).rewards as RawRecord;
        const caloris = ((missionRoot.Mercury as RawRecord).Caloris as RawRecord).rewards as RawRecord;
        const tolstoj = ((missionRoot.Mercury as RawRecord).Tolstoj as RawRecord).rewards;

        expect(chanceByName(apollodorus.B, "Lith P10 Relic")).toBe(7.69);
        expect(chanceByName(apollodorus.C, "Lith P10 Relic")).toBe(11.06);
        expect(chanceByName(caloris.B, "Vapor Specter Blueprint")).toBe(100);
        expect(chanceByName(caloris.C, "Phase Specter Blueprint")).toBe(100);
        expect(chanceByName(tolstoj, "Seer Blueprint")).toBe(38.72);
        expect(chanceByName(tolstoj, "Seer Barrel")).toBe(38.72);
        expect(chanceByName(tolstoj, "Seer Receiver")).toBe(22.56);
    });

    it("matches all Axi A2 relic refinements and their distinct reward weights", () => {
        const axiA2 = relicRows.filter((row) => row.tier === "Axi" && row.relicName === "A2");
        const chancesByState = new Map(axiA2.map((row) => [row.state, new Map(
            rewardRowsByRefinement(row).map((reward) => [reward.itemName, reward.chance]),
        )]));
        const expected: Record<string, Record<string, number>> = {
            Intact: {
                "Aklex Prime Link": 2,
                "Aklex Prime Blueprint": 11,
                "Lex Prime Blueprint": 11,
                "Lex Prime Receiver": 25.33,
                "Forma Blueprint": 25.33,
                "Lex Prime Barrel": 25.33,
            },
            Exceptional: {
                "Aklex Prime Link": 4,
                "Aklex Prime Blueprint": 13,
                "Lex Prime Blueprint": 13,
                "Lex Prime Receiver": 23.33,
                "Forma Blueprint": 23.33,
                "Lex Prime Barrel": 23.33,
            },
            Flawless: {
                "Aklex Prime Link": 6,
                "Aklex Prime Blueprint": 17,
                "Lex Prime Blueprint": 17,
                "Lex Prime Receiver": 20,
                "Forma Blueprint": 20,
                "Lex Prime Barrel": 20,
            },
            Radiant: {
                "Aklex Prime Link": 10,
                "Aklex Prime Blueprint": 20,
                "Lex Prime Blueprint": 20,
                "Lex Prime Receiver": 16.67,
                "Forma Blueprint": 16.67,
                "Lex Prime Barrel": 16.67,
            },
        };

        for (const [state, expectedRewards] of Object.entries(expected)) {
            expect(Object.fromEntries(chancesByState.get(state) ?? [])).toEqual(expectedRewards);
        }
    });
});
