import { createHash } from "node:crypto";
import { loadHtml as load, type HtmlQuery } from "../../../test/htmlQuery";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import warframes from "../../../../external/warframe-items/raw/Warframes.json";
import warframeEnergyExport from "../../../../external/warframe-public-export-plus/raw/ExportWarframes.json";
import { getRelicDossierData, type DossierUserState } from "../../../domain/dossier/dossierCrossRefs";
import { PR } from "../../../domain/ids/prereqIds";
import { FULL_CATALOG } from "../../../domain/catalog/loadFullCatalog";
import { useWorldStateData } from "../../../lib/useWorldStateData";
import type * as WorldStateHooks from "../../../lib/useWorldStateData";
import type { WorldStateData } from "../../../lib/worldStateCache";
import { applyDossierMarkArcaneOwned, applyDossierOwnedDelta } from "../../../domain/dossier/dossierInventoryActions";
import SearchDetail from "../../../pages/SearchDetail";
import { useTrackerStore, type TrackerStore } from "../../../store/store";
import type * as TrackerStoreModule from "../../../store/store";
import { buildSearchDetailHash, parseSearchDetailHash, type SearchDetailRef } from "../../../domain/search/searchDetailHash";
import { buildFoundryCraftingPlan } from "../../../domain/logic/foundryCraftingSummary";
import { getActiveAcquisitionManifest } from "../../../domain/items/acquisitionAssetManifest";
import { currencyRewardBucket } from "../../../domain/items/currencyRewardData";
import { getExactProductionRecipeForBlueprint } from "../../../domain/items/productionFarmingRecipes";
import { buildCatalogSharedRequirementPlan, getWfcdRequirementRecipes } from "../../../domain/logic/sharedRequirementCatalog";
import { computeAuthoritativeDossierSummary, getLoadedDossierSummary } from "../dossierPrebuiltProjection";
import { dedupeAcquisitionRoutes } from "../../acquisition/groupAcquisitionRoutes";
import { AcquisitionWorkbench } from "../../acquisition/ItemAcquisitionMethods";
import { createProjectedDossierAssets } from "../projectedDossierAssets";
import type * as DossierProjection from "../dossierPrebuiltProjection";
import { SearchDetailCraftingTreePanel, SearchDetailOverviewPanel } from "../SearchDetailHeavyPanels";
import {
    ArcaneCrossRefSection,
    CompanionCrossRefSection,
    ModCrossRefSection,
    WarframeCrossRefSection,
    WeaponCrossRefSection,
} from "../ContextualCrossRefSections";
import { RelicRewardsPanel } from "../RelicRewardsPanel";
import { ResourcePlanningPanel } from "../ResourcePlanningPanel";

// Render the current Zustand snapshot rather than the initial SSR snapshot.
vi.mock("../../../store/store", async (importOriginal) => {
    const actual = await importOriginal<typeof TrackerStoreModule>();
    const store = actual.useTrackerStore;
    return { ...actual, useTrackerStore: Object.assign(<T,>(select: (value: TrackerStore) => T) => select(store.getState()), store) };
});

// Serve the same computed summary without an async asset load during static rendering.
vi.mock("../dossierPrebuiltProjection", async (importOriginal) => {
    const actual = await importOriginal<typeof DossierProjection>();
    return { ...actual, getLoadedDossierSummary: vi.fn((ref: SearchDetailRef) => actual.computeAuthoritativeDossierSummary(ref, null)) };
});

vi.mock("../../../lib/useWorldStateData", async (importOriginal) => ({
    ...await importOriginal<typeof WorldStateHooks>(),
    useWorldStateData: vi.fn(() => null),
}));

const BRATON_PRIME = "/Lotus/Weapons/Tenno/Rifle/BratonPrime";
const ALTERNOX_PRIME = "/Lotus/Weapons/Tenno/LongGuns/PrimeAlternox/PrimeAlternoxWeapon";
const ALTERNOX_BLUEPRINT = "/Lotus/Types/Recipes/Weapons/AlternoxPrimeBlueprint";
const YARELI_PRIME = "/Lotus/Powersuits/Yareli/YareliPrime";
const OROKIN_CELL = "items:/Lotus/Types/Items/MiscItems/OrokinCell";
const FORMA = "items:/Lotus/Types/Items/MiscItems/Forma";
const FORMA_STORE_ALIAS = "items:/Lotus/StoreItems/Types/Items/MiscItems/Forma";
const FORMA_BLUEPRINT = "items:/Lotus/Types/Recipes/Components/FormaBlueprint";
const EXCALIBUR = "/Lotus/Powersuits/Excalibur/Excalibur";
const CHROMATIC_BLADE = "/Lotus/Powersuits/Excalibur/SwordOfDoomAugmentCard";
const GARUDA = "/Lotus/Powersuits/Garuda/Garuda";
const BLUNDERBUSS = "/Lotus/Upgrades/Mods/Shotgun/WeaponCritChanceMod";
const FLAWED_BLUNDERBUSS = "/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponCritChanceModBeginner";
const PRIMED_BLUNDERBUSS = "/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert";
const VIGILANTE_ARMAMENTS = "/Lotus/Upgrades/Mods/Sets/Vigilante/PrimaryVigilanteArmamentsMod";
const ARCANE_ENERGIZE = "/Lotus/Upgrades/CosmeticEnhancers/Utility/GolemArcaneRadialEnergyOnEnergyPickup";
const PRIMARY_MERCILESS = "/Lotus/Upgrades/CosmeticEnhancers/Offensive/PrimaryDamageOnKill";
const ADARZA_CLAWS = "/Lotus/Types/Friendly/Pets/BeastWeapons/AdarzaPetWeapon";
const AYA = "items:/Lotus/Types/Items/MiscItems/SchismKey";
const timestamp = "2026-01-01T00:00:00Z";
const onNavigate = vi.fn<(ref: SearchDetailRef) => void>();
const defaultProfile = useTrackerStore.getState().state;

beforeEach(() => vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} }));
afterEach(() => {
    if (useTrackerStore.getState().state !== defaultProfile) useTrackerStore.setState({ state: defaultProfile });
    vi.mocked(useWorldStateData).mockReset();
    vi.unstubAllGlobals();
});

function markup(element: ReactElement) {
    return load(renderToStaticMarkup(element));
}

function section($: HtmlQuery, title: string) {
    return $("section").filter((_, node) => $(node).children("h3").text() === title);
}

function link(kind: SearchDetailRef["kind"], catalogId: string) {
    const href = buildSearchDetailHash({ kind, id: catalogId.replace(/^(?:items|mods|arcanes):/, "") });
    return `a[href="${href}"]`;
}

function state(inventory: Partial<NonNullable<DossierUserState["inventory"]>> = {}, activeGoalPath?: string): DossierUserState {
    return {
        inventory: { counts: {}, credits: 0, platinum: 0, ...inventory },
        goals: activeGoalPath ? [{
            id: "goal-1", type: "item", catalogId: `items:${activeGoalPath}`, qty: 1, isActive: true,
            createdAtIso: timestamp, updatedAtIso: timestamp,
        }] : [],
    };
}

function renderOverview(catalogId: string) {
    const detailRef: SearchDetailRef = { kind: "item", id: catalogId.slice("items:".length) };
    const summary = computeAuthoritativeDossierSummary(detailRef, null);
    if (!summary) throw new Error(`Missing dossier ${catalogId}`);
    return markup(createElement(SearchDetailOverviewPanel, {
        detailRef, summary, onNavigate, isAppliedEffect: false, nonPlayableInfo: null,
        isTradable: false, canOwn: true, onClearDetailAndGo: () => {}, onBrowseInCodex: () => {},
    }));
}

function expectOwnedStock(catalogId: string, expected: string) {
    const detailRef: SearchDetailRef = { kind: "item", id: catalogId.slice("items:".length) };
    const header = markup(createElement(SearchDetail, { detailRef }));
    const headerStepper = header("button[aria-label='Decrease owned count']").parent();
    expect(headerStepper.children("span").text()).toBe(expected === "Unrecorded" ? "Stock unrecorded" : `Owned ${expected}`);
    const overview = renderOverview(catalogId);
    expect(overview("button[aria-label='Decrease Owned Copies']").next().text()).toBe(expected);
    const usedIn = markup(createElement(ResourcePlanningPanel, { catalogId, onNavigate }));
    expect(usedIn("dl[aria-label='Demand Rollup'] dd").first().text()).toBe(expected);
}

describe("Dossier parity", () => {
    it.each([
        [{}, "Unrecorded"],
        [{ [OROKIN_CELL]: 0 }, "0"],
    ] as const)("distinguishes unrecorded and explicit zero stock (%s)", (counts, expected) => {
        useTrackerStore.setState({ state: { ...defaultProfile, inventory: { ...defaultProfile.inventory, counts } } });
        expectOwnedStock(OROKIN_CELL, expected);
    });

    it("shares StoreItems alias stock between panels and stays in sync after count edits", () => {
        useTrackerStore.setState({ state: { ...defaultProfile, inventory: {
            ...defaultProfile.inventory, counts: { [FORMA_STORE_ALIAS]: 5 }, quantitySources: { [FORMA_STORE_ALIAS]: "profile" },
        } } });
        expectOwnedStock(FORMA, "5");
        useTrackerStore.getState().setCount(FORMA, 4);
        expectOwnedStock(FORMA, "4");
    });

    it("computes +/- stock and Arcane Mark Owned from live hydrated store inventory without clobbering migrated saves", () => {
        // Simulate migrated legacy save with alias item stock, ranked mod, and ranked Arcane
        useTrackerStore.setState({
            state: {
                ...defaultProfile,
                inventory: {
                    ...defaultProfile.inventory,
                    counts: {
                        [FORMA_STORE_ALIAS]: 5,
                        [`mods:${VIGILANTE_ARMAMENTS}`]: 1,
                    },
                    quantitySources: { [FORMA_STORE_ALIAS]: "profile" },
                    modRankCounts: { [VIGILANTE_ARMAMENTS]: { "3": 1 } },
                    arcaneRankCounts: { [ARCANE_ENERGIZE]: { "5": 1 } },
                },
            },
        });

        // Queued +1 from cold snapshot must increment migrated 5 -> 6 (never overwrite with 1)
        applyDossierOwnedDelta(useTrackerStore.getState(), {
            kind: "item", id: FORMA.slice("items:".length), countKey: FORMA, maxRank: 0, delta: 1,
        });
        expect(useTrackerStore.getState().state.inventory.counts[FORMA]).toBe(6);

        // Queued -1 decrements live 6 -> 5
        applyDossierOwnedDelta(useTrackerStore.getState(), {
            kind: "item", id: FORMA.slice("items:".length), countKey: FORMA, maxRank: 0, delta: -1,
        });
        expect(useTrackerStore.getState().state.inventory.counts[FORMA]).toBe(5);

        // Queued mod +1 increments live count 1 -> 2 while keeping live rank 3 instead of resetting to max rank
        applyDossierOwnedDelta(useTrackerStore.getState(), {
            kind: "mod", id: VIGILANTE_ARMAMENTS, countKey: `mods:${VIGILANTE_ARMAMENTS}`, maxRank: 5, delta: 1,
        });
        expect(useTrackerStore.getState().state.inventory.counts[`mods:${VIGILANTE_ARMAMENTS}`]).toBe(2);
        expect(useTrackerStore.getState().state.inventory.modRanks?.[VIGILANTE_ARMAMENTS]).toBe(3);

        // Queued Mark Owned on an already-owned Arcane must be a no-op (never replace {5:1} with {0:1})
        applyDossierMarkArcaneOwned(useTrackerStore.getState(), ARCANE_ENERGIZE);
        expect(useTrackerStore.getState().state.inventory.arcaneRankCounts?.[ARCANE_ENERGIZE]).toEqual({ "5": 1 });

        // Queued Mark Owned when only unknown-rank Arcane copies exist must also be a no-op
        useTrackerStore.setState({
            state: {
                ...useTrackerStore.getState().state,
                inventory: {
                    ...useTrackerStore.getState().state.inventory,
                    arcaneUnknownRankCounts: { [PRIMARY_MERCILESS]: 2 },
                },
            },
        });
        applyDossierMarkArcaneOwned(useTrackerStore.getState(), PRIMARY_MERCILESS);
        expect(useTrackerStore.getState().state.inventory.arcaneRankCounts?.[PRIMARY_MERCILESS]).toBeUndefined();
        expect(useTrackerStore.getState().state.inventory.arcaneUnknownRankCounts?.[PRIMARY_MERCILESS]).toBe(2);

        // Genuinely unowned Arcane still marks {0:1}
        useTrackerStore.setState({
            state: {
                ...useTrackerStore.getState().state,
                inventory: {
                    ...useTrackerStore.getState().state.inventory,
                    arcaneUnknownRankCounts: {},
                },
            },
        });
        applyDossierMarkArcaneOwned(useTrackerStore.getState(), PRIMARY_MERCILESS);
        expect(useTrackerStore.getState().state.inventory.arcaneRankCounts?.[PRIMARY_MERCILESS]).toEqual({ "0": 1 });
    });

    it("omits the empty Used In tab and links for a direct Kuva Bramma blueprint wrapper dossier", () => {
        const detailRef = { kind: "item", id: "/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaGrnBowBlueprint" } as const;
        expect(computeAuthoritativeDossierSummary(detailRef, null)).toMatchObject({ hasUsedIn: false, blueprintLinks: [] });
    });

    it.each([
        ["/Lotus/Types/Items/SongItems/DeadlockLoginSongItem", "Release Status Unverified", null],
        ["/Lotus/StoreItems/Types/Recipes/Components/OrokinReactorBlueprint", "Reward Delivery Record", "/Lotus/Types/Recipes/Components/OrokinReactorBlueprint"],
    ] as const)("renders a read-only dossier for %s even with stale acquisition tabs and tradability", (id, label, target) => {
        const ref: SearchDetailRef = { kind: "item", id };
        const summary = computeAuthoritativeDossierSummary(ref, null);
        expect(summary).toMatchObject({ hasHowToGet: false, hasCraftingTree: false, hasUsedIn: false, blueprintLinks: [] });
        vi.mocked(getLoadedDossierSummary).mockReturnValueOnce({ ...summary!, hasHowToGet: true, hasRelicRewards: true,
            hasCraftingTree: true, hasUsedIn: true, isPrime: true, isBuiltPrimeEquipmentPath: true, rawTradable: true });

        const $ = markup(createElement(SearchDetail, { detailRef: ref }));
        expect($("[role='tab']").map((_, tab) => $(tab).text()).get()).toEqual(["Overview & Stats"]);
        const banner = $("[data-testid='non-playable-record-banner']");
        expect(banner.find("h4").text()).toBe(label);
        expect($("a[href*='warframe.market'], [aria-label='Increase owned count'], a[href*='build-planner'], header button[aria-controls='dossier-panel-crafting_tree']").length).toBe(0);
        expect($("button").map((_, button) => $(button).text()).get()).not.toContain("Pin goal");
        if (target) expect(banner.find(link("item", target)).text()).toBe("Orokin Reactor Blueprint");
        else expect(banner.find("a").length).toBe(0);
    });

    it("links a held Primed Blunderbuss dossier only to its playable siblings", () => {
        const $ = markup(createElement(SearchDetail, { detailRef: { kind: "mod", id: PRIMED_BLUNDERBUSS } }));
        const banner = $("[data-testid='non-playable-record-banner']");
        expect(banner.find("h4").text()).toBe("Release Status Unverified");
        expect(banner.find(link("mod", BLUNDERBUSS)).text()).toBe("Blunderbuss");
        expect(banner.find(link("mod", FLAWED_BLUNDERBUSS)).text()).toBe("Blunderbuss (Flawed)");
        expect(banner.find("a[href^='https:'], a[href*='build-planner'], button")).toHaveLength(0);
    });

    it("links the Endo delivery record to its own currency dossier", () => {
        const $ = markup(createElement(SearchDetail, {
            detailRef: { kind: "item", id: "/Lotus/Upgrades/Mods/FusionBundles/RareFusionBundle" },
        }));
        const redirect = $("[data-testid='non-playable-record-banner'] a").filter((_, anchor) => $(anchor).text() === "Endo");
        const hash = redirect.attr("href");
        expect(hash).toBe("#search-detail?kind=item&id=currency%3Aendo");

        const target = markup(createElement(SearchDetail, { detailRef: parseSearchDetailHash(hash!) }));
        expect(target("#search-detail-title").text()).toBe("Endo");
        expect(target("[role='tab'][aria-selected='true']").text()).toBe("Overview & Stats");
        expect(target("[role='tab']").map((_, tab) => target(tab).text()).get()).toContain("How to Get");
        expect(target("[data-testid='non-playable-record-banner'], [aria-label='Increase owned count']").length).toBe(0);
        expect(target("button").map((_, button) => target(button).text()).get()).not.toContain("Pin goal");
    });

    it("keeps verified Endo payouts and their separate slots cached across dossier visits", async () => {
        const id = "currency:endo";
        const sourceId = "data:vendor/baro-ki-teer/void-surplus";
        const evidence = [{ source: "warframe-wiki", dataset: "Warframe Wiki: Void Surplus",
            sourceUrl: "https://wiki.warframe.com/w/Void_Surplus", confidence: "verified" }];
        const chance = { kind: "known", semantics: "table-slot", value: 0.02 };
        const costs = [{ currencyId: "currency:credits", amount: 50_000 }];
        const payout = { id: "fixture:endo-surplus", sourceId, sourceKind: "vendor", context: { locationLabel: "Baro Ki’Teer, Relay" },
            currencyId: id, unitsPerBundle: 7_500, bundleCount: 2, sourceLabel: "15000 Endo", chance, availability: "rotational", costs, evidence };
        const body = JSON.stringify({ [sourceId]: [
            { ...payout, matchingSlot: 1 }, { ...payout, id: "fixture:endo-surplus-2", matchingSlot: 2 },
            { ...payout, id: "fixture:credits-surplus", currencyId: "currency:credits", sourceLabel: "Credits" },
        ] });
        const hash = createHash("sha256").update(body).digest("hex");
        const asset = { path: "fixture/endo-source-rewards.json", sha256: hash, uncompressedSha256: hash, bytes: Buffer.byteLength(body) };
        const fetchAsset = vi.fn(async (url: string) => {
            expect(url).toMatch(/\/fixture\/endo-source-rewards\.json$/);
            return new Response(body);
        });
        vi.stubGlobal("fetch", fetchAsset);
        const active = getActiveAcquisitionManifest();
        const manifest = { ...active, assets: { ...active.assets, currencyRewards: { [String(currencyRewardBucket(sourceId)).padStart(2, "0")]: asset } } };
        const projected = createProjectedDossierAssets([], 1, manifest.manifestVersion, {});

        const routes = dedupeAcquisitionRoutes(await projected.loadDossierRoutes(id, manifest));
        const exactReward = { rewardItemId: id, sourceId, quantityMin: 15_000, quantityMax: 15_000, costs, chance, evidence,
            rewardAlias: { value: "15000 Endo", scope: "exact-source", evidence: evidence[0] } };
        expect(routes).toMatchObject([
            { ...exactReward, context: { stageLabel: "Matching payout slot 1" } },
            { ...exactReward, context: { stageLabel: "Matching payout slot 2" } },
        ]);
        expect(projected.classifyDossierRouteAvailability(routes[0]!)).toBe("rotational");
        const searched = markup(createElement(AcquisitionWorkbench, { routes, initialFilterState: { query: "15000 Endo" } }));
        expect(searched.root().text()).toContain("Quantity 15,000");
        expect(dedupeAcquisitionRoutes(await projected.loadDossierRoutes(id, manifest))).toEqual(routes);
        expect(fetchAsset).toHaveBeenCalledTimes(1);
    });

    it("keeps Overview and Used In in agreement when Varzia brings back Lith E2", () => {
        const catalogId = "items:/Lotus/Types/Game/Projections/T1VoidProjectionCalibanPrimeDBronze";
        const receiver = "/Lotus/Types/Recipes/Weapons/WeaponParts/EpitaphPrimeReceiver";
        const profile = {
            ...defaultProfile,
            ...state({ hasInventorySnapshot: true }, receiver),
            prereqs: { completed: { [PR.JUNCTION_EARTH_MARS]: true } },
        };
        useTrackerStore.setState({ state: profile });
        const activeDemand = () => markup(createElement(ResourcePlanningPanel, { catalogId, onNavigate }))("dl[aria-label='Demand Rollup'] dd").eq(1).text();
        expect(activeDemand()).toBe("0");
        const now = Date.now();
        vi.mocked(useWorldStateData).mockReturnValue({
            vaultTrader: {
                active: true, character: "Varzia", location: "Maroo's Bazaar",
                observedAt: new Date(now).toISOString(),
                activation: new Date(now - 3_600_000).toISOString(),
                expiry: new Date(now + 3_600_000).toISOString(),
                inventory: [{ item: "Lith E2 Relic" }],
            },
        } as WorldStateData);
        expect(renderOverview(catalogId).root().text()).toContain("1 needed · 0 owned and allocated");
        expect(activeDemand()).toBe("1");
    });
});

describe("Foundry dossier", () => {
    function planFoundry(catalogId: string, counts: Record<string, number>, credits: number, completedPrereqs: Record<string, boolean>) {
        const execution: { raw?: ReturnType<typeof buildCatalogSharedRequirementPlan> } = {};
        const plan = buildFoundryCraftingPlan({
            catalogId, counts, credits, completedPrereqs,
            isBlueprint: getExactProductionRecipeForBlueprint(catalogId) !== undefined,
            recipesByOutput: getWfcdRequirementRecipes(),
            buildPlan: (args) => {
                execution.raw = buildCatalogSharedRequirementPlan(args);
                return execution.raw;
            },
        });
        return { ...plan, rawRoot: execution.raw?.goals[0]?.root };
    }

    function renderFoundry(catalogId: string) {
        const summary = computeAuthoritativeDossierSummary({ kind: "item", id: catalogId.slice("items:".length) }, null);
        expect(summary?.hasCraftingTree).toBe(true);
        if (!summary) throw new Error(`Missing dossier ${catalogId}`);
        return markup(createElement(SearchDetailCraftingTreePanel, { catalogId, summary, onNavigate }));
    }

    it("keeps an unrecorded Foundry ingredient distinct from a confirmed shortage", () => {
        const content = renderFoundry(FORMA).root().text();
        expect(content).toContain("Stock unrecorded");
        expect(content).not.toMatch(/Owned 0 \/|0 \/ [\d,]+ owned/);
        useTrackerStore.getState().setCount(OROKIN_CELL, 0);
        expect(renderFoundry(FORMA).root().text()).toContain("Owned 0 / 1 · Need 1");
    });

    it("shows the Forma Blueprint recipe and does not satisfy a new craft from an owned Forma or store alias", () => {
        for (const id of [FORMA, FORMA_BLUEPRINT]) {
            const stocks: Record<string, number>[] = [{ [FORMA]: 1 }, { [FORMA_STORE_ALIAS]: 1 }];
            for (const stock of stocks) {
                const plan = planFoundry(id, stock, 0, {});
                expect(plan.rootStatus).not.toBe("craftable-now");
                expect(plan.nodes.map(node => node.catalogId)).toEqual(expect.arrayContaining([FORMA_BLUEPRINT, OROKIN_CELL]));
            }
            const $ = renderFoundry(id);
            expect($("h2").first().text()).toMatch(/Still Needed/);
            expect($.root().text()).toContain("Forma Blueprint");
            expect($.root().text()).toContain("Orokin Cell");
            expect($.root().text()).toContain("35,000 Credits");
        }
    });

    it("keeps owned relics out of missing Foundry parts and distinguishes leaf stock from ready components", () => {
        const id = (name: string) => {
            const record = Object.values(FULL_CATALOG.recordsById).find(record => record.displayName === name);
            if (!record) throw new Error(`Missing ${name}`);
            return record.id;
        };
        const akbronco = id("Akbronco Prime");
        const bronco = id("Bronco Prime");
        const barrel = id("Bronco Prime Barrel");
        const receiver = id("Bronco Prime Receiver");
        const broncoBlueprint = id("Bronco Prime Blueprint");
        const prerequisites = { [PR.JUNCTION_EARTH_MARS]: true };
        const counts: Record<string, number> = {
            [id("Akbronco Prime Blueprint")]: 1, [id("Akbronco Prime Link")]: 1,
            [broncoBlueprint]: 2, [barrel]: 1, [receiver]: 1, [OROKIN_CELL]: 13,
        };
        function renderWith(counts: Record<string, number>, credits = 100_000, foundryCounts?: Record<string, number>) {
            const profile = useTrackerStore.getState().state;
            useTrackerStore.setState({ state: { ...profile, inventory: { ...profile.inventory, counts, credits, foundryCounts },
                prereqs: { ...profile.prereqs, completed: prerequisites } } });
            return renderFoundry(akbronco);
        }
        const { rawRoot } = planFoundry(akbronco, counts, 100_000, prerequisites);
        const missingComponents = rawRoot?.children.find(node => node.itemId === bronco)?.children ?? [];
        const relics = missingComponents.filter(node => node.itemId === barrel || node.itemId === receiver)
            .map(node => node.children[0]?.itemId);
        expect(relics).toHaveLength(2);
        expect(relics.every(Boolean)).toBe(true);
        const ownedRelics = Object.fromEntries(relics.map(relic => [relic!, 3]));
        const shortage = renderWith({ ...counts, ...ownedRelics });
        expect(shortage("h2").first().text()).toBe("Still Needed (3 items)");
        expect(shortage.root().text()).toContain("Owned 13 / 20 · Need 7");
        expect(shortage("button[aria-label='Increase owned Bronco Prime Barrel']").length).toBeGreaterThan(0);
        expect(shortage("button[aria-label='Increase owned Bronco Prime Receiver']").length).toBeGreaterThan(0);
        expect(shortage("button[aria-label*='Relic']")).toHaveLength(0);

        const queued = renderWith({ ...counts, [bronco]: 0, [OROKIN_CELL]: 5 }, 100_000, { [bronco]: 1 });
        expect(queued("h2").first().text()).toBe("Still Needed (1 item)");
        expect(queued.root().text()).toMatch(/0 \/ 2 owned\s*· 1 in Foundry/);
        expect(queued.root().text()).toContain("Owned 5 / 10 · Need 5");

        const partial = renderWith({ ...counts, [bronco]: 1 });
        expect(partial("h2").first().text()).toBe("Craft components first");
        expect(partial("ul[aria-label='Components to craft first']").text()).toBe("Bronco Prime ×1");
        const insufficient = renderWith({ ...counts, [bronco]: 2 }, 5_000);
        expect(insufficient("h2").first().text()).toBe("More Credits needed");
        expect(insufficient.root().text()).toContain("Need 10,000 more Credits");
        expect(renderWith({ ...counts, [bronco]: 2 })("h2").first().text()).toBe("Ready to Craft in Foundry");
    });

    it("uses the reusable 100x Cipher blueprint's own inputs, batch and credits", () => {
        const blueprint = "items:/Lotus/Types/StoreItems/Consumables/HundredCipherBlueprint";
        expect(planFoundry(blueprint, {}, 100, {}).recipe).toMatchObject({ outputQuantity: 100, buildCredits: 90_000 });
        const $ = renderFoundry(blueprint);
        expect($.root().text()).toContain("90,000 Credits");
        expect($.root().text()).toContain("Nano Spores");
        expect($.root().text()).toContain("36,000");
        expect($.root().text()).not.toContain("400 Salvage");
    });

    it("renders Forma Foundry header state and single Claim controls across Overview and Crafting Tree", () => {
        const formaRef: SearchDetailRef = { kind: "item", id: FORMA.slice("items:".length) };
        const emptyHeader = markup(createElement(SearchDetail, { detailRef: formaRef }));
        expect(emptyHeader("[role='tab'][aria-selected='true']").text()).toBe("Overview & Stats");
        expect(emptyHeader("header button").map((_, el) => emptyHeader(el).text()).get()).toContain("Open Foundry");
        expect(emptyHeader("header button").filter((_, el) => /Claim/.test(emptyHeader(el).text()))).toHaveLength(0);

        useTrackerStore.setState({
            state: {
                ...defaultProfile,
                inventory: { ...defaultProfile.inventory, foundryCounts: { [FORMA]: 1 } },
            },
        });

        const header = markup(createElement(SearchDetail, { detailRef: formaRef }));
        expect(header("[role='tab'][aria-selected='true']").text()).toBe("Overview & Stats");
        expect(header("header button").map((_, el) => header(el).text()).get()).toContain("1 in Foundry");
        expect(header("header button").filter((_, el) => /Claim/.test(header(el).text()))).toHaveLength(0);

        const overview = renderOverview(FORMA);
        expect(overview("[role='group'][aria-label='Foundry tracking for Forma']").text()).toContain("1 in Foundry");
        expect(overview("button").map((_, el) => overview(el).text()).get()).toEqual(
            expect.arrayContaining(["Add to Foundry", "Remove 1 from Foundry", "Claim 1 to Owned"]),
        );
        expect(overview("button").filter((_, el) => /Claim/.test(overview(el).text()))).toHaveLength(1);

        const tree = renderFoundry(FORMA);
        const treeText = tree.root().text();
        expect(tree("h2").first().text()).toMatch(/^Additional batch missing/);
        expect(treeText).not.toContain("Still Needed");
        expect(treeText).toContain("Recipe Preview · Another Batch");
        expect(treeText).toContain("Component Tree (Additional Batch Preview)");
        expect(treeText.indexOf("1 in Foundry")).toBeLessThan(treeText.indexOf("Recipe Preview · Another Batch"));
        expect(treeText.indexOf("1 in Foundry")).toBeLessThan(treeText.indexOf("Forma Blueprint"));
        expect(tree("[role='group'][aria-label='Foundry tracking for Forma']").text()).toContain("1 in Foundry");
        expect(tree("button").filter((_, el) => /Claim/.test(tree(el).text()))).toHaveLength(1);
        expect(treeText).toContain("Forma Blueprint");
        expect(treeText).toContain("Orokin Cell");
        expect(treeText).toContain("35,000 Credits");
    });

    it("tracks 100x Cipher Blueprint output quantity in Foundry rather than blueprint stock", () => {
        const blueprint = "items:/Lotus/Types/StoreItems/Consumables/HundredCipherBlueprint";
        const cipher = "items:/Lotus/Types/Restoratives/Cipher";
        useTrackerStore.setState({
            state: {
                ...defaultProfile,
                inventory: {
                    ...defaultProfile.inventory,
                    counts: { [blueprint]: 1 },
                    foundryCounts: { [cipher]: 100 },
                },
            },
        });

        const detailRef: SearchDetailRef = { kind: "item", id: blueprint.slice("items:".length) };
        const header = markup(createElement(SearchDetail, { detailRef }));
        expect(header("button").map((_, el) => header(el).text()).get()).toContain("100 in Foundry");

        const overview = renderOverview(blueprint);
        expect(overview("[role='group'][aria-label^='Foundry tracking']")).toHaveLength(0);

        const tree = renderFoundry(blueprint);
        const treeText = tree.root().text();
        expect(treeText).not.toContain("Still Needed");
        expect(treeText).toContain("Recipe Preview · Another Batch");
        expect(treeText).toContain("Component Tree (Additional Batch Preview)");
        expect(treeText.indexOf("100 in Foundry")).toBeLessThan(treeText.indexOf("Recipe Preview · Another Batch"));
        expect(treeText.indexOf("100 in Foundry")).toBeLessThan(treeText.indexOf("Nano Spores"));
        expect(treeText).toContain("Crafted Output · Cipher");
        expect(treeText).toContain("Nano Spores");
        expect(treeText).toContain("90,000 Credits");
        expect(tree("[role='group'][aria-label='Foundry tracking for Cipher']").text()).toContain("100 in Foundry");
        expect(tree("button").map((_, el) => tree(el).text()).get()).toEqual(
            expect.arrayContaining(["Add to Foundry (+100)", "Remove 100 from Foundry", "Claim 100 to Owned"]),
        );
    });

    it("discloses no Foundry controls on non-craftable, upgrade, currency, or spoiler-protected dossiers", () => {
        for (const detailRef of [
            { kind: "item", id: "currency:endo" },
            { kind: "item", id: AYA.slice("items:".length) },
            { kind: "mod", id: VIGILANTE_ARMAMENTS },
            { kind: "arcane", id: ARCANE_ENERGIZE },
        ] as const) {
            const $ = markup(createElement(SearchDetail, { detailRef }));
            expect($("header button[aria-controls='dossier-panel-crafting_tree']")).toHaveLength(0);
            expect($("button").filter((_, el) => /Foundry|Claim/.test($(el).text()))).toHaveLength(0);
        }

        const id = "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpWeapon";
        useTrackerStore.setState({
            state: {
                ...defaultProfile,
                inventory: { ...defaultProfile.inventory, foundryCounts: { [`items:${id}`]: 2 } },
                prereqs: { completed: {} },
            },
        });

        const $ = markup(createElement(SearchDetail, { detailRef: { kind: "item", id } }));
        expect($("#search-detail-title").text()).toBe("Protected Item");
        expect($("header button[aria-controls='dossier-panel-crafting_tree']")).toHaveLength(0);
        expect($("header").text()).not.toContain("in Foundry");
    });
});

describe("Relic Rewards dossier", () => {
    it("lists each Axi A24 slot with its Ducats, current odds, distinct parent links and live statuses", () => {
        const projection = "items:/Lotus/Types/Game/Projections/T4VoidProjectionKullervoPrimeC";
        const userState: DossierUserState = {
            ...state({ counts: {
                [`items:${ALTERNOX_BLUEPRINT}`]: 2,
                [`${projection}Bronze`]: 3,
                [`${projection}Platinum`]: 2,
            } }, ALTERNOX_PRIME),
            mastery: { xpByItem: {}, mastered: { [`items:${YARELI_PRIME}`]: true }, overLevelMastered: {} },
        };
        const $ = markup(createElement(RelicRewardsPanel, { catalogId: "Axi A24", userState, onNavigate }));
        const rows = $("tbody tr");
        expect(rows.map((_, row) => [$(row).find("th a").first().text(), ...$(row).find("td").map((_, cell) => $(cell).text()).get()].join(" | ")).get()).toEqual([
            "Yareli Prime Chassis Blueprint | 15 Ducats | 25.3%",
            "Bronco Prime Blueprint | 15 Ducats | 25.3%",
            "Vitrica Prime Blueprint | 15 Ducats | 25.3%",
            "Afentis Prime Barrel | 45 Ducats | 11.0%",
            "Daikyu Prime Upper Limb | 45 Ducats | 11.0%",
            "Alternox Prime Blueprint | 100 Ducats | 2.0%",
        ]);
        const rare = rows.last();
        expect(rare.find(link("item", ALTERNOX_BLUEPRINT)).text()).toBe("Alternox Prime Blueprint");
        expect(rare.find(link("item", ALTERNOX_PRIME)).text()).toBe("Alternox Prime");
        expect(rare.text()).toContain("Owned ×2");
        expect(rare.text()).toContain("Active Goal");
        expect(rows.first().find(link("item", YARELI_PRIME)).text()).toBe("Yareli Prime");
        expect(rows.first().text()).toContain("Mastered");
        expect($("section").text()).toContain("Owned Relics: 5");
        expect($("ul[aria-label='Owned relics by refinement'] li").map((_, row) => $(row).text()).get()).toEqual(["Intact ×3", "Radiant ×2"]);
        expect($("button[aria-pressed='true']").text()).toBe("Solo");
        expect($("button[aria-pressed='false']").text()).toBe("4-Player Share");
        expect($("select option").map((_, row) => $(row).text()).get()).toEqual(["Intact", "Exceptional", "Flawless", "Radiant"]);

        const radiant = markup(createElement(RelicRewardsPanel, { catalogId: `${projection}Platinum`, userState, onNavigate }));
        expect(radiant("select option[selected]").text()).toBe("Radiant");
        expect(radiant("tbody tr").last().find("td").last().text()).toBe("10.0%");
        const share = markup(createElement(RelicRewardsPanel, {
            catalogId: "Axi A24", userState, onNavigate, defaultView: { refinement: "Radiant", share: "squad4" },
        }));
        expect(share("button[aria-pressed='true']").text()).toBe("4-Player Share");
        expect(share("tbody tr").last().find("td").last().text()).toBe("34.4%");
        const odds = getRelicDossierData("Axi A24")!.rewardsByRarity.Rare[0].oddsByRefinement;
        expect(odds.Radiant.squad4).toBeCloseTo(0.3439, 6);
        expect(odds.Exceptional.squad4).toBeCloseTo(0.15065344, 6);
    });

    it("does not assign Ducats to Forma Blueprints", () => {
        const $ = markup(createElement(RelicRewardsPanel, { catalogId: "Axi A10", userState: null, onNavigate }));
        expect($("section").text()).toContain("Relic stock unrecorded");
        const forma = $("tbody tr").filter((_, row) => $(row).children("th").text().includes("Forma Blueprint"));
        expect(forma.children("td").first().text()).toBe("0 Ducats");
    });
});

describe("Resource Planning dossier", () => {
    it("keeps unrecorded stock distinct from zero and balances Braton Prime's active goal demand", () => {
        for (const [onHand, inventory, expectedActiveBalance] of [
            ["Unrecorded", {}, "—"],
            ["0", { [OROKIN_CELL]: 0 }, "-10"],
            ["3", { [OROKIN_CELL]: 3 }, "-7"],
        ] as const) {
            const $ = markup(createElement(ResourcePlanningPanel, { catalogId: OROKIN_CELL, userState: state({ counts: inventory }, BRATON_PRIME), onNavigate }));
            const rollup = $("dl[aria-label='Demand Rollup']");
            expect(rollup.children().eq(0).find("dd").text()).toBe(onHand);
            expect(rollup.children().eq(1).find("dd").text()).toBe("10");
            expect(rollup.children().last().find("dd > div").first().text()).toBe(`Active Goals${expectedActiveBalance}`);
            expect($("ul[aria-label='Uses'] li").length).toBe(25);
            expect($("button[aria-expanded='false']").first().text()).toMatch(/^Show all [\d,]+$/);
            const helminth = $("ul[aria-label='Uses'] li").filter((_, row) => $(row).text().includes("Helminth Secretion"));
            expect(helminth.text()).toContain("Synthetics");
            expect(helminth.text()).toContain("×15");
            expect(helminth.text()).toContain("+30% gain");
        }
    });

    it("restores and combines the Used In scope, search and sink filters", () => {
        const $ = markup(createElement(ResourcePlanningPanel, {
            catalogId: OROKIN_CELL, userState: state({}, BRATON_PRIME), onNavigate,
            defaultView: {
                usedIn: { scope: "goals", sinkFilter: "foundry", search: "BRATON", sort: "name", showAll: false },
                exchange: { vendor: "", search: "", showAll: false },
            },
        }));
        const useRows = $("ul[aria-label='Uses'] li");
        expect(useRows.map((_, row) => $(row).find("a").text()).get()).toEqual(["Braton Prime"]);
        expect(useRows.text()).toContain("Active Goal");
        expect(useRows.text()).toContain("×10");
        expect($("[role='group'] button[aria-pressed='true']").text()).toBe("Active Goals");
    });

    it("links Forma to its Blueprint and the Blueprint back to the owned product", () => {
        const userState = state({ counts: { [FORMA]: 5 } });
        const $product = markup(createElement(ResourcePlanningPanel, { catalogId: FORMA, userState, onNavigate }));
        const $blueprint = markup(createElement(ResourcePlanningPanel, { catalogId: FORMA_BLUEPRINT, userState, onNavigate }));
        expect($product("h4").filter((_, row) => $product(row).text() === "Crafted Product → Blueprint").parent().find(link("item", FORMA_BLUEPRINT)).text()).toBe("Forma Blueprint");
        const productBanner = $blueprint("h4").filter((_, row) => $blueprint(row).text() === "Blueprint → Crafted Product").parent();
        expect(productBanner.find(link("item", FORMA)).text()).toBe("Forma");
        expect(productBanner.text()).toContain("Owned");
    });

    it("renders Steel Meridian's rank and exact sacrifice cost for Aya", () => {
        const $ = markup(createElement(ResourcePlanningPanel, { catalogId: AYA, userState: null, onNavigate }));
        const sacrifice = $("ul[aria-label='Uses'] li").filter((_, row) => $(row).text().includes("Steel Meridian") && $(row).text().includes("Protector"));
        expect(sacrifice.text()).toContain("Syndicate Sacrifice · Rank 4 (Protector)");
        expect(sacrifice.text()).toContain("×2");
        expect(sacrifice.text()).toContain("250,000 Cr");
    });

    it.each([
        [AYA, "Varzia", "1 Aya"],
        ["items:/Lotus/Types/Items/MiscItems/SteelEssence", "Teshin", "15 Steel Essence"],
        ["items:/Lotus/Types/Items/MiscItems/Elitium", "Arbitration Honors", "15 Vitus Essence"],
    ])("renders verified reverse offerings purchasable with %s", (catalogId, vendor, price) => {
        const $ = markup(createElement(ResourcePlanningPanel, { catalogId, userState: null, onNavigate }));
        const exchange = section($, "Spend / Exchange For");
        const exactPrice = exchange.find("tbody tr").filter((_, row) =>
            $(row).children("td").first().text().includes(vendor) && $(row).children("td").last().children("p").first().text() === price,
        );
        expect(exactPrice.find("a[href^='#search-detail?']").length).toBeGreaterThan(0);
        expect(exchange.find("label").map((_, row) => $(row).contents().first().text()).get()).toEqual(["Search offerings", "Vendor"]);
    });

    it("limits restored exchange results to the selected vendor and offering query", () => {
        const $ = markup(createElement(ResourcePlanningPanel, {
            catalogId: "items:/Lotus/Types/Items/MiscItems/SteelEssence", userState: null, onNavigate,
            view: {
                usedIn: { scope: "all", sinkFilter: "", search: "", sort: "quantity", showAll: false },
                exchange: { vendor: "Teshin (Steel Path Honors)", search: "PRIMARY ARCANE", showAll: false },
            },
        }));
        const row = section($, "Spend / Exchange For").find("tbody tr");
        expect(row.map((_, entry) => $(entry).find("a").text()).get()).toEqual(["Primary Arcane Adapter"]);
        expect(row.children("td").last().text()).toBe("15 Steel Essence");
    });
});

describe("Contextual dossier sections", () => {
    it("shows Excalibur's passive, four abilities, Helminth unlock, owned augment and mastery cues", () => {
        const excalibur = warframes.find((frame) => frame.uniqueName === EXCALIBUR)!;
        const detail = {
            ...excalibur,
            abilities: excalibur.abilities!.map((ability) => ({
                ...warframeEnergyExport[EXCALIBUR].abilities.find((entry) => entry.uniqueName === ability.uniqueName),
                ...ability,
            })),
        };
        const userState: DossierUserState = {
            ...state({ counts: { [`mods:${CHROMATIC_BLADE}`]: 1 }, modRanks: { [CHROMATIC_BLADE]: 3 } }),
            mastery: { xpByItem: {}, mastered: { [`items:${EXCALIBUR}`]: true }, overLevelMastered: {} },
        };
        const $ = markup(createElement(WarframeCrossRefSection, { catalogId: `items:${EXCALIBUR}`, detail, userState, onNavigate }));
        const abilities = section($, "Abilities & Passive");
        expect(abilities.find("li").map((_, row) => $(row).find("p").first().text()).get()).toEqual(["Passive", "Slash Dash", "Radial Blind", "Radial Javelin", "Exalted Blade"]);
        expect(abilities.find("li").first().text()).toContain("when wielding swords");
        expect(abilities.find("li").last().text()).toContain("25 Energy · 2.5 Energy/s");
        expect(section($, "Helminth Subsumed Ability").text()).toContain("Emit a bright flash of light, blinding all nearby enemies.");
        expect(section($, "Exalted Weapons").find("a").first().text()).toBe("Exalted Blade");
        expect(section($, "Warframe Augment Mods").find(link("mod", CHROMATIC_BLADE)).closest("li").text()).toContain("Owned · R3");
        expect($("details").find("summary").text()).toContain("Alternate Helmets & Skins");
        expect(section($, "Safe-to-Sell / Helminth Protection").text()).toContain("unlock Radial Blind");
        const variants = section($, "Variant Siblings");
        expect(variants.find("a").map((_, row) => $(row).text()).get()).toEqual(["Excalibur Prime", "Excalibur Umbra"]);
        expect(variants.find("li").first().text()).toContain("Mastered");
        expect(variants.text()).toContain("MR 0");
    });

    it("separates Garuda's Talons from her signature guns and uses Blood Altar for Helminth", () => {
        const detail = warframes.find((frame) => frame.uniqueName === GARUDA)!;
        const $ = markup(createElement(WarframeCrossRefSection, { catalogId: `items:${GARUDA}`, detail, userState: null, onNavigate }));
        expect(section($, "Abilities & Passive").find("li").map((_, row) => $(row).find("p").first().text()).get()).toEqual(["Passive", "Dread Mirror", "Blood Altar", "Bloodletting", "Seeking Talons"]);
        expect(section($, "Helminth Subsumed Ability").text()).toContain("siphon health for Garuda and her allies");
        const talons = section($, "Exalted Weapons");
        expect(talons.find("a[href^='#search-detail?']").text()).toBe("Garuda Talons");
        expect(talons.find("a[href*='#/build-planner?']")).toHaveLength(1);
        expect(section($, "Signature Weapons").find("a").map((_, row) => $(row).text()).get()).toEqual(["Nagantaka", "Nagantaka Prime"]);
        expect(section($, "Warframe Augment Mods").find("a").map((_, row) => $(row).text()).get()).toEqual(["Blending Talons", "Blood Forge", "Dread Ward"]);
    });

    it("compares Braton variants and cites the shared Riven factor", () => {
        const $ = markup(createElement(WeaponCrossRefSection, { catalogId: `items:${BRATON_PRIME}`, userState: null, onNavigate }));
        const variants = section($, "Variant Siblings");
        expect(variants.find("a").map((_, row) => $(row).text()).get()).toEqual(["Braton", "Braton Vandal", "Mk1-Braton"]);
        const current = variants.find("[aria-current='true']").closest("li").text();
        for (const stat of ["MR 8", "12% Crit", "26% Status", "35 Damage"]) expect(current).toContain(stat);
        expect(section($, "Riven Disposition").text()).toContain("1.20× shared Riven factor Hotfix 44.1.3");
        expect($("a[href*='#/build-planner']").text()).toBe("Open in Build Planner");
    });

    it("links the Torid adapter and renders its evolution perks in expandable tiers", () => {
        const $ = markup(createElement(WeaponCrossRefSection, { catalogId: "items:/Lotus/Weapons/ClanTech/Bio/BioWeapon", userState: null, onNavigate }));
        const incarnon = section($, "Incarnon Genesis Adapter & Evolutions");
        expect(incarnon.find(link("item", "/Lotus/Types/Items/MiscItems/IncarnonAdapters/Primary/ToridIncarnonUnlocker")).text()).toBe("Torid Incarnon Genesis");
        expect(incarnon.find("details").filter((_, row) => $(row).find("summary").text() === "Evolution 2").text()).toContain("Final Fusillade");
    });

    it("links Broken War stances, sourced combo metrics and War as a recipe consumer", () => {
        const $ = markup(createElement(WeaponCrossRefSection, { catalogId: "items:/Lotus/Weapons/Tenno/Melee/Swords/StalkerTwo/StalkerTwoSmallSword", userState: null, onNavigate }));
        const stances = section($, "Melee Stance Compatibility & Wiki Combos");
        expect(stances.text()).toContain("Stance slot polarity: madurai");
        const dervish = stances.find("a").filter((_, row) => $(row).text() === "Crimson Dervish");
        expect(dervish.attr("href")).toContain("#search-detail?kind=mod");
        expect(dervish.closest("li").text()).toContain("Neutral · Twisting Flurry");
        expect(dervish.closest("li").text()).toContain("14× damage · 0× forced Slash · 2 s");
        const crafting = section($, "Safe-to-Sell / Crafting-Ingredient Warning");
        expect(crafting.text()).toContain("Weapon Ingredients");
        expect(crafting.find("a[href^='#search-detail?kind=item']").map((_, row) => $(row).text()).get()).toContain("Used to craft War");
    });

    it("ranks Vigilante Armaments from the highest owned copy and shows exact fusion costs", () => {
        const userState = state({ counts: { [`mods:${VIGILANTE_ARMAMENTS}`]: 1 }, modRankCounts: { [VIGILANTE_ARMAMENTS]: { 3: 1 } } });
        const $ = markup(createElement(ModCrossRefSection, { catalogId: `mods:${VIGILANTE_ARMAMENTS}`, userState, onNavigate }));
        const set = section($, "Mod Set Bonus & Sibling Set Mods");
        expect(set.find("ol li").last().text()).toContain("6 pieces");
        expect(set.find("a").map((_, row) => $(row).text()).get()).toContain("Vigilante Supplies");
        expect(set.find("[aria-current='true']").closest("li").text()).toContain("Owned · R3");
        const upgrade = section($, "Upgrade Cost Calculator");
        expect(upgrade.find("select option[selected]").map((_, row) => $(row).text()).get()).toEqual(["R3", "R5 (Max)"]);
        expect(upgrade.find("output").text()).toBe("240 Endo · 11,592 Cr");
        expect(upgrade.find("tbody tr").first().children().map((_, row) => $(row).text()).get()).toEqual(["R4", "80 Endo", "3,864 Cr"]);
        expect($("a").filter((_, row) => $(row).text() === "Open in Build Planner").length).toBe(1);
    });

    it("links the exclusive Excalibur targets of Chromatic Blade without a weapon planner action", () => {
        const $ = markup(createElement(ModCrossRefSection, { catalogId: `mods:${CHROMATIC_BLADE}`, userState: null, onNavigate }));
        const compatibility = section($, "Compatible Equipment / Exclusive Targets");
        expect(compatibility.text()).toContain("Augment");
        expect(compatibility.find(link("item", EXCALIBUR)).text()).toBe("Excalibur");
        expect(compatibility.find("a").map((_, row) => $(row).text()).get()).toEqual(["Excalibur", "Excalibur Prime", "Excalibur Umbra"]);
        expect(section($, "Upgrade Cost Calculator").find("select option[selected]").first().text()).toBe("R0");
        expect($("a[href*='#/build-planner']").length).toBe(0);
    });

    it("includes Flawed Blunderbuss but never offers an action or picker link for Primed Blunderbuss", () => {
        const playable = markup(createElement(ModCrossRefSection, { catalogId: `mods:${BLUNDERBUSS}`, userState: null, onNavigate }));
        expect(section(playable, "Variant Siblings").find(link("mod", FLAWED_BLUNDERBUSS)).text()).toBe("Blunderbuss (Flawed)");
        expect(playable(link("mod", PRIMED_BLUNDERBUSS)).length).toBe(0);

        const archive = markup(createElement(ModCrossRefSection, { catalogId: `mods:${PRIMED_BLUNDERBUSS}`, userState: state({ counts: { [`mods:${PRIMED_BLUNDERBUSS}`]: 1 } }), onNavigate }));
        expect(archive("h3").text()).toBe("Playable Variants");
        expect(archive("a").map((_, row) => archive(row).attr("href")).get()).toEqual([
            buildSearchDetailHash({ kind: "mod", id: BLUNDERBUSS }),
            buildSearchDetailHash({ kind: "mod", id: FLAWED_BLUNDERBUSS }),
        ]);
        expect(archive("button, input, select").length).toBe(0);
    });

    it("shows Arcane Energize fusion demand separately from its rank progression and Vosfor yield", () => {
        const userState = state({ arcaneRankCounts: { [ARCANE_ENERGIZE]: { 2: 1, 0: 2 } } });
        const $ = markup(createElement(ArcaneCrossRefSection, { catalogId: `mods:${ARCANE_ENERGIZE}`, userState, onNavigate }));
        const progression = section($, "R0 → R5 Progression");
        expect(progression.find("tbody tr").map((_, row) => `${$(row).children("th").text()}:${$(row).children("td").last().text()}`).get()).toEqual(["R0:1", "R1:3", "R2:6", "R3:10", "R4:15", "R5:21"]);
        expect(progression.text()).toContain("13 unranked copies remaining to R5");
        expect(progression.find("tbody tr").last().children("td").first().text()).toContain("Energy");
        expect(section($, "Equip Slot / Compatibility").text()).toContain("Warframe Arcane");
        expect(section($, "Equip Slot / Compatibility").text()).toContain("Dissolves for 98 Vosfor per unranked copy");
        expect($("a[href*='#/build-planner']").length).toBe(0);
        const weapon = markup(createElement(ArcaneCrossRefSection, { catalogId: `mods:${PRIMARY_MERCILESS}`, userState: null, onNavigate }));
        expect(weapon("a[href*='#/build-planner']").text()).toBe("Open in Build Planner");
    });

    it("keeps Sweeper Prime and Adarza Claws in weapon sections, not precepts", () => {
        const $carrier = markup(createElement(CompanionCrossRefSection, {
            catalogId: "items:/Lotus/Types/Sentinels/SentinelPowersuits/PrimeCarrierPowerSuit", userState: null, onNavigate,
        }));
        expect(section($carrier, "Companion Weapon").find(link("item", "/Lotus/Types/Sentinels/SentinelWeapons/PrimeSentShotgun")).text()).toBe("Sweeper Prime");
        expect(section($carrier, "Precept Mods").find("a").map((_, row) => $carrier(row).text()).get()).toEqual(expect.arrayContaining(["Ammo Case", "Assault Mode", "Looter", "Vacuum"]));
        const catsEye = "/Lotus/Types/Friendly/Pets/CatbrowPetPrecepts/CatbrowCatsEyePrecept";
        const $adarza = markup(createElement(CompanionCrossRefSection, {
            catalogId: "items:/Lotus/Types/Game/CatbrowPet/MirrorCatbrowPetPowerSuit",
            userState: state({ counts: { [`mods:${catsEye}`]: 1 } }), onNavigate,
        }));
        expect(section($adarza, "Beast Claws").find(link("item", ADARZA_CLAWS)).text()).toBe("Adarza Claws");
        const precepts = section($adarza, "Precept Mods");
        expect(precepts.find(link("mod", catsEye)).closest("li").text()).toContain("Owned");
        expect(precepts.find("a").map((_, row) => $adarza(row).text()).get()).toContain("Reflect");
        expect(precepts.text()).not.toContain("Adarza Claws");
    });
});
