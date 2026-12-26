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

    it("gives the published live-Kavat scan chance without extending it to corpses or Vasca Kavats", () => {
        expect(byName("Kavat Genetic Code")).toEqual([expect.objectContaining({
            sourceId: "data:activity/deimos/conservation",
            context: { locationLabel: "Deimos", stageLabel: "Scan a living Feral Kavat" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 0.25, semantics: "independent-roll" },
            evidence: [expect.objectContaining({ locator: "Kavat Genetic Code#Acquisition", field: expect.stringContaining("yet this will not award any codes") })],
        })]);
    });

    it("defers Orowyrm Pathos Clamp rewards to the scoped Normal (10) / Steel Path (15) producer instead of a coarse 10-15 range", () => {
        expect(byName("Pathos Clamp")).toEqual([]);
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

    it("keeps unpublished resource drops honestly unknown, but retains a documented pickup range", () => {
        for (const name of ["Cryptographic Alu", "35mm Film", "Argon Burger Meal"]) {
            const route = byName(name)[0];
            expect(route, name).toBeDefined();
            expect(route?.quantityMin).toBeNull();
            expect(route?.quantityMax).toBeNull();
            expect(route?.chance.kind).toBe("unknown");
        }
        expect(byName("Entropic Kuva")).toEqual([expect.objectContaining({ sourceKind: "enemy", quantityMin: 3, quantityMax: 5,
            chance: expect.objectContaining({ kind: "unknown" }), context: { stageLabel: "Defeat an Entropic Eximus", locationLabel: "Zariman Ten Zero" },
        })]);
    });

    it("does not conflate a Normal Ascension payout with Steel Path or the optional Sister drop", () => {
        const byDifficulty = new Map(byName("Vestigial Motes").map(route => [route.context.difficulty, [route.quantityMin, route.quantityMax]]));
        expect(byDifficulty).toEqual(new Map([["Normal", [11, 14]], ["Steel Path", [16, 18]]]));
        expect(byName("Beating Heartstrings").map(route => [route.quantityMin, route.quantityMax]).sort()).toEqual([[4, 9], [7, 12]]);
    });

    it("does not add another payout when the pinned Normal and Steel Path methods already ship", () => {
        const existing = byName("Vestigial Motes");
        const all = reconcileMissingPlayerAcquisitionRoutes(existing, FULL_CATALOG.recordsById);
        expect(all.filter(route => route.rewardAlias.value === "Vestigial Motes")).toEqual(existing);
        expect(all.some(route => route.rewardAlias.value === "Entropic Kuva")).toBe(true);
    });

    it("preserves Taubound history without making it available again or conflating enemy and alert payouts", () => {
        const currency = byName("Moonflesh");
        expect(currency.map(route => [route.quantityMin, route.chance.kind === "known" && route.chance.value]).sort()).toEqual([[2, .02], [3, .02], [50, 1], [75, 1]]);
        for (const route of currency) expect(route).toMatchObject({ sourceId: "data:events/taubound", availability: "retired", context: { isEvent: true } });
        expect(byName("Haalvu")).toEqual([expect.objectContaining({ sourceId: "data:vendor/tau/praghasa", availability: "retired", costs: [{ currencyId: currency[0]!.rewardItemId, amount: 150 }] })]);
        const marks = routes.find(route => route.rewardItemId.endsWith("/TwelveResourceCurrencyItem"));
        expect(marks).toMatchObject({ sourceId: "data:events/blood-of-perita", availability: "retired", quantityMin: 8, quantityMax: 15 });
        expect(routes.some(route => route.sourceId === "data:unobtainable/legacy")).toBe(false);
    });

    it("does not add a second, unscoped Flawless Sentient Core route beside the pinned Eidolon capture payout", () => {
        expect(routes.filter(route => route.rewardItemId === "items:/Lotus/Types/Gameplay/Eidolon/Resources/QuillsRareDogTag")).toEqual([]);
    });

    it("omits excludeFromMarket legacy Braton/Lato Blueprint stubs and covers real gap families", () => {
        expect(byName("Braton Blueprint")).toHaveLength(0);
        expect(byName("Lato Blueprint")).toHaveLength(0);
        expect(byName("Opticor Vandal").some((route) => route.sourceId === "data:events/thermia-fractures" && route.chance.kind === "known")).toBe(true);
        expect(byName("Lato Prime").some((route) => route.availability === "retired" && route.sourceId === "data:unobtainable/founders" && route.chance.kind === "unknown")).toBe(true);
        expect(byName("Rauta Barrel").some((route) => route.costs[0]?.amount === 6 && route.chance.kind === "known")).toBe(true);
        expect(byName("Vinquibus (Melee)")).toEqual([expect.objectContaining({ sourceKind: "other", sourceId: "data:weapon/vinquibus",
            context: { stageLabel: "Use the melee form of the built Vinquibus" }, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            evidence: expect.arrayContaining([expect.objectContaining({ field: "*Equipping Vinquibus will occupy both primary and melee weapon slots." })]),
        })]);
        expect(byName("Laika").some((route) => route.sourceId === "data:companions/precept-tau-pet")).toBe(true);
    });

    it("does not offer the built War Prime at Hunhow's vendor", () => {
        const warPrime = "items:/Lotus/Weapons/Tenno/Melee/Swords/PrimeWar/PrimeWarWeapon";
        expect(routes.filter(route => route.rewardItemId === warPrime && route.sourceId === "data:vendor/uranus-proxima/hunhow")).toEqual([]);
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
