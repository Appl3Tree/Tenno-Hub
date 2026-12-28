import { describe, expect, it } from "vitest";
import { evaluateFarmingRouteAccess } from "../sourcePrerequisiteAccess";
import type { FarmingRouteAccess } from "../../items/routeAvailabilityClassification";
import { buildFarmingSnapshot, isFarmableOverlapSource, isUsefulUnverifiedFarmingSource, type RequirementsResult } from "../requirementEngine";
import { buildSharedRequirementPlan } from "../sharedRequirementEngine";
import { buildCatalogSharedRequirementPlan } from "../sharedRequirementCatalog";
import { PR } from "../../ids/prereqIds";
import { isAdversaryHuntOnlyCatalogId, isAdversaryHuntSourceId } from "../../catalog/adversaryBlueprintWrappers";
import acquisitionRouteSources from "../../../data/_generated/acquisition-route-sources.v2.auto.json";

describe("farming access evidence", () => {
    it("keeps paid, PvP and exchange alternatives outside ordinary overlap rankings", () => {
        expect(isFarmableOverlapSource("data:node/saturn/annihilation", "Saturn - Annihilation (Conclave)")).toBe(false);
        expect(isFarmableOverlapSource("data:market/resources", "Buy from the Market (Platinum)")).toBe(false);
        expect(isFarmableOverlapSource("data:tokens/deimos/grandmother")).toBe(false);
        expect(isFarmableOverlapSource("data:node/saturn/helene", "Saturn - Helene")).toBe(true);
        expect(isFarmableOverlapSource("data:lich/kuva", "Earn from Kuva Liches")).toBe(false);
        expect(isFarmableOverlapSource("data:lich/tenet", "Earn from Sisters of Parvos")).toBe(false);
        expect(isFarmableOverlapSource("data:lich/infested-coda", "Earn from Technocyte Coda")).toBe(false);
        expect(isUsefulUnverifiedFarmingSource("data:relic/meso/a1", "Meso A1")).toBe(true);
        expect(isUsefulUnverifiedFarmingSource("data:lich/kuva", "Earn from Kuva Liches")).toBe(false);
        expect(isUsefulUnverifiedFarmingSource("data:lich/tenet", "Earn from Sisters of Parvos")).toBe(false);
        expect(isUsefulUnverifiedFarmingSource("data:lich/infested-coda", "Earn from Technocyte Coda")).toBe(false);
        expect(isUsefulUnverifiedFarmingSource("data:market/resources", "Buy from the Market (Platinum)")).toBe(false);
        expect(isUsefulUnverifiedFarmingSource("data:node/saturn/annihilation", "Saturn - Annihilation (Conclave)")).toBe(false);
    });

    it("keeps Kuva, Tenet, and Coda Adversary weapons out of immediate overlap and targeted farming while preserving ordinary items and acquisition routes", () => {
        const kuvaHekId = "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Hek/KuvaHekWeapon";
        const tenetArcaPlasmorId = "items:/Lotus/Weapons/Corpus/BoardExec/Primary/CrpBEArcaPlasmor/CrpBEArcaPlasmor";
        const codaSporothrixId = "items:/Lotus/Weapons/Infested/InfestedLich/LongGuns/CodaSporothrix";
        const tenetFerroxId = "items:/Lotus/Weapons/Corpus/BoardExec/Primary/CrpBEFerrox/CrpBEFerrox";
        const rhinoNeuropticsBpId = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoHelmetBlueprint";

        const liveHeartcellId = "items:/Lotus/Types/Items/MiscItems/CodaWeaponBucks";
        const allUnlocked = Object.fromEntries(Object.values(PR).map((id) => [id, true]));
        const sharedPlan = buildCatalogSharedRequirementPlan({
            goals: [
                { id: "g-kuva", type: "item", catalogId: kuvaHekId, qty: 1, isActive: true },
                { id: "g-tenet", type: "item", catalogId: tenetArcaPlasmorId, qty: 1, isActive: true },
                { id: "g-coda", type: "item", catalogId: codaSporothrixId, qty: 1, isActive: true },
                { id: "g-glast", type: "item", catalogId: tenetFerroxId, qty: 1, isActive: true },
                { id: "g-rhino", type: "item", catalogId: rhinoNeuropticsBpId, qty: 1, isActive: true },
            ],
            inventory: {},
            completedPrereqs: allUnlocked,
            accessibilityMode: "accessible-only",
            spoilerProtection: false,
        });

        // Underlying acquisition routes remain intact on the goal tree (for Goals & Dossier -> How to Get)
        expect(sharedPlan.goals.find((g) => g.goalId === "g-kuva")?.root.sources.some((s) => s.sourceId === "data:lich/kuva")).toBe(true);
        expect(sharedPlan.goals.find((g) => g.goalId === "g-tenet")?.root.sources.some((s) => s.sourceId === "data:lich/tenet")).toBe(true);
        expect(sharedPlan.goals.find((g) => g.goalId === "g-coda")?.root.sources.some((s) => s.sourceId === "data:vendor/syndicate/the-hex")).toBe(true);
        expect(sharedPlan.goals.find((g) => g.goalId === "g-glast")?.root.sources.some((s) => s.sourceId === "data:vendor/relay/ergo-glast")).toBe(true);

        const requirements: RequirementsResult = {
            itemLines: [],
            currencyLines: [],
            sharedPlan,
            stats: {
                actionableItemCount: 0,
                overlapItemCount: 0,
                totalRemainingItems: 0,
                totalRemainingCredits: 0,
                totalRemainingPlatinum: 0,
            },
        };
        const snapshot = buildFarmingSnapshot({
            requirements,
            completedPrereqs: allUnlocked,
            accessibilityMode: "accessible-only",
            spoilerProtection: false,
        });

        const adversaryIds = new Set([kuvaHekId, tenetArcaPlasmorId, codaSporothrixId, tenetFerroxId, liveHeartcellId]);
        expect(snapshot.targeted.some((line) => adversaryIds.has(String(line.key)))).toBe(false);
        expect(snapshot.overlap.some((group) => String(group.sourceId).startsWith("data:lich/"))).toBe(false);
        expect(snapshot.overlap.some((group) => group.items.some((item) => adversaryIds.has(String(item.key))))).toBe(false);
        expect(snapshot.adversaryHunts.map((line) => String(line.key)).sort()).toEqual([
            tenetArcaPlasmorId,
            liveHeartcellId,
            kuvaHekId,
            codaSporothrixId,
        ].sort());
        // Ordinary farmable mission item (Rhino Neuroptics Blueprint) remains in targeted and overlap farming
        expect(snapshot.targeted.some((line) => String(line.key) === rhinoNeuropticsBpId)).toBe(true);
        expect(snapshot.overlap.some((group) => group.items.some((item) => String(item.key) === rhinoNeuropticsBpId))).toBe(true);
    });

    it("excludes a directly pinned Live Heartcell from targeted and overlap farming and keeps isAdversaryHuntOnlyCatalogId in sync with data:lich/*-only catalog records", () => {
        const liveHeartcellId = "items:/Lotus/Types/Items/MiscItems/CodaWeaponBucks";
        const allUnlocked = Object.fromEntries(Object.values(PR).map((id) => [id, true]));
        const sharedPlan = buildCatalogSharedRequirementPlan({
            goals: [{ id: "g-heartcell", type: "item", catalogId: liveHeartcellId, qty: 10, isActive: true }],
            inventory: {},
            completedPrereqs: allUnlocked,
            accessibilityMode: "accessible-only",
            spoilerProtection: false,
        });
        const requirements: RequirementsResult = {
            itemLines: [],
            currencyLines: [],
            sharedPlan,
            stats: {
                actionableItemCount: 0,
                overlapItemCount: 0,
                totalRemainingItems: 0,
                totalRemainingCredits: 0,
                totalRemainingPlatinum: 0,
            },
        };
        const snapshot = buildFarmingSnapshot({
            requirements,
            completedPrereqs: allUnlocked,
            accessibilityMode: "accessible-only",
            spoilerProtection: false,
        });

        expect(snapshot.targeted).toEqual([]);
        expect(snapshot.overlap).toEqual([]);
        expect(snapshot.adversaryHunts.map((line) => String(line.key))).toEqual([liveHeartcellId]);
        expect(isAdversaryHuntOnlyCatalogId(liveHeartcellId)).toBe(true);

        const data = acquisitionRouteSources as { sourcePool: string[]; byCatalogId: Record<string, number[]> };
        const unmappedHuntOnly: string[] = [];
        for (const [catalogId, sourceIndexes] of Object.entries(data.byCatalogId)) {
            if (sourceIndexes.length === 0) continue;
            if (sourceIndexes.every((index) => isAdversaryHuntSourceId(data.sourcePool[index] ?? ""))) {
                if (!isAdversaryHuntOnlyCatalogId(catalogId)) unmappedHuntOnly.push(catalogId);
            }
        }
        expect(unmappedHuntOnly).toEqual([]);
    });
    const tracked = new Set(["quest_a", "quest_b"]);
    const row = (id: string, disposition: FarmingRouteAccess["prerequisitesDisposition"] = "known"): FarmingRouteAccess => ({
        sourceId: "data:node/test", availability: "permanent", prerequisitesDisposition: disposition, prerequisites: [{ kind: "quest", id }],
    });
    it("distinguishes unknown, explicitly locked and verified alternatives", () => {
        expect(evaluateFarmingRouteAccess(["hub"], [row("quest_a")], {}, tracked).state).toBe("unknown");
        expect(evaluateFarmingRouteAccess(["hub"], [row("quest_a")], { hub: true, quest_a: false }, tracked))
            .toEqual({ state: "progression-locked", missing: ["quest_a"] });
        expect(evaluateFarmingRouteAccess(["hub"], [row("quest_a"), row("quest_b")],
            { hub: true, quest_a: false, quest_b: true }, tracked).state).toBe("available");
        expect(evaluateFarmingRouteAccess([], [row("quest_a", "partially-known")], { quest_a: true }, tracked).state).toBe("unknown");
        expect(evaluateFarmingRouteAccess(undefined, [], {}, tracked).state).toBe("unknown");
    });
    it("identifies unrecorded progression only for documented alternatives", () => {
        expect(evaluateFarmingRouteAccess(["hub"], [row("quest_a")], {}, new Set(["hub", "quest_a"])))
            .toEqual({ state: "unknown", missing: [], unconfirmed: ["hub", "quest_a"] });
        expect(evaluateFarmingRouteAccess(["hub"], [row("quest_a", "partially-known")], {}, new Set(["hub", "quest_a"])))
            .toEqual({ state: "unknown", missing: [] });
        expect(evaluateFarmingRouteAccess(["hub"], [row("quest_a"), row("quest_b")],
            { hub: true, quest_a: false }, new Set(["hub", "quest_a", "quest_b"])))
            .toEqual({ state: "unknown", missing: [], unconfirmed: ["quest_b"] });
    });
    it("shows known Seriglass prerequisites without recommending an unconfirmed route", () => {
        const itemId = "items:/Lotus/Types/Items/Deimos/SeriglassShard";
        const plan = (completedPrereqs: Record<string, boolean>) => buildCatalogSharedRequirementPlan({
            goals: [{ id: "g", type: "item", catalogId: itemId, qty: 1, isActive: true }],
            inventory: {}, completedPrereqs, spoilerProtection: false,
        });
        const sharedPlan = plan({});
        expect(sharedPlan.goals[0]?.root.sources[0]).toMatchObject({
            state: "unknown", availability: "permanent", unconfirmedPrereqs: [PR.HUB_NECRALISK, PR.HEART_OF_DEIMOS].sort(),
        });
        const requirements: RequirementsResult = { itemLines: [], currencyLines: [], sharedPlan,
            stats: { actionableItemCount: 0, overlapItemCount: 0, totalRemainingItems: 0, totalRemainingCredits: 0, totalRemainingPlatinum: 0 } };
        const snapshot = buildFarmingSnapshot({ requirements, completedPrereqs: {}, spoilerProtection: false });
        expect(snapshot.targeted).toEqual([]);
        expect(snapshot.hidden[0]).toMatchObject({ key: itemId, reason: "unconfirmed-prereqs",
            missingPrereqs: [PR.HUB_NECRALISK, PR.HEART_OF_DEIMOS].sort() });
        expect(plan({ [PR.HUB_NECRALISK]: false }).goals[0]?.root.status).toBe("progression-locked");
        expect(plan({ [PR.HUB_NECRALISK]: true, [PR.HEART_OF_DEIMOS]: true }).goals[0]?.root.action).toBe("acquire");
    });
    it("keeps unverified sources separate from accessible recommendations in all preferences", () => {
        const base = {
            goals: [{ id: "goal", itemId: "items:/Lotus/Test", quantity: 1 }],
            items: { "items:/Lotus/Test": { itemId: "items:/Lotus/Test", name: "Test",
                acquisitions: [{ sourceId: "data:node/test", label: "Test mission", state: "unknown" as const }] } },
            recipesByOutput: {},
        };
        for (const accessibilityMode of ["accessible-only", "prioritize-accessible", "ignore-prerequisites"] as const) {
            const sharedPlan = buildSharedRequirementPlan({ ...base, accessibilityMode });
            const requirements: RequirementsResult = { itemLines: [], currencyLines: [], sharedPlan,
                stats: { actionableItemCount: 0, overlapItemCount: 0, totalRemainingItems: 0, totalRemainingCredits: 0, totalRemainingPlatinum: 0 } };
            const snapshot = buildFarmingSnapshot({ requirements, completedPrereqs: {}, accessibilityMode });
            expect(snapshot.overlap).toEqual([]);
            expect(snapshot.hidden[0]?.unverifiedSources).toEqual([{ sourceId: "data:node/test", label: "Test mission" }]);
        }
    });
});
