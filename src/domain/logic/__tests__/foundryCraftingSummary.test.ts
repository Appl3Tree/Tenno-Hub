import { describe, expect, it } from "vitest";
import { FULL_CATALOG } from "../../catalog/loadFullCatalog";
import { PR } from "../../ids/prereqIds";
import {
    buildCatalogSharedRequirementPlan,
    getWfcdRequirementRecipes,
} from "../sharedRequirementCatalog";
import {
    buildFoundryCraftingPlan,
    collectFoundryStillNeeded,
    collectReusableBlueprintIds,
    summarizeFoundryReadiness,
    type FoundryCraftingNode,
} from "../foundryCraftingSummary";

function findCatalogIdByName(displayName: string): string {
    const id = Object.keys(FULL_CATALOG.recordsById).find(
        (key) => FULL_CATALOG.recordsById[key as keyof typeof FULL_CATALOG.recordsById]?.displayName === displayName,
    );
    if (!id) throw new Error(`Catalog entry not found: ${displayName}`);
    return id;
}

function buildDossierSummary(
    displayName: string,
    counts: Record<string, number>,
    completedPrereqs: Record<string, boolean>,
    credits = 1_000_000,
) {
    const recipes = getWfcdRequirementRecipes();
    const catalogId = findCatalogIdByName(displayName);
    const isBlueprint = catalogId.toLowerCase().endsWith("blueprint") || displayName.toLowerCase().endsWith(" blueprint");
    let rawPlan: ReturnType<typeof buildCatalogSharedRequirementPlan> | null = null;
    const built = buildFoundryCraftingPlan({
        catalogId,
        isBlueprint,
        counts,
        credits,
        completedPrereqs,
        recipesByOutput: recipes,
        buildPlan: (args) => {
            rawPlan = buildCatalogSharedRequirementPlan(args);
            return rawPlan;
        },
    });
    const stillNeeded = collectFoundryStillNeeded(built.nodes, {
        reusableBlueprintIds: collectReusableBlueprintIds(recipes),
    });
    const readiness = summarizeFoundryReadiness({
        nodes: built.nodes,
        stillNeeded,
        rootStatus: built.rootStatus,
        missingCredits: built.missingCredits,
    });
    return {
        plan: rawPlan!,
        tree: built.nodes,
        stillNeeded,
        readiness,
        rootStatus: built.rootStatus,
        missingCredits: built.missingCredits,
        recipe: built.recipe,
    };
}

function buildAkbroncoSummary(
    counts: Record<string, number>,
    completedPrereqs: Record<string, boolean>,
    credits = 1_000_000,
) {
    return buildDossierSummary("Akbronco Prime", counts, completedPrereqs, credits);
}

describe("foundryCraftingSummary", () => {
    it("reports missing Bronco Prime Barrel, Receiver, and Orokin Cells for Akbronco Prime even when the player owns their Void Relics", () => {
        const baseCounts: Record<string, number> = {
            [findCatalogIdByName("Akbronco Prime Blueprint")]: 1,
            [findCatalogIdByName("Akbronco Prime Link")]: 1,
            [findCatalogIdByName("Bronco Prime Blueprint")]: 2,
            [findCatalogIdByName("Orokin Cell")]: 13,
            [findCatalogIdByName("Bronco Prime Barrel")]: 1,
            [findCatalogIdByName("Bronco Prime Receiver")]: 1,
        };
        const prereqs = { [PR.JUNCTION_EARTH_MARS]: true };

        // 1. Zero relics owned: must list the actual missing Prime parts, never a Relic or "Spoiler-protected item"
        const withoutRelics = buildAkbroncoSummary(baseCounts, prereqs);
        expect(withoutRelics.stillNeeded.map((e) => ({ name: e.name, owned: e.owned, required: e.required, missing: e.missing }))).toEqual([
            { name: "Orokin Cell", owned: 13, required: 20, missing: 7 },
            { name: "Bronco Prime Barrel", owned: 1, required: 2, missing: 1 },
            { name: "Bronco Prime Receiver", owned: 1, required: 2, missing: 1 },
        ]);

        // Discover the exact Void Relic input nodes attached by sharedRequirementEngine to Barrel & Receiver
        const rawBronco = withoutRelics.plan.goals[0]!.root.children.find((c) => c.name === "Bronco Prime")!;
        const barrelRelicId = rawBronco.children.find((c) => c.name === "Bronco Prime Barrel")?.children[0]?.itemId;
        const receiverRelicId = rawBronco.children.find((c) => c.name === "Bronco Prime Receiver")?.children[0]?.itemId;
        expect(barrelRelicId).toBeTruthy();
        expect(receiverRelicId).toBeTruthy();

        // 2. Player owns 3 of each Void Relic: owning a Relic must NOT hide missing Prime parts!
        const countsWithOwnedRelics: Record<string, number> = {
            ...baseCounts,
            [barrelRelicId!]: 3,
            [receiverRelicId!]: 3,
        };
        const withRelics = buildAkbroncoSummary(countsWithOwnedRelics, prereqs);
        expect(withRelics.stillNeeded.map((e) => ({ name: e.name, owned: e.owned, required: e.required, missing: e.missing }))).toEqual([
            { name: "Orokin Cell", owned: 13, required: 20, missing: 7 },
            { name: "Bronco Prime Barrel", owned: 1, required: 2, missing: 1 },
            { name: "Bronco Prime Receiver", owned: 1, required: 2, missing: 1 },
        ]);

        // Component Tree nodes for Barrel, Receiver, and Orokin Cell should be clean Foundry leaves (no Relic or Market BP children)
        const broncoNode = withRelics.tree.find((n) => n.name === "Bronco Prime")!;
        expect(broncoNode.children).toHaveLength(4);
        for (const child of broncoNode.children) {
            expect(child.children).toEqual([]);
        }
    });

    it("distinguishes 'craft-components-first' (1 built Bronco + parts for 2nd) from immediately 'ready' (2 built Broncos)", () => {
        const oneBuiltBroncoCounts: Record<string, number> = {
            [findCatalogIdByName("Akbronco Prime Blueprint")]: 1,
            [findCatalogIdByName("Akbronco Prime Link")]: 1,
            [findCatalogIdByName("Bronco Prime")]: 1,
            [findCatalogIdByName("Bronco Prime Blueprint")]: 1,
            [findCatalogIdByName("Orokin Cell")]: 10,
            [findCatalogIdByName("Bronco Prime Barrel")]: 1,
            [findCatalogIdByName("Bronco Prime Receiver")]: 1,
        };
        const partial = buildAkbroncoSummary(oneBuiltBroncoCounts, { [PR.JUNCTION_EARTH_MARS]: true });
        expect(partial.stillNeeded).toEqual([]);
        expect(partial.readiness).toEqual({
            state: "craft-components-first",
            componentsToCraft: [
                {
                    catalogId: findCatalogIdByName("Bronco Prime"),
                    name: "Bronco Prime",
                    missingCount: 1,
                },
            ],
        });

        const twoBuiltBroncosCounts: Record<string, number> = {
            [findCatalogIdByName("Akbronco Prime Blueprint")]: 1,
            [findCatalogIdByName("Akbronco Prime Link")]: 1,
            [findCatalogIdByName("Bronco Prime")]: 2,
        };
        expect(partial.rootStatus).toBe("missing-inputs");

        const ready = buildAkbroncoSummary(twoBuiltBroncosCounts, { [PR.JUNCTION_EARTH_MARS]: true });
        expect(ready.stillNeeded).toEqual([]);
        expect(ready.rootStatus).toBe("craftable-now");
        expect(ready.readiness).toEqual({ state: "ready" });

        // Low credits with 2 built Broncos: materials are accounted for, but Foundry cannot start without 15,000 Credits
        const lowCreditsReady = buildAkbroncoSummary(twoBuiltBroncosCounts, { [PR.JUNCTION_EARTH_MARS]: true }, 5_000);
        expect(lowCreditsReady.stillNeeded).toEqual([]);
        expect(lowCreditsReady.rootStatus).toBe("missing-inputs");
        expect(lowCreditsReady.readiness).toEqual({
            state: "missing-credits",
            missingCredits: 10_000,
            componentsToCraft: [],
        });

        // Low credits with 1 built Bronco + parts for 2nd: needs 30,000 total Credits (15k Bronco + 15k Akbronco)
        const lowCreditsPartial = buildAkbroncoSummary(oneBuiltBroncoCounts, { [PR.JUNCTION_EARTH_MARS]: true }, 5_000);
        expect(lowCreditsPartial.stillNeeded).toEqual([]);
        expect(lowCreditsPartial.readiness).toEqual({
            state: "missing-credits",
            missingCredits: 25_000,
            componentsToCraft: [
                {
                    catalogId: findCatalogIdByName("Bronco Prime"),
                    name: "Bronco Prime",
                    missingCount: 1,
                },
            ],
        });

        // Non-craftable root status with empty shopping list & 0 missing credits never falsely reports "ready"
        expect(
            summarizeFoundryReadiness({
                nodes: [],
                stillNeeded: [],
                rootStatus: "acquisition-unknown",
                missingCredits: 0,
            }),
        ).toEqual({ state: "not-ready" });

        // Ingredient-only view without a verified output recipe root reports "materials-accounted-for", never "ready"
        expect(
            summarizeFoundryReadiness({
                nodes: [],
                stillNeeded: [],
                rootStatus: undefined,
                missingCredits: 0,
            }),
        ).toEqual({ state: "materials-accounted-for" });
    });

    it("enforces blueprint ownership and recipe Credits on the Akbronco Prime Blueprint dossier", () => {
        const prereqs = { [PR.JUNCTION_EARTH_MARS]: true };
        const bpId = findCatalogIdByName("Akbronco Prime Blueprint");
        const linkId = findCatalogIdByName("Akbronco Prime Link");
        const broncoId = findCatalogIdByName("Bronco Prime");
        const akId = findCatalogIdByName("Akbronco Prime");

        // 1. Two built Broncos + Link, but NO Akbronco Prime Blueprint: must NOT show Ready
        const missingBp = buildDossierSummary(
            "Akbronco Prime Blueprint",
            { [broncoId]: 2, [linkId]: 1 },
            prereqs,
            1_000_000,
        );
        expect(missingBp.stillNeeded.map((e) => ({ name: e.name, owned: e.owned, required: e.required, missing: e.missing }))).toEqual([
            { name: "Akbronco Prime Blueprint", owned: null, required: 1, missing: 1 },
        ]);
        expect(missingBp.readiness).toEqual({ state: "missing-materials", missingCount: 1 });
        expect(missingBp.recipe?.buildCredits).toBe(15_000);

        // 2. Two built Broncos + Link + Blueprint, but 0 Credits: must show missing-credits (15,000), NOT Ready
        const noCredits = buildDossierSummary(
            "Akbronco Prime Blueprint",
            { [bpId]: 1, [broncoId]: 2, [linkId]: 1 },
            prereqs,
            0,
        );
        expect(noCredits.stillNeeded).toEqual([]);
        expect(noCredits.readiness).toEqual({
            state: "missing-credits",
            missingCredits: 15_000,
            componentsToCraft: [],
        });

        // 3. One built Bronco + parts for 2nd + Link + Blueprint + sufficient Credits: craft-components-first
        const oneBronco = buildDossierSummary(
            "Akbronco Prime Blueprint",
            {
                [bpId]: 1,
                [linkId]: 1,
                [broncoId]: 1,
                [findCatalogIdByName("Bronco Prime Blueprint")]: 1,
                [findCatalogIdByName("Orokin Cell")]: 10,
                [findCatalogIdByName("Bronco Prime Barrel")]: 1,
                [findCatalogIdByName("Bronco Prime Receiver")]: 1,
            },
            prereqs,
            1_000_000,
        );
        expect(oneBronco.stillNeeded).toEqual([]);
        expect(oneBronco.readiness).toEqual({
            state: "craft-components-first",
            componentsToCraft: [{ catalogId: broncoId, name: "Bronco Prime", missingCount: 1 }],
        });

        // 4. Two built Broncos + Link + Blueprint + sufficient Credits (even if 1 Akbronco Prime is already owned): Ready!
        const allReady = buildDossierSummary(
            "Akbronco Prime Blueprint",
            { [akId]: 1, [bpId]: 1, [broncoId]: 2, [linkId]: 1 },
            prereqs,
            1_000_000,
        );
        expect(allReady.stillNeeded).toEqual([]);
        expect(allReady.rootStatus).toBe("craftable-now");
        expect(allReady.readiness).toEqual({ state: "ready" });
    });

    it("pins the matched recipe on multi-recipe outputs so 100x Cipher Blueprint cannot satisfy Ready via the 1x Cipher recipe", () => {
        const prereqs = { [PR.JUNCTION_EARTH_MARS]: true };
        const cipher1xBpId = findCatalogIdByName("Cipher Blueprint");
        const cipher100xBpId = findCatalogIdByName("100x Cipher Blueprint");
        const cipherItemId = findCatalogIdByName("Cipher");
        const ferriteId = findCatalogIdByName("Ferrite");
        const salvageId = findCatalogIdByName("Salvage");
        const nanoSporesId = findCatalogIdByName("Nano Spores");

        // Inventory sufficient ONLY for 1x Cipher Blueprint (400 Ferrite, 400 Salvage, 100 Credits, 1x Cipher BP)
        const only1xInputs: Record<string, number> = {
            [cipher1xBpId]: 1,
            [ferriteId]: 400,
            [salvageId]: 400,
        };

        // Warm cache with 1x Cipher Blueprint first (which IS ready with 100 Credits)
        const singleCipherBp = buildDossierSummary("Cipher Blueprint", only1xInputs, prereqs, 100);
        expect(singleCipherBp.recipe?.buildCredits).toBe(100);
        expect(singleCipherBp.readiness).toEqual({ state: "ready" });

        // Inspecting 100x Cipher Blueprint with the exact same inventory & 100 Credits MUST pin the 100x recipe:
        // requires 100x Cipher Blueprint, 36,000 Ferrite, 36,000 Nano Spores, and 90,000 Credits!
        const hundredWith1xInputs = buildDossierSummary("100x Cipher Blueprint", only1xInputs, prereqs, 100);
        expect(hundredWith1xInputs.recipe?.id).toBe("public-export:/Lotus/Types/StoreItems/Consumables/HundredCipherBlueprint");
        expect(hundredWith1xInputs.recipe?.buildCredits).toBe(90_000);
        expect(hundredWith1xInputs.missingCredits).toBe(89_900);
        expect(hundredWith1xInputs.stillNeeded.map((e) => ({ name: e.name, owned: e.owned, required: e.required, missing: e.missing }))).toEqual([
            { name: "Nano Spores", owned: null, required: 36_000, missing: 36_000 },
            { name: "Ferrite", owned: 400, required: 36_000, missing: 35_600 },
            { name: "100x Cipher Blueprint", owned: null, required: 1, missing: 1 },
        ]);
        expect(hundredWith1xInputs.readiness).toEqual({ state: "missing-materials", missingCount: 3 });

        // With 100x Cipher Blueprint + 36,000 Ferrite + 36,000 Nano Spores, but only 100 Credits -> missing 89,900 Credits
        const hundredInputsOnly: Record<string, number> = {
            [cipherItemId]: 50,
            [cipher100xBpId]: 1,
            [ferriteId]: 36_000,
            [nanoSporesId]: 36_000,
        };
        const hundredLowCredits = buildDossierSummary("100x Cipher Blueprint", hundredInputsOnly, prereqs, 100);
        expect(hundredLowCredits.stillNeeded).toEqual([]);
        expect(hundredLowCredits.readiness).toEqual({
            state: "missing-credits",
            missingCredits: 89_900,
            componentsToCraft: [],
        });

        // With 90,000 Credits as well -> Ready!
        const hundredReady = buildDossierSummary("100x Cipher Blueprint", hundredInputsOnly, prereqs, 90_000);
        expect(hundredReady.stillNeeded).toEqual([]);
        expect(hundredReady.rootStatus).toBe("craftable-now");
        expect(hundredReady.readiness).toEqual({ state: "ready" });
    });

    it("aggregates shared leaf resources across sibling crafted sub-components before subtracting owned inventory", () => {
        const makeLeaf = (
            catalogId: string,
            name: string,
            count: number,
            ownedAllocated: number,
            inventoryQuantity: number,
            pending = 0,
        ): FoundryCraftingNode => ({
            catalogId,
            name,
            action: ownedAllocated + pending >= count ? "none" : "acquire",
            count,
            owned: ownedAllocated,
            inventoryQuantity,
            pending,
            planned: 0,
            remaining: Math.max(0, count - ownedAllocated - pending),
            inventoryRecorded: true,
            status: ownedAllocated >= count ? "complete" : "missing-inputs",
            acquisitionSources: [],
            children: [],
        });

        const tree: FoundryCraftingNode[] = [
            {
                catalogId: "items:/SubA",
                name: "Sub A",
                action: "craft",
                count: 1,
                owned: 0,
                inventoryQuantity: 0,
                pending: 0,
                planned: 1,
                remaining: 0,
                inventoryRecorded: true,
                status: "missing-inputs",
                acquisitionSources: [],
                children: [
                    // 5 <= 7 owned, so early pruning would have dropped this branch!
                    makeLeaf("items:/OrokinCell", "Orokin Cell", 5, 5, 7),
                    makeLeaf("items:/ReusableBp", "Reusable Alloy Blueprint", 1, 0, 0),
                ],
            },
            {
                catalogId: "items:/SubB",
                name: "Sub B",
                action: "craft",
                count: 1,
                owned: 0,
                inventoryQuantity: 0,
                pending: 0,
                planned: 1,
                remaining: 0,
                inventoryRecorded: true,
                status: "missing-inputs",
                acquisitionSources: [],
                children: [
                    // 5 <= 7 owned too, yet total demand is 10 vs 7 owned => Need 3!
                    makeLeaf("items:/OrokinCell", "Orokin Cell", 5, 2, 7),
                    makeLeaf("items:/ReusableBp", "Reusable Alloy Blueprint", 1, 0, 0),
                    // Pending craft covers 1 of 2 needed
                    makeLeaf("items:/Forma", "Forma", 2, 0, 0, 1),
                ],
            },
        ];

        const stillNeeded = collectFoundryStillNeeded(tree, {
            reusableBlueprintIds: new Set(["items:/ReusableBp"]),
        });

        expect(stillNeeded).toEqual([
            {
                catalogId: "items:/OrokinCell",
                name: "Orokin Cell",
                required: 10,
                owned: 7,
                pending: 0,
                missing: 3,
                sourceHint: undefined,
            },
            {
                catalogId: "items:/Forma",
                name: "Forma",
                required: 2,
                owned: 0,
                pending: 1,
                missing: 1,
                sourceHint: undefined,
            },
            {
                catalogId: "items:/ReusableBp",
                name: "Reusable Alloy Blueprint",
                required: 1,
                owned: 0,
                pending: 0,
                missing: 1,
                sourceHint: undefined,
            },
        ]);
    });

    it("counts pending subcomponents without marking the parent ready and omits pending root on output and blueprint previews", () => {
        const recipes = getWfcdRequirementRecipes();
        const reusableBlueprintIds = collectReusableBlueprintIds(recipes);
        const akbroncoId = findCatalogIdByName("Akbronco Prime");
        const akbroncoBpId = findCatalogIdByName("Akbronco Prime Blueprint");
        const broncoId = findCatalogIdByName("Bronco Prime");
        const counts: Record<string, number> = {
            [akbroncoBpId]: 1,
            [findCatalogIdByName("Akbronco Prime Link")]: 1,
            [broncoId]: 1,
        };
        const foundryCounts: Record<string, number> = {
            [akbroncoId]: 1,
            [broncoId]: 1,
        };

        for (const [catalogId, isBlueprint] of [[akbroncoId, false], [akbroncoBpId, true]] as const) {
            const built = buildFoundryCraftingPlan({
                catalogId,
                isBlueprint,
                counts,
                foundryCounts,
                credits: 100_000,
                completedPrereqs: { [PR.JUNCTION_EARTH_MARS]: true },
                recipesByOutput: recipes,
                buildPlan: buildCatalogSharedRequirementPlan,
            });
            const stillNeeded = collectFoundryStillNeeded(built.nodes, { reusableBlueprintIds });
            const readiness = summarizeFoundryReadiness({
                nodes: built.nodes,
                stillNeeded,
                rootStatus: built.rootStatus,
                missingCredits: built.missingCredits,
            });

            // Root pending must be omitted so the recipe preview still expands another batch.
            expect(built.nodes.map((node) => node.name)).toEqual(expect.arrayContaining([
                "Akbronco Prime Blueprint",
                "Akbronco Prime Link",
                "Bronco Prime",
            ]));
            // Pending Bronco Prime reduces farm demand to 0, yet Akbronco Prime is NOT ready until claimed.
            expect(stillNeeded).toEqual([]);
            expect(built.nodes.find((node) => node.catalogId === broncoId)).toMatchObject({
                count: 2,
                owned: 1,
                pending: 1,
                status: "pending",
            });
            expect(built.rootStatus).toBe("pending");
            expect(readiness).toEqual({ state: "not-ready" });
        }

        // Claiming the pending Bronco Prime to owned unlocks Ready state.
        const claimed = buildFoundryCraftingPlan({
            catalogId: akbroncoId,
            isBlueprint: false,
            counts: { ...counts, [broncoId]: 2 },
            credits: 100_000,
            completedPrereqs: { [PR.JUNCTION_EARTH_MARS]: true },
            recipesByOutput: recipes,
            buildPlan: buildCatalogSharedRequirementPlan,
        });
        const claimedStillNeeded = collectFoundryStillNeeded(claimed.nodes, { reusableBlueprintIds });
        expect(claimed.rootStatus).toBe("craftable-now");
        expect(summarizeFoundryReadiness({
            nodes: claimed.nodes,
            stillNeeded: claimedStillNeeded,
            rootStatus: claimed.rootStatus,
            missingCredits: claimed.missingCredits,
        })).toEqual({ state: "ready" });
    });
});
