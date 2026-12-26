import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { buildCanonicalAcquisitionScopeInventory } from "../auditCanonicalAcquisitionScope";
import { getNonPlayableRecordInfo } from "../../src/domain/catalog/unreleasedCatalogRecords";
import installationRecipes from "../../src/data/_generated/public-export-internal-installation-recipes.auto.json";
import {
    computeReauditReceiptSha256, type ConditionalClaimChance, type ProviderEvidenceRecord,
    type ReauditReceiptRecord, type ScopedAcquisitionClaim,
} from "../lib/acquisitionReauditSchema";
import { dataSourceId } from "../lib/normalizedAcquisitionRoutes";
import { modTableFingerprint, type OfficialRow } from "../lib/officialDropTables";
import { linkOfficialModTables } from "../lib/officialModTableCrosswalk";
import { loadOnlineAcquisitionCorpus, sha256Hex } from "../lib/onlineAcquisitionCorpus";
import {
    findPassBConditionalDropRow, loadPassBNonPlayableEvidence, quotePassBOfficialRow, resolvePassBHistoricalEvidence,
    resolvePassBMechanicQuote, resolvePassBPinnedPayout, resolvePassBPinnedRouteEvidence, resolvePassBRegionalPayout, resolvePassBRetiredReleaseEvidence,
    resolvePassBSharedModPayout, resolvePassBSigilQuote,
    type PassBEvidenceIdentity, type PassBHistoricalEvidence, type PassBPatchlogSource,
} from "../lib/passBRetiredAndExcerpts";
import { readQuotedDropChances, validateReauditBundle } from "../lib/validateReauditReceipts";
import { PR } from "../../src/domain/ids/prereqIds";

const corpus = loadOnlineAcquisitionCorpus();
const manifest = corpus.getDeManifest()?.dropTables;
const retiredCode = "retired_requires_prior_distribution_and_retirement_evidence";
const materialCode = "evidence_excerpt_omits_material_value";
const observedAt = "2026-12-25T00:00:00Z";
const warframeRecipe = "/Lotus/Types/Recipes/WarframeRecipes/";
const item = "/Lotus/Types/Items/MiscItems/";
const scarves = "/Lotus/Upgrades/Skins/Scarves/";
const identity = (gamePath: string, displayName: string, namespace = "items"): PassBEvidenceIdentity => ({
    gamePath, canonicalId: `${namespace}:${gamePath}`, displayName,
});
const fixed = (value: number, semantics: Extract<AcquisitionRoute["chance"], { kind: "known" }>["semantics"] = "table-slot"): AcquisitionRoute["chance"] => ({ kind: "known", value, semantics });
const conditional = (value: number, trigger: number, condition = "Source drop roll"): AcquisitionRoute["chance"] => ({
    kind: "conditional", value, semantics: "table-slot", condition,
    trigger: { kind: "known", value: trigger, semantics: "independent-roll" },
});
const official: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables", confidence: "verified" };

function wikiRef(title: string, heading: string, field: string): SourceEvidence {
    const page = corpus.getPageObservation("warframe_wiki", title)!;
    const section = page.fullAcquisitionSections.find((s) => s.heading === heading)!;
    return { source: "warframe-wiki", dataset: `Warframe Wiki: ${title}`, confidence: "verified", field,
        locator: section.locator, recordKey: page.sha256!, sourceUrl: page.permanentUrl!, sourceRevision: `revid:${page.revid}` };
}

function luaRef(title: string, locator: string, field?: string): SourceEvidence {
    const module = corpus.getLuaModule("warframe_wiki", title)!;
    return { source: "warframe-wiki", dataset: `Warframe Wiki: ${title}`, confidence: "verified", field,
        locator, recordKey: module.sha256!, sourceUrl: module.permanentUrl!, sourceRevision: `revid:${module.revid}` };
}

function route(entity: PassBEvidenceIdentity, sourceId: string, fields: Partial<AcquisitionRoute> = {}): AcquisitionRoute {
    return {
        id: `route:${entity.gamePath.slice(entity.gamePath.lastIndexOf("/") + 1)}`,
        rewardItemId: entity.canonicalId, sourceId, sourceKind: "event",
        rewardAlias: { value: entity.displayName, scope: "exact-source", sourceDataset: official.dataset, rationale: "Exact payout label", evidence: official },
        context: {}, quantityMin: 1, quantityMax: 1, chance: { kind: "unknown", reason: "Published odds not established" },
        costsDisposition: "none", costs: [], inputDisposition: "none", inputs: [],
        prerequisitesDisposition: "none", prerequisites: [], availability: "retired", evidence: [official], ...fields,
    };
}

it.each([
    ["Hammer", "Sampotes", 60], ["Katana", "Syam", 50], ["MaceShield", "Argo & Vel", 60],
    ["Polearm", "Edun", 50], ["TwoHandedKatana", "Azothane", 50],
])("retains only the exact Cave Pathos Clamp price and first unlock for %s", (kind, name, amount) => {
    const entity = identity(`/Lotus/Types/Recipes/Weapons/DaxDuviri${kind}Blueprint`, `${name} Blueprint`);
    const sourceId = "data:vendor/duviri/teshins-cave";
    const stock = corpus.getPageObservation("warframe_wiki", name)!.fullAcquisitionSections.find(s => s.heading === "Acquisition")!;
    const access = corpus.getPageObservation("warframe_wiki", "Teshin's Cave")!.fullAcquisitionSections.find(s => s.heading === "Lead")!;
    const offer = stock.wikitext.split("\n").find(line => line.startsWith(`The Blueprint for ${name} can be purchased`))!;
    const gate = access.wikitext.split("\n").find(line => line.startsWith("It is accessible after completion of [[The Duviri Paradox]]"))!;
    const cost = { currencyId: "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriDragonDropItem", amount };
    const built = route(entity, sourceId, { sourceKind: "vendor", availability: "available",
        chance: { kind: "known", value: 1, semantics: "guaranteed" },
        repeatability: "one-time", costsDisposition: "known", costs: [cost], prerequisites: [{ kind: "quest", id: PR.DUVIRI_PARADOX }],
        context: { vendorId: sourceId, locationLabel: "Teshin's Cave", availabilityWindow: "First unlock of the Drifter weapon" },
        evidence: [wikiRef(name, "Acquisition", offer), wikiRef("Teshin's Cave", "Lead", gate)],
    });
    const proof = resolvePassBPinnedRouteEvidence(entity, built, corpus);
    expect(proof?.records[0]?.excerpt).toBe(offer);
    expect(proof?.sourceName).toBe("Teshin's Cave");
    expect(resolvePassBPinnedRouteEvidence(entity, { ...built, costs: [{ ...cost, amount: amount + 10 }] }, corpus)).toBeNull();
    expect(resolvePassBPinnedRouteEvidence(entity, { ...built, prerequisites: [] }, corpus)).toBeNull();
    const sibling = identity("/Lotus/Types/Recipes/Weapons/DaxDuviriUnrelatedBlueprint", entity.displayName);
    expect(resolvePassBPinnedRouteEvidence(sibling, { ...built, rewardItemId: sibling.canonicalId }, corpus)).toBeNull();
    const claim = { rewardForm: "blueprint" as const, methodKind: "vendor_purchase" as const, sourceName: "Teshin's Cave",
        availability: "current" as const, repeatability: "one-time", costs: [{ currency: "Pathos Clamp", amount }] };
    expect(auditClaim(entity, built, [...proof!.records], claim).filter(f => f.claimId)).toEqual([]);
    expect(auditClaim(entity, built, [...proof!.records], { ...claim, costs: [{ currency: "Pathos Clamp", amount: 275 }] }))
        .toContainEqual(expect.objectContaining({ code: materialCode, claimId: `claim:${built.id}` }));
});

function auditClaim(
    entity: PassBEvidenceIdentity,
    route: AcquisitionRoute,
    records: ProviderEvidenceRecord[],
    fields: Partial<ScopedAcquisitionClaim>,
    history?: PassBHistoricalEvidence,
    aliases: readonly string[] = [],
) {
    const claim: ScopedAcquisitionClaim = {
        claimId: `claim:${route.id}`, canonicalId: entity.canonicalId, variant: "standard", rewardForm: "other",
        methodKind: "event_reward", sourceId: route.sourceId, sourceName: history?.sourceName ?? "Published source",
        location: route.context.locationLabel ?? "Published source", steps: ["Use this source."], costs: [],
        quantityMin: route.quantityMin, quantityMax: route.quantityMax, prerequisites: [], repeatability: "repeatable",
        activeWindow: "Historical window", effectiveDates: { introducedOn: null, introducedInUpdate: null, lastVerifiedOn: "2026-12-25" },
        tradable: false, availability: history ? "retired" : "unknown", evidenceIds: records.map((record) => record.evidenceId), ...fields,
    };
    return auditEvidence(entity, [claim], records, history, aliases);
}

function auditEvidence(
    entity: PassBEvidenceIdentity, claims: ScopedAcquisitionClaim[], records: ProviderEvidenceRecord[],
    history?: PassBHistoricalEvidence, aliases: readonly string[] = [],
) {
    const sha = manifest!.sha256!;
    const releaseStatus = claims.length === 0 ? "released_retired" : "released_active";
    const exactEntity = { canonicalId: entity.canonicalId, displayName: entity.displayName,
        entityKind: "item", variant: "standard", rewardForm: claims[0]?.rewardForm ?? "other" };
    const receipt: ReauditReceiptRecord = {
        schemaVersion: 2, canonicalId: entity.canonicalId, displayName: entity.displayName, rawIds: [entity.canonicalId],
        aliases: history?.alias ? [history.alias, ...aliases] : [...aliases], variant: exactEntity.variant, entityKind: exactEntity.entityKind, category: "items",
        inputFingerprintSha256: sha, ruleVersion: "pass-b", providerChecks: records, claims,
        passA: {
            researcherId: "Pass A researcher", recordedAtUtc: observedAt, blindToProduction: true, exactEntity,
            rawIds: [entity.canonicalId], aliases: [], releaseStatus, inclusionDecision: "playable_collectible",
            firstDistribution: { date: null, updateName: history?.distributionAnchor ?? null, methodSummary: null,
                evidenceIds: history ? [history.distribution.evidenceId] : [], corroboratedByItemMention: Boolean(history) },
            endOrReturnDates: { retiredDate: history?.retirementDate ?? null, retiredUpdate: history?.retirementAnchor ?? null, returnNotes: null,
                retirementEvidenceIds: history?.retirement ? [history.retirement.evidenceId] : [] },
            platformRestrictions: [], expectedClaimIds: claims.map(claim => claim.claimId), rejectedAlternatives: [], conclusion: "Reviewed the original award and its exact source scope.",
        },
        passB: {
            reviewerId: "Pass B researcher", reviewedAtUtc: observedAt, distinctFromResearcher: true,
            questionsAnswered: {
                differentVariantOrItemCheck: "The quote must refer to this exact item variant.",
                sourceMatchesInstructionCheck: "The published source must match the route instructions.",
                competingRouteOrExceptionCheck: "A later source cannot prove the same award window.",
                playerFollowsTodayOutcomeCheck: "Previously obtainable does not establish current access.",
                crossFieldConsistencyCheck: "Both rolls must come from the same published source.",
            },
            verdict: "confirmed", discrepancyNotes: [], receiptSha256: sha,
        },
        beforeAfterDiff: { beforeSummary: "Recorded source", afterSummary: "Exact scope reviewed", changedFields: [] },
        affectedConsumers: ["item_detail"], remainingIssue: null,
    };
    receipt.passB.receiptSha256 = computeReauditReceiptSha256(receipt);
    return validateReauditBundle({
        expectedCanonicalIds: [entity.canonicalId], receiptsByCanonicalId: { [entity.canonicalId]: receipt },
        shippedByCanonicalId: { [entity.canonicalId]: { ...exactEntity, category: "items",
            tradableBadge: false, releaseStatus, claims } },
        shippedPlayableIds: [entity.canonicalId], shippedGoalEligibleIds: [], shippedMarketLinkIds: [], shippedOptimizerIds: [],
        artifactManifest: { candidateRevision: "pass-b", expectedArtifactSha256: sha, actualArtifactSha256: sha,
            expectedUpstreamSnapshotSha256: sha, expectedBrowserReceiptRevision: "pass-b", expectedDataFingerprintSha256: sha,
            reportedAggregateCount: 1, aggregateCanonicalIds: [entity.canonicalId] },
    }).failures.filter((failure) => failure.code === retiredCode || failure.code === materialCode
        || failure.code === "shipped_chance_value_mismatch" || failure.code === "uncorroborated_or_false_release_date"
        || failure.code === "invalid_receipt_schema");
}

function historicFailures(entity: PassBEvidenceIdentity, source: AcquisitionRoute, history: PassBHistoricalEvidence) {
    return auditClaim(entity, source, history.retirement ? [history.distribution, history.retirement] : [history.distribution], {}, history);
}

function conditionalClaim(route: AcquisitionRoute, effectiveChance: number | null): ConditionalClaimChance {
    const chance = route.chance;
    if (chance.kind !== "conditional") throw new Error("Expected fixture to contain a conditional roll");
    return { slotChance: chance.value, slotSemantics: chance.semantics, condition: chance.condition, trigger: chance.trigger, effectiveChance };
}

function loadPatchlogs(): PassBPatchlogSource {
    const patchFile = readFileSync("external/warframe-patchlogs/raw/patchlogs.json");
    const entries = JSON.parse(patchFile.toString("utf8")) as { name: string; url: string; additions: string; changes: string; fixes: string }[];
    const { syncedAt } = JSON.parse(readFileSync("external/warframe-patchlogs/raw/.last-sync.json", "utf8")) as { syncedAt: string };
    return { sha256: sha256Hex(patchFile), retrievedAtUtc: syncedAt, entries: entries.map(({ name, url, additions, changes, fixes }) => ({
        name, url, text: [additions, changes, fixes].filter(Boolean).join("\n"),
    })) };
}

function historyFor(entity: PassBEvidenceIdentity, source: AcquisitionRoute, patchlogs?: PassBPatchlogSource) {
    const found = resolvePassBHistoricalEvidence(entity, source, corpus, patchlogs);
    if (!found) throw new Error(`Missing pinned award for ${entity.displayName} (${source.sourceId}).`);
    return found;
}

function expectRetired(entity: PassBEvidenceIdentity, source: AcquisitionRoute, original: string, closure: string, patchlogs?: PassBPatchlogSource) {
    const found = historyFor(entity, source, patchlogs);
    expect(found.distribution.excerpt).toContain(original);
    expect(found.retirement?.excerpt).toContain(closure);
    expect(historicFailures(entity, source, found)).toEqual([]);
    expect(historicFailures(entity, source, { ...found, retirement: null, retirementAnchor: null })).toMatchObject([{ code: retiredCode }]);
    return found;
}

function expectPriorOnly(entity: PassBEvidenceIdentity, source: AcquisitionRoute, published: string) {
    const found = historyFor(entity, source);
    expect(found.distribution.excerpt).toContain(published);
    expect(found.retirement).toBeNull();
    expect(historicFailures(entity, source, found)).toMatchObject([{ code: retiredCode }]);
}

const legacy = "data:unobtainable/legacy";

const reviewExclusion = loadPassBNonPlayableEvidence(process.cwd(), corpus);
const scanRoot = "/Lotus/Types/Enemies/";
it.each([
    ["Acolytes/BaseAcolyteAgent", "Module:Enemies/data/stalker?oldid=2731845", "internal_engine_record", 'Name = "Torment"'],
    ["Corpus/Vip/Hyena/HyenaPack", "Hyena_Pack?oldid=2810138", "internal_engine_record", "four unique and deadly variants"],
    ["Grineer/Narmer/NarmerThumperMedAgent", "Codex?oldid=2833452#Patch_History", "unreleased_unverified", "Removed the Narmer Thumper and Narmer Thumper Bull Codex entries"],
    ["Grineer/Narmer/Avatars/NarmerThumperKahlAvatar", "Break_Narmer?oldid=2817256#Notes", "internal_engine_record", "As Kahl cannot use"],
    ["CorpusChampions/TeamA/CCTeamASentinelAgent", "Lockjaw_%26_Sol?oldid=2632352", "internal_engine_record", "Sol is a dark grey Helios"],
    ["Corpus/Vip/Arachnoid/ArachnoidCamperTerraTurretAvatar", "Exploiter_Orb?oldid=2806156#Lead", "internal_engine_record", "and an underbelly turret"],
    ["Grineer/Eidolon/GrineerDropship/DropshipTurret/GrineerDropshipTurretAvatar", "Tusk_Bolkor?oldid=2717024#Patch_History", "internal_engine_record", "the big Dropship Turret"],
    ["Quests/PriestQuest/PossessedRedVeilMeleeAgentB", "Chains_of_Harrow?oldid=2833531#Notes", "internal_engine_record", "the Ghastly Red Veil Apparitions cannot be scanned"],
] as const)("retains the pinned exclusion and exact export crosswalk for %s", (leaf, citation, status, wording) => {
    const key = scanRoot + leaf;
    const entity = identity(key, key, "scan");
    const evidenceUrl = `https://wiki.warframe.com/w/${citation}`;
    const info = { path: key, status, evidenceUrl, label: "Internal scan record", reason: "The pinned sources identify this non-playable scan key.", evidenceLabel: "Warframe Wiki" };
    const [title] = citation.split("?", 1);
    const resolvedTitle = decodeURIComponent(title!).replaceAll("_", " ");
    const pinned = resolvedTitle.startsWith("Module:") ? corpus.getLuaModule("warframe_wiki", resolvedTitle)
        : corpus.getPageObservation("warframe_wiki", resolvedTitle);
    expect(reviewExclusion(entity, info)).toMatchObject({ evidenceRole: "supports_identity_only", contentSha256: pinned?.sha256,
        revision: `revid:${pinned?.revid}`, excerpt: expect.stringContaining(wording) });
    expect(reviewExclusion(entity, info)?.excerpt).toContain(JSON.stringify(key));
    expect(reviewExclusion(entity, { ...info, evidenceUrl: evidenceUrl.replace(/oldid=\d+/, "oldid=1") })).toBeNull();
    expect(reviewExclusion(entity, { ...info, evidenceUrl: `${evidenceUrl.split("#")[0]}#Missing_section` })).toBeNull();
});

it.each([
    ["Corpus/Vip/Arachnoid/ArachnoidCamperBroodTurretAvatar", "Exploiter_Orb?oldid=2806156#Lead"],
    ["Tau/Grineer/Dropship/TauEmpireGrineerDropshipTurretAvatar", "Tusk_Bolkor?oldid=2717024#Patch_History"],
    ["TennoReplicants/SyndicateAllies/RedVeilEnemyAvatarCorrupted", "Chains_of_Harrow?oldid=2833531#Notes"],
])("does not exclude %s on a related entity's publication alone", (leaf, citation) => {
    const path = scanRoot + leaf;
    expect(reviewExclusion(identity(path, path, "scan"), { path, status: "internal_engine_record", label: "Internal scan record",
        evidenceUrl: `https://wiki.warframe.com/w/${citation}`, reason: "Must establish the exact entity.", evidenceLabel: "Warframe Wiki" })).toBeNull();
});

it("distinguishes a fixed-quantity reward delivery key from the corresponding inventory resource", () => {
    const key = item + "Salvage1000JunctionReward";
    const info = { path: key, status: "internal_engine_record" as const, label: "Internal Resource Delivery Key",
        evidenceUrl: "https://wiki.warframe.com/w/Salvage?oldid=2815841", evidenceLabel: "Warframe Wiki", reason: "Delivers a fixed quantity of Salvage.", distinctFrom: "Salvage" };
    const proof = reviewExclusion(identity(key, "Salvage"), info);
    expect(proof?.excerpt).toContain('"pickupQuantity"');
    expect(proof?.excerpt).toContain('"minValue": 1000');
    expect(proof?.excerpt).toContain("{{Resource|Salvage}} is a common resource");
    const resource = item + "Salvage";
    expect(reviewExclusion(identity(resource, "Salvage"), { ...info, path: resource })).toBeNull();
});

it("keeps an unproven registry mod in research instead of excluding both catalog mirrors", () => {
    const gamePath = "/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert";
    const { canonicalEntries, aliases, excludedInternal } = buildCanonicalAcquisitionScopeInventory();
    const canonicalId = `mods:${gamePath}`;
    expect(canonicalEntries.find(entry => entry.canonicalId === canonicalId)).toMatchObject({ gamePath, uiSurfaces: [] });
    expect(aliases[`items:${gamePath}`]?.canonicalId).toBe(canonicalId);
    expect(excludedInternal.some(entry => entry.gamePath === gamePath)).toBe(false);
});

it("binds each Incarnon installation exclusion to the recipe that consumes the finished adapter", () => {
    for (const [recipePath, { resultType, resultName }] of Object.entries(installationRecipes)) {
        const wrapper = identity(recipePath, `${resultName} Blueprint`);
        const info = getNonPlayableRecordInfo(wrapper.canonicalId)!;
        const proof = reviewExclusion(wrapper, info);
        expect(proof, recipePath).toMatchObject({ evidenceRole: "supports_identity_only", revision: "revid:2824949" });
        expect(proof?.excerpt).toContain(`ExportRecipes.json#${recipePath}`);
        expect(proof?.excerpt).toContain(`ExportResources.json#${resultType}`);
        expect(reviewExclusion(identity(resultType, resultName), { ...info, path: resultType })).toBeNull();
    }
});

it("requires an exact empty Integrated Avionics base record rather than just a name or page", () => {
    const path = "/Lotus/Upgrades/Mods/Railjack/Engineering/BaseHealthBoost";
    const entry = identity(path, path, "mods");
    const info = getNonPlayableRecordInfo(entry.canonicalId)!;
    expect(reviewExclusion(entry, info)).toMatchObject({ evidenceRole: "supports_identity_only", revision: "revid:2827559",
        excerpt: expect.stringContaining(`ExportAvionics.json#${path}`) });
    const missing = `${path}Missing`;
    expect(reviewExclusion(identity(missing, missing, "mods"), { ...info, path: missing })).toBeNull();
});

const enigmaModule = "Module:DropTables/data";
const enigmaSource = "data:duviri/enigma";
const enigmaCondition = "The Enigma puzzle rolls a Cinta blueprint";
const enigmaBlueprints = [
    ["", "PlayerWeapon"], [" Grip", "Grip"], [" Lower Limb", "LowerLimb"], [" String", "String"], [" Upper Limb", "UpperLimb"],
] as const;
const enigmaDecks = [["Archarbor", .30], ["Multiplayer", .30], ["Single Player", .20]] as const;

function enigmaRoute(id: PassBEvidenceIdentity, deck: string, trigger: number): AcquisitionRoute {
    const name = `Duviri Enigma (${deck})`;
    const module = corpus.getLuaModule("warframe_wiki", enigmaModule)!;
    const start = module.content.indexOf(`["${name}"] = {`);
    const end = module.content.indexOf(`Name = "${name}",`, start) + `Name = "${name}",`.length;
    const locator = `${enigmaModule}#Containers[${name}].Blueprints`;
    return route(id, enigmaSource, { id: `route:wave3-4/enigma-${deck}`, sourceKind: "other", availability: "available",
        context: { locationLabel: "Duviri", stageLabel: "Solve an Enigma puzzle", variant: name },
        chance: conditional(.2, trigger, enigmaCondition),
        prerequisites: [{ kind: "quest", id: PR.DUVIRI_PARADOX }], evidence: [luaRef(enigmaModule, locator, module.content.slice(start, end))] });
}

it.each(enigmaBlueprints.flatMap(([part, leaf]) => enigmaDecks.map(([deck, trigger]) => ({ part, leaf, deck, trigger }))))(
    "verifies both rolls for Cinta $leaf in $deck", ({ part, leaf, deck, trigger }) => {
        const id = identity(`/Lotus/Types/Recipes/Weapons/${part ? "WeaponParts/" : ""}DaxDuviriAsymmetricalLongBow${leaf}Blueprint`, `Cinta${part} Blueprint`);
        const source = enigmaRoute(id, deck, trigger);
        const proof = resolvePassBPinnedRouteEvidence(id, source, corpus)!;
        const [record] = proof.records;
        expect(record).toMatchObject({ excerpt: source.evidence[0]!.field, permanentUrl: source.evidence[0]!.sourceUrl, locator: source.evidence[0]!.locator });
        expect(proof.conditionalPayout?.effectiveChance).toBeCloseTo(.2 * trigger);
        expect(auditClaim(id, source, [record!], {
            methodKind: "other", rewardForm: "blueprint", sourceName: proof.sourceName, availability: "current",
            payoutSlot: proof.conditionalPayout!.locator, conditionalChance: conditionalClaim(source, proof.conditionalPayout!.effectiveChance),
        })).toEqual([]);
    },
);

it("rejects a different Enigma deck with identical odds, incorrect components, and a missing blueprint row", () => {
    const id = identity("/Lotus/Types/Recipes/Weapons/DaxDuviriAsymmetricalLongBowPlayerWeaponBlueprint", "Cinta Blueprint");
    const source = enigmaRoute(id, "Archarbor", .3);
    const multiplayer = enigmaRoute(id, "Multiplayer", .3);
    const proof = resolvePassBPinnedRouteEvidence(id, source, corpus)!;
    const record = proof.records[0]!;
    const otherDeck = resolvePassBPinnedRouteEvidence(id, multiplayer, corpus)!.records[0]!;
    const chance = conditionalClaim(source, .06);
    const claim = { methodKind: "other", rewardForm: "blueprint", sourceName: proof.sourceName, availability: "current",
        payoutSlot: proof.conditionalPayout!.locator, conditionalChance: chance } as const;
    const failures = (quote: ProviderEvidenceRecord, odds: ConditionalClaimChance = chance, extra: ProviderEvidenceRecord[] = []) =>
        auditClaim(id, source, [quote, ...extra], { ...claim, conditionalChance: odds }).map(f => f.code);
    expect(failures(otherDeck)).toContain(materialCode);
    expect(failures({ ...otherDeck, locator: record.locator })).toContain(materialCode);
    expect(failures({ ...record, provider: "de_official",
        excerpt: `Additional Item Drops by Source | ${proof.sourceName} | Drop Chance: 30% | Cinta Blueprint — Uncommon (20%)` })).toContain(materialCode);
    expect(failures(record, { ...chance, trigger: { kind: "known", value: .2, semantics: "independent-roll" } })).toContain(materialCode);
    expect(failures(record, { ...chance, slotChance: .25 })).toContain(materialCode);
    expect(failures(record, { ...chance, effectiveChance: .2 })).toContain("shipped_chance_value_mismatch");
    const noEntity = { ...record, excerpt: record.excerpt.replace(/^\s*\{ "Cinta Blueprint"[^\n]+\n/m, "") };
    const releaseOnly = { ...record, evidenceId: `${record.evidenceId}:release`, evidenceRole: "supports_release" as const };
    expect(failures(noEntity, chance, [releaseOnly])).toContain(materialCode);
    expect(resolvePassBPinnedRouteEvidence(id, { ...source, evidence: multiplayer.evidence }, corpus)).toBeNull();
});

const eggInput = { itemId: "items:/Lotus/Types/Game/KubrowPet/Eggs/KubrowEgg", count: 1 };
const coreInput = { itemId: "items:/Lotus/Types/Game/KubrowPet/EggHatcher", count: 1 };
const codeInput = { itemId: "items:/Lotus/Types/Game/CatbrowPet/CatbrowGeneticSignature", count: 10 };

it.each([
    ["Kubrow", "FurtiveKubrow", "Huras Kubrow"], ["Kubrow", "GuardKubrow", "Raksa Kubrow"],
    ["Kubrow", "HunterKubrow", "Sunika Kubrow"], ["Kubrow", "RetrieverKubrow", "Chesa Kubrow"],
    ["Charger", "ChargerKubrow", "Helminth Charger"], ["Kavat", "CheshireCatbrow", "Smeeta Kavat"],
] as const)("substantiates the consumed incubation inputs for %s %s", (kind, leaf, label) => {
    const charger = kind === "Charger";
    const kavat = kind === "Kavat";
    const title = charger ? "Helminth Charger" : kind;
    const heading = charger ? "Acquisition" : "Incubation";
    const page = corpus.getPageObservation("warframe_wiki", title)!;
    const lines = page.fullAcquisitionSections.find(s => s.heading === heading)!.wikitext.split("\n");
    const field = lines.find(line => charger ? line.startsWith("While using the infected Warframe") : line.includes(`{{Companion|${label}}}`))!;
    const id = identity(`/Lotus/Types/Game/${kavat ? "Catbrow" : "Kubrow"}Pet/${leaf}PetPowerSuit`, label);
    const project = "Module:Companions/data";
    const source = route(id, `data:pets/${charger ? "helminth-charger" : kind.toLowerCase()}`, {
        sourceKind: "other", availability: "available", chance: charger ? fixed(1, "guaranteed") : { kind: "unknown", reason: "Random incubation" },
        context: { locationLabel: "Orbiter Incubator", stageLabel: charger ? "Incubate a Kubrow egg with a fully matured Helminth Cyst" : `Random ${kind} incubation` },
        inputs: [kavat ? codeInput : eggInput, coreInput], inputDisposition: "known",
        evidence: [wikiRef(title, heading, field), luaRef(project, `${project}#Companions[${label}].InternalName`, id.gamePath)],
    });
    const proof = resolvePassBPinnedRouteEvidence(id, source, corpus)!;
    expect(proof.records[0]?.excerpt).toContain(field);
    expect(proof.records[0]?.excerpt).toContain(kavat ? "10 Kavat Genetic Codes and 1 Incubator Power Core" : "1 Kubrow Egg and 1 Incubator Power Core");
    if (kavat) expect(proof.records[0]?.excerpt).not.toContain("1 Kubrow Egg");
    expect(auditClaim(id, source, [...proof.records], { methodKind: "other", rewardForm: "built_item", sourceName: proof.sourceName,
        availability: "current", costs: [{ currency: kavat ? "Kavat Genetic Code" : "Kubrow Egg", amount: kavat ? 10 : 1 }, { currency: "Incubator Power Core", amount: 1 }] })).toEqual([]);
    expect(resolvePassBPinnedRouteEvidence(id, { ...source, inputs: [source.inputs[0]!, { ...coreInput, count: 2 }] }, corpus)).toBeNull();
});

it.each([
    ["Altar", "IntReverence"], ["Balcony", "ConTallJunctionOne"], ["Basin", "IntCaveDescent"],
    ["Concourse", "IntDescent"], ["Fountain", "ConTransitionPlusOne"],
] as const)("substantiates the exact Little Duck Anomaly Shard price for the %s scene", (scene, asset) => {
    const name = `Sentient ${scene} Scene`;
    const id = identity(`/Lotus/Types/Items/PhotoBooth/PhotoboothTileSentient${asset}`, name);
    const page = corpus.getPageObservation("warframe_wiki", "Captura")!;
    const sourceId = "data:vendor/fortuna/vox-solaris";
    const cost = { currencyId: `items:${item}SentientFragmentLootItem`, amount: 10 };
    const field = `{{SceneBox|Sentient${scene}Scene.png|Sentient|${name}| {{Resource|Anomaly Shard|icon=only}}10|Yes|Purchased from [[Little Duck]]'s [[Little Duck#Exotic Goods|Exotic Goods]]<br> must have [[The War Within]] and [[Rising Tide]] quests completed with [[Veil Proxima]] unlocked|}}`;
    const source = route(id, sourceId, { sourceKind: "vendor", availability: "available", chance: fixed(1, "guaranteed"), costs: [cost],
        context: { vendorId: sourceId, stageLabel: "Little Duck's Exotic Goods", locationLabel: "Little Duck, Fortuna Backroom" },
        evidence: [{ source: "warframe-wiki", dataset: "Warframe Wiki: Captura", confidence: "verified", field,
            locator: `Captura#Scenes[${name}]`, recordKey: page.sha256!, sourceUrl: page.permanentUrl!, sourceRevision: `revid:${page.revid}` }] });
    const proof = resolvePassBPinnedRouteEvidence(id, source, corpus)!;
    expect(proof.records[0]?.excerpt).toContain(field);
    expect(auditClaim(id, source, [...proof.records], { methodKind: "vendor_purchase", sourceName: "Little Duck", availability: "current",
        costs: [{ currency: "Anomaly Shard", amount: 10 }] })).toEqual([]);
    expect(resolvePassBPinnedRouteEvidence(id, { ...source, costs: [{ ...cost, amount: 15 }] }, corpus)).toBeNull();
});

it("substantiates the 14,000 Kuva Dormizone offer for 25 Scuttler Husks with its weekly limit", () => {
    const id = identity(item + "Kuva", "Kuva");
    const vendor = "Acrithis";
    const sourceId = "data:vendor/duviri/acrithis";
    const section = "Exchange Scuttler Husks";
    const offer = "{{OfferingsBox|Kuva.png|Kuva (Resource)|Kuva (14,000)|Scuttler Husk|25}}";
    const offerWithNote = `Note: Acrithis will '''only''' exchange Scuttler Husks in the Dormizone. This option is absent if she is interacted within Duviri.\n${offer}`;
    const price = "*{{kc|14,000}} can be purchased for 25 {{Resource|Scuttler Husk}} from [[Acrithis]] in the [[Dormizone]] after completing [[The Hex (Quest)|The Hex]] quest, with a purchase limit of 3 per week, for a total of {{kc|42,000}}.";
    const cost = { currencyId: "items:/Lotus/Types/Gameplay/DuviriMITW/Resources/DuviriMurmurItemB", amount: 25 };
    const source = route(id, sourceId, { sourceKind: "vendor", availability: "available", chance: fixed(1, "guaranteed"),
        quantityMin: 14_000, quantityMax: 14_000, repeatability: "weekly", costs: [cost],
        context: { vendorId: sourceId, locationLabel: "Acrithis (Scuttler Husk Exchange, Dormizone)", availabilityWindow: "Weekly limit 3" },
        prerequisites: [{ kind: "quest", id: PR.THE_HEX }], evidence: [wikiRef(vendor, section, offer), wikiRef("Kuva (Resource)", "Capped", price)] });
    const proof = resolvePassBPinnedRouteEvidence(id, source, corpus)!;
    expect(proof.records[0]?.excerpt).toContain(price);
    expect(auditClaim(id, source, [...proof.records], { methodKind: "vendor_purchase", sourceName: vendor, availability: "current",
        costs: [{ currency: "Scuttler Husk", amount: 25 }] })).toEqual([]);
    const dormizoneRoute = { ...source, context: { ...source.context, locationLabel: "Dormizone" },
        evidence: [wikiRef(vendor, section, offerWithNote), wikiRef("Kuva (Resource)", "Capped", price)] };
    const dormizoneProof = resolvePassBPinnedRouteEvidence(id, dormizoneRoute, corpus)!;
    expect(dormizoneProof.records[0]?.excerpt).toContain(offer);
    expect(dormizoneProof.records[0]?.excerpt).toContain(price);
    expect(auditClaim(id, dormizoneRoute, [...dormizoneProof.records], { methodKind: "vendor_purchase", sourceName: vendor, availability: "current",
        costs: [{ currency: "Scuttler Husk", amount: 25 }] })).toEqual([]);
    expect(resolvePassBPinnedRouteEvidence(id, { ...dormizoneRoute, context: { ...dormizoneRoute.context, locationLabel: "Duviri" } }, corpus)).toBeNull();
    expect(resolvePassBPinnedRouteEvidence(id, { ...source, costs: [{ ...cost, amount: 100 }], quantityMin: 6000, quantityMax: 6000 }, corpus)).toBeNull();
});

it("substantiates Amir Beckett's Fables & Frontiers Store scene price and source name from pinned Amir sections", () => {
    const id = identity("/Lotus/Types/Items/PhotoBooth/Vania/PhotoboothTileMallHubTennoProtoRelayBase", "Dominion Of Höllvandeim Scene");
    const sourceId = "data:vendor/hollvania/amir";
    const sourceName = "Amir Beckett, Höllvania Central Mall";
    const line = "DominionOfHöllvandeimScene.png|[[Captura|Dominion of Höllvandeim Scene]]<br / >{{sc|25,000}}";
    const pinned = wikiRef("Amir", "Fables & Frontiers Store", line);
    const withoutHash: typeof pinned & { recordKey?: string } = { ...pinned };
    delete withoutHash.recordKey;
    const cost = { currencyId: "currency:standing/the-hex", amount: 25_000 };
    const source = route(id, sourceId, { sourceKind: "vendor", availability: "available", chance: fixed(1, "guaranteed"),
        repeatability: "repeatable", costsDisposition: "known", costs: [cost],
        context: { vendorId: sourceId, locationLabel: sourceName },
        prerequisites: [{ kind: "quest", id: PR.THE_HEX }], evidence: [withoutHash] });
    for (const candidate of [source, { ...source, evidence: [pinned] }]) {
        const proof = resolvePassBPinnedRouteEvidence(id, candidate, corpus)!;
        expect(proof.sourceName).toBe(sourceName);
        expect(proof.records[0]?.locator).toBe("Amir#Fables_&_Frontiers_Store");
        expect(proof.records[0]?.excerpt).toContain("Amir Beckett");
        expect(proof.records[0]?.excerpt).toContain("Höllvania Central Mall");
        expect(proof.records[0]?.excerpt).toContain("25,000");
        expect(proof.records[0]?.excerpt).toContain("The Hex Standing");
        expect(auditClaim(id, candidate, [...proof.records], { methodKind: "vendor_purchase", sourceName, availability: "current",
            costs: [{ currency: "The Hex Standing", amount: 25_000 }] })).toEqual([]);
    }
    expect(resolvePassBPinnedRouteEvidence(id, { ...source, costs: [{ ...cost, amount: 5_000 }] }, corpus)).toBeNull();
    expect(resolvePassBPinnedRouteEvidence(id, { ...source, prerequisites: [] }, corpus)).toBeNull();
    expect(resolvePassBPinnedRouteEvidence(id, { ...source, evidence: [{ ...pinned, recordKey: "0".repeat(64) }] }, corpus)).toBeNull();
    const sibling = identity("/Lotus/Types/Items/PhotoBooth/Vania/OtherScene", "Other Scene");
    expect(resolvePassBPinnedRouteEvidence(sibling, { ...source, rewardItemId: sibling.canonicalId }, corpus)).toBeNull();
});

it.each([
    ["/Lotus/Types/Gameplay/DuviriMITW/Resources/DuviriMurmurItemEvent", "Dominus Aureus", "Dominus Aureus", "Eight Claw", "eight-claw", "18-22", "2025-07-16"],
    ["/Lotus/Types/Gameplay/Tau/Resources/TwelveResourceCurrencyItem", "Marks Of Valiance", "Marks of Valiance", "Blood of Perita", "blood-of-perita", "8-15", "2026-01-06"],
    ["/Lotus/Types/Gameplay/JadeShadows/Resources/AscensionEventResourceItem", "Volatile Motes", "Volatile Motes", "Belly of the Beast", "belly-of-the-beast", "4-6", null],
] as const)("uses the exact operation title and payout scope for %s", (path, display, reward, name, slug, amounts, end) => {
    const id = identity(path, display);
    const title = `Operation: ${name}`;
    const resource = corpus.getPageObservation("warframe_wiki", reward)!;
    const event = corpus.getPageObservation("warframe_wiki", title)!;
    const award = resource.fullAcquisitionSections.find(s => s.heading === "Acquisition")!.wikitext.split("\n")
        .find(line => line.includes(`will reward ${amounts} {{Resource|${reward}}}`))!;
    const window = event.fullAcquisitionSections.find(s => s.heading === "Lead")!.wikitext.split("\n")
        .find(line => end ? line.startsWith("The event lasted from ") : line.startsWith(`'''${title}''' is a recurring event`))!;
    const [quantityMin, quantityMax] = amounts.split("-").map(Number);
    const source = route(id, `data:events/${slug}`, { availability: end ? "retired" : "temporarily-unavailable", chance: fixed(1, "guaranteed"),
        quantityMin, quantityMax, context: { stageLabel: `Complete a ${title} mission on Normal`, isEvent: true },
        evidence: [wikiRef(reward, "Acquisition", award), wikiRef(title, "Lead", window)] });
    source.rewardAlias.value = reward;
    if (end) {
        const proof = expectRetired(id, source, award, "{{EventOver}}");
        expect(proof.sourceName).toBe(title);
        expect(proof.retirementDate).toBe(end);
        expect(proof.distribution.excerpt).toContain(window);
        expect(auditClaim(id, source, [proof.distribution, proof.retirement!], { sourceName: title }, proof)).toEqual([]);
    } else {
        const proof = resolvePassBPinnedRouteEvidence(id, source, corpus)!;
        expect(proof.sourceName).toBe(title);
        expect(auditClaim(id, source, [...proof.records], { sourceName: title, availability: "rotating_inactive" })).toEqual([]);
        expect(resolvePassBHistoricalEvidence(id, { ...source, availability: "retired" }, corpus)).toBeNull();
    }
});

const taubound = "Epoch Operation: Taubound";
const moonfleshPath = "/Lotus/Types/Gameplay/Events/RoadToTauEvent/RoadToTauEventResource";
const tauboundWindow = () => {
    const event = corpus.getPageObservation("warframe_wiki", taubound)!;
    return event.fullAcquisitionSections.find(s => s.heading === "Lead")!.wikitext.split("\n").find(line => line.startsWith("The event lasted from "))!;
};

it.each([
    ["Normal", 50, true], ["Steel Path", 75, true], ["Normal", 2, false], ["Steel Path", 3, false],
] as const)("proves the distinct Taubound Moonflesh payout and closure (%s, %s)", (difficulty, quantity, alert) => {
    const id = identity(moonfleshPath, "Moonflesh");
    const page = corpus.getPageObservation("warframe_wiki", "Moonflesh")!;
    const line = page.fullAcquisitionSections.find(s => s.heading === "Acquisition")!.wikitext.split("\n")
        .find(l => l.startsWith(alert ? "**Each Alert offers" : "**Defeat [[Infested]]"))!;
    const award = alert ? line.split(" Infested enemies", 1)[0]! : line;
    const source = route(id, "data:events/taubound", { chance: alert ? fixed(1, "guaranteed") : fixed(.02, "independent-roll"),
        quantityMin: quantity, quantityMax: quantity, context: { isEvent: true, difficulty, variant: difficulty,
            locationLabel: `Eris (${taubound})`, stageLabel: alert ? "Complete an Operation Alert on Eris" : "Defeat an eligible Infested enemy on Eris" },
        evidence: [wikiRef("Moonflesh", "Acquisition", award), wikiRef(taubound, "Lead", tauboundWindow())] });
    const proof = expectRetired(id, source, award, "{{EventOver}}");
    expect(proof).toMatchObject({ distributionAnchor: taubound, retirementAnchor: taubound, retirementDate: "2026-11-17" });
    expect(proof.retirement!.excerpt).toContain("'''will not return'''");
    expect(resolvePassBHistoricalEvidence(id, { ...source, quantityMin: quantity + 1, quantityMax: quantity + 1 }, corpus)).toBeNull();
});

it("retires only Haalvu's original Taubound offer from Praghasa", () => {
    const id = identity("/Lotus/Weapons/Sentients/SentOctaMiniGun/SentOctaMiniGun", "Haalvu");
    const sourceId = "data:vendor/tau/praghasa";
    const offer = "*Haalvu could previously be purchased during [[Epoch Operation: Taubound]] from [[Praghasa]] for 150 {{Resource|Moonflesh}}.";
    const cost = { currencyId: `items:${moonfleshPath}`, amount: 150 };
    const source = route(id, sourceId, { sourceKind: "vendor", chance: fixed(1, "guaranteed"), costs: [cost],
        context: { isEvent: true, vendorId: sourceId, stageLabel: "Purchase during Taubound", locationLabel: `Praghasa, ${taubound}` },
        evidence: [wikiRef("Haalvu", "History", offer), wikiRef(taubound, "Lead", tauboundWindow())] });
    const proof = expectRetired(id, source, offer, "{{EventOver}}");
    expect(proof).toMatchObject({ sourceName: "Praghasa", distributionAnchor: taubound, retirementDate: "2026-11-17" });
    expect(auditClaim(id, source, [proof.distribution, proof.retirement!], { sourceName: "Praghasa", methodKind: "vendor_purchase",
        rewardForm: "built_item", costs: [{ currency: "Moonflesh", amount: 150 }] }, proof)).toEqual([]);
    expect(resolvePassBHistoricalEvidence(id, { ...source, sourceId: "data:key/operation-orphix-venom" }, corpus)).toBeNull();
});

it("validates the Tethra Shield Cipher's retired status without inventing an acquisition claim", () => {
    const id = identity("/Lotus/Types/Keys/NightmareKeyShipyardsRetrieval", "Tethra Shield Cipher");
    const proof = resolvePassBRetiredReleaseEvidence(id, corpus)!;
    const { record, retirement } = proof;
    expect(retirement).toMatchObject({ distributionAnchor: "Tethra's Doom", retiredUpdate: "Tethra's Doom", retiredDate: "2014-03-12" });
    expect(record.excerpt).toContain("used for crafting the [[Tethra Cipher]] and [[Tethra Shield Cipher]]");
    expect(record.excerpt).toContain("ended at 12 PM EDT on Wednesday, March 12, 2014");
    expect(record.excerpt).toContain("|Retired");
    const history = { distribution: record, distributionAnchor: retirement.distributionAnchor, retirement: record,
        retirementAnchor: retirement.retiredUpdate, retirementDate: retirement.retiredDate, sourceName: proof.source };
    expect(auditEvidence(id, [], [record], history)).toEqual([]);
    expect(auditEvidence(id, [], [record], { ...history, retirement: null, retirementAnchor: null, retirementDate: undefined }))
        .toMatchObject([{ code: retiredCode, claimId: null }]);
    expect(resolvePassBRetiredReleaseEvidence({ ...id, displayName: "The Law of Retribution (Nightmare)" }, corpus)).toBeNull();
});

it("validates Cephalite Resonance's retired status without a shipped route", () => {
    const entity = identity("/Lotus/Types/PickUps/Nightwave/CephalonFissureTimePointItem", "Cephalite Resonance");
    const proof = resolvePassBRetiredReleaseEvidence(entity, corpus)!;
    const { record, retirement } = proof;
    expect(record).toMatchObject({ locator: "Nightwave/Series 3#Mechanics", revision: "revid:2815298" });
    expect(record.excerpt).toContain("had a chance to drop 1 [[Cephalite Resonance]]");
    expect(record.excerpt).toContain("ended on January 24, 2021 at 8 p.m ET.");
    expect(retirement.retiredDate).toBe("2021-01-24");
    const history = { distribution: record, distributionAnchor: retirement.distributionAnchor, retirement: record,
        retirementAnchor: retirement.retiredUpdate, retirementDate: retirement.retiredDate, sourceName: proof.source };
    expect(auditEvidence(entity, [], [record], history)).toEqual([]);
    expect(resolvePassBRetiredReleaseEvidence({ ...entity, displayName: "Crystal Cred" }, corpus)).toBeNull();
    const missingClosure = { getPageObservation: () => {
        const page = corpus.getPageObservation("warframe_wiki", "Nightwave/Series 3")!;
        return { ...page, fullAcquisitionSections: page.fullAcquisitionSections.filter(s => s.heading !== "Lead") };
    } };
    expect(resolvePassBRetiredReleaseEvidence(entity, missingClosure)).toBeNull();
});

it("establishes the archived Gradivus blueprint distribution without inventing a route or using the modern Brakk drop", () => {
    const entity = identity("/Lotus/Types/Recipes/Weapons/GrineerHandcannonBlueprint", "Brakk Blueprint");
    const proof = resolvePassBRetiredReleaseEvidence(entity, corpus);
    expect(proof).toMatchObject({ kind: "released", retirement: { distributionAnchor: "The Gradivus Dilemma", retiredUpdate: "The Gradivus Dilemma" },
        record: { locator: "The Gradivus Dilemma#Tier_3", evidenceRole: "historical_only", permanentUrl: corpus.getPageObservation("warframe_wiki", "The Gradivus Dilemma")?.permanentUrl } });
    expect(proof?.record.excerpt).toContain("**{{Weapon|Brakk}} Blueprint (If you did most missions for Corpus)");
    expect(proof?.record.excerpt).toContain("the Lotus gifted them a Brakk blueprint instead");
    expect(proof?.record.excerpt).toContain("{{archived}}{{EventConclude}}");
    expect(proof?.record.excerpt).toContain("through Wednesday, October 30 2013");
    expect(resolvePassBRetiredReleaseEvidence(identity(entity.gamePath + "Modern", entity.displayName), corpus)).toBeNull();
});

it("quotes Ticker's 8-bond Snipetron trade rather than the older 10-bond listing", () => {
    const entity = identity("/Lotus/Types/Recipes/Weapons/SnipetronBlueprint", "Snipetron Blueprint");
    const quote = "The blueprint is available from [[Ticker]] in [[Fortuna]] during the [[Star Days]] event for 8 {{Resource|Advances Debt-Bond}}s.";
    const sourceId = "data:vendor/fortuna/ticker";
    const price = { currencyId: "items:/Lotus/Types/Items/Solaris/DebtTokenD", amount: 8 };
    const source = route(entity, sourceId, { sourceKind: "vendor", availability: "available", chance: fixed(1, "guaranteed"),
        repeatability: "event-limited", context: { vendorId: sourceId, isEvent: true, availabilityWindow: "Star Days" },
        costsDisposition: "known", costs: [price], evidence: [luaRef("Module:Vendors/data", "Module:Vendors/data#Vendors[Star Days].Offerings[11]",
            "Snipetron Blueprint (Blueprint), quantity 1; 10 Advances Debt-Bond"), wikiRef("Snipetron", "Acquisition", quote)] });
    const proof = resolvePassBPinnedRouteEvidence(entity, source, corpus)!;
    expect(proof.records[0]).toMatchObject({ locator: "Snipetron#Acquisition", excerpt: expect.stringContaining(quote) });
    expect(auditClaim(entity, source, [...proof.records], { methodKind: "vendor_purchase", rewardForm: "blueprint",
        sourceName: "Ticker", costs: [{ currency: "Advances Debt-Bond", amount: 8 }] })).toEqual([]);
    expect(resolvePassBPinnedRouteEvidence(entity, { ...source, costs: [{ ...price, amount: 10 }] }, corpus)).toBeNull();
});

it("quotes the Tenno Lab replication price, not the Foundry cost for 100 charges", () => {
    const entity = identity("/Lotus/Types/StoreItems/Consumables/LisetAirSupportHundredBlueprint", "Air Support Charges Blueprint");
    const line = "The reusable blueprints for 100x Air Support Charges can be acquired through research in a [[Dojo]]'s [[Tenno Lab]]\n|blueprint= 15000";
    const sourceId = "data:clan/tenno-lab";
    const price = { currencyId: "currency:credits", amount: 15_000 };
    const source = route(entity, sourceId, { sourceKind: "clan", availability: "available", chance: fixed(1, "guaranteed"),
        rewardAlias: { ...route(entity, sourceId).rewardAlias, value: "100x Air Support Charges Blueprint" },
        context: { vendorId: sourceId, variant: "Replicate after clan research" }, costsDisposition: "known", costs: [price],
        evidence: [wikiRef("Air Support Charges", "100x Blueprint", line), { source: "public-export", dataset: "ExportRecipes.json",
            confidence: "verified", recordPath: entity.gamePath, locator: `ExportRecipes.json#${entity.gamePath}.resultType` }] });
    const proof = resolvePassBPinnedRouteEvidence(entity, source, corpus)!;
    expect(proof.records[0]).toMatchObject({ locator: "Air Support Charges#100x_Blueprint",
        excerpt: expect.stringContaining("100x Air Support Charges Blueprint — 15000 Credits") });
    expect(auditClaim(entity, source, [...proof.records], { methodKind: "other", rewardForm: "blueprint",
        sourceName: "Tenno Lab", costs: [{ currency: "Credits", amount: 15_000 }] })).toEqual([]);
    expect(resolvePassBPinnedRouteEvidence(entity, { ...source, costs: [{ ...price, amount: 40_000 }] }, corpus)).toBeNull();
    const sibling = identity(entity.gamePath.replace("Hundred", ""), entity.displayName);
    expect(resolvePassBPinnedRouteEvidence(sibling, { ...source, rewardItemId: sibling.canonicalId }, corpus)).toBeNull();
});

it("cites a post-capture Grustrag inbox attachment, not an enemy drop roll", () => {
    const entity = identity("/Lotus/Types/Recipes/Components/BrandRemovalBlueprint", "Grustrag Bolt Release Blueprint");
    const page = corpus.getPageObservation("warframe_wiki", "The Grustrag Three")!;
    const source = route(entity, "data:inbox/grustrag-bolt", { sourceKind: "other", availability: "available", chance: fixed(1, "guaranteed"),
        context: { stageLabel: "Lotus inbox on return to the Orbiter after the Grustrag Three attach a Grustrag Bolt" },
        evidence: [{ source: "warframe-wiki", dataset: "Warframe Wiki: The Grustrag Three", confidence: "verified", sourceUrl: `${page.permanentUrl}#Defeat` }] });
    const proof = resolvePassBPinnedRouteEvidence(entity, source, corpus)!;
    expect(proof.records[0]).toMatchObject({ locator: "The Grustrag Three#Defeat", contentSha256: page.sha256,
        excerpt: expect.stringContaining("Attached is a bolt release blueprint, which will automatically apply upon claiming from the Foundry.") });
    expect(proof.records[0]?.excerpt).toContain("Players who do not have a death mark against the Grustrag Three will not prompt them to capture.");
    const claim = { methodKind: "other", rewardForm: "blueprint", sourceName: "The Grustrag Three", chance: 1, chanceBasis: "guaranteed", chanceSemantics: "guaranteed" } as const;
    expect(auditClaim(entity, source, [...proof.records], claim)).toEqual([]);
    expect(resolvePassBPinnedRouteEvidence(entity, { ...source, sourceKind: "enemy" }, corpus)).toBeNull();
    expect(resolvePassBPinnedRouteEvidence(entity, { ...source, context: { stageLabel: "Lotus inbox on return to the Orbiter" } }, corpus)).toBeNull();
    const legacy = { ...source, context: { stageLabel: "Lotus inbox on return to the Orbiter" }, chance: { kind: "conditional", value: 1, semantics: "table-slot",
        condition: "The Grustrag Three capture you and attach a Grustrag Bolt to your Warframe", trigger: { kind: "unknown", reason: "Capture is not an enemy drop." } } } as const;
    const uncorrected = resolvePassBPinnedRouteEvidence(entity, legacy, corpus)!;
    expect(auditClaim(entity, legacy, [...uncorrected.records], { ...claim, chance: null, chanceBasis: null, chanceSemantics: undefined,
        conditionalChance: conditionalClaim(legacy, null) })).toMatchObject([{ code: materialCode }]);
});

describe("pinned historical routes", () => {
    it("pairs Excalibur Prime's actual Founders reward cell with the stated end and not a different Prime", () => {
        const ec = identity("/Lotus/Powersuits/Excalibur/ExcaliburPrime", "Excalibur Prime");
        const source = route(ec, "data:unobtainable/founders");
        expectRetired(ec, source, "{{WF|Excalibur Prime}}", "The Founders program has ended on November 1st 2013.");
        expect(resolvePassBHistoricalEvidence({ ...ec, displayName: "Excalibur Umbra" }, source, corpus)).toBeNull();
    });

    it("quotes Cycuta's named offer without inventing a Prime Access end or reading Varzia as the same sale", () => {
        const syandana = identity("/Lotus/Characters/Tenno/Accessory/Scarves/PrimeScarfD/Cloth/PrimeScarfDItem", "Cycuta Prime Syandana");
        const source = route(syandana, "data:market/prime-access", { id: "route:prime-syandana/f05635cd41be8480b3357ba5",
            context: { variant: "Saryn Prime Access · Accessories", availabilityWindow: "Original Prime Access ended" } });
        expectPriorOnly(syandana, source, "[[Prime Access#Saryn Prime|Saryn Prime Access]]");
        expect(resolvePassBHistoricalEvidence(syandana, { ...source, context: { variant: "Oberon Prime Access · Accessories" } }, corpus)).toBeNull();
        expect(resolvePassBHistoricalEvidence(syandana, { ...source, sourceId: "data:vendor/relay/varzia" }, corpus)).toBeNull();
    });

    it.each([
        ["SolsticeCenturionCape", "Solstice Centuria Syandana", "gift-from-the-lotus", "Holiday Gift from the Lotus alert, December 20, 2019", "December 20, 2019", "ended 2019-12-31", "Tennobaum 2019", "2019-12-31"],
        ["SolsticeGrnBannerScarf", "Solstice Vanquished Banner", "tennobaum", "Tennobaum 2016 community goal", "Tennobaum 2016", "ended 2017-01-31", "Tennobaum 2016", "2017-01-31"],
        ["SolsticeGrnHoodedCape", "Kuva Solstice Cloak", "tennobaum", "Tennobaum 2020 community goal", "Tennobaum 2020", "ended 2020-12-22", "Tennobaum 2020", "2020-12-22"],
        ["SolsticeU17TnoCapeScarf", "Izvara Solstice Syandana", "tennobaum", "Tennobaum 2017 community goal", "Tennobaum 2017", "ended 2017-12-22", "Tennobaum 2017", "2017-12-22"],
        ["TnLargeCapeWSolstice", "Broca Solstice Syandana", "tennobaum", "Tennobaum 2025 inbox, claim deadline February 6, 2026",
            "Tennobaum Rewards will be available to claim from your Inbox from now until February 6", "ended 2026-02-06", "Tennobaum 2025", "2026-02-06"],
    ])("retains Solstice award %s with its own year's official DE closing evidence", (leaf, name, source, window, award, closure, anchor, retiredDate) => {
        const id = identity(scarves + leaf, name);
        const historical = route(id, `data:event/${source}`, { id: "route:solstice-reward/historical",
            context: { isEvent: true, availabilityWindow: window } });
        const proof = expectRetired(id, historical, award, closure);
        expect(proof.retirementAnchor).toBe(anchor);
        expect(proof.retirementDate).toBe(retiredDate);
        expect(auditClaim(id, historical, [proof.distribution, proof.retirement!], { methodKind: "event_reward" }, proof)).toEqual([]);
        expect(resolvePassBHistoricalEvidence(id,
            { ...historical, context: { ...historical.context, availabilityWindow: "Tennobaum 2024 community goal" } }, corpus)).toBeNull();
    });

    it.each([
        ["GenericFishBait", "Peppered Bait", 500],
        ["BothUncommonFishBait", "Twilight Bait", 2_000],
        ["BothRareFishBaitA", "Murkray Bait", 5_000],
        ["NightRareFishBaitA", "Norg Bait", 7_500],
        ["NightRareFishBaitB", "Cuthol Bait", 10_000],
        ["NightLegendaryFishBait", "Glappid Bait", 12_500],
    ])("proves the retired %s sale without treating crafted bait prices as blueprint Standing", (leaf, bait, amount) => {
        const id = identity(`/Lotus/Types/Recipes/Fishing/FishBaits/${leaf}Blueprint`, `${bait} Blueprint`);
        const vendor = "data:vendor/cetus/hai-luk";
        const source = route(id, vendor, { sourceKind: "vendor", context: { vendorId: vendor, availabilityWindow: "Before Update 24.6" },
            quantityMin: null, quantityMax: null, costsDisposition: "unknown" });
        const proof = expectRetired(id, source, "Fisher Hai-Luk sold reusable bait blueprints",
            "Replaced Bait Blueprints with Baits in Fisher Hai-Luk’s Offerings.");
        expect(proof.distribution.excerpt).toContain(`\n| ${bait}\n`);
        expect(proof.retirement).toMatchObject({ locator: "Fishing#Patch_History", permanentUrl: proof.distribution.permanentUrl });
        const claim = { methodKind: "vendor_purchase", rewardForm: "blueprint" } as const;
        const citations = [proof.distribution, proof.retirement!];
        expect(auditClaim(id, source, citations, claim, proof)).toEqual([]);
        const priced = { ...source, costsDisposition: "known" as const, costs: [{ currencyId: "currency:standing/ostron", amount }] };
        const pricedProof = historyFor(id, priced);
        expect(auditClaim(id, priced, [pricedProof.distribution, pricedProof.retirement!], { ...claim, costs: [{ currency: "Ostron Standing", amount }] }, pricedProof))
            .toMatchObject([{ code: materialCode }]);
        expect(resolvePassBHistoricalEvidence(id, { ...source, context: { vendorId: vendor, availabilityWindow: "After Update 24.6" } }, corpus)).toBeNull();
        const consumable = identity(`/Lotus/Types/Game/FishBait/${leaf}Item`, bait);
        expect(resolvePassBHistoricalEvidence(consumable, { ...source, rewardItemId: consumable.canonicalId }, corpus)).toBeNull();
    });

    it.each([
        ["AnglerVisionBlueprint", "Luminous Dye", "*Prior to {{ver|24.6}}, the Luminous Dye can be crafted using a reusable blueprint bought from Fisher Hai-Luk at the cost of {{sc|500}}. Crafting the Luminous Dye will give 10 charges of the item for use. Players who obtained the blueprint prior to its removal will still be able to craft with it:", "obtained the blueprint prior to its removal"],
        ["SoftTouchBlueprint", "Pharoma", "Prior to {{ver|24.6}}, Pharoma was purchasable as a reusable blueprint for {{sc|7,500}} with the following requirements to build:", "Replaced Bait Blueprints with Baits in Fisher Hai-Luk's Offerings"],
    ])("proves the retired %s booster blueprint with Update 24.6 primary evidence", (leaf, title, purchase, retirementText) => {
        const id = identity(`/Lotus/Types/Items/Fish/Eidolon/Boosters/${leaf}`, `${title} Blueprint`);
        const source = route(id, legacy, { sourceKind: "other", quantityMin: null, quantityMax: null, evidence: [wikiRef(title, "Trivia", purchase)] });
        const proof = expectRetired(id, source, purchase, retirementText);
        if (leaf === "SoftTouchBlueprint") {
            expect(proof.retirementAnchor).toBe("Update 24.6");
            expect(proof.retirementDate).toBe("2019-04-04");
        }
        expect(auditClaim(id, source, [proof.distribution, proof.retirement!], { methodKind: "retired_historical", rewardForm: "blueprint" }, proof)).toEqual([]);
        const currentBaitRoute = { ...source, sourceId: "data:vendor/cetus/hai-luk", sourceKind: "vendor" as const };
        expect(resolvePassBHistoricalEvidence(id, currentBaitRoute, corpus)).toBeNull();
    });

    it.each([
        ["Blueprint", "Lavos Blueprint"], ["ChassisBlueprint", "Lavos Chassis Blueprint"],
        ["HelmetBlueprint", "Lavos Neuroptics Blueprint"], ["SystemsBlueprint", "Lavos Systems Blueprint"],
    ])("keeps all distinct Orphix Venom payout tables for %s", (leafSuffix, name) => {
        const id = identity(`${warframeRecipe}Lavos${leafSuffix}`, name);
        for (const [table, rotation, rate, literal, tier] of [
            [1, "C", .0556, "5.56%", "Normal"], [2, "A", .1111, "11.11%", "Endurance"], [3, "C", .0577, "5.77%", "Advanced"],
        ] as const) {
            const source = route(id, "data:key/operation-orphix-venom", { chance: fixed(rate),
                context: { rotation, tableId: `orphix-venom/published-${table}/${rotation}`, isEvent: true,
                    locationLabel: "Operation: Orphix Venom", availabilityWindow: "Historical operation; ended" } });
            const proof = expectRetired(id, source, `Rotation ${rotation} | ${name} —`,
                "the discontinued [[Operation: Orphix Venom]]");
            const { distribution, retirement } = proof;
            expect(retirement).toMatchObject({ provider: "fandom_wiki", locator: "Necramech Deflection#Trivia" });
            expect(auditClaim(id, source, [distribution, retirement!], { rewardForm: "blueprint", stage: `Rotation ${rotation}` }, proof)).toEqual([]);
            expect(distribution.excerpt).toContain(literal);
            expect(distribution.excerpt).toContain(`Module:DropTables/data#["Orphix Venom ${tier}"].Rewards.${rotation}`);
            expect(distribution.excerpt).toContain("January 18, 2021 2:00 PM ET on PC");
            const wrongChance = fixed(table === 1 ? .0577 : .0556);
            expect(resolvePassBHistoricalEvidence(id, { ...source, chance: wrongChance }, corpus)).toBeNull();
            expect(resolvePassBHistoricalEvidence(id, { ...source, context: { ...source.context, locationLabel: "Orphix (Railjack)" } }, corpus)).toBeNull();
            expect(resolvePassBHistoricalEvidence(id,
                { ...source, context: { ...source.context, availabilityWindow: "2022 return" } }, corpus)).toBeNull();
        }
    });

    it.each([
        ["DagathBlueprint", "Dagath Blueprint", "M Prime, Mercury", "M Prime (Mercury)", "01-14", "Alert #1"],
        ["DagathChassisComponent", "Dagath Chassis", "Cinxia, Ceres", "Cinxia (Ceres)", "01-21", "Alert #2"],
        ["DagathHelmetComponent", "Dagath Neuroptics", "Stribog, Void", "Stribog (Void)", "01-28", "Alert #3"],
        ["DagathSystemsComponent", "Dagath Systems", "Elara, Jupiter", "Elara (Jupiter)", "02-04", "Alert #4"],
    ])("uses the exact DE alert date, node, and payout for %s, not its Dojo recipe", (leaf, name, locationLabel, node, start, section) => {
        const id = identity(warframeRecipe + leaf, name);
        const source = route(id, "data:transient/dagath-alerts-2026", { id: "route:dagath-alert-2026/fixture", sourceKind: "mission",
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            context: { variant: "Dagath Alerts 2026", isEvent: true, locationLabel, availabilityWindow: `2026-${start} to 2026-02-18` } });
        const found = expectRetired(id, source, `Node: ${node}\nRewards: ${name} + 10,000 Credits`, "Ended Wed, February 18, 2026 11:00 AM PST.");
        expect(found.distribution).toMatchObject({ provider: "de_official", section, locator: `Dagath Alerts 2026#${section}`,
            permanentUrl: "https://www.warframe.com/en/news/dagath-alerts-2026" });
        expect(found.distribution.excerpt).toContain("February 18 at 2 p.m. ET");
        expect(found.retirementAnchor).toBe("Dagath Alerts 2026");
        expect(found.retirementDate).toBe("2026-02-18");
        expect(found.sourceName).toBe(node);
        expect(historicFailures(id, source, found)).toEqual([]);
        expect(auditClaim(id, source, [found.distribution, found.retirement!], { sourceName: locationLabel }, found))
            .toMatchObject([{ code: materialCode }]);
        expect(resolvePassBHistoricalEvidence(id, { ...source, context: { ...source.context, availabilityWindow: "2026-01-14 to 2026-02-19" } }, corpus)).toBeNull();
        expect(resolvePassBHistoricalEvidence(id, { ...source, context: { ...source.context, locationLabel: "Tyana Pass, Mars" } }, corpus)).toBeNull();
        const impostor = identity(warframeRecipe + `Neighbor/${leaf}`, name);
        expect(resolvePassBHistoricalEvidence(impostor, { ...source, rewardItemId: impostor.canonicalId }, corpus)).toBeNull();
        const recipe = identity(warframeRecipe + "DagathChassisBlueprint", "Dagath Chassis Blueprint");
        expect(resolvePassBHistoricalEvidence(recipe, { ...source, rewardItemId: recipe.canonicalId,
            rewardAlias: { ...source.rewardAlias, value: recipe.displayName } }, corpus)).toBeNull();
    });

    it.each([
        ["calendar-built-retired", "data:activity/1999-calendar", "other", { variant: "Superseded built prize", availabilityWindow: "Before Hotfix 38.5.2" },
            "potential reward from [[1999 Calendar]]", "Changed reward to Omni Forma Blueprint.", "Omni Forma#Patch_History", "Update 38.5"],
        ["intermission-retired", "data:nightwave/intermission-i/rank-14", "nightwave", { rotation: "Rank 14" },
            "Rank 14 - {{sc|140,000}}: {{Resource|Aura Forma}}", "until July 5th, 2019.", "Nightwave/Intermission I#Lead", "Intermission I"],
        ["hostile-mergers-retired", "data:operation/hostile-mergers/mission-3", "event", { variant: "Mission 3", isEvent: true },
            "|Mission 3\n|25-35\n|[[Aura Forma]]", "ran until June 24, 2019.", "Operation: Hostile Mergers#Lead", "Operation: Hostile Mergers"],
    ] as const)("pairs the original built Omni Forma award with its source-specific closure (%s)", (slug, sourceId, sourceKind, context, award, end, locator, anchor) => {
        const entity = identity(item + "FormaAura", "Omni Forma");
        const source = route(entity, sourceId, { id: `route:omni-forma/${slug}`, sourceKind, context, chance: fixed(1, "guaranteed") });
        const proof = expectRetired(entity, source, award, end);
        expect(proof.retirement?.locator).toBe(locator);
        expect(proof.retirementAnchor).toBe(anchor);
        expect(resolvePassBHistoricalEvidence(entity, { ...source, context: {} }, corpus)).toBeNull();
        const blueprint = identity("/Lotus/Types/Recipes/Components/FormaAuraBlueprint", "Omni Forma Blueprint");
        expect(resolvePassBHistoricalEvidence(blueprint, { ...source, rewardItemId: blueprint.canonicalId }, corpus)).toBeNull();
    });

    it("binds the first Wolf Hunt (2019) inbox award to its own archived start and end dates", () => {
        const entity = identity(item + "Alertium", "Nitain Extract");
        const title = "Tactical Alert/Archive";
        const page = corpus.getPageObservation("warframe_wiki", title)!;
        const award = ":''Attached: {{Resource|Nitain Extract}} (10x)''";
        const window = '! style="text-align:center;"|2019-05-10\n! style="text-align:center;"|2019-05-13';
        const pin = { ...wikiRef(title, "Lead", `${award}\n${window}`), locator: `${title}#Lead[tacalert_alert_WolfHunt2019]` };
        const source = route(entity, "data:alert/wolf-hunt-2019-1", { sourceKind: "alert", quantityMin: 10, quantityMax: 10,
            chance: fixed(1, "guaranteed"), repeatability: "one-time", prerequisites: [{ kind: "other", id: "nightwave_rank_5" }],
            context: { stageLabel: "First mission completion inbox", isEvent: true, variant: "Nightwave Rank 5",
                availabilityWindow: "2019-05-10 – 2019-05-13" }, evidence: [pin] });
        const proof = expectRetired(entity, source, award, window);
        expect(proof.retirement).toMatchObject({ locator: pin.locator, permanentUrl: page.permanentUrl, revision: "revid:2815585" });
        expect(proof.retirementDate).toBe("2019-05-13");
        expect(resolvePassBHistoricalEvidence(entity, { ...source, evidence: [{ ...pin, field: pin.field!.replace(award, "A different alert prize") }] }, corpus)).toBeNull();
        expect(resolvePassBHistoricalEvidence(entity, { ...source, context: { ...source.context, stageLabel: "Second mission completion inbox" } }, corpus)).toBeNull();
    });

    it("ties the built Omni Forma rank 26 award to the ended Volume 5, not a different Nightwave season", () => {
        const id = identity(item + "FormaAura", "Omni Forma");
        const source = route(id, "data:nightwave/noras-mix-5/rank-26", { id: "route:omni-forma/noras-mix-retired", context: { rotation: "Rank 26" } });
        const found = expectRetired(id, source, "Rank 26 - {{sc|260,000}}: {{Resource|Aura Forma}}", "ended on May 15th, 2024.");
        expect(found.alias).toBe("Aura Forma");
        expect(found.retirement?.permanentUrl).toBe(found.distribution.permanentUrl);
        expect(resolvePassBHistoricalEvidence(identity("/Lotus/Types/Recipes/Components/FormaAuraBlueprint", "Omni Forma Blueprint"), source, corpus)).toBeNull();
    });

    it.each([
        ["HydroidChassisBlueprint", "Hydroid Chassis Blueprint", "vay-hek-frequency-triangulator", .3872],
        ["HydroidHelmetBlueprint", "Hydroid Neuroptics Blueprint", "vay-hek-frequency-triangulator", .3872],
        ["HydroidSystemsBlueprint", "Hydroid Systems Blueprint", "vay-hek-frequency-triangulator", .2256],
        ["NecroChassisBlueprint", "Nekros Chassis Blueprint", "orokin-derelict-assassinate", .3333],
        ["NecroHelmetBlueprint", "Nekros Neuroptics Blueprint", "orokin-derelict-assassinate", .3333],
        ["NecroSystemsBlueprint", "Nekros Systems Blueprint", "orokin-derelict-assassinate", .3333],
    ] as const)("requires the archival notice for the exact key used to acquire %s", (leaf, name, key, rate) => {
        const id = identity(warframeRecipe + leaf, name);
        const source = route(id, `data:key/${key}`, { chance: fixed(rate), sourceKind: "mission" });
        const found = expectRetired(id, source, `${name} —`, key.startsWith("vay-hek") ? "{{Archived|" : "retired the Derelict Keys");
        expect(found.retirement?.excerpt).toContain(found.distribution.excerpt);
        expect(resolvePassBHistoricalEvidence(id, { ...source, chance: fixed(.01) }, corpus)).toBeNull();
    });

    it("requires the separate J3 Jordas Golem Trial payout, not the unrelated Jordas Precept boss", () => {
        const cell = identity(item + "OrokinCell", "Orokin Cell");
        const source = route(cell, "data:resourcebyavatar/j3-jordas-golem", { chance: conditional(.0258, 1) });
        const found = expectRetired(cell, source, "J3 Jordas Golem | Resource Drop Chance: 100.00%",
            "Removed The Law of Retribution/Nightmare, and The Jordas Verdict Trials.");
        expect(found.retirement).toMatchObject({ provider: "de_patch_notes", permanentUrl: "https://www.warframe.com/en/patch-notes/pc/22-14-0" });
        expect(found.retirement?.excerpt).toContain("The Golem itself, now named the '''J3 Jordas Golem'''");
        expect(resolvePassBHistoricalEvidence(cell, { ...source, sourceId: "data:resourcebyavatar/jordas-golem" }, corpus)).toBeNull();
    });

    it("connects the prior DNA Stabilizer market distribution to the removal from that market", () => {
        const id = identity("/Lotus/Types/Game/KubrowPet/KubrowPetFood", "Dna Stabilizers");
        const source = route(id, legacy, { sourceKind: "other" });
        const found = expectRetired(id, source, "Previously, DNA Stabilizers could be bought from the Market", "this item has been removed from the [[Market]]");
        expect(found.retirement?.permanentUrl).toBe(corpus.getPageObservation("warframe_wiki", "DNA Stabilizer")?.permanentUrl);
    });

    it.each([["Bronze", "Vapor"], ["Silver", "Phase"], ["Gold", "Force"], ["Platinum", "Cosmic"]])("distinguishes the %s Solar Rail regiment from a regular specter", (tier, label) => {
        const id = identity(`/Lotus/Types/Game/SpectreArmies/${tier}SpectreArmy`, `${label} Specter Regiment`);
        const source = route(id, legacy);
        expectRetired(id, source, `The '''${label} Specter Regiment''' is an army`, "{{Archived}}");
        expect(resolvePassBHistoricalEvidence({ ...id, displayName: `${label} Specter` }, source, corpus)).toBeNull();
    });

    it.each([["Large", "Passionate", 100_000], ["Medium", "Faithful", 10_000], ["Small", "Humble", 1000]] as const)(
        "distinguishes retired Void Offering charge and blueprint from %s loot", (size, quality, amount) => {
        const name = `${quality} Void Offering`;
        const built = identity(`/Lotus/Types/Restoratives/Consumable/CreditChip${size}`, name);
        const bp = identity(`/Lotus/Types/StoreItems/Consumables/Restoratives/CreditChip${size}Blueprint`, `${name} Blueprint`);
        const builtSource = route(built, legacy);
        const bpSource = route(bp, legacy);
        const charge = expectRetired(built, builtSource, `The ${name} could be purchased`, "it was discontinued after the event officially ended.");
        expect(charge.sourceName).toBe("Market");
        expect(charge.retirement?.permanentUrl).toBe(charge.distribution.permanentUrl);
        expect(resolvePassBHistoricalEvidence(bp, bpSource, corpus)).toBeNull();
        const market = route(bp, "data:market/credits", { sourceKind: "market",
            context: { availabilityWindow: "Operation: False Profit (retired)" },
            costsDisposition: "known", costs: [{ currencyId: "currency:credits", amount }] });
        const proof = historyFor(bp, market);
        expect(proof.distribution.excerpt).toContain(`${name} (${amount.toLocaleString("en-US")} Credits)`);
        expect(proof.retirement?.excerpt).toContain("as reusable [[blueprints]]");
        expect(proof.distribution.matchedEntityName).toBe(bp.displayName);
        expect(proof.alias).toBeUndefined();
        const evidence = [proof.distribution, proof.retirement!];
        const claim = { methodKind: "vendor_purchase", rewardForm: "blueprint", costs: [{ currency: "Credits", amount }] } as const;
        expect(auditClaim(bp, market, evidence, { ...claim, costs: [...claim.costs] }, proof)).toEqual([]);
        const siblingPrice = amount === 1000 ? 10_000 : 1000;
        expect(auditClaim(bp, market, evidence, { ...claim, costs: [{ currency: "Credits", amount: siblingPrice }] }, proof))
            .toEqual([expect.objectContaining({ code: materialCode })]);
        expect(resolvePassBHistoricalEvidence(bp, { ...market, costs: [{ currencyId: "currency:credits", amount: siblingPrice }] }, corpus)).toBeNull();
    });

    it("binds Tethra's separate prior build and inbox blueprint without a shared article alias", () => {
        const built = identity("/Lotus/Types/Keys/NightmareKeyShipyardsRetrieval", "Tethra Shield Cipher");
        const bp = identity("/Lotus/Types/Keys/NightmareRetrievalKeyBlueprint", "Tethra Shield Cipher Blueprint");
        const cipher = expectRetired(built, route(built, legacy), "is a key introduced during [[Tethra's Doom]]", "|Retired");
        const equipment = corpus.getPageObservation("warframe_wiki", "Equipment")!;
        expect(equipment.fullAcquisitionSections.find(({ heading }) => heading === "Event Gear")?.wikitext).toContain(cipher.retirement!.excerpt);
        expect(cipher.retirement!.excerpt).toContain("[[Tethra Shield Cipher]]");
        const proof = expectRetired(bp, route(bp, legacy), "Tethra Cipher Blueprint I have sent you", "March 12, 2014");
        expect(proof.alias).toBe("Tethra Cipher Blueprint");
        expect(proof.sourceName).toBe("Tethra's Doom");
        expect(resolvePassBHistoricalEvidence(bp, route(bp, "data:key/operation-cryotic-front"), corpus)).toBeNull();
    });

    it("quotes Bombyx's actual St. Jude campaign and verified Tiltify reward closure", () => {
        const id = identity(scarves + "TennoAngleCapeScarf", "Bombyx Syandana");
        const source = route(id, "data:event/level-up-for-st-jude-2026");
        const found = expectRetired(id, source, "Level Up for St. Jude 2026", "This reward is no longer available.");
        expect(found.sourceName).toBe("Level Up for St. Jude 2026");
        expect(found.retirementAnchor).toBe("Level Up for St. Jude 2026");
        expect(found.retirementDate).toBe("2026-09-30");
        expect(historicFailures(id, source, found)).toEqual([]);
    });

    it.each([
        ["NoraInfestedCreds", "Emissary Cred", "October 13th, 2019"],
        ["NoraSeasonThreeCreds", "Crystal Cred", "January 24, 2021"],
        ["NoraIntermissionFiveCreds", "Nora's Mix Vol. 1 Cred", "July 10th, 2022"],
        ["NoraIntermissionSixCreds", "Nora's Mix Vol. 2 Cred", "November 23rd, 2022"],
    ])("matches the exact Nightwave rank currency and its own season's end: %s", (leaf, label, end) => {
        const id = identity(item + leaf, label);
        expectRetired(id, route(id, "data:nightwave/rank-reward"), `${label}`, end);
    });

    it("keeps Nightwave reward cosmetics and event drops associated with their own seasons", () => {
        const sigil = identity(scarves + "DOTD2025MonarchSyandana", "Monarcierro Day Of The Dead Syandana");
        const reson = identity("/Lotus/Types/PickUps/Nightwave/CephalonFissureTimePointItem", "Cephalite Resonance");
        expectRetired(sigil, route(sigil, "data:nightwave/rank-reward", { context: { stageLabel: "Rank 30" } }), "Monarcierro Day of the Dead Syandana", "ended on April 8th, 2026");
        expectRetired(reson, route(reson, "data:nightwave/glassmaker"), "a chance to drop 1 [[Cephalite Resonance]]", "ended on January 24, 2021");
    });

    it("uses the Eight Claw closure only when the same official note names Dominus Aureus", () => {
        const id = identity("/Lotus/Types/Gameplay/DuviriMITW/Resources/DuviriMurmurItemEvent", "Dominus Aureus");
        const source = route(id, legacy);
        const notes = loadPatchlogs();
        const found = historyFor(id, source, notes);
        expect(found.distribution.excerpt).toContain("which will reward 18-22 {{Resource|Dominus Aureus}}");
        expect(found.retirement).toMatchObject({ provider: "de_patch_notes", locator: "patchlogs.json#Update 39: Isleweaver" });
        expect(found.retirement?.excerpt).toContain("Spend your Dominus Aureus on:\nAfter Operation: Eight Claw has ended on July 16th");
        expect(found.retirement?.excerpt).not.toContain("{{Resource|");
        expect(found.retirementDate).toBe("2025-07-16");
        expect(historicFailures(id, source, found)).toEqual([]);

        const unnamed = historyFor(id, source, { ...notes, entries: notes.entries.map((entry) =>
            entry.name === "Update 39: Isleweaver" ? { ...entry, text: entry.text.replaceAll("Dominus Aureus", "the currency") } : entry,
        ) });
        expect(unnamed.retirement).toBeNull();
        expect(historicFailures(id, source, unnamed)).toMatchObject([{ code: retiredCode }]);
    });

    it.each([
        ["Copernics", "copernics", "*Removed from Railjack drop tables."],
        ["Kesslers", "general", "*Removed from drop tables."],
        ["Trachons", "general", "*Removed from drop tables."],
    ])("uses the released Railjack resource %s but not its hidden recipe", (name, family, end) => {
        const res = identity(`/Lotus/Types/Items/RailjackMiscItems/${name}RailjackItem`, name);
        const bp = identity(`/Lotus/Types/Recipes/RailjackResourceRecipes/${name}Blueprint`, `${name} Blueprint`);
        const sourceId = `data:legacy/railjack-resource/${family}`;
        expectRetired(res, route(res, sourceId), `{{Resource|${name}}} were`, end);
        expect(resolvePassBHistoricalEvidence(bp, route(bp, sourceId), corpus)).toBeNull();
    });

    it("ties the exact DE Glassmaker Standing award to the end of the Glassmaker season", () => {
        const id = identity("/Lotus/Types/Items/SyndicateDogTags/NoraGlassmakerDogTag", "Glassmaker Standing");
        const source = route(id, "data:nightwave/glassmaker");
        const found = expectRetired(id, source, "4,500 Glassmaker Standing", "ended on January 24, 2021", loadPatchlogs());
        expect(found.distribution.provider).toBe("de_patch_notes");
        expect(found.retirement?.provider).toBe("warframe_wiki");
        expect(found.retirement?.excerpt).toContain(found.distribution.permanentUrl);
    });

    it("binds each Gargoyle's Cry payout to the official closure, not a sibling Curse or a future schedule", () => {
        const res = "/Lotus/Types/Gameplay/EntratiLab/Resources/";
        const patchlogs = loadPatchlogs();
        for (const [suffix, name, award] of [
            ["CurseItemA", "Curse Of Knowing", "The Fragmented Suzerain will drop the Curse of Knowing."],
            ["CurseItemB", "Curse Of Hearing", "The Fragmented Zelator will drop the Curse of Hearing."],
            ["CurseItemC", "Curse Of Seeing", "The Fragmented Anchorite will drop the Curse of Seeing"],
            ["OctopedeItem", "Grotesque Splinter", "you’ll also acquire Grotesque Splinters."],
        ] as const) {
            const entity = identity(`${res}EntratiEvent${suffix}`, name);
            const source = route(entity, legacy);
            expectRetired(entity, source, award, "Since the Operation concluded on Monday", patchlogs);
            expectPriorOnly(entity, source, award);
            expect(resolvePassBHistoricalEvidence({ ...entity, displayName: "Unrelated event reward" }, source, corpus, patchlogs)).toBeNull();
        }
    });

    it("requires the exact concluded operation, not just a past Volatile Motes award", () => {
        const motes = identity("/Lotus/Types/Gameplay/JadeShadows/Resources/AscensionEventResourceItem", "Volatile Motes");
        const marks = identity("/Lotus/Types/Gameplay/Tau/Resources/TwelveResourceCurrencyItem", "Marks Of Valiance");
        const essence = identity("/Lotus/Types/Items/RelayRebuild/PhaseOneFireElement", "Pyrus Essence");
        expectPriorOnly(motes, route(motes, legacy), "operation variant of [[Brutus]]");
        const perita = route(marks, legacy, { context: { stageLabel: "Operation: Blood of Perita (concluded)", isEvent: true } });
        const proof = expectRetired(marks, perita, "the three [[Perita Rebellion]] game modes", "January 6, 2026 @ 11:30AM ET");
        expect(historicFailures(marks, perita, { ...proof, retirement: { ...proof.retirement!,
            excerpt: proof.retirement!.excerpt.replace("{{EventOver}}", "{{EventOver|platform=PC}}") } })).toMatchObject([{ code: retiredCode }]);
        expect(resolvePassBHistoricalEvidence(marks,
            { ...perita, context: { stageLabel: "Operation: Eight Claw (concluded)", isEvent: true } }, corpus)).toBeNull();
        expectRetired(essence, route(essence, legacy), "by knocking down and capturing [[Pyrus Essence Carrier]]", "{{EventOver}}");
    });

    it.each([
        ["/Lotus/Types/Items/RelayRebuild/PhaseThreeEarthEssence", "Trembera Essence", "Trembera Essence",
            "Defeat enemies or break containers during The Pyrus Project", "Trembera can be gained on either [[Earth]], [[Mercury]], [[Ceres]], or [[Saturn]] by breaking open containers and killing enemies.", null],
        ["/Lotus/Types/Recipes/Components/RelayThermicStrutBlueprint", "Relay Strut Component Blueprint", "Relay Strut Component",
            "Receive Cressa Tal's inbox message", "The Blueprint for the {{PAGENAME}} is attached in a message from Cressa Tal to the player in their inbox and is reusable.", 1],
    ] as const)("quotes the exact Pyrus Project award and last applicable platform window for %s", (path, name, article, stageLabel, award, quantity) => {
        const entity = identity(path, name);
        const event = "The Pyrus Project";
        const lead = corpus.getPageObservation("warframe_wiki", event)!.fullAcquisitionSections.find(s => s.heading === "Lead")!;
        const window = lead.wikitext.split("\n").find(line => line.startsWith("'''The Pyrus Project''' is a limited time event"))!;
        const source = route(entity, "data:events/pyrus-project", { quantityMin: quantity, quantityMax: quantity,
            chance: quantity ? fixed(1, "guaranteed") : { kind: "unknown", reason: "Unpublished drop chance" },
            context: { isEvent: true, stageLabel }, evidence: [wikiRef(article, "Acquisition", award), wikiRef(event, "Lead", window)] });
        const proof = expectRetired(entity, source, award, "active until September 13th, 2018 on PC.");
        expect(proof.distribution.matchedEntityName).toBe(name);
        expect(proof.alias).toBeUndefined();
        expect(proof.retirement?.excerpt).toContain("August 7 to August 21, 2019 on Nintendo Switch.");
        expect(proof.retirement?.locator).toBe(`${event}#Lead`);
        expect(resolvePassBHistoricalEvidence(entity, { ...source, evidence: source.evidence.slice(0, 1) }, corpus)).toBeNull();
        expect(resolvePassBHistoricalEvidence({ ...entity, displayName: "Relay Strut Component" }, source, corpus)).toBeNull();
    });

    it("keeps the exact legacy Relay Strut blueprint form separate from the built component without an alias collision", () => {
        const blueprint = identity("/Lotus/Types/Items/RelayRebuild/PhaseOneClanItemBlueprint", "Relay Strut Component Blueprint");
        const source = route(blueprint, legacy);
        const proof = expectRetired(blueprint, source, "The Blueprint for the {{PAGENAME}} is attached in a message from Cressa Tal", "{{EventOver}}");
        expect(proof.alias).toBeUndefined();
        expect(resolvePassBHistoricalEvidence({ ...blueprint, displayName: "Relay Strut Component" }, source, corpus)).toBeNull();
    });

    it.each([
        ["NoraIntermissionFourCreds", "Nora's Choice Cred"], ["NoraWolfCreds", "Wolf Cred"], ["NoraWolfTwoCreds", "Intermission I Cred"],
    ])("keeps the rank credit %s while declining to rewrite 'lasted until' as a quotation", (leaf, name) => {
        const id = identity(item + leaf, name);
        expectPriorOnly(id, route(id, "data:nightwave/rank-reward"), name);
    });

    it("links the coordinate payout to the ended Rathuum operation, not to regular Arena", () => {
        const coordinates = identity("/Lotus/Types/Items/SyndicateDogTags/KelaEventDogTag", "Rathuum Prisoner Coordinates");
        const source = route(coordinates, legacy, { sourceKind: "other" });
        const proof = expectRetired(coordinates, source, "will be awarded to Tenno who complete the Rathuum", "ended Monday, May 9th, 2016 on PC");
        expect(proof.distribution.permanentUrl).toBe("https://www.warframe.com/en/news/operation-rathuum-0");
        expect(resolvePassBHistoricalEvidence(coordinates, { ...source, sourceId: "data:arena/rathuum" }, corpus)).toBeNull();
    });

    it("uses the named limited Machete Market offer, not the earlier removal or the separate blueprint channel", () => {
        const machete = identity("/Lotus/Weapons/Grineer/Melee/GrineerMachetteAndCleaver/Machete", "Machete");
        const blueprint = identity("/Lotus/Types/Recipes/Weapons/MacheteBlueprint", "Machete Blueprint");
        const context = { availabilityWindow: "May 25–June 1, 2017 only" };
        const weaponRoute = route(machete, "data:market/platinum", { context, sourceKind: "market",
            costs: [{ currencyId: "currency:platinum", amount: 90 }] });
        const blueprintRoute = route(blueprint, "data:market/credits", { context, sourceKind: "market",
            costs: [{ currencyId: "currency:credits", amount: 25000 }] });
        const weaponProof = expectRetired(machete, weaponRoute, "[Rendered price for Machete: 90 Platinum]", "removed from the Market");
        expect(weaponProof.retirementDate).toBe("2017-06-01");
        expect(auditClaim(machete, weaponRoute, [weaponProof.distribution, weaponProof.retirement!], { methodKind: "vendor_purchase", costs: [{ currency: "Platinum", amount: 90 }] }, weaponProof)).toEqual([]);
        const bpProof = expectRetired(blueprint, blueprintRoute, "[Rendered price for Machete Blueprint: 25,000 Credits]", "removed from the Market");
        expect(bpProof.retirementDate).toBe("2017-06-01");
        expect(auditClaim(blueprint, blueprintRoute, [bpProof.distribution, bpProof.retirement!], { methodKind: "vendor_purchase", rewardForm: "blueprint", costs: [{ currency: "Credits", amount: 25000 }] }, bpProof)).toEqual([]);
        expect(resolvePassBHistoricalEvidence(blueprint, { ...blueprintRoute, costs: [{ currencyId: "currency:credits", amount: 90 }] }, corpus)).toBeNull();
        expect(resolvePassBHistoricalEvidence(machete, { ...weaponRoute, costs: [{ currencyId: "currency:credits", amount: 90 }] }, corpus)).toBeNull();
        expect(resolvePassBHistoricalEvidence(blueprint, { ...blueprintRoute, sourceId: weaponRoute.sourceId }, corpus)).toBeNull();
        expect(resolvePassBHistoricalEvidence(machete, { ...weaponRoute, context: { availabilityWindow: "Update 10.4" } }, corpus)).toBeNull();
    });

    it("distinguishes the historic Nezha Market offer from an unrelated recipe or shelved item", () => {
        const nezha = identity(warframeRecipe + "NezhaBlueprint", "Nezha Blueprint");
        const echoes = identity(item + "UmbraEchoes", "Echoes Of Umbra");
        const market = route(nezha, "data:market/credits", { sourceKind: "market", context: { availabilityWindow: "Before Update 19.0" },
            costs: [{ currencyId: "currency:credits", amount: 100000 }] });
        const nezhaProof = expectRetired(nezha, market, "Nezha's main blueprint could be purchased from the [[Market]] for {{cc|100,000}}", "Nezha Parts have moved to the Tenno Lab in player Dojos.");
        expect(nezhaProof.retirementAnchor).toBe("Update 19: The War Within");
        expect(nezhaProof.retirementDate).toBe("2016-11-12");
        expect(auditClaim(nezha, market, [nezhaProof.distribution, nezhaProof.retirement!], { methodKind: "vendor_purchase", rewardForm: "blueprint", costs: [{ currency: "Credits", amount: 100000 }] }, nezhaProof)).toEqual([]);
        expect(resolvePassBHistoricalEvidence(nezha, { ...market, costs: [{ currencyId: "currency:credits", amount: 15000 }] }, corpus)).toBeNull();
        expect(resolvePassBHistoricalEvidence(nezha, { ...market, context: { availabilityWindow: "After Update 19.0" } }, corpus)).toBeNull();
        expect(resolvePassBHistoricalEvidence(echoes, route(echoes, "data:unobtainable/shelved"), corpus)).toBeNull();
    });
});

describe("exact source-scoped quotations", () => {
    it.each([
        ["Complete Dog Days mission 1", "*Mission 1: 10 Pearls", 10],
        ["Complete Dog Days mission 2", "*Mission 2: 20 Pearls", 20],
        ["Complete Dog Days mission 3", "*Mission 3: 30 Pearls", 30],
        ["Complete Dog Days mission 4", "*Mission 4: 30 Pearls + 2 per personal kill + 1 per assisted kill", 30],
        ["Personal kill in Dog Days mission 4", "*Mission 4: 30 Pearls + 2 per personal kill + 1 per assisted kill", 2],
        ["Assisted kill in Dog Days mission 4", "*Mission 4: 30 Pearls + 2 per personal kill + 1 per assisted kill", 1],
    ] as const)("substantiates Dog Days sourceName and exact Nakak Pearls payout for %s", (stageLabel, missionLine, pearls) => {
        const entity = identity(item + "WaterFightBucks", "Nakak Pearls");
        const header = "Missions award '''{{Resource|Nakak Pearl|Nakak Pearls}}''' which can be traded to [[Nakak]] in [[Cetus]] for rewards:";
        const source = route(entity, "data:events/dog-days", { availability: "available", repeatability: "event-limited",
            quantityMin: pearls, quantityMax: pearls, chance: fixed(1, "guaranteed"),
            context: { stageLabel, isEvent: true }, evidence: [wikiRef("Dog Days", "Offerings", `${header}\n${missionLine}`)] });
        const proof = resolvePassBPinnedRouteEvidence(entity, source, corpus)!;
        expect(proof.sourceName).toBe("Dog Days");
        expect(proof.records[0]?.excerpt).toContain("'''Dog Days''' is an annual [[Tactical Alert]] event");
        expect(auditClaim(entity, source, [...proof.records], { methodKind: "event_reward", sourceName: proof.sourceName, availability: "current" })).toEqual([]);
        expect(resolvePassBPinnedRouteEvidence(entity, { ...source, quantityMin: pearls + 1, quantityMax: pearls + 1 }, corpus)).toBeNull();
    });

    it("substantiates Prosecutors sourceName and 100% Javlok Capacitor drop from pinned article", () => {
        const entity = identity(item + "GrnFlameSpearPart", "Javlok Capacitor");
        const field = "*{{Resource|Javlok Capacitor|Javlok Capacitors}} can only be acquired as a drop from [[Guardsman#Variant|Prosecutors]], commonly found in the [[Grineer Shipyard]] tileset, with a 100% drop chance.";
        const source = route(entity, "data:enemy-item/prosecutors", { sourceKind: "enemy", availability: "available",
            chance: fixed(1, "guaranteed"), context: { enemyId: "data:enemy-item/prosecutors" },
            evidence: [wikiRef("Javlok Capacitor", "Acquisition", field)] });
        const proof = resolvePassBPinnedRouteEvidence(entity, source, corpus)!;
        expect(proof.sourceName).toBe("Prosecutors");
        expect(proof.records[0]?.excerpt).toBe(field);
    });
    it("quotes Volt Systems replication, not another Warframe's Systems or the clan research cost", () => {
        const entity = identity(`${warframeRecipe}VOLTSystemsBlueprint`, "Systems Blueprint");
        const source = route(entity, "data:clan/tenno-lab", { sourceKind: "clan", availability: "available",
            context: { vendorId: "data:clan/tenno-lab" }, rewardAlias: { ...route(entity, "data:clan/tenno-lab").rewardAlias, value: "Volt Systems Blueprint" },
            costs: [{ currencyId: "currency:credits", amount: 15_000 }] });
        const proof = resolvePassBMechanicQuote(entity, source, corpus)!;
        expect(proof.record.excerpt).toContain("BPCost = 15000,");
        expect(corpus.getLuaModule("warframe_wiki", "Module:Blueprints/data")?.content).toContain(proof.record.excerpt);
        expect(auditClaim(entity, source, [proof.record], { methodKind: "other", rewardForm: "blueprint",
            costs: [{ currency: "Credits", amount: 15_000 }] }, undefined, [proof.alias!])).toEqual([]);
        expect(resolvePassBMechanicQuote(entity, { ...source, costs: [{ currencyId: "currency:credits", amount: 10_000 }] }, corpus)).toBeNull();
    });
    it("recovers the complete Sigma Mk I recipe behind a clipped citation without borrowing another tier's costs", () => {
        const entity = identity("/Lotus/Weapons/CrewShip/ElectricTether/ElectricTetherCannonTierA", "Vort Mk I");
        const page = corpus.getPageObservation("warframe_wiki", "Vort")!;
        const section = page.fullAcquisitionSections.find(({ heading }) => heading === "Acquisition")!;
        const start = section.wikitext.indexOf("The '''Vort Mk I''' is researched");
        const citation: SourceEvidence = { source: "warframe-wiki", confidence: "verified", dataset: "Warframe Wiki: Vort",
            locator: section.locator, sourceUrl: page.permanentUrl!, sourceRevision: `revid:${page.revid}`, recordKey: page.sha256!,
            field: `${section.wikitext.slice(start, start + 500)}…` };
        const currencies = { "currency:credits": "Credits", gallos: "Gallos Rods", carbides: "Carbides", titanium: "Titanium" } as const;
        const costs = [{ currencyId: "currency:credits", amount: 10_000 }, { currencyId: "gallos", amount: 20 },
            { currencyId: "carbides", amount: 1000 }, { currencyId: "titanium", amount: 300 }];
        const source = route(entity, "data:dojo/dry-dock", { sourceKind: "clan", context: { variant: "Sigma" },
            availability: "available", chance: { kind: "known", semantics: "guaranteed", value: 1 }, costs, evidence: [citation] });
        const currency = (id: string | null) => currencies[id as keyof typeof currencies];
        const proof = resolvePassBPinnedPayout(entity, source, corpus, currency)!;
        expect(section.wikitext).toContain(proof.record.excerpt);
        expect(proof.record.excerpt).toMatch(/\|build2\s*= Carbides\n\|build2amount\s*= 1,000/);
        expect(auditClaim(entity, source, [proof.record], { sourceName: proof.sourceName,
            costs: costs.map(({ currencyId, amount }) => ({ currency: currency(currencyId), amount })) })).toEqual([]);
        const wrong = { ...source, costs: [...costs.slice(0, -1), { currencyId: "titanium", amount: 600 }] };
        expect(resolvePassBPinnedPayout(entity, wrong, corpus, currency)).toBeNull();
        expect(resolvePassBPinnedPayout(entity, { ...source, evidence: [{ ...citation, sourceRevision: "revid:1" }] }, corpus, currency)).toBeNull();
    });

    it("quotes the exact Somachord bundle price, not the adjacent standalone skin", () => {
        const entity = identity("/Lotus/Types/Items/SongItems/SevagothDeluxeSongItem", "Sevagoth's Lullaby");
        const page = corpus.getPageObservation("warframe_wiki", "Somachord/Tones")!;
        const section = page.fullAcquisitionSections.find(({ heading }) => heading === "Other")!;
        const field = section.wikitext.split("\n").find((line) => line.startsWith("| [[Sevagoth Glaukus Skin]] ||"))!;
        const source = route(entity, "data:market/platinum", { sourceKind: "market", availability: "available",
            context: { variant: "Bundle: Sevagoth Glaukus Collection" }, chance: { kind: "known", semantics: "guaranteed", value: 1 },
            costs: [{ currencyId: "currency:platinum", amount: 245 }], evidence: [{ source: "warframe-wiki", confidence: "verified",
                dataset: "Warframe Wiki: Somachord/Tones", locator: section.locator, sourceUrl: page.permanentUrl!,
                sourceRevision: `revid:${page.revid}`, recordKey: page.sha256!, field }] });
        const proof = resolvePassBPinnedPayout(entity, source, corpus, () => "Platinum")!;
        expect(proof.record.excerpt).toContain(field);
        expect(auditClaim(entity, source, [proof.record], { methodKind: "vendor_purchase", sourceName: proof.sourceName,
            costs: [{ currency: "Platinum", amount: 245 }] })).toEqual([]);
        expect(resolvePassBPinnedPayout(entity, { ...source, costs: [{ currencyId: "currency:platinum", amount: 165 }] }, corpus, () => "Platinum")).toBeNull();
    });

    it.each([
        ["NightwaveFablesSongByteSizeItem", "A Byte-Sized Adventure", "A Byte-Sized Adventure"],
        ["NightwaveFablesSongItem", "What Fables Are Made of", "What Fables Are Made Of"],
        ["NightwaveRunningLateSongItem", "Running Late", "Running Late"],
    ])("proves the named Amir Somachord offer for %s without borrowing a sibling price", (leaf, name, title) => {
        const entity = identity(`/Lotus/Types/Items/SongItems/${leaf}`, name);
        const pin = (tone: string) => wikiRef("Somachord/Tones", "Purchased from Vendors",
            `| [[Amir]], [[Höllvania_Central_Mall#Höllvandeim|Höllvandeim]] || [[${tone}]] || {{sc|5,000}} ({{Faction|The Hex}}) || [[Fables & Frontiers]] unlocked`);
        const sourceId = "data:vendor/hollvania/amir";
        const source = route(entity, sourceId, {
            sourceKind: "vendor", availability: "available", chance: fixed(1, "guaranteed"),
            rewardAlias: { ...route(entity, sourceId).rewardAlias, value: title },
            context: { vendorId: sourceId, locationLabel: "Höllvandeim", stageLabel: "Fables & Frontiers unlocked" },
            costs: [{ currencyId: "currency:standing/the-hex", amount: 5000 }], evidence: [pin(title)],
        });
        const resolve = (candidate: AcquisitionRoute = source, item = entity) =>
            resolvePassBPinnedPayout(item, candidate, corpus, () => "The Hex Standing");
        const proof = resolve()!;
        expect(proof.record.excerpt).toContain(source.evidence[0]!.field!);
        expect(proof.record.excerpt).toContain("5,000 The Hex Standing");
        expect(auditClaim(entity, source, [proof.record], { methodKind: "vendor_purchase", availability: "current", rewardForm: "cosmetic",
            sourceName: "Amir", stage: "Fables & Frontiers unlocked", costs: [{ currency: "The Hex Standing", amount: 5000 }] })).toEqual([]);
        const sibling = title === "Running Late" ? "What Fables Are Made Of" : "Running Late";
        expect(resolve({ ...source, evidence: [pin(sibling)] })).toBeNull();
        expect(resolve({ ...source, rewardAlias: { ...source.rewardAlias, value: sibling }, evidence: [pin(sibling)] },
            { ...entity, displayName: sibling })).toBeNull();
        expect(resolve({ ...source, costs: [{ currencyId: "currency:standing/the-hex", amount: 1000 }] })).toBeNull();
        expect(resolve({ ...source, costs: [{ currencyId: "currency:standing/ostron", amount: 5000 }] })).toBeNull();
        expect(resolve({ ...source, context: { ...source.context, stageLabel: "Campaign completed" } })).toBeNull();
    });

    it.each([
        ["Upgrades/Skins/Sigils/BossSigilTeralystBig", "Gantulyst Sigil", "enemymod/eidolon-gantulyst", "Eidolon Gantulyst", 0, 1, .10],
        ["Types/Recipes/Weapons/MortiforShieldAndSwordBlueprint", "Tak & Lug Blueprint", "enemydrop/ghoul-auger-alpha", "Ghoul Auger Alpha", 3, .25, .10],
        ["Upgrades/Skins/Sigils/SigilTankAncient", "Leaping Thrasher Sigil", "resourcebyavatar/deimos-saxum", "Deimos Saxum", 0, 1, .05],
        ["Upgrades/Skins/Sigils/BloodiedSigil", "Bloodshed Sigil", "heist/profit-taker", "Profit-Taker", 0, 1, .03],
        ["Upgrades/Skins/Events/WolfStalkerMask", "Saturn Six Mask", "enemydrop/wolf-of-saturn-six", "Wolf Of Saturn Six", 0, 1, .02],
    ] as const)("quotes the exact source and separate sigil table rolls for %s", (path, name, sourceId, header, row, slot, trigger) => {
        const entity = identity(`/Lotus/${path}`, name);
        const source = route(entity, `data:${sourceId}`, {
            sourceKind: "enemy", chance: conditional(slot, trigger),
            evidence: [{ ...official, dataset: "Digital Extremes published drop tables (SigilByAvatar)",
                recordKey: `Sigil Drops by Source :: ${header} :: row[${row}]` }],
        });
        const evidence = resolvePassBSigilQuote(entity, source, corpus)!;
        expect(evidence.sourceName).toBe(header);
        expect(readQuotedDropChances(evidence.record.excerpt)).toEqual({ trigger, slot });
        expect(auditClaim(entity, source, [evidence.record], { sourceName: header, conditionalChance: conditionalClaim(source, trigger * slot) })).toEqual([]);
        expect(resolvePassBSigilQuote(entity, { ...source, chance: fixed(slot * trigger) }, corpus)).toBeNull();
        expect(resolvePassBSigilQuote(entity, { ...source, chance: conditional(slot, .25) }, corpus)).toBeNull();
    });

    it("quotes both published Bull rolls even when the route labels the encounter", () => {
        const entity = identity("/Lotus/Types/Gameplay/Eidolon/Resources/EidolonFruitItem", "Maprico");
        const tableId = "Sigil Drops by Source :: Tusk Thumper Bull :: row[0]";
        const evidence: SourceEvidence = { ...official, locator: tableId, recordKey: manifest!.sha256!,
            sourceRevision: `sha256:${manifest!.sha256}`, sourceUrl: manifest!.requestedUrl,
            field: "Tusk Thumper Bull | Sigil Drop Chance: 100.00% | Maprico — Uncommon (25.00%)" };
        const source = route(entity, "data:enemydrop/tusk-thumper-bull", { sourceKind: "enemy", chance: conditional(.25, 1),
            context: { tableId, stageLabel: "Defeat Tusk Thumper Bull during daytime" }, evidence: [evidence] });
        const proof = resolvePassBSigilQuote(entity, source, corpus)!;
        expect(proof.record.excerpt).toBe(`Sigil Drops by Source | ${evidence.field}`);
        expect(auditClaim(entity, source, [proof.record], { sourceName: proof.sourceName, conditionalChance: conditionalClaim(source, .25) })).toEqual([]);
        expect(resolvePassBSigilQuote(entity, { ...source, sourceId: "data:enemydrop/narmer-thumper-bull" }, corpus)).toBeNull();
        expect(resolvePassBSigilQuote(entity, { ...source, evidence: [{ ...evidence, recordKey: "0".repeat(64) }] }, corpus)).toBeNull();
    });

    it("binds a Tau offer to the item-specific price and DE-confirmed currency", () => {
        const entity = identity("/Lotus/Types/Items/Titles/HaulersTitle", "Clocked In Honoria");
        const page = corpus.getPageObservation("warframe_wiki", "Vyathan")!;
        const field = "{{SynOfferBox|Honoria.png|Honoria|Clocked In Honoria|50,000|Rank 5: Blockbuster}}";
        const source = route(entity, "data:vendor/tau/vyathan", { sourceKind: "vendor", availability: "available", chance: fixed(1, "guaranteed"),
            costs: [{ currencyId: "currency:standing/fornax-alliance", amount: 50_000 }],
            evidence: [{ source: "warframe-wiki", dataset: "Warframe Wiki: Vyathan", confidence: "verified", locator: "Vyathan#Offerings",
                recordKey: page.sha256!, sourceUrl: page.permanentUrl!, sourceRevision: `revid:${page.revid}`, field }] });
        const notes = loadPatchlogs();
        const proof = resolvePassBPinnedPayout(entity, source, corpus, () => "Fornax Alliance Standing", notes)!;
        expect(proof.record.excerpt).toContain(field);
        expect(proof.record.excerpt).toContain("Vyathan offers the following in exchange for Fornax Alliance Standing:");
        expect(auditClaim(entity, source, [proof.record], { methodKind: "vendor_purchase", sourceName: "Vyathan",
            costs: [{ currency: "Fornax Alliance Standing", amount: 50_000 }] })).toEqual([]);
        expect(resolvePassBPinnedPayout(entity, { ...source, costs: [{ currencyId: "currency:standing/fornax-alliance", amount: 5000 }] },
            corpus, () => "Fornax Alliance Standing", notes)).toBeNull();
    });

    it("proves the Ghoulsaw Grip's replication fee, not the clan research cost or Blade's ingredients", () => {
        const entity = identity("/Lotus/Types/Recipes/Weapons/WeaponParts/GrnGhoulSawHandleBlueprint", "Ghoulsaw Grip Blueprint");
        const refs = [["Module:Blueprints/data", "Blueprints[Ghoulsaw].Parts[Grip].Cost.BPCost"], ["Module:Research/data", "Ghoulsaw Grip"]];
        const evidence: SourceEvidence[] = refs.map(([title, fragment]) => {
            const module = corpus.getLuaModule("warframe_wiki", title!)!;
            return { source: "warframe-wiki", dataset: `Warframe Wiki: ${title}`, confidence: "verified", locator: `${title}#${fragment}`,
                recordKey: module.sha256!, sourceUrl: module.permanentUrl!, sourceRevision: `revid:${module.revid}` };
        });
        const source = route(entity, "data:dojo/bash-lab", { sourceKind: "clan", availability: "available", chance: fixed(1, "guaranteed"),
            context: { variant: "Replicate after clan research" }, evidence, costs: [{ currencyId: "currency:credits", amount: 15_000 }] });
        const proof = resolvePassBMechanicQuote(entity, source, corpus)!;
        expect(proof.record.excerpt).toContain("Kuaka Spinal Claw");
        expect(proof.record.excerpt).not.toContain("Sharrac Teeth");
        expect(auditClaim(entity, source, [proof.record], { methodKind: "vendor_purchase", rewardForm: "blueprint", sourceName: proof.sourceName,
            costs: [{ currency: "Credits", amount: 15_000 }] })).toEqual([]);
        expect(resolvePassBMechanicQuote(entity, { ...source, costs: [{ currencyId: "currency:credits", amount: 10_000 }] }, corpus)).toBeNull();
    });

    it("quotes the Hades entry payment and payout without correcting the retained patch text", () => {
        const entity = identity("/Lotus/Types/Items/Events/AmbulasDataFragment", "Animo Nav Beacon");
        const source = route(entity, "data:node/pluto/hades", {
            sourceKind: "mission", context: { gameMode: "Assassination" }, quantityMin: 3, quantityMax: 3,
            chance: { kind: "known", value: 1, semantics: "guaranteed" }, inputs: [{ itemId: entity.canonicalId, count: 5 }],
        });
        const evidence = resolvePassBMechanicQuote(entity, source, corpus)!;
        expect(evidence.sourceName).toBe("Hades, Pluto");
        const page = corpus.getPageObservation("warframe_wiki", "Ambulas")!;
        for (const quote of evidence.record.excerpt.split("\n")) expect(page.fullAcquisitionSections.some((part) => part.wikitext.includes(quote))).toBe(true);
        expect(auditClaim(entity, source, [evidence.record], {
            sourceName: evidence.sourceName, costs: [{ currency: "Animo Nav Beacon", amount: 5 }],
        })).toEqual([]);
        expect(resolvePassBMechanicQuote(entity, { ...source, inputs: [{ itemId: entity.canonicalId, count: 20 }] }, corpus)).toBeNull();
    });

    it("rejects a legacy Cannon Battery parent once the exact published pools are linked", () => {
        const rows = corpus.getDeDropRows().filter((row) => row.section === "Mod Drops by Source" && row.sourceHeader.includes("Cannon Battery"));
        const materials: OfficialRow[] = [];
        let start = 0;
        for (const [i, row] of rows.entries()) {
            if (row.rowIndex === 0) {
                const fingerprint = modTableFingerprint(materials.slice(start));
                for (; start < i; start++) materials[start]!.tableFingerprint = fingerprint;
            }
            const chance = readQuotedDropChances(quotePassBOfficialRow(row));
            materials.push({ section: row.section, label: row.itemName, chance: chance.slot!, trigger: chance.trigger!,
                sourceId: dataSourceId(["enemy-mod", row.sourceHeader]) });
        }
        const fingerprint = modTableFingerprint(materials.slice(start));
        for (; start < materials.length; start++) materials[start]!.tableFingerprint = fingerprint;
        const raw = JSON.parse(readFileSync("external/warframe-drop-data/raw/enemyModTables.json", "utf8"));
        const linked = new Map(linkOfficialModTables(materials, raw).map((row, index) => [rows[index]!, row]));
        const sourceId = "data:enemymod/cannon-battery";
        const tableId = "enemyModTables/Enemy Mod Drop: Cannon Battery/c1f63667723c1a88594bf98fe2874459";
        for (const [path, name, odds] of [
            ["Abilities/CrewShipThumperAbilityCard", "Shatter Burst", .2529],
            ["Engineering/LavanEngineerMatrix", "Orgone Tuning Matrix", .1106],
            ["Gunnery/ZektiFreeSuperWeaponAmmo", "Artillery Cheap Shot", .0101],
            ["Tactical/BreachRepair", "Breach Quanta", .2529],
            ["Tactical/CrewShipAfterBurnersAbilityCard", "Flow Burn", .1106],
            ["Tactical/FireExtinguish", "Fire Suppression", .2529],
        ] as const) {
            const id = identity(`/Lotus/Upgrades/Mods/Railjack/${path}`, name, "mods");
            const source = route(id, sourceId, { chance: conditional(odds, .15), context: { tableId } });
            expect(resolvePassBSharedModPayout(id, source, rows, (row) => linked.get(row), manifest)).toBeNull();
        }
        for (const name of ["Defensive Fire", "Particle Ram"]) {
            const sibling = identity(`/Lotus/Upgrades/Mods/Railjack/${name}`, name, "mods");
            expect(resolvePassBSharedModPayout(sibling, route(sibling, sourceId, { chance: conditional(.0101, .15), context: { tableId } }),
                rows, (row) => linked.get(row), manifest)).toBeNull();
        }
    });

    it.each([
        ["lt-lech-kril", "Ceres", .04538142, .0201], ["captain-vor", "Ceres", .04538142, .0201],
        ["general-sargas-ruk", "Saturn", .04538142, .0201], ["lephantis", "Deimos", .035542, .01],
    ] as const)("keeps the distinct direct and regional Orokin Cell payouts for %s", (boss, locationLabel, combined, slot) => {
        const id = identity(item + "OrokinCell", "Orokin Cell");
        const source = route(id, `data:resourcebyavatar/${boss}`, { id: "route:regional-boss-resource/sample", chance: conditional(combined, 1), context: { locationLabel } });
        const page = corpus.getPageObservation("warframe_wiki", "Region Resource");
        const rows = [...corpus.findDeDropRowsByItem("Region Resource"), ...corpus.findDeDropRowsByItem("Orokin Cell")];
        const pick = resolvePassBRegionalPayout(id, source, page, rows, manifest)!;
        expect(pick.presentation).toBe("combined-payout");
        expect(pick.slotChance).toBeCloseTo(.9742 * slot, 12);
        expect(readQuotedDropChances(pick.direct!.record.excerpt)).toEqual({ trigger: 1, slot: .0258 });
        expect(auditClaim(id, source, [pick.roll, pick.pool, pick.direct!.record], { sourceName: pick.sourceName,
            conditionalChance: conditionalClaim(source, null) })).toMatchObject([{ code: materialCode }, { code: materialCode }]);
        expect(resolvePassBRegionalPayout(id, { ...source, quantityMax: 2 }, page, rows, manifest)).toBeNull();
    });

    it.each([
        ["polished-storage-container", "Kuva Fortress", .7744, .7588], ["polished-storage-crate", "Kuva Fortress", .7588, .7588],
        ["common-grineer-storage-container", "Sedna", .7744, .3872], ["dusty-storage-crate", "Mars", .7588, .7588],
        ["dusty-storage-container", "Mars", .7744, .7588],
    ] as const)("locates the separate published trigger and exact regional Salvage slot for %s", (container, locationLabel, poolSlot, selection) => {
        const id = identity(item + "Salvage", "Salvage");
        const source = route(id, `data:resourcebyavatar/${container}`, { chance: conditional(selection, .25 * poolSlot), context: { locationLabel }, quantityMin: 75, quantityMax: 150 });
        const page = corpus.getPageObservation("warframe_wiki", "Region Resource");
        const rows = corpus.findDeDropRowsByItem("Region Resource");
        const pick = resolvePassBRegionalPayout(id, source, page, rows, manifest)!;
        expect(pick.presentation).toBe("folded-trigger");
        expect(pick.triggerChance).toBe(.25);
        expect(pick.slotChance).toBeCloseTo(poolSlot * selection, 12);
        expect(pick.effectiveChance).toBeCloseTo(.25 * poolSlot * selection, 12);
        const composed = { ...source, chance: conditional(pick.slotChance, pick.triggerChance) };
        expect(auditClaim(id, composed, [pick.roll, pick.pool], { sourceName: locationLabel,
            conditionalChance: conditionalClaim(composed, pick.effectiveChance) })).toEqual([]);
        expect(resolvePassBRegionalPayout(id, { ...source, quantityMax: 75 }, page, rows, manifest)).toBeNull();
    });

    it.each([
        ["NeuralSensor", "Neural Sensors", "raptor-ns", .5, .1],
        ["Forma", "Forma", "rare-orokin-storage-container", .5, .25],
        ["Forma", "Forma", "rare-orokin-storage-container", 1, 1],
    ] as const)("matches the exact direct resource table roll and quantity for %s (%s, %s, %s, %s)", (leaf, name, sourceId, slot, trigger) => {
        const id = identity(item + leaf, name);
        const source = route(id, `data:resourcebyavatar/${sourceId}`, { chance: conditional(slot, trigger) });
        const candidates = corpus.findDeDropRowsByItem(name);
        const picked = findPassBConditionalDropRow(id, source, candidates)!;
        expect(readQuotedDropChances(quotePassBOfficialRow(picked))).toEqual({ trigger, slot });
        expect(findPassBConditionalDropRow(id, { ...source, chance: conditional(trigger * slot, trigger / 2) }, candidates)).toBeNull();
    });

    it.each([["Blue", "Belric", 0], ["Red", "Rania", 1]] as const)("quotes the %s fragment's deterministic alternating payout without manufacturing chance", (color, name, index) => {
        const id = identity(`${item}LastWishItems/${color}Crystal`, `${name} Crystal Fragment`);
        for (const difficulty of ["Normal", "Steel Path"] as const) {
            const quantity = difficulty === "Normal" ? 5 : 7;
            const source = route(id, "data:node/mars/tyana-pass", { id: `route:tyana-fragment/${index}/remnants-${difficulty.toLowerCase().replace(" ", "-")}`,
                context: { difficulty }, quantityMin: quantity, quantityMax: quantity,
                chance: { kind: "conditional", value: 1, semantics: "independent-roll", condition: `The next alternating fragment reward is ${name} Crystal Fragment.`,
                    trigger: { kind: "unknown", reason: "The awarded type depends on the collection sequence." } } });
            const pick = resolvePassBMechanicQuote(id, source, corpus)!;
            expect(pick.record.excerpt).toContain("Collecting 50 Citrine's Remnants awards 5 fragments (7 on [[The Steel Path]]), cycling between the two types.");
            expect(pick.record.permanentUrl).toBe(corpus.getPageObservation("warframe_wiki", "Mirror Defense")?.permanentUrl);
            expect(auditClaim(id, source, [pick.record], {
                methodKind: "mission_drop", sourceName: pick.sourceName, location: "Tyana Pass, Mars",
                conditionalChance: conditionalClaim(source, null),
            })).toEqual([]);
            expect(auditClaim(id, source, [pick.record], {
                methodKind: "mission_drop", sourceName: pick.sourceName, location: "Tyana Pass, Mars",
                quantityMin: quantity + 1, quantityMax: quantity + 1,
                conditionalChance: conditionalClaim(source, null),
            }).some((f) => f.code === materialCode)).toBe(true);
            expect(resolvePassBMechanicQuote(id, { ...source, quantityMin: 9 }, corpus)).toBeNull();
            expect(resolvePassBMechanicQuote(id, { ...source, id: `route:tyana-fragment/${index}/rotation` }, corpus)).toBeNull();
            expect(resolvePassBMechanicQuote(id, { ...source, chance: fixed(.5) }, corpus)).toBeNull();
        }
    });

    it("cites the exact current Nightwave rank row and its season window, not another rank", () => {
        const id = identity(item + "FormaStance", "Stance Forma");
        const season = "Amir's Shockwave";
        const title = `Nightwave/${season}`;
        const rank = "*''Rank 12 - {{sc|120,000}}: {{Resource|Stance Forma}}''";
        const window = "Amir's Shockwave began on August 12th, 2026.";
        const source = route(id, "data:nightwave/rank-reward", { sourceKind: "nightwave", availability: "available", chance: fixed(1, "guaranteed"),
            context: { variant: season, availabilityWindow: season, isEvent: true, stageLabel: "Rank 12" },
            evidence: [wikiRef(title, "Ranking Rewards", rank), wikiRef(title, "Lead", window)] });
        const proof = resolvePassBPinnedRouteEvidence(id, source, corpus)!;
        expect(proof.records[0]?.excerpt).toContain(`${rank}\n\n[${title}#Lead]\n${window}`);
        expect(auditClaim(id, source, [...proof.records], { stage: "Rank 12", sourceName: proof.sourceName })).toEqual([]);
        expect(resolvePassBPinnedRouteEvidence(id, { ...source, context: { ...source.context, stageLabel: "Rank 13" } }, corpus)).toBeNull();
    });

    it.each([
        ["Gallium", "Gallium", "1-2x", .0201, 1, 2],
        ["Salvage", "Salvage", "75-150x", .7588, 75, 150],
        ["Research/EnergyFragment", "Fieldron Sample", "1x", .1106, 1, 1],
    ] as const)("keeps both the published Mars resource slot and Tyana membership for %s", (leaf, name, amount, chance, min, max) => {
        const id = identity(leaf.startsWith("Research/") ? `/Lotus/Types/Items/${leaf}` : item + leaf, name);
        const page = corpus.getPageObservation("warframe_wiki", "Region Resource")!;
        const cell = page.fullAcquisitionSections.find((s) => s.heading === "Calculated Drop Chances")!.wikitext.split("\n")
            .find((line) => line.startsWith(`| Mars || {{Resource|${name}}} || ${amount} ||`))!;
        const location = '{"Name":"Tyana Pass","Planet":"Mars","Type":"Mirror Defense","InternalName":"SolNode450","Requirements":"Must have [[Heart of Deimos]] completed to access","RegionResources":{"Mars":["Gallium","Morphics","Salvage","Fieldron Sample"]}}';
        const mars = corpus.getPageObservation("warframe_wiki", "Mars")!;
        const access = mars.fullAcquisitionSections.find((s) => s.heading === "Lead")!.wikitext.split("\n").find((line) => line.includes("Mars Junction]] on [[Earth]]"))!;
        const source = route(id, "data:node/mars/tyana-pass", { sourceKind: "mission", availability: "unknown", quantityMin: min, quantityMax: max,
            context: { nodeId: "data:node/mars/tyana-pass", stageLabel: "Regional enemy and container pickups", locationLabel: "Mars", gameMode: "Mirror Defense" },
            chance: { kind: "conditional", value: chance, semantics: "table-slot", condition: "Regional pickup", trigger: { kind: "unknown", reason: "No per-encounter roll is published" } },
            evidence: [wikiRef("Region Resource", "Calculated Drop Chances", cell), luaRef("Module:Missions/data", "Module:Missions/data :: MissionDetails (SolNode450) / RegionResources.Mars", location), wikiRef("Mars", "Lead", access)] });
        const proof = resolvePassBPinnedRouteEvidence(id, source, corpus)!;
        expect(proof.records[0]?.excerpt).toBe(cell);
        expect(proof.records[1]?.excerpt).toContain(location);
        expect(proof.records[1]?.excerpt).toContain(access);
        expect(auditClaim(id, source, [...proof.records], { methodKind: "mission_drop", sourceName: proof.sourceName, conditionalChance: conditionalClaim(source, null) })).toEqual([]);
        expect(auditClaim(id, source, [proof.records[0]!], { methodKind: "mission_drop", sourceName: proof.sourceName, conditionalChance: conditionalClaim(source, null) }))
            .toMatchObject([{ code: materialCode, message: expect.stringContaining('sourceName "Tyana Pass"') }]);
        expect(resolvePassBPinnedRouteEvidence(id, { ...source, evidence: [source.evidence[0]!, source.evidence[2]!] }, corpus)).toBeNull();
    });

    it.each([
        ["DuelistBow", "Nunchasa", "", "", 200], ["DuelistBow", "Nunchasa", "Grip", "Grip", 50],
        ["DuelistBow", "Nunchasa", "LowerLimb", "Lower Limb", 50], ["DuelistBow", "Nunchasa", "UpperLimb", "Upper Limb", 50],
        ["DuelistBow", "Nunchasa", "String", "String", 50], ["DuelistPistols", "Aksondol", "", "", 200],
        ["DuelistPistols", "Aksondol", "Barrel", "Barrel", 30], ["DuelistPistols", "Aksondol", "Link", "Link", 60],
        ["DuelistPistols", "Aksondol", "Receiver", "Receiver", 30],
    ] as const)("cites the full Melica price and the separate vendor gate for %s %s %s", (base, title, part, label, amount) => {
        const id = identity(`/Lotus/Types/Recipes/Weapons/${part ? "WeaponParts/" : ""}${base}${part}Blueprint`, `${title}${label ? ` ${label}` : ""} Blueprint`);
        const page = corpus.getPageObservation("warframe_wiki", title)!;
        const lines = page.fullAcquisitionSections.find((s) => s.heading === "Acquisition")!.wikitext.split("\n");
        const full = lines.filter((line) => line.startsWith(`${title}'s blueprints can be purchased`) || line.startsWith("The main blueprint costs")).join("\n");
        const narin = corpus.getPageObservation("warframe_wiki", "Narin/Main")!;
        const gate = narin.fullAcquisitionSections.find((s) => s.heading === "Lead")!.wikitext.split("\n")
            .find((line) => line.includes("Access to [[Cephalon Melica]]'s wares"))!.replace(/\}\}$/, "");
        const currencyId = "items:/Lotus/Types/Gameplay/Zariman/Resources/EntropicKuvaItem";
        const source = route(id, "data:vendor/zariman/cephalon-melica", { sourceKind: "vendor", availability: "available", chance: fixed(1, "guaranteed"),
            costs: [{ currencyId, amount }], evidence: [wikiRef(title, "Acquisition", full), wikiRef("Narin/Main", "Lead", gate)] });
        const proof = resolvePassBPinnedRouteEvidence(id, source, corpus)!;
        expect(proof.records[0]?.excerpt).toContain(full);
        expect(proof.records[0]?.excerpt).toContain(gate);
        expect(auditClaim(id, source, [...proof.records], { methodKind: "vendor_purchase", sourceName: proof.sourceName, rewardForm: "blueprint",
            costs: [{ currency: "Entropic Kuva", amount }] })).toEqual([]);
        expect(resolvePassBPinnedRouteEvidence(id, { ...source, costs: [{ currencyId, amount: amount === 30 ? 60 : 30 }] }, corpus)).toBeNull();
    });

    it.each([
        ["data:vendor/duviri/acrithis", "Acrithis", 14, "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriDragonDropItem", 20, "Pathos Clamp"],
        ["data:vendor/syndicate/cephalon-simaris", "Cephalon Simaris", 35, "currency:standing/cephalon-simaris", 100_000, "Cephalon Simaris Standing"],
    ] as const)("cites the Companion offer and rejects a Rifle Riven sibling for %s", (sourceId, vendor, row, currencyId, amount, currency) => {
        const id = identity("/Lotus/Upgrades/Mods/Randomized/RawSentinelWeaponRandomMod", "Companion Weapon Riven Mod", "mods");
        const source = route(id, sourceId, { sourceKind: "vendor", availability: "available", chance: fixed(1, "guaranteed"), costs: [{ currencyId, amount }],
            context: { tableId: `wiki-vendors/${encodeURIComponent(vendor)}/${row}` },
            evidence: [luaRef("Module:Vendors/data", `Module:Vendors/data#Vendors[${vendor}].Offerings[${row}]`)] });
        const proof = resolvePassBPinnedRouteEvidence(id, source, corpus)!;
        expect(proof.records[0]?.excerpt).toContain(`"Companion Weapon Riven Mod", "Mod", ${amount}`);
        expect(auditClaim(id, source, [...proof.records], { methodKind: "vendor_purchase", sourceName: proof.sourceName, costs: [{ currency, amount }] })).toEqual([]);
        const rifle = identity("/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare", "Rifle Riven Mod", "mods");
        expect(resolvePassBPinnedRouteEvidence(rifle, { ...source, rewardItemId: rifle.canonicalId }, corpus)).toBeNull();
    });

    it("quotes the Nobilis Signa base and incremental rule, not a fixed Void Surplus table probability", () => {
        const id = identity("/Lotus/Upgrades/Skins/Crowns/KiTeerSignaCrown", "Ki’Teer Nobilis Signa");
        const source = route(id, "data:vendor/baro-ki-teer/void-surplus", { id: "route:void-surplus/nobilis-signa",
            costs: [{ currencyId: "currency:credits", amount: 50_000 }],
            chance: { kind: "conditional", value: .05, semantics: "independent-roll", condition: "Base chance before increases",
                trigger: { kind: "known", value: 1, semantics: "guaranteed" } } });
        const pick = resolvePassBMechanicQuote(id, source, corpus)!;
        expect(pick.record.excerpt).toContain("5% drop rate + 4% per opened Void Surplus");
        expect(pick.alias).toBe("Ki'Teer Nobilis Signa");
        expect(pick.record.provider).toBe("warframe_wiki");
        const signaAliases = pick.alias ? [pick.alias] : [];
        expect(auditClaim(id, source, [pick.record], {
            methodKind: "baro_kiteer", sourceName: pick.sourceName, location: "Baro Ki’Teer, Relay",
            costs: [{ currency: "Credits", amount: 50_000 }],
            conditionalChance: conditionalClaim(source, null),
        }, undefined, signaAliases)).toEqual([]);
        expect(auditClaim(id, source, [pick.record], {
            methodKind: "baro_kiteer", sourceName: pick.sourceName, location: "Baro Ki’Teer, Relay",
            costs: [{ currency: "Credits", amount: 50_000 }],
            conditionalChance: conditionalClaim(source, .05),
        }, undefined, signaAliases).some((f) => f.code === "shipped_chance_value_mismatch")).toBe(true);
        expect(resolvePassBMechanicQuote(id, { ...source, sourceId: "data:baro/void-trader" }, corpus)).toBeNull();
        expect(resolvePassBMechanicQuote(id, { ...source, chance: conditional(.05, 1) }, corpus)).toBeNull();
    });
});
