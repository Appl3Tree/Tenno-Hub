import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadHtml } from "../../../test/htmlQuery";
import { getRelicDossierData, type DossierUserState } from "../../../domain/dossier/dossierCrossRefs";
import { buildMarketPriceIndex, type FullMarketPriceSnapshot } from "../../../lib/warframeMarket";
import { RelicRewardsPanel } from "../RelicRewardsPanel";

const ALTERNOX_BLUEPRINT = "items:/Lotus/Types/Recipes/Weapons/AlternoxPrimeBlueprint";
const AXI_A24_PROJECTION = "items:/Lotus/Types/Game/Projections/T4VoidProjectionKullervoPrimeC";
const LITH_G16_PERITA_PROJECTION = "items:/Lotus/Types/Game/Projections/T1VoidProjectionGlaivePrimeABronze";
const MESO_V20_PROJECTION = "items:/Lotus/Types/Game/Projections/T2VoidProjectionVault20";
const onNavigate = vi.fn();

beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
});

afterEach(() => {
    vi.unstubAllGlobals();
    onNavigate.mockReset();
});

function buildAxiA24MarketIndex(generatedAtIso: string, rarePlat: number | null) {
    const snapshot: FullMarketPriceSnapshot = {
        schemaVersion: 1,
        source: "warframe.market",
        platform: "pc",
        generatedAtIso,
        catalogCount: 2,
        pricedCount: rarePlat && rarePlat > 0 ? 1 : 0,
        items: rarePlat !== null ? {
            alternox_prime_blueprint: {
                s: "alternox_prime_blueprint",
                n: "Alternox Prime Blueprint",
                g: "/Lotus/Types/Recipes/Weapons/AlternoxPrimeBlueprint",
                p: rarePlat,
                w: "48h",
                v: 12,
                d: 100,
            },
        } : {},
    };
    return buildMarketPriceIndex({ fullSnapshot: snapshot });
}

describe("RelicRewardsPanel WF-010 exact availability, odds, ownership, and quote provenance", () => {
    it("computes exact solo p and independent 4-player radshare 1 - (1 - p)^4 odds and states the independence assumption", () => {
        const dossier = getRelicDossierData("Axi A24");
        expect(dossier).not.toBeNull();
        const rareOdds = dossier!.rewardsByRarity.Rare[0]!.oddsByRefinement;
        for (const [tier, soloExpected] of [
            ["Intact", 0.02],
            ["Exceptional", 0.04],
            ["Flawless", 0.06],
            ["Radiant", 0.1],
        ] as const) {
            expect(rareOdds[tier].solo).toBeCloseTo(soloExpected, 12);
            expect(rareOdds[tier].squad4).toBeCloseTo(1 - Math.pow(1 - soloExpected, 4), 12);
        }

        const soloHtml = loadHtml(renderToStaticMarkup(createElement(RelicRewardsPanel, {
            catalogId: "Axi A24",
            userState: null,
            onNavigate,
            marketIndex: null,
            defaultView: { refinement: "Radiant", share: "solo" },
        })));
        expect(soloHtml("tbody tr").last().find("td").last().text()).toBe("10.0%");
        expect(soloHtml("section").text()).toContain("Solo drop chance is per single relic opened");

        const radshareHtml = loadHtml(renderToStaticMarkup(createElement(RelicRewardsPanel, {
            catalogId: "Axi A24",
            userState: null,
            onNavigate,
            marketIndex: null,
            defaultView: { refinement: "Radiant", share: "squad4" },
        })));
        expect(radshareHtml("tbody tr").last().find("td").last().text()).toBe("34.4%");
        expect(radshareHtml("section").text()).toContain("independent squad odds 1 − (1 − p)⁴");
        expect(radshareHtml("section").text()).toContain("all four players run the same relic and refinement");
    });

    it("classifies a real non-Requiem Prime Legends Perita relic (Lith G16) as Evergreen (Perita) with unrecorded stock distinct from zero", () => {
        const dossier = getRelicDossierData(LITH_G16_PERITA_PROJECTION);
        expect(dossier?.key).toBe("lith g16");
        expect(dossier?.availability).toBe("Evergreen (Perita)");
        expect(dossier?.stockRecorded).toBe(false);

        const $ = loadHtml(renderToStaticMarkup(createElement(RelicRewardsPanel, {
            catalogId: LITH_G16_PERITA_PROJECTION,
            userState: null,
            onNavigate,
            marketIndex: null,
        })));
        expect($("section").text()).toContain("Evergreen (Perita)");
        expect($("section").text()).toContain("Relic stock unrecorded");
        expect($("section").text()).not.toContain("Owned Relics: 0");
        expect($("section").text()).toContain("No recent quote");
        expect($("section").text()).not.toMatch(/\b0p\b|~0p/);
    });

    it("renders 'Relic stock unrecorded' when stock is absent and distinguishes player-held stock on retired/vaulted relics", () => {
        const unrecorded = loadHtml(renderToStaticMarkup(createElement(RelicRewardsPanel, {
            catalogId: "Axi A24",
            userState: null,
            onNavigate,
            marketIndex: null,
        })));
        expect(unrecorded("section").text()).toContain("Relic stock unrecorded");
        expect(unrecorded("section").text()).not.toContain("Owned Relics: 0");

        const recordedZeroState: DossierUserState = {
            inventory: { counts: { [`${AXI_A24_PROJECTION}Bronze`]: 0 }, credits: 0, platinum: 0 },
        };
        const recordedZero = loadHtml(renderToStaticMarkup(createElement(RelicRewardsPanel, {
            catalogId: "Axi A24",
            userState: recordedZeroState,
            onNavigate,
            marketIndex: null,
        })));
        expect(recordedZero("section").text()).toContain("Owned Relics: 0");

        // Vaulted relic with owned copies still shows Vaulted + Owned Relics + not currently farmable note.
        const axiA1Dossier = getRelicDossierData("Axi A1", {
            inventory: { hasInventorySnapshot: true, counts: {}, credits: 0, platinum: 0 },
        });
        expect(axiA1Dossier?.availability).toBe("Vaulted");
        expect(axiA1Dossier?.stockRecorded).toBe(true);
        expect(axiA1Dossier?.ownedRelicCount).toBe(0);

        // Retired Meso V20 with recorded owned copy stays Retired while showing owned stock.
        const mesoV20Dossier = getRelicDossierData("Meso V20");
        expect(mesoV20Dossier?.availability).toBe("Retired");
        const mesoV20State: DossierUserState = {
            inventory: {
                hasInventorySnapshot: true,
                counts: { [MESO_V20_PROJECTION]: 2 },
                credits: 0,
                platinum: 0,
            },
        };
        const retiredHtml = loadHtml(renderToStaticMarkup(createElement(RelicRewardsPanel, {
            catalogId: "Meso V20",
            userState: mesoV20State,
            onNavigate,
            marketIndex: null,
        })));
        expect(retiredHtml("section").text()).toContain("Retired");
    });

    it("explicitly distinguishes possible drop rewards from player-owned copies", () => {
        const userState: DossierUserState = {
            inventory: {
                counts: { [ALTERNOX_BLUEPRINT]: 2 },
                credits: 0,
                platinum: 0,
            },
        };
        const $ = loadHtml(renderToStaticMarkup(createElement(RelicRewardsPanel, {
            catalogId: "Axi A24",
            userState,
            onNavigate,
            marketIndex: null,
        })));
        expect($("thead th").first().text()).toBe("Possible Reward");
        expect($("section").text()).toContain("Possible rewards from opening this relic (not items you own)");
        const rows = $("tbody tr");
        expect(rows.first().text()).not.toContain("Owned");
        expect(rows.last().text()).toContain("Owned ×2");
    });

    it("separates primary Ducats from observed warframe.market quotes and never renders assumed 0p when absent or stale", () => {
        const absent = loadHtml(renderToStaticMarkup(createElement(RelicRewardsPanel, {
            catalogId: "Axi A24",
            userState: null,
            onNavigate,
            marketIndex: null,
            defaultView: { refinement: "Radiant", share: "solo" },
        })));
        expect(absent("section").text()).toContain("Primary value (Radiant · 100 Void Traces)");
        expect(absent("section").text()).toContain("No recent quote");
        expect(absent("section").text()).not.toMatch(/\b0p\b|~0p/);

        const emptyMarket = buildAxiA24MarketIndex(new Date().toISOString(), null);
        const unpriced = loadHtml(renderToStaticMarkup(createElement(RelicRewardsPanel, {
            catalogId: "Axi A24",
            userState: null,
            onNavigate,
            marketIndex: emptyMarket,
            defaultView: { refinement: "Radiant", share: "solo" },
        })));
        expect(unpriced("section").text()).toContain("No recent quote");
        expect(unpriced("section").text()).not.toMatch(/\b0p\b|~0p/);

        const freshDate = new Date().toISOString();
        const fresh = loadHtml(renderToStaticMarkup(createElement(RelicRewardsPanel, {
            catalogId: "Axi A24",
            userState: null,
            onNavigate,
            marketIndex: buildAxiA24MarketIndex(freshDate, 80),
            defaultView: { refinement: "Radiant", share: "solo" },
        })));
        expect(fresh("section").text()).toContain("Observed quote (warframe.market): ~8p/relic");
        expect(fresh("section").text()).toContain(`Snapshot ${freshDate.slice(0, 10)}`);
        expect(fresh("tbody tr").last().text()).toContain("Observed quote ~80p");

        const zero = loadHtml(renderToStaticMarkup(createElement(RelicRewardsPanel, {
            catalogId: "Axi A24",
            userState: null,
            onNavigate,
            marketIndex: buildAxiA24MarketIndex(freshDate, 0),
            defaultView: { refinement: "Radiant", share: "solo" },
        })));
        expect(zero("section").text()).toContain("Observed quote (warframe.market): ~0p/relic (1/");
        expect(zero("tbody tr").last().text()).toContain("Observed quote ~0p");

        const staleDate = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
        const stale = loadHtml(renderToStaticMarkup(createElement(RelicRewardsPanel, {
            catalogId: "Axi A24",
            userState: null,
            onNavigate,
            marketIndex: buildAxiA24MarketIndex(staleDate, 80),
            defaultView: { refinement: "Radiant", share: "solo" },
        })));
        expect(stale("section").text()).toContain("Stale observed quote (warframe.market): ~8p/relic");
        expect(stale("section").text()).toContain(`Snapshot ${staleDate.slice(0, 10)}`);
        expect(stale("tbody tr").last().text()).toContain("Observed quote ~80p (stale)");
    });
});
