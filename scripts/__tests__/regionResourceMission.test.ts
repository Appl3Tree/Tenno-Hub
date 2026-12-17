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
    it("excludes Archwing and preserves the Eris source namespace", () => {
        const node = get("node:mr/saturn/cassini");
        expect(isRegionalResourceMission({ ...node, missionType: "Mobile Defense (Archwing)" })).toBe(false);
        expect(regionalResourceSourceId({ ...node, id: "node:mr/eris/akkad" })).toBe("data:node/eris-mortem/akkad");
    });
});
