// @vitest-environment happy-dom
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCurrencyRewardsForSource } from "../../../catalog/items/currencyRewards";
import { makeDefaultState } from "../../../store/progressPack";
import { useTrackerStore } from "../../../store/store";
import { StarChartInspector } from "../StarChartInspector";
import { chartGroupsByNode } from "../starChartLocations";
import { STAR_CHART_DATA } from "../../../domain/catalog/starChart";
import { STAR_CHART_ACTIVITIES } from "../../../domain/catalog/starChart/starChartModeMetadata";
import type { UserStateV2 } from "../../../domain/models/userState";
import {
    MANUAL_POS,
    PLANET_IMAGES,
    collapseIndexEnduranceNodes,
    groupPlanetNodesForDisplay,
    isIndexEnduranceRiskVariant,
    isStarChartDisplayNode,
} from "../starChartMapData";
import type { CatalogId } from "../../../domain/catalog/loadFullCatalog";
import {
    STAR_CHART_ACTIVITY_CATEGORIES,
    activitySearchPriority,
    getActivityCategoryLabel,
    getActivityDisplayRealm,
    matchLiveRowsToActivities,
    resolveLiveKindFilter,
} from "../starChartModeDirectory";
import {
    getRewardItemStatus,
    isGenericRelicTierPlaceholder,
    isOwnableRewardId,
    matchesRewardStatusFilter,
    relicRefinementSuffixFromName,
    resolveRelicCatalogIdForDropName,
    resolveRewardMasteryTarget,
    summarizeActivityDropProgress,
} from "../starChartRewardStatus";

describe("Star Chart display helpers", () => {
    it("collapses duplicate Index Endurance risk variants into one logical node across map and list helpers", () => {
        const neptuneNodes = STAR_CHART_DATA.nodes.filter((node) => node.planetId === "planet:neptune");
        const rawIndexVariants = neptuneNodes.filter((node) => node.id.includes("the-index-endurance"));
        expect(rawIndexVariants.length).toBe(4);

        const collapsed = collapseIndexEnduranceNodes(rawIndexVariants);
        expect(collapsed.map((node) => node.id)).toEqual(["node:mr/neptune/the-index-endurance"]);

        const displayNodes = neptuneNodes.filter((node) => isStarChartDisplayNode(node));
        expect(displayNodes.filter((node) => node.id.includes("the-index-endurance"))).toHaveLength(1);

        const groups = groupPlanetNodesForDisplay(neptuneNodes);
        expect(groups.filter((group) => group.displayName === "The Index: Endurance")).toHaveLength(1);

        expect(isIndexEnduranceRiskVariant({
            id: "node:mr/neptune/the-index-endurance-high-risk",
            name: "The Index: Endurance (High Risk)",
        })).toBe(true);
        expect(isIndexEnduranceRiskVariant({
            id: "node:mr/neptune/the-index-endurance",
            name: "The Index: Endurance",
        })).toBe(false);
    });

    it("provides Uranus Proxima image mapping, map position, and 3 visible nodes", () => {
        expect(PLANET_IMAGES["region:uranus_proxima"]).toBe("Uranus.webp");
        expect(MANUAL_POS["region:uranus_proxima"]).toBeDefined();

        const uranusProximaNodes = STAR_CHART_DATA.nodes.filter((node) => node.planetId === "region:uranus_proxima");
        const groups = groupPlanetNodesForDisplay(uranusProximaNodes);
        expect(groups.map((group) => group.baseNodeId)).toEqual([
            "node:hub/uranus-proxima/pontis-tower",
            "node:mr/uranus-proxima/scorias-angel",
            "node:mr/uranus-proxima/the-kuva-wytch",
        ]);
    });

    it("excludes Conclave, retired clutter, and reward-table pseudo-nodes while tracking exact 27,569 XP", () => {
        const displayNodes = STAR_CHART_DATA.nodes.filter((node) => isStarChartDisplayNode(node));
        expect(displayNodes.some((n) => n.missionType === "Ancient Retribution")).toBe(false);
        expect(displayNodes.some((n) => n.planetId === "planet:saturn" && /annihilation|lunaro|cephalon/i.test(n.name))).toBe(false);
        expect(groupPlanetNodesForDisplay(STAR_CHART_DATA.nodes.filter((n) => n.planetId === "planet:venus"))
            .filter((g) => g.displayName === "Vesper Relay")).toHaveLength(1);
        expect(groupPlanetNodesForDisplay(STAR_CHART_DATA.nodes.filter((n) => n.planetId === "region:duviri"))
            .map((group) => group.baseNodeId).sort()).toEqual([
                "node:duviri/experience", "node:duviri/isleweaver", "node:duviri/lone_story", "node:mr/duviri/the-circuit",
            ]);
        const natahgasa = STAR_CHART_DATA.planets.find((planet) => planet.id === "region:tau_natahgasa");
        expect(natahgasa).toEqual(expect.objectContaining({ name: "Natahgasa", selectable: true }));
        expect(groupPlanetNodesForDisplay(STAR_CHART_DATA.nodes.filter((n) => n.planetId === natahgasa?.id))
            .map((group) => group.baseNodeId)).toEqual(["node:hub/tau/natahgasa"]);
        expect(groupPlanetNodesForDisplay(STAR_CHART_DATA.nodes.filter((n) => n.planetId === "region:veil_proxima"))).toHaveLength(10);

        const tracked = displayNodes.filter((n) => n.isTrackedForCompletion === true);
        expect(tracked.reduce((sum, n) => sum + (n.masteryExp ?? 0), 0)).toBe(27_569);
    });

    it("maps every activity category, 6-realm bucket, access status, and live World State match cleanly", () => {
        const coveredCategories = new Set(STAR_CHART_ACTIVITY_CATEGORIES.map((c) => c.id));
        for (const activity of STAR_CHART_ACTIVITIES) {
            expect(coveredCategories.has(activity.category)).toBe(true);
            const label = getActivityCategoryLabel(activity.category);
            expect(label).not.toBe(activity.category);
        }

        const calendar = STAR_CHART_ACTIVITIES.find((a) => a.id === "activity:1999-calendar")!;
        const descendia = STAR_CHART_ACTIVITIES.find((a) => a.id === "activity:descendia")!;
        const circuit = STAR_CHART_ACTIVITIES.find((a) => a.id === "activity:the-circuit")!;
        const eso = STAR_CHART_ACTIVITIES.find((a) => a.id === "activity:elite-sanctuary-onslaught")!;

        expect(getActivityDisplayRealm(calendar)).toBe("hollvania");
        expect(getActivityDisplayRealm(descendia)).toBe("dark-refractory");
        expect(getActivityDisplayRealm(circuit)).toBe("duviri");

        const liveMatches = matchLiveRowsToActivities(STAR_CHART_ACTIVITIES, [
            { id: "live:fissure:1", kind: "fissure", label: "Lith Fissure", tier: "Lith", planetId: "planet:earth" },
            { id: "live:fissure:tau", kind: "fissure", label: "Omnia Fissure", tier: "Omnia", planetId: "region:tau_fornax" },
            { id: "live:sortie:1", kind: "sortie", label: "Daily Sortie" },
            { id: "live:calendar:1", kind: "calendar", label: "1999 Calendar", planetId: "region:hollvania" },
            { id: "live:syndicate:mission", kind: "syndicate", label: "Steel Meridian · Syndicate Mission" },
            { id: "live:syndicate:bounty", kind: "syndicate", label: "Capture the Grineer Commander" },
            { id: "live:cycle:earth", kind: "cycle", label: "Earth · Night", planetId: "planet:earth" },
            { id: "live:cycle:cetus", kind: "cycle", label: "Cetus · Night", planetId: "planet:earth", nodeId: "node:mr/earth/plains-of-eidolon" },
            { id: "live:arch:parent", kind: "archimedea", label: "Temporal Archimedea", planetId: "region:hollvania" },
            { id: "live:arch:stage1", kind: "archimedea", parentId: "live:arch:parent", stage: 1, label: "Temporal Archimedea 1 · Survival" },
        ]);
        expect(liveMatches.get("activity:void-fissures")).toHaveLength(2);
        expect(liveMatches.get("activity:tau-omnia-fissures")).toHaveLength(1);
        expect(liveMatches.get("activity:sortie")).toHaveLength(1);
        expect(liveMatches.get("activity:1999-calendar")).toHaveLength(1);
        expect(liveMatches.get("activity:syndicate-missions")).toHaveLength(1);
        expect(liveMatches.get("activity:plains-of-eidolon")).toHaveLength(1);
        expect(liveMatches.get("activity:eidolon-hunts")).toHaveLength(1);
        expect(liveMatches.get("activity:temporal-archimedea")).toHaveLength(2);
        expect(liveMatches.get("activity:deep-archimedea")).toBeUndefined();
        expect(activitySearchPriority(circuit, "The Circuit")).toBe(0);
        expect(activitySearchPriority(circuit, "circuit")).toBe(2);
        expect(activitySearchPriority(eso, "khora")).toBe(3);
        const liveCounts = new Map([["fissure", 2] as const, ["sortie", 1] as const]);
        expect(resolveLiveKindFilter("sortie", liveCounts)).toBe("sortie");
        expect(resolveLiveKindFilter("invasion", liveCounts)).toBe("all");
        expect(resolveLiveKindFilter("sortie", new Map([["fissure", 2] as const]))).toBe("all");
        expect(resolveLiveKindFilter("all", liveCounts)).toBe("all");
    });

    it("resolves owned counts, direct/parent mastery, consumable built counts, and reward status filters", () => {
        const khoraChassisBp = "items:/Lotus/Types/Recipes/WarframeRecipes/KhoraChassisBlueprint" as CatalogId;
        const khora = "items:/Lotus/Powersuits/Khora/Khora" as CatalogId;
        const formaBp = "items:/Lotus/Types/Recipes/Components/FormaBlueprint" as CatalogId;
        const forma = "items:/Lotus/Types/Items/MiscItems/Forma" as CatalogId;
        const alloyPlate = "items:/Lotus/Types/Items/MiscItems/AlloyPlate" as CatalogId;

        expect(resolveRewardMasteryTarget(khora)).toMatchObject({ kind: "direct", catalogId: khora });
        expect(resolveRewardMasteryTarget(khoraChassisBp)).toMatchObject({ kind: "parent", catalogId: khora });
        expect(resolveRewardMasteryTarget(formaBp)).toMatchObject({ kind: "consumable", catalogId: forma });
        expect(resolveRewardMasteryTarget(alloyPlate)).toBeNull();

        const inv = { counts: { [khoraChassisBp]: 2, [forma]: 5 }, credits: 0, platinum: 0 };
        const unmasteredStatus = getRewardItemStatus(khoraChassisBp, inv, { mastered: {}, overLevelMastered: {} }, []);
        expect(unmasteredStatus.ownedCount).toBe(2);
        expect(unmasteredStatus.isOwned).toBe(true);
        expect(unmasteredStatus.isMastered).toBe(false);
        expect(matchesRewardStatusFilter(unmasteredStatus, "owned")).toBe(true);
        expect(matchesRewardStatusFilter(unmasteredStatus, "unmastered")).toBe(true);
        expect(matchesRewardStatusFilter(unmasteredStatus, "mastered")).toBe(false);

        const masteredStatus = getRewardItemStatus(khoraChassisBp, inv, { mastered: { [khora]: true }, overLevelMastered: {} }, []);
        expect(masteredStatus.isMastered).toBe(true);
        expect(masteredStatus.parentStatus).toBe("mastered");
        expect(matchesRewardStatusFilter(masteredStatus, "mastered")).toBe(true);
        expect(matchesRewardStatusFilter(masteredStatus, "needed")).toBe(false);

        const formaStatus = getRewardItemStatus(formaBp, inv, { mastered: {}, overLevelMastered: {} }, []);
        expect(formaStatus.ownedCount).toBeNull();
        expect(formaStatus.parentOwnedCount).toBe(5);

        const progress = summarizeActivityDropProgress([khoraChassisBp, formaBp], inv, { mastered: { [khora]: true }, overLevelMastered: {} });
        expect(progress).toEqual({ total: 2, owned: 1, masterableTotal: 1, mastered: 1 });
    });

    it("uses exact Arcane quantities in reward status even when a flat count is stale", () => {
        const arcanePath = "/Lotus/Upgrades/CosmeticEnhancers/Utility/GolemArcaneRadialEnergyOnEnergyPickup";
        const arcaneId = `mods:${arcanePath}` as CatalogId;
        const mixedInventory: Parameters<typeof getRewardItemStatus>[1] = {
            counts: { [arcaneId]: 1 },
            credits: 0,
            platinum: 0,
            arcaneRankCounts: { [arcanePath]: { "5": 1, "0": 2 } },
            arcaneUnknownRankCounts: { [arcanePath]: 1 },
        };
        const status = getRewardItemStatus(arcaneId, mixedInventory, { mastered: {}, overLevelMastered: {} }, []);
        expect(status.kind).toBe("arcane");
        expect(status.ownedCount).toBe(4);
        expect(status.isOwned).toBe(true);

        const itemPrefixedArcane = "items:/Lotus/Upgrades/CosmeticEnhancers/Offensive/LongGunSpeedOnCrit" as CatalogId;
        const itemArcanePath = "/Lotus/Upgrades/CosmeticEnhancers/Offensive/LongGunSpeedOnCrit";
        const itemArcaneStatus = getRewardItemStatus(
            itemPrefixedArcane,
            {
                counts: {},
                credits: 0,
                platinum: 0,
                arcaneRankCounts: { [itemArcanePath]: { "3": 1, "0": 1 } },
            },
            { mastered: {}, overLevelMastered: {} },
            [],
        );
        expect(itemArcaneStatus.kind).toBe("arcane");
        expect(itemArcaneStatus.ownedCount).toBe(2);
    });
});

const VESPER = "node:mr/venus/vesper-strait";
const DESDEMONA = "node:mr/uranus/desdemona-(caches)";
const LAOMEDEIA = "node:mr/neptune/laomedeia";
const ARCANE_TEMPO = "/Lotus/Upgrades/CosmeticEnhancers/Offensive/GolemArcaneShotgunSpeedOnCrit";
const KHORA_CHASSIS = "items:/Lotus/Types/Recipes/WarframeRecipes/KhoraChassisBlueprint";
const KHORA = "items:/Lotus/Powersuits/Khora/Khora";

function rewardButton(name: string | RegExp, scope: ParentNode = document): HTMLButtonElement {
    const found = [...scope.querySelectorAll("button")].find((button) => {
        const label = button.getAttribute("aria-label") ?? button.textContent?.trim();
        return typeof name === "string" ? label === name : name.test(label ?? "");
    });
    if (!found) throw new Error(`Reward action not found: ${name}`);
    return found;
}

async function selectRewardFilter(label: string, value: string) {
    const select = document.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
    await act(async () => {
        select.value = value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
    });
}

function publishedCurrencyRows() {
    const section = [...document.querySelectorAll("section")].find((candidate) =>
        candidate.querySelector(":scope > h3")?.textContent === "Published currency rewards");
    return [...(section?.querySelectorAll("li") ?? [])].map((li) => li.textContent ?? "");
}

async function awaitCurrency(...sources: string[]) {
    // Use the same verified requests as the inspector, served from the checked-in asset beneath fetch.
    await act(async () => { await Promise.all(sources.map((source) => getCurrencyRewardsForSource(source))); });
}

describe("Star Chart inspector published reward tables", () => {
    let container: HTMLDivElement;
    let root: Root;
    let saved: UserStateV2;

    beforeEach(() => {
        vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
        vi.stubGlobal("crypto", webcrypto);
        vi.stubGlobal("fetch", async (path: string) => {
            if (!/^\/data\/acquisition-fp\/currency-rewards\/[\w.]+\.json\.gz$/.test(path)) return new Response(null, { status: 404 });
            const file = resolve(process.cwd(), "public", path.slice(1));
            return new Response(new Uint8Array(gunzipSync(readFileSync(file))));
        });
        saved = useTrackerStore.getState().state;
        useTrackerStore.setState({ state: makeDefaultState() });
        container = document.createElement("div");
        document.body.append(container);
        root = createRoot(container);
    });

    afterEach(async () => {
        await act(async () => root.unmount());
        container.remove();
        useTrackerStore.setState({ state: saved });
        vi.unstubAllGlobals();
    });

    async function renderNode(id: string, steelPathMode = false) {
        const group = chartGroupsByNode.get(id);
        if (!group) throw new Error(`Node group not found: ${id}`);
        await act(async () => root.render(createElement(StarChartInspector, { group, steelPathMode, onClose: () => {} })));
    }

    async function chooseVariant(name: RegExp) {
        const tabs = document.querySelector('[role="group"][aria-label="Drop variants"]')!;
        await act(async () => rewardButton(name, tabs).click());
    }

    it("switches exact Normal, Caches and Extra tables without leaking sibling items or currencies", async () => {
        await renderNode(VESPER);
        await awaitCurrency("data:node/venus/vesper-strait", "data:node/venus/vesper-strait-caches");
        await chooseVariant(/^Mission Rewards/);
        const tempo = rewardButton("Edit exact owned rank copies for Arcane Tempo");
        expect(tempo.closest("li")?.textContent).toContain("Rotation C · 10.34%");
        expect(document.body.textContent).not.toMatch(/\bTether\b|200X Cubic Diodes/);
        expect(publishedCurrencyRows()).toHaveLength(2);
        expect(publishedCurrencyRows()).toEqual(expect.arrayContaining([
            expect.stringContaining("100 Endo"), expect.stringContaining("150 Endo"),
        ]));

        await chooseVariant(/^Caches/);
        expect(document.body.textContent).toContain("Tether");
        expect(document.body.textContent).not.toContain("Arcane Tempo");
        await selectRewardFilter("Reward rotation", "A");
        expect(document.body.textContent).not.toContain("Athodai Blueprint");
        expect(publishedCurrencyRows()).toEqual([
            expect.stringContaining("150 Endo"), expect.stringContaining("100 Endo"),
        ]);

        await renderNode(VESPER, true);
        await awaitCurrency("data:node/venus/vesper-strait-extra", "data:node/venus/vesper-strait-caches");
        await chooseVariant(/^Extra \(Steel Path\)/);
        expect(document.body.textContent).toContain("200X Cubic Diodes");
        expect(document.body.textContent).toContain("Steel Path table · Mission completion · 28.57%");
        expect(document.body.textContent).not.toMatch(/Arcane Tempo|\bTether\b/);
        expect(publishedCurrencyRows()).toEqual([]);
    });

    it("retains each cache slot chance and each published credit bundle on Normal fallback", async () => {
        await renderNode(DESDEMONA);
        await awaitCurrency("data:node/uranus/desdemona-caches");
        await chooseVariant(/^Caches/);
        await selectRewardFilter("Reward rotation", "C");
        expect(publishedCurrencyRows()).toEqual([expect.stringMatching(/400 Endo.*Find 3 caches.*15\.49% \/ 4\.51%/)]);
        expect(document.body.textContent).toMatch(/2X Gallium.*15\.49%/);
        expect(document.body.textContent).toMatch(/3X Gallium.*15\.49%/);
        expect(document.body.textContent).not.toContain("3,000 Credits");

        await renderNode(LAOMEDEIA, true);
        await awaitCurrency("data:node/neptune/laomedeia");
        await chooseVariant(/^Mission Rewards/);
        expect(document.body.textContent).toContain("Normal table fallback");
        expect(publishedCurrencyRows()).toEqual([
            expect.stringMatching(/2 × 10,000 Credits.*Rotation A.*100%/),
            expect.stringMatching(/3 × 10,000 Credits.*Rotation B.*100%/),
            expect.stringMatching(/5 × 10,000 Credits.*Rotation C.*95%/),
        ]);
    });

    it("keeps published rows unchanged when toggling parent mastery and filters only eligible rows", async () => {
        useTrackerStore.getState().setCount(KHORA_CHASSIS, 2);
        await act(async () => root.render(createElement(StarChartInspector, {
            activity: { title: "Sanctuary Onslaught", sourceIds: ["data:node/sanctuary/sanctuary-onslaught"] },
            steelPathMode: false, onClose: () => {},
        })));
        await awaitCurrency("data:node/sanctuary/sanctuary-onslaught");
        await selectRewardFilter("Reward rotation", "A");
        const chassis = rewardButton("Increase owned count: Khora Chassis Blueprint").closest("li")!;
        const before = [...chassis.parentElement!.children].map((row) => row.querySelector("p")?.textContent);
        const currencyBefore = publishedCurrencyRows();
        await act(async () => rewardButton("Mark mastered: Khora", chassis).click());
        expect(useTrackerStore.getState().state.mastery.mastered[KHORA]).toBe(true);
        expect(useTrackerStore.getState().state.inventory.counts[KHORA_CHASSIS]).toBe(2);
        expect([...chassis.parentElement!.children].map((row) => row.querySelector("p")?.textContent)).toEqual(before);
        expect(publishedCurrencyRows()).toEqual(currencyBefore);
        expect(chassis.textContent).toContain("Rotation A · 7.14%");

        await selectRewardFilter("Reward ownership status", "mastered");
        expect(document.body.textContent).toContain("Khora Chassis Blueprint");
        expect(document.body.textContent).not.toContain("Synthetic Eidolon Shard");
        expect(publishedCurrencyRows()).toEqual([]);
        await selectRewardFilter("Reward ownership status", "needed");
        expect(document.body.textContent).toContain("Synthetic Eidolon Shard");
        expect(document.body.textContent).not.toContain("Khora Chassis Blueprint");
    });

    it("edits exact Arcane rank buckets in place and preserves the other copies", async () => {
        useTrackerStore.getState().setArcaneRankInventory(ARCANE_TEMPO, { "0": 3, "5": 1 }, 2);
        await renderNode(VESPER);
        await awaitCurrency("data:node/venus/vesper-strait", "data:node/venus/vesper-strait-caches");
        await chooseVariant(/^Mission Rewards/);

        const trigger = rewardButton("Edit exact owned rank copies for Arcane Tempo");
        expect(trigger.closest("li")?.querySelector('[aria-label="Increase owned count: Arcane Tempo"]')).toBeNull();
        await act(async () => trigger.click());
        const editor = document.getElementById(trigger.getAttribute("aria-controls")!)!;
        expect(editor.querySelector("[data-arcane-total-copies]")?.textContent).toBe("Total owned: 6");
        await act(async () => rewardButton("Remove one R0 copy of Arcane Tempo", editor).click());
        const inventory = useTrackerStore.getState().state.inventory;
        expect(inventory.arcaneRankCounts?.[ARCANE_TEMPO]).toEqual({ "0": 2, "5": 1 });
        expect(inventory.arcaneUnknownRankCounts?.[ARCANE_TEMPO]).toBe(2);
        expect(inventory.arcaneRanks?.[ARCANE_TEMPO]).toEqual({ "5": 1 });
        expect(inventory.counts[`mods:${ARCANE_TEMPO}`]).toBe(5);
        expect(editor.querySelector("[data-arcane-total-copies]")?.textContent).toBe("Total owned: 5");
        expect(editor.querySelector("[data-arcane-r0-equivalent]")?.textContent).toContain("25 R0 eq.");
    });

    it("resolves refined relic drop rows to their matching Bronze/Silver/Gold/Platinum CatalogId and excludes generic tier placeholders from activity progress", () => {
        expect(relicRefinementSuffixFromName("Lith P10 Relic")).toBe("Bronze");
        expect(relicRefinementSuffixFromName("Lith P10 Relic (Intact)")).toBe("Bronze");
        expect(relicRefinementSuffixFromName("Lith P10 Relic (Exceptional)")).toBe("Silver");
        expect(relicRefinementSuffixFromName("Lith P10 Relic (Flawless)")).toBe("Gold");
        expect(relicRefinementSuffixFromName("Lith P10 Relic (Radiant)")).toBe("Platinum");

        const intactId = resolveRelicCatalogIdForDropName("lith p10", "Lith P10 Relic");
        const exceptionalId = resolveRelicCatalogIdForDropName("lith p10", "Lith P10 Relic (Exceptional)");
        const flawlessId = resolveRelicCatalogIdForDropName("lith p10", "Lith P10 Relic (Flawless)");
        const radiantId = resolveRelicCatalogIdForDropName("lith p10", "Lith P10 Relic (Radiant)");
        expect(intactId?.endsWith("Bronze")).toBe(true);
        expect(exceptionalId?.endsWith("Silver")).toBe(true);
        expect(flawlessId?.endsWith("Gold")).toBe(true);
        expect(radiantId?.endsWith("Platinum")).toBe(true);

        const inv = { counts: { [radiantId!]: 3 } } as Parameters<typeof getRewardItemStatus>[1];
        expect(getRewardItemStatus(radiantId!, inv, { mastered: {}, overLevelMastered: {} }, []).ownedCount).toBe(3);
        expect(getRewardItemStatus(intactId!, inv, { mastered: {}, overLevelMastered: {} }, []).ownedCount).toBeNull();

        // Generic tier placeholders (e.g. Lith Relic) and non-ownable IDs must not inflate activity drop progress totals.
        const timedBoosterId = "items:/Lotus/Types/Boosters/AffinityBooster" as CatalogId;
        expect(isOwnableRewardId(radiantId!)).toBe(true);
        expect(isGenericRelicTierPlaceholder(radiantId!)).toBe(false);
        const placeholderCandidates = [timedBoosterId];
        const progress = summarizeActivityDropProgress(
            [radiantId!, ...placeholderCandidates],
            inv,
            { mastered: {}, overLevelMastered: {} },
        );
        expect(progress.total).toBe(1);
        expect(progress.owned).toBe(1);
    });
});
