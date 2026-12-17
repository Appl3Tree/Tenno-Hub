import { describe, expect, it } from "vitest";
import { STAR_CHART_NODES } from "../../src/domain/catalog/starChart/nodes";
import { PR } from "../../src/domain/ids/prereqIds";
import { buildSalvageExtractorRoutes, buildSalvageRegionalRoutes, SALVAGE_ID } from "../lib/salvageRoutes";
import { regionalResourceMissionGates } from "../lib/starChartRegionGates";
import { regionalResourceSourceId } from "../lib/regionResourceMission";

describe("regional resource access", () => {
    it("retains necessary region and special boss gates", () => {
        expect(regionalResourceMissionGates("data:node/mars/ara")).toEqual([PR.JUNCTION_EARTH_MARS]);
        expect(regionalResourceMissionGates("data:node/jupiter/the-ropalolyst")).toEqual([PR.CHIMERA_PROLOGUE]);
        expect(regionalResourceMissionGates("data:node/sedna/kelpie")).toEqual([PR.JUNCTION_SEDNA_ERIS]);
        expect(regionalResourceMissionGates("data:node/kuva-fortress/taveuni")).toEqual([PR.WAR_WITHIN]);
        expect(regionalResourceMissionGates("data:node/eris-mortem/akkad")).toEqual([PR.JUNCTION_PLUTO_SEDNA]);
        expect(regionalResourceMissionGates("data:node/void/hepit")).toEqual([PR.JUNCTION_EARTH_MARS]);
        expect(regionalResourceMissionGates("data:node/unknown/test")).toBeUndefined();
    });

    it("places tracked gates on Salvage pickups and preserves conditional rates", () => {
        const sources = Object.fromEntries(STAR_CHART_NODES.map(node => [regionalResourceSourceId(node), {}]));
        const routes = buildSalvageRegionalRoutes({ [SALVAGE_ID]: {} }, sources);
        const mars = routes.find(route => route.sourceId === "data:node/mars/ara");
        expect(mars?.prerequisites).toContainEqual({ kind: "node", id: PR.JUNCTION_EARTH_MARS });
        expect(mars?.prerequisitesDisposition).toBe("partially-known");
        expect(mars?.chance.kind).toBe("conditional");
        const ropalolyst = routes.find(route => route.sourceId === "data:node/jupiter/the-ropalolyst");
        expect(ropalolyst?.prerequisites).toContainEqual({ kind: "quest", id: PR.CHIMERA_PROLOGUE });
    });

    it("keeps extractor equipment and region gates without claiming full prerequisites", () => {
        const routes = buildSalvageExtractorRoutes({
            "items:/Lotus/Types/Ship/BasicResourceDrone": {},
            "items:/Lotus/Types/Ship/BasicUcResourceDrone": {},
        });
        const sedna = routes.find(route => route.sourceId === "data:extractor/sedna");
        expect(sedna?.prerequisites).toContainEqual({ kind: "node", id: PR.JUNCTION_SEDNA_ERIS });
        expect(sedna?.prerequisitesDisposition).toBe("partially-known");
        expect(sedna?.chance.kind).toBe("unknown");
        expect(sedna?.evidence.some(e => e.dataset === "Warframe Support: Extractors")).toBe(true);
    });
});
