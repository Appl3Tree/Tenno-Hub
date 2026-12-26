import { describe, expect, it } from "vitest";
import { STAR_CHART_NODES } from "../../src/domain/catalog/starChart/nodes";
import { isRegionalResourceMission, regionalResourceSourceId } from "../lib/regionResourceMission";

describe("regional resource mission scope", () => {
    const get = (id: string) => {
        const node = STAR_CHART_NODES.find(n => n.id === id);
        if (!node) throw new Error("Missing fixture " + id);
        return node;
    };
    it("includes ground and Dark Sector missions and ground assassinations", () => {
        for (const id of ["node:mr/saturn/cassini", "node:mr/saturn/piscinas", "node:mr/saturn/tethys"]) {
            expect(isRegionalResourceMission(get(id))).toBe(true);
        }
    });
    it("does not treat Archwing missions as ground pickups after applying Public Export metadata", () => {
        for (const [id, tag, mode, tileset] of [
            ["node:mr/earth/erpo", "SolNode903", "Mobile Defense", "ArchwingGrineerSpaceTileset"],
            ["node:mr/mars/syrtis", "SolNode904", "Exterminate", "ArchwingGrineerSpaceTileset"],
            ["node:mr/jupiter/galilea", "SolNode905", "Sabotage", "ArchwingCorpusTrenchrunTileset"],
            ["node:mr/neptune/salacia", "SolNode908", "Mobile Defense", "ArchwingCorpusTrenchrunTileset"],
        ] as const) {
            const node = get(id);
            expect(node).toMatchObject({ sourceUniqueName: tag, tileset, sourceMissionType: mode, missionType: `${mode} (Archwing)` });
            expect(isRegionalResourceMission(node)).toBe(false);
            expect(isRegionalResourceMission({ ...node, missionType: mode })).toBe(false);
            expect(isRegionalResourceMission({ ...node, tileset: "GrineerAsteroidTileset", missionType: mode })).toBe(true);
        }
    });

    it("preserves the Eris source namespace", () => {
        expect(regionalResourceSourceId(get("node:mr/eris/akkad"))).toBe("data:node/eris-mortem/akkad");
    });
});
