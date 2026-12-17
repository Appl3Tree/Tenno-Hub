import { describe, expect, it } from "vitest";
import { buildNanoSporesExtractorRoutes } from "../lib/nanoSporesExtractorRoutes";
import { PR } from "../../src/domain/ids/prereqIds";

describe("Nano Spores extractors", () => {
    it("keeps observed samples separate from exact rates and requires equipment and access", () => {
        const routes = buildNanoSporesExtractorRoutes({
            "items:/Lotus/Types/Items/MiscItems/Nanospores": {},
            "items:/Lotus/Types/Ship/BasicResourceDrone": {},
            "items:/Lotus/Types/Ship/BasicUcResourceDrone": {},
        });
        expect(routes).toHaveLength(8);
        const eris = routes.find(route => route.id.endsWith("eris/titan"));
        expect(eris?.chance.kind).toBe("unknown");
        expect(eris?.prerequisites).toContainEqual({ kind: "node", id: PR.JUNCTION_PLUTO_SEDNA });
        expect(eris?.quantityMin).toBeNull();
        expect(routes.find(route => route.id.endsWith("eris/distilling"))?.context.availabilityWindow).toBe("8-hour deployment");
    });
});
