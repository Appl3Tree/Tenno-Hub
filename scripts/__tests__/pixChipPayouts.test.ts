import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { z } from "zod";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { PIX_CHIP_ID, PIX_CHIP_PATH } from "../../src/domain/items/pixChipPayoutScope";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import type { OpportunityRecord } from "../buildAcquisitionVerificationLedgers";
import { appendPixChipPayouts, type IndependentOpportunityOccurrence } from "../buildIndependentSourcesToItemsInventory";
import { auditFarmingObtainability } from "../lib/farmingObtainability";
import { acquisitionDependencyPaths } from "../lib/acquisitionDependencyPaths";
import { loadOnlineAcquisitionCorpus } from "../lib/onlineAcquisitionCorpus";
import { resolvePassBPinnedRouteEvidence, type PassBPatchlogSource } from "../lib/passBRetiredAndExcerpts";
import { bindPassBRouteOpportunities } from "../lib/passBRouteOpportunityBridge";
import { buildPixChipPayoutSpecs } from "../lib/pixChipPayouts";

const root = new URL("../../", import.meta.url);
const patchPath = "external/warframe-patchlogs/raw/";
const patchBytes = readFileSync(new URL(`${patchPath}patchlogs.json`, root));
const { syncedAt } = JSON.parse(readFileSync(new URL(`${patchPath}.last-sync.json`, root), "utf8")) as { syncedAt: string };
const sha256 = createHash("sha256").update(patchBytes).digest("hex");
const patches = { sha256, entries: JSON.parse(patchBytes.toString("utf8")) as Array<{
    name: string; url: string; additions?: string; changes?: string; fixes?: string;
}> };
const patchSource: PassBPatchlogSource = { sha256, retrievedAtUtc: syncedAt, entries: patches.entries
    .map(({ name, url, additions, changes, fixes }) => ({ name, url, text: [additions, changes, fixes].filter(Boolean).join("\n") })) };
const corpus = loadOnlineAcquisitionCorpus();
const identity = { canonicalId: PIX_CHIP_ID, gamePath: PIX_CHIP_PATH, displayName: "Pix Chip" };
const routes = buildPixChipPayoutSpecs(corpus, patches).map(({ alias, discriminator, exactListing: _exactListing, ...fields }) => {
    void _exactListing;
    return AcquisitionRouteSchema.parse({ ...fields, id: `route:test/${discriminator}`, rewardAlias: {
        value: alias, scope: "exact-source", sourceDataset: fields.evidence[0]!.dataset,
        rationale: "Exact Pix Chip payout", evidence: fields.evidence[0],
    } });
});
const tiers = routes.filter(route => route.context.difficulty === "Elite");

it("projects the two guaranteed weekly Elite tiers and scopes both additional payouts", () => {
    expect(tiers.map(route => [route.context.stageLabel, route.quantityMin, route.quantityMax, route.repeatability,
        route.chance, route.context.availabilityWindow, classifyRouteAvailability(route)])).toEqual([
        ["28 Elite Research Points", 6, 6, "weekly", { kind: "known", value: 1, semantics: "guaranteed" }, "Once per tier per week", "rotational"],
        ["37 Elite Research Points", 9, 9, "weekly", { kind: "known", value: 1, semantics: "guaranteed" }, "Once per tier per week", "rotational"],
    ]);
    const sticker = routes.find(route => route.context.tableId === "temporal-archimedea/peely-pix/stage")!;
    expect(sticker).toMatchObject({ quantityMin: 1, quantityMax: 1, repeatability: "weekly", context: {
        stageLabel: "Complete a stage with It Sees You, Old Pizza, or Optimism equipped",
        availabilityWindow: "Once per stage per week, up to 3; repeating the stage with a different sticker does not count",
    } });
    expect(sticker.context.difficulty).toBeUndefined();
    const conversion = routes.find(route => route.context.tableId === "peely-pak/chromatic-duplicate")!;
    expect(conversion).toMatchObject({
        quantityMin: 1, quantityMax: 1, repeatability: "repeatable", availability: "unknown", inputDisposition: "unknown",
        chance: { kind: "unknown", reasonCode: "not-published" }, context: {
            stageLabel: "Receive an excess copy of an already Chromatic Peely Pix from a Peely Pak",
        },
    });
    expect(classifyRouteAvailability(conversion)).toBe("unknown");
    for (const route of routes) {
        expect(route.prerequisites).toEqual([{ kind: "quest", id: PR.THE_HEX }, { kind: "syndicate-rank", id: PR.SYNDICATE_HEX_RANK5 }]);
        const proof = resolvePassBPinnedRouteEvidence(identity, route, corpus, patchSource);
        expect(proof?.records.map(record => record.provider)).toEqual(["de_patch_notes", "warframe_wiki"]);
        expect(proof?.records[1]?.excerpt).toContain(`[Trigger: ${route.context.stageLabel}]`);
    }
});

function observedOpportunities() {
    const occurrences: IndependentOpportunityOccurrence[] = [];
    appendPixChipPayouts(occurrences, corpus, { patchLogs: patches.entries, sha256 }, {
        resolvePath(path) {
            const canonicalId = `items:${path}`;
            return { canonicalId, candidateIds: [canonicalId], resolutionStatus: "resolved_exact", resolutionNote: "Exact asset path" };
        },
    });
    const opportunities = occurrences.map((occ): OpportunityRecord => ({
        opportunityId: `opp:${occ.occurrenceId}`, entryId: PIX_CHIP_ID, rewardLabel: occ.rawReward, sourceId: occ.sourceId,
        sourceLabel: occ.sourceLabel!, dataset: occ.dataset, sourceFamily: "missions", discoveryOrigin: "sources_to_items",
        context: { section: occ.section, poolKey: occ.poolKey, slotCount: occ.slotCount, slotIndex: occ.slotIndex, stage: occ.stage,
            locationLabel: occ.sourceLocation, variant: occ.sourceVariant, availabilityWindow: occ.availabilityWindow },
        quantityMin: occ.parsed.quantity, quantityMax: occ.parsed.quantityMax ?? occ.parsed.quantity,
        chance: occ.chance, triggerChance: occ.triggerChance ?? null, effectiveChance: occ.effectiveChance ?? occ.chance,
        chanceSemantics: occ.chanceSemantics, costs: occ.costs ?? [], availability: occ.availability!,
        prerequisites: (occ.prerequisiteIds ?? []).map(targetId => ({ kind: "quest_or_unlock", targetId,
            minimum: 1, consumed: false, note: "Requires access to Temporal Archimedea and Kaya" })),
        matchedProductionRouteIds: [], sourceConflictIds: [], evidenceRefsByField: { identity: [], sourceAndContext: [] }, derivedFromProduction: false,
    }));
    return { opportunities, occurrences: new Map(occurrences.map(row => [row.occurrenceId, row])) };
}

it("does not bind swapped tiers, relaxed cadence, generic pack awards, or Gold pool drops", () => {
    const { opportunities, occurrences } = observedOpportunities();
    const bind = (routes: AcquisitionRoute[], rows = opportunities) => bindPassBRouteOpportunities(PIX_CHIP_ID, rows, occurrences, routes, id => id);
    expect(new Map(bind(routes).map(binding => [binding.routeId, binding.opportunityIds]))).toEqual(new Map(routes.map(route => [route.id,
        [opportunities.find(opp => opp.context.stage === route.context.stageLabel)!.opportunityId]])));
    const [tier, otherTier] = tiers;
    const sticker = routes.find(route => route.context.tableId === "temporal-archimedea/peely-pix/stage")!;
    const duplicate = routes.find(route => route.context.tableId === "peely-pak/chromatic-duplicate")!;
    const gold = corpus.findDeDropRowsByItem("Arcane Escapist").find(row => row.sourceHeader === "Temporal Archimedea Gold Rewards")!;
    for (const invalid of [
        { ...tier!, context: otherTier!.context },
        { ...tier!, quantityMin: 9, quantityMax: 9 },
        { ...tier!, repeatability: "repeatable" as const },
        { ...tier!, context: { ...tier!.context, availabilityWindow: "Each completion" } },
        { ...tier!, prerequisites: [{ kind: "quest" as const, id: PR.THE_HEX }] },
        { ...tier!, evidence: tier!.evidence.filter(ref => ref.source !== "official") },
        { ...sticker, context: { ...sticker.context, stageLabel: "Complete any Temporal Archimedea stage" } },
        { ...duplicate, context: { ...duplicate.context, stageLabel: "Open a Peely Pak" } },
        { ...duplicate, sourceKind: "other" as const, availability: "available" as const, inputDisposition: "none" as const,
            chance: { kind: "known" as const, semantics: "guaranteed" as const, value: 1 } },
        { ...tier!, sourceId: "data:transient/temporal-archimedea-gold-rewards",
            chance: { kind: "known" as const, semantics: "table-slot" as const, value: gold.chanceFraction! },
            context: { tableId: `transientRewards/${gold.sourceHeader}/flat` } },
    ]) {
        expect(bind([invalid])).toEqual([]);
        expect(resolvePassBPinnedRouteEvidence(identity, invalid, corpus, patchSource)).toBeNull();
    }
    const first = opportunities[0]!;
    expect(bind([tier!], [{ ...first, context: { ...first.context, stage: "37 Elite Research Points" } }])).toEqual([]);
    const siblingPath = "/Lotus/Types/Items/MiscItems/1999FixedStickersPack";
    const siblingId = `items:${siblingPath}`;
    expect(resolvePassBPinnedRouteEvidence({ canonicalId: siblingId, gamePath: siblingPath, displayName: "Owned Peely Pak" },
        { ...duplicate, rewardItemId: siblingId }, corpus, patchSource)).toBeNull();
});

it("establishes a real acquisition dependency for Kaya's 10-Pix Chip display", () => {
    const display = "items:/Lotus/Types/Items/ShipDecos/StickerPictureFrame";
    const bucket = new URL("public/data/acquisition-buckets/v1/242.json.gz", root);
    const { routes: offers } = z.object({ routes: z.array(AcquisitionRouteSchema) }).parse(JSON.parse(gunzipSync(readFileSync(bucket)).toString("utf8")));
    const kayaOffer = offers.find(route => route.rewardItemId === display && route.sourceId === "data:vendor/hollvania/peely-pak")!;
    expect(kayaOffer.costs).toEqual([{ currencyId: PIX_CHIP_ID, amount: 10 }]);
    const audit = (sources: AcquisitionRoute[]) => auditFarmingObtainability({ ids: [display, PIX_CHIP_ID],
        items: { [display]: { displayName: "Display - Peely Pix", categories: [] },
            [PIX_CHIP_ID]: { displayName: "Pix Chip", categories: ["Resources"] } }, recipes: {}, routes: [kayaOffer, ...sources],
        internal: new Set(), unavailable: new Set(), inherent: new Set(),
    }).rows;
    const complete = audit(routes);
    expect(complete.find(row => row.id === display)).toMatchObject({ status: "event-or-rotation", blockers: [],
        proof: { kind: "direct", id: kayaOffer.id, access: 2 } });
    const weekly = routes.filter(route => route.repeatability === "weekly");
    expect(weekly.map(route => route.id)).toContain(complete.find(row => row.id === PIX_CHIP_ID)?.proof?.id);
    expect(acquisitionDependencyPaths([kayaOffer, ...routes], []).get(display)?.state).toBe("conditional");

    const withoutWeekly = routes.filter(route => route.repeatability !== "weekly");
    const blocked = audit(withoutWeekly);
    expect(blocked.find(row => row.id === PIX_CHIP_ID)?.proof).toBeNull();
    expect(blocked.find(row => row.id === display)).toMatchObject({ status: "missing-ingredient", blockers: [PIX_CHIP_ID], proof: null });
    expect(acquisitionDependencyPaths([kayaOffer, ...withoutWeekly], []).get(display)).toBeUndefined();
});
