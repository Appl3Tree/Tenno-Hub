import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
    computeTransitiveReopenedEntries,
    diffAcquisitionSnapshots,
    preserveSnapshotOnFailure,
    runIncrementalVerificationCheck,
    validateRetrievedSourcePayload,
    type AcquisitionDependencyEdges,
    type AcquisitionVerificationSnapshot,
} from "../refreshAcquisitionVerificationIncremental";

const SCRIPT_TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_TEST_DIR, "../..");

function buildValidDeHtml(rowCount: number): string {
    const missionRows: string[] = [];
    const halfCount = Math.ceil(rowCount / 2);
    for (let i = 0; i < halfCount; i++) {
        missionRows.push(`<tr><td>2,000 Credits Cache ${i}</td><td>Common (50.00%)</td></tr>`);
    }
    const relicRows: string[] = [];
    for (let i = 0; i < rowCount - halfCount; i++) {
        relicRows.push(`<tr><td>Forma Blueprint ${i}</td><td>Common (25.33%)</td></tr>`);
    }
    return [
        "<!doctype html><html><head><title>Warframe PC Drops</title></head><body>",
        "<p><b>Last Update:</b> 16 December, 2026</p>",
        '<h3 id="missionRewards">Missions:</h3>',
        "<table>",
        "<tr><th colspan='2'>Mars/Tyana Pass (Defense)</th></tr>",
        "<tr><th colspan='2'>Rotation C</th></tr>",
        ...missionRows,
        "</table>",
        '<h3 id="relicRewards">Relics:</h3>',
        "<table>",
        "<tr><th colspan='2'>Lith A1 Relic (Intact)</th></tr>",
        ...relicRows,
        "</table>",
        "</body></html>",
    ].join("\n");
}

function buildBaselineSnapshot(): AcquisitionVerificationSnapshot {
    return {
        retrievedAt: "2026-12-22T23:42:32.455Z",
        sha256: "2573a0692ff6aea9d800653e4889bf352c11c974c83e6d64948c65711a5f33cb",
        canonicalEntries: [
            { id: "items:/Lotus/Powersuits/Geode/Geode", displayName: "Citrine" },
            { id: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint", displayName: "Citrine Blueprint" },
            {
                id: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisBlueprint",
                displayName: "Citrine Chassis Blueprint",
            },
            {
                id: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisComponent",
                displayName: "Citrine Chassis",
            },
            {
                id: "items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal",
                displayName: "Belric Crystal Fragment",
            },
            {
                id: "items:/Lotus/Types/Items/MiscItems/KelaArenaToken",
                displayName: "Judgement Points",
            },
            {
                id: "items:/Lotus/Powersuits/Saryn/SarynSystemsBlueprint",
                displayName: "Saryn Systems Blueprint",
            },
            {
                id: "items:/Lotus/Powersuits/Geode/GeodeCollection",
                displayName: "Crystal Bastion Collection",
            },
        ],
        dropRows: [
            {
                section: "Missions",
                sourceId: "data:node/mars/tyana-pass",
                rotation: "C",
                gameMode: "Defense",
                label: "Citrine Blueprint",
                chance: 0.0862,
                quantity: 1,
                itemId: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint",
            },
            {
                section: "Missions",
                sourceId: "data:node/mars/tyana-pass",
                rotation: "C",
                gameMode: "Defense",
                label: "Citrine Chassis Blueprint",
                chance: 0.0565,
                quantity: 1,
                itemId: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisBlueprint",
            },
        ],
        wikiArticles: [
            {
                provider: "warframe_wiki",
                title: "Citrine",
                resolvedTitle: "Citrine",
                revid: 2814551,
                sha256: "aaaa1111bbbb2222cccc3333dddd4444eeee5555ffff66667777888899990000",
                relatedItemIds: [
                    "items:/Lotus/Powersuits/Geode/Geode",
                    "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint",
                ],
            },
            {
                provider: "fandom_wiki",
                title: "Citrine",
                resolvedTitle: "Citrine",
                revid: 2650001,
                sha256: "bbbb2222cccc3333dddd4444eeee5555ffff66667777888899990000aaaa1111",
                relatedItemIds: ["items:/Lotus/Powersuits/Geode/Geode"],
            },
            {
                provider: "warframe_wiki",
                title: "Module:Warframes/data",
                resolvedTitle: "Module:Warframes/data",
                revid: 2800100,
                sha256: "cccc3333dddd4444eeee5555ffff66667777888899990000aaaa1111bbbb2222",
                isLuaModule: true,
                relatedItemIds: ["items:/Lotus/Powersuits/Geode/Geode"],
            },
            {
                provider: "warframe_wiki",
                title: "Rathuum",
                resolvedTitle: "Rathuum",
                revid: 2697818,
                sha256: "dddd4444eeee5555ffff66667777888899990000aaaa1111bbbb2222cccc3333",
                relatedItemIds: ["items:/Lotus/Types/Items/MiscItems/KelaArenaToken"],
            },
        ],
        recipes: [
            {
                id: "recipe:geode-chassis",
                resultItemId: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisComponent",
                blueprintItemId: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisBlueprint",
                consumeOnUse: true,
                ingredients: [
                    { itemId: "items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal", count: 50 },
                ],
            },
            {
                id: "recipe:geode",
                resultItemId: "items:/Lotus/Powersuits/Geode/Geode",
                blueprintItemId: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint",
                consumeOnUse: true,
                ingredients: [
                    { itemId: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisComponent", count: 1 },
                ],
            },
        ],
        events: [
            {
                id: "event:operation-plague-star",
                label: "Operation: Plague Star",
                kind: "event",
                availability: "temporarily-unavailable",
                rewardItemIds: ["items:/Lotus/Types/Recipes/EidolonRecipes/BuiltForma"],
            },
        ],
    };
}

function buildDependencyGraph(): AcquisitionDependencyEdges {
    return {
        recipes: [
            {
                resultItemId: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisComponent",
                blueprintItemId: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisBlueprint",
                ingredients: [
                    { itemId: "items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal", count: 50 },
                ],
            },
            {
                resultItemId: "items:/Lotus/Powersuits/Geode/Geode",
                blueprintItemId: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint",
                ingredients: [
                    { itemId: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisComponent", count: 1 },
                ],
            },
        ],
        routes: [
            {
                id: "vendor:otak-geode-blueprint",
                rewardItemId: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint",
                inputs: [
                    { itemId: "items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal", count: 500 },
                ],
                prerequisites: [],
            },
            {
                id: "bundle:crystal-bastion-upgrade",
                rewardItemId: "items:/Lotus/Powersuits/Geode/GeodeCollection",
                inputs: [{ itemId: "items:/Lotus/Powersuits/Geode/Geode", count: 1 }],
                prerequisites: [],
            },
            {
                id: "boss:merrow-kela-de-thaym",
                rewardItemId: "items:/Lotus/Powersuits/Saryn/SarynSystemsBlueprint",
                inputs: [],
                prerequisites: [
                    {
                        kind: "item-balance",
                        id: "items:/Lotus/Types/Items/MiscItems/KelaArenaToken",
                    },
                ],
            },
        ],
    };
}

describe("refreshAcquisitionVerificationIncremental", () => {
    it("produces 0 reopened items and fresh state on unchanged snapshots and repository --check", () => {
        const baseline = buildBaselineSnapshot();
        const candidateCopy: AcquisitionVerificationSnapshot = structuredClone(baseline);

        const diff = diffAcquisitionSnapshots(baseline, candidateCopy);
        expect(diff.hasChanges).toBe(false);
        expect(diff.addedEntryIds).toEqual([]);
        expect(diff.removedEntryIds).toEqual([]);
        expect(diff.renamedEntries).toEqual([]);
        expect(diff.changedDropSlots).toEqual([]);
        expect(diff.silentlyRemovedMethods).toEqual([]);
        expect(diff.changedWikiArticles).toEqual([]);
        expect(diff.missingWikiPages).toEqual([]);
        expect(diff.changedRecipes).toEqual([]);
        expect(diff.returningEvents).toEqual([]);

        const reopened = computeTransitiveReopenedEntries(diff, buildDependencyGraph());
        expect(reopened).toEqual([]);

        const preserved = preserveSnapshotOnFailure(
            { retrievedAt: baseline.retrievedAt!, sha256: baseline.sha256! },
            {
                ok: true,
                payload: { retrievedAt: "2026-12-23T00:00:00.000Z", sha256: baseline.sha256! },
                attemptedAt: "2026-12-23T00:00:00.000Z",
            },
        );
        expect(preserved.freshnessState).toBe("fresh");
        expect(preserved.preservedPrevious).toBe(false);
        expect(preserved.snapshot.retrievedAt).toBe("2026-12-23T00:00:00.000Z");

        const repoCheck = runIncrementalVerificationCheck({ repoRoot: REPO_ROOT, mode: "check" });
        expect(repoCheck.freshnessState).toBe("fresh");
        expect(repoCheck.reopenedCount).toBe(0);
        expect(repoCheck.reopenedEntries).toEqual([]);
        expect(repoCheck.recipeOutputCount).toBeGreaterThan(1000);
    });

    it("reopens blueprint, crafted Warframe (GeodeBlueprint -> Geode), and downstream consumers when DE drop probability changes or a rotation slot is silently removed", () => {
        const previous = buildBaselineSnapshot();
        const deps = buildDependencyGraph();

        // Case A: Changed DE drop probability on GeodeBlueprint (8.62% -> 9.30%)
        const changedRateSnapshot = structuredClone(previous);
        changedRateSnapshot.dropRows![0]!.chance = 0.093;

        const rateDiff = diffAcquisitionSnapshots(previous, changedRateSnapshot);
        expect(rateDiff.changedDropSlots).toHaveLength(1);
        expect(rateDiff.changedDropSlots[0]).toMatchObject({
            kind: "changed",
            section: "Missions",
            sourceId: "data:node/mars/tyana-pass",
            label: "Citrine Blueprint",
            previousChance: 0.0862,
            currentChance: 0.093,
            affectedItemIds: ["items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint"],
        });

        const reopenedFromRate = computeTransitiveReopenedEntries(rateDiff, deps);
        const byId = new Map(reopenedFromRate.map((r) => [r.itemId, r]));

        const bpRec = byId.get("items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint");
        expect(bpRec).toBeDefined();
        expect(bpRec!.direct).toBe(true);
        expect(bpRec!.reopenChain).toEqual(["items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint"]);

        const frameRec = byId.get("items:/Lotus/Powersuits/Geode/Geode");
        expect(frameRec).toBeDefined();
        expect(frameRec!.direct).toBe(false);
        expect(frameRec!.reopenChain).toEqual([
            "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint",
            "items:/Lotus/Powersuits/Geode/Geode",
        ]);

        const downstreamRec = byId.get("items:/Lotus/Powersuits/Geode/GeodeCollection");
        expect(downstreamRec).toBeDefined();
        expect(downstreamRec!.direct).toBe(false);
        expect(downstreamRec!.reopenChain).toEqual([
            "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint",
            "items:/Lotus/Powersuits/Geode/Geode",
            "items:/Lotus/Powersuits/Geode/GeodeCollection",
        ]);

        // Case B: Silently removed Rotation C drop slot for GeodeChassisBlueprint
        const removedSlotSnapshot = structuredClone(previous);
        removedSlotSnapshot.dropRows = [previous.dropRows![0]!];

        const removedDiff = diffAcquisitionSnapshots(previous, removedSlotSnapshot);
        expect(removedDiff.silentlyRemovedMethods).toHaveLength(1);
        expect(removedDiff.silentlyRemovedMethods[0]).toMatchObject({
            section: "Missions",
            sourceId: "data:node/mars/tyana-pass",
            label: "Citrine Chassis Blueprint",
            previousChance: 0.0565,
            affectedItemIds: ["items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisBlueprint"],
        });

        const reopenedFromRemoval = computeTransitiveReopenedEntries(removedDiff, deps);
        const removalById = new Map(reopenedFromRemoval.map((r) => [r.itemId, r]));

        expect(removalById.get("items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisComponent")?.reopenChain).toEqual([
            "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisBlueprint",
            "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisComponent",
        ]);
        expect(removalById.get("items:/Lotus/Powersuits/Geode/Geode")?.reopenChain).toEqual([
            "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisBlueprint",
            "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisComponent",
            "items:/Lotus/Powersuits/Geode/Geode",
        ]);
        expect(removalById.get("items:/Lotus/Powersuits/Geode/GeodeCollection")?.reopenChain).toEqual([
            "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisBlueprint",
            "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisComponent",
            "items:/Lotus/Powersuits/Geode/Geode",
            "items:/Lotus/Powersuits/Geode/GeodeCollection",
        ]);
    });

    it("detects and reopens changed Warframe Wiki / Fandom revid, missing page, renamed entry, new canonical ID, returning event, changed recipe ingredient count, and prerequisite gates", () => {
        const previous = buildBaselineSnapshot();
        const current = structuredClone(previous);
        const deps = buildDependencyGraph();

        // 1. New canonical ID + renamed entry
        current.canonicalEntries!.push({
            id: "items:/Lotus/Weapons/Tenno/Rifle/NewPrimeRifle",
            displayName: "Braton Vandal Mk-II",
        });
        const crystalEntry = current.canonicalEntries!.find(
            (e) => e.id === "items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal",
        )!;
        crystalEntry.displayName = "Belric Crystal Shard";

        // 2. Changed Warframe Wiki revid on Rathuum (gates Saryn Systems via Judgement Points prerequisite)
        const rathuumWiki = current.wikiArticles!.find(
            (a) => a.provider === "warframe_wiki" && a.title === "Rathuum",
        )!;
        rathuumWiki.revid = 2699999;
        rathuumWiki.sha256 = "ffff9999eeee8888dddd7777cccc6666bbbb5555aaaa44443333222211110000";

        // 3. Changed Fandom Wiki revid on Citrine
        const fandomCitrine = current.wikiArticles!.find(
            (a) => a.provider === "fandom_wiki" && a.title === "Citrine",
        )!;
        fandomCitrine.revid = 2650555;

        // 4. Missing page (Module:Warframes/data marked missing)
        const luaModule = current.wikiArticles!.find(
            (a) => a.provider === "warframe_wiki" && a.title === "Module:Warframes/data",
        )!;
        luaModule.missing = true;
        luaModule.revid = null;
        luaModule.sha256 = null;

        // 5. Changed recipe ingredient count & consumeOnUse
        const chassisRecipe = current.recipes!.find((r) => r.id === "recipe:geode-chassis")!;
        chassisRecipe.ingredients[0]!.count = 75;
        chassisRecipe.consumeOnUse = false;

        // 6. Returning event transitions from temporarily-unavailable -> available
        current.events![0]!.availability = "available";

        const diff = diffAcquisitionSnapshots(previous, current);

        expect(diff.addedEntryIds).toEqual(["items:/Lotus/Weapons/Tenno/Rifle/NewPrimeRifle"]);
        expect(diff.renamedEntries).toEqual([
            {
                id: "items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal",
                previousName: "Belric Crystal Fragment",
                currentName: "Belric Crystal Shard",
            },
        ]);
        expect(diff.changedWikiArticles).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    provider: "warframe_wiki",
                    title: "Rathuum",
                    changeKind: "revid_changed",
                    previousRevid: 2697818,
                    currentRevid: 2699999,
                }),
                expect.objectContaining({
                    provider: "fandom_wiki",
                    title: "Citrine",
                    changeKind: "revid_changed",
                    previousRevid: 2650001,
                    currentRevid: 2650555,
                }),
            ]),
        );
        expect(diff.missingWikiPages).toEqual([
            expect.objectContaining({
                provider: "warframe_wiki",
                title: "Module:Warframes/data",
                reason: "newly_missing",
                previousRevid: 2800100,
            }),
        ]);
        expect(diff.changedRecipes).toEqual([
            expect.objectContaining({
                recipeId: "recipe:geode-chassis",
                resultItemId: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisComponent",
                changeKinds: expect.arrayContaining(["ingredients_changed", "consume_on_use_changed"]),
            }),
        ]);
        expect(diff.returningEvents).toEqual([
            expect.objectContaining({
                id: "event:operation-plague-star",
                previousAvailability: "temporarily-unavailable",
                currentAvailability: "available",
                affectedItemIds: ["items:/Lotus/Types/Recipes/EidolonRecipes/BuiltForma"],
            }),
        ]);

        const reopened = computeTransitiveReopenedEntries(diff, deps);
        const reopenedById = new Map(reopened.map((r) => [r.itemId, r]));

        // Direct reopens
        expect(reopenedById.get("items:/Lotus/Weapons/Tenno/Rifle/NewPrimeRifle")?.direct).toBe(true);
        expect(reopenedById.get("items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal")?.direct).toBe(true);
        expect(reopenedById.get("items:/Lotus/Types/Items/MiscItems/KelaArenaToken")?.direct).toBe(true);
        expect(reopenedById.get("items:/Lotus/Types/Recipes/EidolonRecipes/BuiltForma")?.direct).toBe(true);

        // Transitive reopen via prerequisite gate (Judgement Points -> Saryn Systems Blueprint)
        const sarynSystems = reopenedById.get("items:/Lotus/Powersuits/Saryn/SarynSystemsBlueprint");
        expect(sarynSystems).toBeDefined();
        expect(sarynSystems!.direct).toBe(false);
        expect(sarynSystems!.reopenChain).toEqual([
            "items:/Lotus/Types/Items/MiscItems/KelaArenaToken",
            "items:/Lotus/Powersuits/Saryn/SarynSystemsBlueprint",
        ]);

        // Transitive reopen via route input consumption (BlueCrystal -> GeodeBlueprint via Otak route)
        const geodeBp = reopenedById.get("items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint");
        expect(geodeBp).toBeDefined();
        expect(geodeBp!.reopenReasons.some((r) => r.includes("vendor:otak-geode-blueprint"))).toBe(true);
    });

    it("rejects HTTP 503, Cloudflare challenge HTML, MediaWiki API errors, and truncated DE HTML while preserving previous.retrievedAt verbatim", () => {
        const validDeHtml = buildValidDeHtml(1200);
        const validDeRes = validateRetrievedSourcePayload("de_official", {
            httpStatus: 200,
            contentType: "text/html; charset=utf-8",
            body: validDeHtml,
        });
        expect(validDeRes.valid).toBe(true);
        expect(validDeRes.sha256).toMatch(/^[a-f0-9]{64}$/);

        const validWikiRes = validateRetrievedSourcePayload("warframe_wiki", {
            httpStatus: 200,
            contentType: "application/json",
            body: JSON.stringify({
                batchcomplete: true,
                query: { pages: [{ pageid: 1, title: "Citrine", revisions: [{ revid: 2814551 }] }] },
            }),
        });
        expect(validWikiRes.valid).toBe(true);

        // 1. Simulated HTTP 503
        const http503 = validateRetrievedSourcePayload("de_official", {
            httpStatus: 503,
            contentType: "text/html",
            body: validDeHtml,
        });
        expect(http503.valid).toBe(false);
        expect(http503.reason).toContain("503");

        // 2. Cloudflare challenge pages (Just a moment..., Attention Required!, cf-browser-verification)
        const cfJustAMoment = validateRetrievedSourcePayload("fandom_wiki", {
            httpStatus: 200,
            contentType: "text/html",
            body: "<!DOCTYPE html><html><head><title>Just a moment...</title></head><body><div class='cf-browser-verification'>Checking your browser</div></body></html>",
        });
        expect(cfJustAMoment.valid).toBe(false);
        expect(cfJustAMoment.reason).toMatch(/Cloudflare|challenge/i);

        const cfAttention = validateRetrievedSourcePayload("warframe_wiki", {
            httpStatus: 200,
            contentType: "text/html",
            body: "<html><head><title>Attention Required! | Cloudflare</title></head><body>Blocked</body></html>",
        });
        expect(cfAttention.valid).toBe(false);
        expect(cfAttention.reason).toMatch(/Attention Required|Cloudflare/i);

        // 3. MediaWiki API error payload & empty shell
        const mwError = validateRetrievedSourcePayload("warframe_wiki", {
            httpStatus: 200,
            contentType: "application/json",
            body: JSON.stringify({ error: { code: "maxlag", info: "Waiting for database lag" } }),
        });
        expect(mwError.valid).toBe(false);
        expect(mwError.reason).toContain("maxlag");

        const emptyShell = validateRetrievedSourcePayload("warframe_wiki", {
            httpStatus: 200,
            contentType: "text/html",
            body: "<!doctype html><html><head></head><body>   </body></html>",
        });
        expect(emptyShell.valid).toBe(false);

        // 4. Truncated DE HTML (< 1000 rows) and missing Relics heading
        const truncatedDe = validateRetrievedSourcePayload("de_official", {
            httpStatus: 200,
            contentType: "text/html",
            body: buildValidDeHtml(40),
        });
        expect(truncatedDe.valid).toBe(false);
        expect(truncatedDe.reason).toMatch(/Truncated/i);

        const missingRelicsDe = validateRetrievedSourcePayload("de_official", {
            httpStatus: 200,
            contentType: "text/html",
            body: [
                "<html><body><h3>Missions:</h3><table><tr><th>Mars/Tyana Pass (Defense)</th><th></th></tr>",
                ...Array.from({ length: 1100 }, (_, i) => `<tr><td>Item ${i}</td><td>Common (10.00%)</td></tr>`),
                "</table></body></html>",
            ].join("\n"),
        });
        expect(missingRelicsDe.valid).toBe(false);
        expect(missingRelicsDe.reason).toMatch(/Missions or Relics/i);

        // 5. preserveSnapshotOnFailure preserves previous verbatim AND never overwrites retrievedAt with attemptedAt
        const previousSnapshot = {
            retrievedAt: "2026-12-22T23:42:32.455Z",
            sha256: "2573a0692ff6aea9d800653e4889bf352c11c974c83e6d64948c65711a5f33cb",
            rowCount: 55282,
        };
        const attemptedAt = "2026-12-25T14:00:00.000Z";

        for (const failedValidation of [http503, cfJustAMoment, truncatedDe]) {
            const preserved = preserveSnapshotOnFailure(previousSnapshot, {
                ok: failedValidation.valid,
                attemptedAt,
                failureReason: failedValidation.reason,
            });
            expect(preserved.preservedPrevious).toBe(true);
            expect(preserved.freshnessState).toBe("stale_preserved_after_failure");
            expect(preserved.snapshot).toBe(previousSnapshot);
            expect(preserved.snapshot.retrievedAt).toBe("2026-12-22T23:42:32.455Z");
            expect(preserved.snapshot.retrievedAt).not.toBe(attemptedAt);
            expect(preserved.lastFailedAttemptAt).toBe(attemptedAt);
            expect(preserved.failureReason).toBe(failedValidation.reason);
        }
    });
});
