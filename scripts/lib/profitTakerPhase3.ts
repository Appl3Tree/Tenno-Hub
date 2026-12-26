import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { PR } from "../../src/domain/ids/prereqIds";
import type { OfficialRow } from "./officialDropTables";
import { loadOnlineAcquisitionCorpus } from "./onlineAcquisitionCorpus";
import { researchFingerprint } from "./researchFingerprint";

export const PROFIT_TAKER_PHASE3 = "data:bounty/solaris/level-40-60-profittaker-phase-3";
const first = "data:bounty/solaris/first-completion";
const repeat = "data:bounty/solaris/subsequent-completions";
const deployerSource = "data:heist/profit-taker/first-clear";
const deployerId = "items:/Lotus/Types/Restoratives/HeavyWeaponSummon";
const specs = [
    ["Gravimag", "items:/Lotus/Types/Items/MiscItems/HeavyWeaponCatalyst", 1, 1],
    ["5X Gyromag Systems", "items:/Lotus/Types/Gameplay/Venus/Resources/CorpusWidgetAItem", 5, .25],
    ["Meso V18 Relic (Radiant)", "items:/Lotus/Types/Game/Projections/T2VoidProjectionKullervoPrimeDPlatinum", 1, .15],
    ["Marked Target", "mods:/Lotus/Upgrades/Mods/Archwing/Rifle/ArchwingRifleStatusChanceAimingMod", 1, .15],
    ["5X Atmo Systems", "items:/Lotus/Types/Gameplay/Venus/Resources/CorpusWidgetBItem", 5, .1],
    ["3X Sola Toroid", "items:/Lotus/Types/Gameplay/Venus/Resources/ArachnoidWraithItem", 3, .125],
    ["Neo C7 Relic (Radiant)", "items:/Lotus/Types/Game/Projections/T3VoidProjectionGyrePrimeCPlatinum", 1, .125],
    ["3X Repeller Systems", "items:/Lotus/Types/Gameplay/Venus/Resources/CorpusWidgetCItem", 3, .075],
    ["Sabot Rounds", "mods:/Lotus/Upgrades/Mods/Archwing/Rifle/ArchwingRiflePunchthroughMod", 1, .0125],
    ["Strain Infection", "mods:/Lotus/Upgrades/Mods/Sets/Strain/MeleeStrainInfectionMod", 1, .0125],
] as const;
const official: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables",
    sourceUrl: "https://www.warframe.com/droptables", field: "Profit-Taker Phase 3 first and subsequent completion rewards", confidence: "verified" };
const heist: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Heist",
    sourceUrl: "https://wiki.warframe.com/w/Heist", field: "Profit-Taker phases and Solaris United rank 5 access", confidence: "verified" };
const patch: SourceEvidence = { source: "official", dataset: "Warframe Update 24.2: Profit-Taker",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/24-2-0", field: "Phase 3 Gravimag one-time reward", confidence: "verified" };

let publishedPhase3Evidence: ReadonlyMap<string, SourceEvidence> | undefined;
function phase3EvidenceByItem(): ReadonlyMap<string, SourceEvidence> {
    if (publishedPhase3Evidence) return publishedPhase3Evidence;
    const corpus = loadOnlineAcquisitionCorpus();
    const snapshot = corpus.getDeManifest()?.dropTables;
    const header = "Level 40 - 60 PROFIT-TAKER - PHASE 3";
    const printed = corpus.getDeDropRows().filter(row => row.section === "Orb Vallis Bounty Rewards"
        && row.sourceHeader === header && row.rotationOrStage === "Final Stage");
    // Both completion tables share a printed header and reset their row indexes.
    if (!snapshot?.sha256 || printed.length !== specs.length || printed[0]?.rawItemCell !== "Gravimag"
        || printed[0].rowIndex !== 0 || printed[1]?.rowIndex !== 0) throw new Error("Pinned DE Profit-Taker Phase 3 table changed.");
    const byItem = new Map<string, SourceEvidence>();
    for (const [label, itemId, quantity, chance] of specs) {
        const index = printed.findIndex(row => row.rawItemCell === label);
        const row = printed[index];
        if (!row || row.quantity !== quantity || row.chanceFraction !== chance || row.rowIndex !== Math.max(0, index - 1)) {
            throw new Error("Review printed DE Profit-Taker Phase 3 reward: " + label);
        }
        const window = index === 0 ? "First Completion" : "Subsequent Completions";
        byItem.set(itemId, {
            ...official,
            recordKey: snapshot.sha256, sourceRevision: `sha256:${snapshot.sha256}`, locator: row.locator,
            field: `${header} | ${window} | Final Stage | ${row.rawItemCell} — ${row.rarityAndChanceCell}`,
            authorityLabel: "DE Official Drop Tables", retrievedAt: snapshot.retrievedAtUtc,
        });
    }
    return publishedPhase3Evidence = byItem;
}

export function profitTakerPhase3Rows(rows: readonly OfficialRow[], catalog: Readonly<Record<string, unknown>>) {
    const found = rows.map((row, index) => ({ row, index })).filter(({ row }) => row.sourceId === first || row.sourceId === repeat);
    if (found.length !== specs.length || !catalog[deployerId]) throw new Error("Profit-Taker completion table changed.");
    for (const [label, id, , chance] of specs) {
        const matches = found.filter(({ row }) => row.sourceId === (label === "Gravimag" ? first : repeat)
            && row.label === label && row.section === "Orb Vallis Bounty Rewards" && row.stage === "Final Stage" && row.chance === chance);
        if (matches.length !== 1 || !catalog[id]) throw new Error("Review Profit-Taker reward: " + label);
    }
    return new Set(found.map(x => x.index));
}

export type ProfitTakerProjection = { removedId: string; itemId: string; fingerprint: string; evidence: SourceEvidence[];
    targetId: string | null; reason: string };

export function reconcileProfitTakerPhase3(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[],
    catalog: Readonly<Record<string, unknown>>, record?: (entry: ProfitTakerProjection) => void) {
    profitTakerPhase3Rows(rows, catalog);
    const printed = phase3EvidenceByItem();
    const replacements = new Map<string, AcquisitionRoute>();
    for (const [label, itemId, quantity, chance] of specs) {
        const stage = label === "Gravimag" ? "First Completion" : "Subsequent Completions";
        const matches = routes.filter(r => r.sourceId === PROFIT_TAKER_PHASE3 && r.rewardItemId === itemId
            && r.context.tableId?.startsWith("solarisBountyRewards/") && r.context.stageLabel === stage);
        const r = matches[0];
        if (matches.length !== 1 || !r || r.chance.kind !== "known" || r.chance.value !== chance)
            throw new Error("Profit-Taker Phase 3 route changed: " + label);
        replacements.set(r.id, AcquisitionRouteSchema.parse({ ...r,
            context: { tableId: r.context.tableId, locationLabel: "Profit-Taker Phase 3, Orb Vallis", stageLabel: stage,
                variant: stage === "First Completion" ? "One-time reward. Unlock Phase 3 by completing Phases 1 and 2."
                    : "Unlock Phase 3 by completing Phases 1 and 2.",
                ...(label.endsWith("(Radiant)") ? { refinement: "radiant" } : {}) },
            quantityMin: quantity, quantityMax: quantity, chance: { kind: "known", value: chance,
                semantics: stage === "First Completion" ? "guaranteed" : "table-slot" },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "syndicate-rank", id: PR.SYNDICATE_SOLARIS_RANK5 }],
            availability: "available", evidence: [...r.evidence, printed.get(itemId)!, official, heist, ...(stage === "First Completion" ? [patch] : [])],
        }));
    }
    const deployers = routes.filter(r => r.sourceId === deployerSource && r.rewardItemId === deployerId);
    const d = deployers[0];
    if (deployers.length !== 1 || !d) throw new Error("Profit-Taker Archgun Deployer route changed.");
    replacements.set(d.id, AcquisitionRouteSchema.parse({ ...d, sourceId: PROFIT_TAKER_PHASE3, sourceKind: "mission",
        context: { locationLabel: "Profit-Taker Phase 3, Orb Vallis", stageLabel: "Inbox after first completion",
            variant: "One-time inbox reward. Unlock Phase 3 by completing Phases 1 and 2." },
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
        prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "syndicate-rank", id: PR.SYNDICATE_SOLARIS_RANK5 }],
        availability: "available", evidence: [...d.evidence, heist, { source: "warframe-wiki", dataset: "Warframe Wiki: Archgun Deployer",
            sourceUrl: "https://wiki.warframe.com/w/Archgun_Deployer", field: "Inbox reward after Phase 3", confidence: "verified" }],
    }));
    const canonicalByItem = new Map([...replacements.values()].map(r => [r.rewardItemId, r]));
    const legacyRelics = new Set([
        "items:/Lotus/Types/Game/Projections/T3VoidProjectionGyrePrimeCBronze",
        "items:/Lotus/Types/Game/Projections/T2VoidProjectionVorunaPrimeCBronze",
    ]);
    const removed = new Set<string>();
    for (const old of routes) {
        if (old.sourceId !== PROFIT_TAKER_PHASE3 || !old.id.startsWith("local-route:")
            || old.chance.kind !== "unknown" || !old.evidence.every(e => e.source === "alecaframe")
            || !old.context.tableId || old.context.stageLabel) continue;
        const category = ["json/Resources.json", "json/Mods.json"].includes(old.context.tableId);
        const relic = old.context.tableId.startsWith("relic-location/") && legacyRelics.has(old.rewardItemId)
            && old.context.refinement === "intact" && old.context.baseRelicId === old.rewardItemId;
        const target = canonicalByItem.get(old.rewardItemId);
        if (!(category && target || relic)) continue;
        removed.add(old.id);
        if (category && target) replacements.set(target.id, { ...target, evidence: [...target.evidence, ...old.evidence] });
        record?.({ removedId: old.id, itemId: old.rewardItemId, fingerprint: researchFingerprint(old),
            evidence: old.evidence, targetId: category && target ? target.id : null,
            reason: relic ? "Legacy intact-relic location projection conflicts with the complete current radiant-only Phase 3 relic slot."
                : "Unscoped category projection duplicates the exact published Phase 3 reward." });
    }
    return routes.filter(r => !removed.has(r.id)).map(r => replacements.get(r.id) ?? r);
}

export function buildProfitTakerPhase3Reviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.sourceId === PROFIT_TAKER_PHASE3 && r.evidence.some(e => e.field === official.field))
        .concat(routes.filter(r => r.sourceId === PROFIT_TAKER_PHASE3 && r.rewardItemId === deployerId))
        .sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + PROFIT_TAKER_PHASE3 + "|phase-3", itemId: r.rewardItemId, sourceId: PROFIT_TAKER_PHASE3,
            routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "profit-taker-phase-3",
            status: "in progress", nextAction: "Verify remaining acquisition methods for this item.",
        }));
}

export function auditProfitTakerPhase3(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], catalog: Readonly<Record<string, unknown>>) {
    profitTakerPhase3Rows(rows, catalog);
    const reviews = buildProfitTakerPhase3Reviews(routes);
    const deployers = routes.filter(r => r.sourceId === PROFIT_TAKER_PHASE3 && r.rewardItemId === deployerId);
    if (reviews.length !== specs.length + 1) throw new Error("Incomplete Profit-Taker Phase 3 reviews.");
    const deployer = deployers[0];
    if (deployers.length !== 1 || !deployer || deployer.sourceKind !== "mission" || deployer.repeatability !== "one-time"
        || deployer.quantityMin !== 1 || deployer.quantityMax !== 1 || deployer.chance.kind !== "known"
        || deployer.chance.value !== 1 || deployer.chance.semantics !== "guaranteed" || deployer.inputs.length || deployer.costs.length
        || deployer.context.stageLabel !== "First completion inbox" || deployer.context.availabilityWindow !== "First completion of Phase 3"
        || !deployer.prerequisites.some(p => p.kind === "syndicate-rank" && p.id === PR.SYNDICATE_SOLARIS_RANK5)
        || !deployer.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
            && e.locator === "Archgun Deployer#Acquisition" && e.sourceRevision === "revid:2818330"
            && e.sourceUrl === "https://wiki.warframe.com/w/Archgun_Deployer?oldid=2818330"
            && e.field === "The Archgun Deployer is obtained from a player's '''Inbox''' after completing the third phase of the [[Profit-Taker Orb]] [[Heist]].")
        || classifyRouteAvailability(deployer) !== "unknown") throw new Error("Invalid Profit-Taker Phase 3 inbox reward.");
    const printed = phase3EvidenceByItem();
    let missingProofs: string[] | undefined;
    for (const [label, id, quantity, chance] of specs) {
        const matches = routes.filter(r => r.sourceId === PROFIT_TAKER_PHASE3 && r.rewardItemId === id
            && r.evidence.some(e => e.field === official.field));
        const r = matches[0];
        const firstCompletion = label === "Gravimag";
        if (matches.length !== 1 || !r || r.quantityMin !== quantity || r.quantityMax !== quantity || r.inputs.length
            || r.costsDisposition !== "none" || r.costs.length || r.chance.kind !== "known" || r.chance.value !== chance
            || r.chance.semantics !== (firstCompletion ? "guaranteed" : "table-slot")
            || r.context.stageLabel !== (firstCompletion ? "First Completion" : "Subsequent Completions")
            || r.repeatability !== (firstCompletion ? "one-time" : "repeatable")
            || r.context.baseRelicId || r.context.refinement !== (label.endsWith("(Radiant)") ? "radiant" : undefined)
            || !r.prerequisites.some(p => p.kind === "syndicate-rank" && p.id === PR.SYNDICATE_SOLARIS_RANK5)
            || classifyRouteAvailability(r) !== (firstCompletion ? "unknown" : "permanent"))
            throw new Error("Invalid Profit-Taker Phase 3 reward: " + label);
        const proof = printed.get(id)!;
        if (!r.evidence.some(e => e.source === "official" && e.confidence === "verified" && e.dataset === proof.dataset
            && e.sourceUrl === proof.sourceUrl && e.recordKey === proof.recordKey && e.sourceRevision === proof.sourceRevision
            && e.locator === proof.locator && e.field === proof.field)) (missingProofs ??= []).push(label);
    }
    if (missingProofs) throw new Error("Missing exact DE Profit-Taker Phase 3 row evidence: " + missingProofs.join(", "));
}
