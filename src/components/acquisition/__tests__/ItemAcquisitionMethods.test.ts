import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getAcquisitionByCatalogId, getAcquisitionRoutesByCatalogId } from "../../../catalog/items/itemAcquisition";
import { ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS } from "../../../domain/catalog/adversaryBlueprintWrappers";
import type { CatalogId } from "../../../domain/catalog/loadFullCatalog";
import { getCatalogSearchEntries } from "../../../domain/search/globalSearch";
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

    it("loads blueprint acquisition routes even when a crafted item also has a direct Market route (Lavos)", async () => {
        stubBucketFetch();
        const lavos = "items:/Lotus/Powersuits/Alchemist/Alchemist";
        const data = await loadItemAcquisitionMethodsData(lavos);

        expect(data.error).toBe(false);
        expect(data.routes.some((route) => route.sourceKind === "market")).toBe(true);
        expect(data.recipes.length).toBeGreaterThan(0);
        expect(data.blueprintRoutes.length).toBeGreaterThan(0);

        const html = renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, { loading: false, ...data }));
        expect(html).toContain("Foundry crafting");
        expect(html).toContain("Crafted in Foundry — Blueprint acquisition:");
        expect(html).toContain("Market / Platinum purchase");
    });

    it("renders a structured disposition status card when an item has no routes or crafting recipes", () => {
        const html = renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, {
            loading: false,
            error: false,
            routes: [],
            blueprintRoutes: [],
            recipes: [],
            disposition: {
                status: "vaulted",
                label: "Vaulted Relic",
                reason: "Vaulted Void Relic removed from active mission drop tables.",
                wikiUrl: "https://wiki.warframe.com/w/Axi_A1",
            },
        }));
        expect(html).toContain("Vaulted Relic");
        expect(html).toContain("Vaulted Void Relic removed from active mission drop tables.");
        expect(html).toContain("https://wiki.warframe.com/w/Axi_A1");
    });

    it("never presents Kuva/Tenet Blueprint wrappers as literal Lich, Sister, or Ergo Glast rewards in UI or Codex search", async () => {
        stubBucketFetch();
        const cases = [
            {
                wrapperId: "items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaGrnBowBlueprint",
                wrapperName: "Kuva Bramma Blueprint",
                weaponName: "Kuva Bramma",
                parentWeaponId: "items:/Lotus/Weapons/Grineer/Bows/GrnBow/GrnBowWeapon",
                expectedText: "Kuva Lich",
            },
            {
                wrapperId: "items:/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBEPlinxBlueprint",
                wrapperName: "Tenet Plinx Blueprint",
                weaponName: "Tenet Plinx",
                parentWeaponId: "items:/Lotus/Weapons/Corpus/BoardExec/Secondary/CrpBEPlinx/CrpBEPlinxWeapon",
                expectedText: "Sister of Parvos",
            },
            {
                wrapperId: "items:/Lotus/Types/Recipes/Weapons/CrpBigSlashBlueprint",
                wrapperName: "Tenet Exec Blueprint",
                weaponName: "Tenet Exec",
                parentWeaponId: "items:/Lotus/Weapons/Tenno/Melee/Swords/CrpBigSlash/CrpBigSlash",
                expectedText: "Ergo Glast",
            },
        ] as const;

        for (const testCase of cases) {
            // 1. No literal Blueprint acquisition route exists on the wrapper ID itself.
            expect(getAcquisitionByCatalogId(testCase.wrapperId as CatalogId)).toBeNull();
            expect(await getAcquisitionRoutesByCatalogId(testCase.wrapperId as CatalogId)).toEqual([]);

            // 2. Direct UI load explicitly aliases to the parent built weapon with rationale and Wiki evidence.
            const data = await loadItemAcquisitionMethodsData(testCase.wrapperId);
            expect(data.error).toBe(false);
            expect(data.recipes).toEqual([]);
            expect(data.blueprintRoutes).toEqual([]);
            expect(data.adversaryWrapper?.parentWeaponId).toBe(testCase.parentWeaponId);
            expect(data.routes.length).toBeGreaterThan(0);
            expect(data.routes.every((route) => route.rewardItemId === testCase.parentWeaponId)).toBe(true);

            // 3. Rendered UI states built-weapon delivery and never renders "<Weapon> Blueprint" as a literal reward.
            const html = renderToStaticMarkup(createElement(ItemAcquisitionMethodsBody, { loading: false, ...data }));
            expect(html).toContain(`Internal Foundry delivery record for ${testCase.weaponName}`);
            expect(html).toContain("not a standalone Blueprint");
            expect(html).toContain(testCase.expectedText);
            expect(html).not.toContain(testCase.wrapperName);
            expect(html).not.toContain("Crafted in Foundry — Blueprint acquisition:");
        }

        // 4. Player-facing Codex search excludes all 37 internal Kuva/Tenet Blueprint wrappers while retaining built weapons.
        const searchEntries = getCatalogSearchEntries();
        const leakedWrappers = searchEntries.filter(
            (entry) =>
                ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS.has(`items:${entry.id}`)
                || /^(?:Kuva|Tenet) .+ Blueprint$/i.test(entry.name),
        );
        expect(leakedWrappers).toEqual([]);
        expect(searchEntries.some((entry) => entry.name === "Kuva Bramma")).toBe(true);
        expect(searchEntries.some((entry) => entry.name === "Tenet Plinx")).toBe(true);
        expect(searchEntries.some((entry) => entry.name === "Tenet Exec")).toBe(true);
    });
});
