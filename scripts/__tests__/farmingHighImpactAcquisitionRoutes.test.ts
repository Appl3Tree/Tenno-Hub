import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

const production = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz"), "utf8")) as {
    acquisitionRoutes: AcquisitionRoute[];
};
const routes = new Map(production.acquisitionRoutes.map((route) => [route.id, route]));

describe("high-impact production acquisition routes", () => {
    it("reconciles the four previously source-less recipe inputs without inventing odds", () => {
        const greaterLens = routes.get("route:wiki/greater-focus-lens-market");
        expect(greaterLens).toMatchObject({
            rewardItemId: "items:/Lotus/Types/Items/MiscItems/FocusLensGreater",
            sourceId: "data:market/platinum",
            costs: [{ currencyId: "currency:platinum", amount: 40 }],
            availability: "available",
        });

        expect(routes.get("route:wiki/antiserum-fragment-oestrus")).toMatchObject({
            rewardItemId: "items:/Lotus/Types/Items/MiscItems/SyringeComponent",
            sourceId: "data:node/eris-mortem/oestrus",
            chance: { kind: "unknown" },
        });
        expect(routes.get("route:wiki/trembera-essence-pyrus-project")).toMatchObject({
            rewardItemId: "items:/Lotus/Types/Items/RelayRebuild/PhaseThreeEarthEssence",
            sourceKind: "event",
            availability: "temporarily-unavailable",
            chance: { kind: "unknown" },
        });
        expect(routes.get("route:wiki/proof-fragment-limbo-theorem")).toMatchObject({
            rewardItemId: "items:/Lotus/Types/Items/MiscItems/Beacon",
            sourceId: "data:quest/the-limbo-theorem",
            availability: "unknown",
            prerequisitesDisposition: "unknown",
        });
    });

    it("preserves exact blueprint evidence and does not overstate quest or weekly access", () => {
        const brysko = routes.get("route:official/tau/brysko-blueprint");
        expect(brysko).toMatchObject({
            rewardItemId: "items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoBlueprint",
            sourceId: "data:quest/tau",
            availability: "unknown",
        });
        expect(brysko?.evidence.some((entry) => entry.source === "official")).toBe(true);

        const trinket = routes.get("route:wiki/hunhow-trinket-pontis-tower");
        expect(trinket).toMatchObject({
            rewardItemId: "items:/Lotus/Types/Recipes/HunhowTrinketBlueprint",
            sourceId: "data:vendor/uranus-proxima/hunhow",
            availability: "available",
        });
        expect(trinket?.costs).toEqual(expect.arrayContaining([
            { currencyId: "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/AshFavor", amount: 12 },
            { currencyId: "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/GarudaFavor", amount: 12 },
        ]));

        const surge = routes.get("route:wiki/surge-eximus-specter-weekly-mission");
        expect(surge).toMatchObject({
            rewardItemId: "items:/Lotus/Types/Recipes/Components/SurgeEximusBallBlueprint",
            availability: "unknown",
            prerequisitesDisposition: "unknown",
            context: { availabilityWindow: "Unlocked after six campaign days; once per week" },
        });
        expect(classifyRouteAvailability(surge!)).toBe("unknown");
    });
});
