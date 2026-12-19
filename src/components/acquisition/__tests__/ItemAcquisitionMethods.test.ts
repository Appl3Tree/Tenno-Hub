import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ItemAcquisitionMethodsBody } from "../ItemAcquisitionMethods";
import { loadItemAcquisitionMethodsData } from "../itemAcquisitionMethodsLoader";

function stubBucketFetch() {
    const fetchMock = vi.fn(async (url: string) => {
        const asset = url.match(/data\/acquisition-buckets\/v1\/\d{3}\.json\.gz$/)?.[0];
        if (!asset) throw new Error(`Unexpected acquisition asset: ${url}`);
        return new Response(await readFile(new URL(`../../../../public/${asset}`, import.meta.url)));
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
}

describe("ItemAcquisitionMethods blueprint and vendor resolution", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("surfaces Foundry blueprint acquisition for crafted items with zero direct routes", async () => {
        stubBucketFetch();
        const acceltraPrime = "items:/Lotus/Weapons/Tenno/LongGuns/PrimeAcceltra/PrimeAcceltraWeapon";
        const data = await loadItemAcquisitionMethodsData(acceltraPrime);

        expect(data.error).toBe(false);
        expect(data.routes).toEqual([]);
        expect(data.recipes.length).toBeGreaterThan(0);
        expect(data.blueprintRoutes.length).toBeGreaterThan(0);

        const html = renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, { loading: false, ...data }));
        expect(html).toContain("Foundry crafting");
        expect(html).toContain("Crafted in Foundry — Blueprint acquisition:");
        expect(html).not.toContain("No structured acquisition methods are recorded.");
    });

    it("renders vendor routes for vendor-only items without showing false empty state", async () => {
        const qorvexChassis = "items:/Lotus/Types/Recipes/WarframeRecipes/ConcreteFrameChassisComponent";
        const data = await loadItemAcquisitionMethodsData(qorvexChassis);

        expect(data.error).toBe(false);
        expect(data.routes.length).toBeGreaterThan(0);

        const html = renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, { loading: false, ...data }));
        expect(html).not.toContain("No structured acquisition methods are recorded.");
        expect(html).toContain("Cavia");
    });
});
