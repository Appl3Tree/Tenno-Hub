import { describe, expect, it } from "vitest";
import { ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS, isAdversaryBlueprintWrapperId } from "../../../src/domain/catalog/adversaryBlueprintWrappers";
import { FULL_CATALOG, type CatalogId } from "../../../src/domain/catalog/loadFullCatalog";
import { reconcileMissingPlayerAcquisitionRoutes } from "../reconcileMissingPlayerAcquisitionRoutes";

describe("reconcileMissingPlayerAcquisitionRoutes", () => {
    const routes = reconcileMissingPlayerAcquisitionRoutes([], FULL_CATALOG.recordsById);
    const byName = (name: string) => routes.filter((route) => route.rewardAlias.value === name);

    it("never cites a bare Wiki homepage URL on any route or alias evidence", () => {
        expect(routes.length).toBeGreaterThan(35);
        for (const route of routes) {
            expect(route.evidence.length).toBeGreaterThan(0);
            expect(route.rewardAlias.evidence.sourceUrl).toMatch(/^https:\/\/wiki\.warframe\.com\/w\/.+/);
            for (const ev of route.evidence) {
                expect(ev.sourceUrl).toMatch(/^https:\/\/wiki\.warframe\.com\/w\/.+/);
                expect(ev.field).not.toBe("documented acquisition method");
            }
        }
    });

    it("models Kavat Genetic Code honestly as a non-guaranteed scan with exact Wiki evidence", () => {
        const kavat = byName("Kavat Genetic Code")[0];
        expect(kavat).toBeDefined();
        expect(kavat?.sourceId).toBe("data:activity/deimos/conservation");
        expect(kavat?.quantityMin).toBe(1);
        expect(kavat?.quantityMax).toBe(1);
        expect(kavat?.chance.kind).toBe("unknown");
        expect(kavat?.evidence[0]?.sourceUrl).toBe("https://wiki.warframe.com/w/Kavat_Genetic_Code");
    });

    it("models Orowyrm Pathos Clamp rewards with exact 10-15 Normal/Steel Path quantities", () => {
        const pathos = byName("Pathos Clamp")[0];
        expect(pathos).toBeDefined();
        expect(pathos?.sourceId).toBe("data:openworld/duviri");
        expect(pathos?.quantityMin).toBe(10);
        expect(pathos?.quantityMax).toBe(15);
        expect(pathos?.chance).toEqual({ kind: "known", value: 1, semantics: "guaranteed" });
        expect(pathos?.evidence[0]?.sourceUrl).toBe("https://wiki.warframe.com/w/Pathos_Clamp");
    });

    it("models rotating Baro Ki'Teer weapons with unknown visit chance and unknown Ducat/Credit cost", () => {
        for (const weapon of ["Gotva Prime", "Glaxion Vandal", "Supra Vandal", "Halikar Wraith"]) {
            const route = byName(weapon)[0];
            expect(route, weapon).toBeDefined();
            expect(route?.sourceId).toBe("data:baro/void-trader");
            expect(route?.chance.kind).toBe("unknown");
            expect(route?.costsDisposition).toBe("unknown");
            expect(route?.evidence.some((ev) => ev.sourceUrl === "https://wiki.warframe.com/w/Baro_Ki%27Teer")).toBe(true);
        }
    });

    it("keeps variable and unpublished resource drops honestly unknown rather than guaranteed qty 1", () => {
        for (const name of ["Vestigial Motes", "Beating Heartstrings", "Cryptographic Alu", "Entropic Kuva", "35mm Film", "Argon Burger Meal", "Moonflesh"]) {
            const route = byName(name)[0];
            expect(route, name).toBeDefined();
            expect(route?.quantityMin).toBeNull();
            expect(route?.quantityMax).toBeNull();
            expect(route?.chance.kind).toBe("unknown");
        }
        const core = byName("Flawless Sentient Core")[0];
        expect(core?.quantityMin).toBe(1);
        expect(core?.quantityMax).toBe(4);
        expect(core?.chance.kind).toBe("unknown");
    });

    it("omits excludeFromMarket legacy Braton/Lato Blueprint stubs and covers real gap families", () => {
        expect(byName("Braton Blueprint")).toHaveLength(0);
        expect(byName("Lato Blueprint")).toHaveLength(0);
        expect(byName("Opticor Vandal").some((route) => route.sourceId === "data:events/thermia-fractures" && route.chance.kind === "known")).toBe(true);
        expect(byName("Lato Prime").some((route) => route.availability === "retired" && route.sourceId === "data:unobtainable/founders" && route.chance.kind === "unknown")).toBe(true);
        expect(byName("Rauta Barrel").some((route) => route.costs[0]?.amount === 6 && route.chance.kind === "known")).toBe(true);
        expect(byName("Haalvu").some((route) => route.sourceId === "data:vendor/tau/praghasa" && route.costs[0]?.amount === 150)).toBe(true);
        expect(byName("War Prime").some((route) => route.sourceId === "data:vendor/uranus-proxima/hunhow")).toBe(true);
        expect(byName("Vinquibus (Melee)")[0]?.chance.kind).toBe("unknown");
        expect(byName("Laika").some((route) => route.sourceId === "data:companions/precept-tau-pet")).toBe(true);
        expect(byName("Marks Of Valiance")[0]?.availability).toBe("retired");
    });

    it("never emits literal Blueprint reward routes for internal Kuva/Tenet Foundry delivery wrappers", () => {
        const adversaryBlueprintRoutes = routes.filter(
            (route) =>
                isAdversaryBlueprintWrapperId(route.rewardItemId)
                || /^(?:Kuva|Tenet) .+ Blueprint$/i.test(route.rewardAlias.value),
        );
        expect(adversaryBlueprintRoutes).toEqual([]);
        expect(ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS.size).toBe(37);
        for (const info of ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS.values()) {
            expect(FULL_CATALOG.recordsById[info.parentWeaponId as CatalogId]?.displayName).toBe(info.weaponName);
            expect(info.wikiUrl).toMatch(/^https:\/\/wiki\.warframe\.com\/w\/.+/);
        }
    });
});
