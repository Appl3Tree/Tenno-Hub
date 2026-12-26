import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { PR } from "../../src/domain/ids/prereqIds";
import { researchFingerprint } from "./researchFingerprint";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { hasWikiVendorListingEvidence, wikiVendorTableId } from "../../src/domain/items/wikiVendorOfferFacts";
import type { OfficialRow } from "./officialDropTables";

export const VOID_TRACES = "items:/Lotus/Types/Items/MiscItems/VoidTearDrop";
const aya = "items:/Lotus/Types/Items/MiscItems/SchismKey";
const crowns = ["GreedTokenBlue", "GreedTokenGold", "GreedTokenBlack"].map(s => "items:/Lotus/Types/Items/Tokens/GreedTokens/" + s);
const granum = [
    { source: "data:transient/granum-void", label: "Granum Void", quantity: 5, crown: 0 },
    { source: "data:transient/extended-granum-void", label: "Extended Granum Void", quantity: 10, crown: 1 },
    { source: "data:transient/nightmare-granum-void", label: "Nightmare Granum Void", quantity: 15, crown: 2 },
];
const wiki = (page: string, revision: number, field: string): SourceEvidence => ({
    source: "warframe-wiki", dataset: "Warframe Wiki: " + page, field,
    sourceUrl: "https://wiki.warframe.com/w/" + page.replace(/ /g, "_") + "?oldid=" + revision, confidence: "verified",
});
const patch = (version: string, field: string): SourceEvidence => ({
    source: "official", dataset: "Warframe Update " + version, field,
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/" + version, confidence: "verified",
});
const traceWiki = wiki("Void Traces", 2805256, "Acquisition methods and quantities");
const fissureWiki = wiki("Void Fissure", 2834377, "Dynamic mission access");
const granumWiki = wiki("Granum Void", 2795887, "Crown access and cumulative reward ranks");
const fissurePatch: SourceEvidence = { source: "official", dataset: "Specters of the Rail Hotfix 13",
    field: "Ten Reactant, no relic required, 6–30 Traces", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/18-16-13", confidence: "verified" };

const granumStage = "Reach Rank 1 or higher. The player opening the portal spends one matching Crown; squadmates can enter.";
const methods: ReadonlyArray<{
    key: string; sourceId: string; kind: "mission" | "other" | "vendor"; label: string; stage: string;
    min: number | null; max: number | null; chance: Extract<AcquisitionRoute["chance"], { kind: "known" | "unknown" }>;
    gate: AcquisitionRoute["prerequisites"][number]; evidence: SourceEvidence[];
    inputDisposition: "none" | "partially-known"; costs?: AcquisitionRoute["costs"];
}> = [
    { key: "fissure-reactant", sourceId: "data:activity/void-fissure", kind: "mission", label: "Void Fissures and Void Storms",
        stage: "Collect 10 Reactant and complete the mission. A relic is optional. Base yield before boosters.",
        min: 6, max: 30, chance: { kind: "known", value: 1, semantics: "guaranteed" }, inputDisposition: "none",
        gate: { kind: "other", id: "activity/void-fissure" }, evidence: [traceWiki, fissureWiki, fissurePatch,
            { source: "official", dataset: "Warframe Support: Railjack", field: "Void Storm relic and Reactant mechanics",
                sourceUrl: "https://support.warframe.com/hc/en-us/articles/38820115630093-Railjack", confidence: "verified" }] },
    { key: "squad-selection", sourceId: "data:activity/void-fissure/relic-selection", kind: "mission", label: "Void Fissure squad reward selection",
        stage: "Receive 5 per squadmate choosing the reward from your opened relic, excluding yourself. Up to 15 per selection screen.",
        min: 5, max: 5, chance: { kind: "known", value: 1, semantics: "guaranteed" }, inputDisposition: "partially-known",
        gate: { kind: "other", id: "activity/void-fissure" },
        evidence: [traceWiki, fissureWiki, patch("25-0-0", "Bonus per teammate selecting your relic reward")] },
    { key: "isolation-container", sourceId: "data:container/deimos/isolation-vault", kind: "other", label: "Isolation Vault, Deimos",
        stage: "Break storage containers inside Isolation Vaults. The Trace chance and quantity are unpublished.",
        min: null, max: null, chance: { kind: "unknown", reasonCode: "not-published", reason: "The Wiki lists Void Traces among possible container drops without a rate or quantity." },
        inputDisposition: "none", gate: { kind: "quest", id: PR.HEART_OF_DEIMOS },
        evidence: [wiki("Isolation Vault", 2812335, "Storage container resource list and bounty access"), traceWiki] },
    { key: "varzia-aya", sourceId: "data:vendor/relay/varzia", kind: "vendor", label: "Varzia, Maroo's Bazaar",
        stage: "Exchange 1 Aya for 5 Void Traces.", min: 5, max: 5, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none", gate: { kind: "other", id: PR.HUB_RELAY }, costs: [{ currencyId: aya, amount: 1 }],
        evidence: [wiki("Varzia", 2827183, "Void Traces exchange price and location"),
            patch("32-0-3", "Five Void Traces per Aya"), { source: "official", dataset: "Warframe: Prime Resurgence",
                field: "Current Aya exchange for Void Traces", sourceUrl: "https://www.warframe.com/en/shop/prime/resurgence", confidence: "verified" }] },
];

export function reconcileVoidTraces(routes: readonly AcquisitionRoute[], catalog: Readonly<Record<string, unknown>>,
    official: readonly OfficialRow[]): AcquisitionRoute[] {
    if (![VOID_TRACES, aya, ...crowns].every(id => catalog[id])) throw new Error("Review Void Traces catalog identities.");
    const existing = routes.filter(r => r.rewardItemId === VOID_TRACES);
    if (existing.length !== 3) throw new Error("Review existing Void Traces routes.");
    const result = routes.map(r => {
        if (r.rewardItemId !== VOID_TRACES) return r;
        const g = granum.find(x => x.source === r.sourceId);
        const rows = official.filter(x => x.section === "Dynamic Location Rewards" && x.sourceId === r.sourceId
            && x.label === g?.quantity + "X Void Traces" && x.rotation === "A");
        if (!g || rows.length !== 1 || r.quantityMin !== g.quantity || r.quantityMax !== g.quantity
            || r.chance.kind !== "known" || Math.abs(r.chance.value - rows[0]!.chance) > 1e-9)
            throw new Error("Review Granum Void Trace reward: " + r.sourceId);
        const { rotation: _rotation, ...context } = r.context;
        void _rotation;
        return AcquisitionRouteSchema.parse({ ...r, context: { ...context, locationLabel: g.label, stageLabel: granumStage },
            inputDisposition: "none", inputs: [], costsDisposition: "known", costs: [{ currencyId: crowns[g.crown]!, amount: 1 }],
            prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "quest", id: PR.DEADLOCK_PROTOCOL }],
            availability: "available", evidence: [...r.evidence, granumWiki, traceWiki] });
    });
    for (const m of methods) {
        if (result.some(r => r.rewardItemId === VOID_TRACES && r.sourceId === m.sourceId))
            throw new Error("Duplicate Void Traces source: " + m.sourceId);
        result.push(AcquisitionRouteSchema.parse({ id: "route:void-traces/" + m.key, rewardItemId: VOID_TRACES,
            rewardAlias: { value: "Void Traces", scope: "exact-source", sourceDataset: m.evidence[0]!.dataset,
                rationale: "Documented Void Traces acquisition.", evidence: m.evidence[0] },
            sourceId: m.sourceId, sourceKind: m.kind, context: { locationLabel: m.label, stageLabel: m.stage },
            quantityMin: m.min, quantityMax: m.max, chance: m.chance, inputDisposition: m.inputDisposition,
            inputs: [], costsDisposition: m.costs ? "known" : "none", costs: m.costs ?? [],
            prerequisitesDisposition: "partially-known", prerequisites: [m.gate], availability: "available", evidence: m.evidence }));
    }
    return result;
}

function cites(route: AcquisitionRoute, expected: SourceEvidence): boolean {
    return route.evidence.some(e => e.source === expected.source && e.dataset === expected.dataset
        && e.field === expected.field && e.sourceUrl === expected.sourceUrl && e.confidence === expected.confidence);
}

export function auditVoidTraces(routes: readonly AcquisitionRoute[]) {
    const bySource = new Map<string, AcquisitionRoute | null>();
    for (const route of routes) if (route.rewardItemId === VOID_TRACES)
        bySource.set(route.sourceId, bySource.has(route.sourceId) ? null : route);
    const unique = (sourceId: string) => {
        const route = bySource.get(sourceId);
        if (route === null) throw new Error("Duplicate Void Traces source: " + sourceId);
        if (!route) throw new Error("Missing Void Traces source: " + sourceId);
        return route;
    };
    for (const g of granum) {
        const r = unique(g.source);
        if (r.sourceKind !== "mission" || r.quantityMin !== g.quantity || r.quantityMax !== g.quantity
            || r.chance.kind !== "known" || r.chance.semantics !== "table-slot" || Math.abs(r.chance.value - 0.3333) > 1e-9
            || r.costsDisposition !== "known" || r.costs.length !== 1
            || r.costs[0]?.currencyId !== crowns[g.crown] || r.costs[0]?.amount !== 1 || r.inputDisposition !== "none" || r.inputs.length
            || r.context.tableId !== `transientRewards/${g.label}/A` || r.context.stageLabel !== granumStage || r.context.rotation
            || !r.prerequisites.some(p => p.kind === "quest" && p.id === PR.DEADLOCK_PROTOCOL)
            || !cites(r, granumWiki) || !cites(r, traceWiki)
            || classifyRouteAvailability(r) !== "permanent") throw new Error("Void Traces Granum route changed: " + g.source);
    }
    for (const m of methods) {
        const r = unique(m.sourceId);
        const matchesChance = m.chance.kind === "known"
            ? r.chance.kind === "known" && r.chance.value === m.chance.value && r.chance.semantics === m.chance.semantics
            : r.chance.kind === "unknown" && r.chance.reasonCode === m.chance.reasonCode;
        if (r.sourceKind !== m.kind || r.availability !== "available" || r.context.stageLabel !== m.stage
            || r.quantityMin !== m.min || r.quantityMax !== m.max || !matchesChance
            || r.inputDisposition !== m.inputDisposition || r.inputs.length || r.costsDisposition !== (m.costs ? "known" : "none")
            || r.costs.length !== (m.costs?.length ?? 0) || m.costs?.some((c, i) => r.costs[i]?.currencyId !== c.currencyId || r.costs[i]?.amount !== c.amount)
            || r.prerequisites.length !== 1 || r.prerequisites[0]?.id !== m.gate.id || r.prerequisites[0]?.kind !== m.gate.kind
            || !m.evidence.every(e => cites(r, e)) || classifyRouteAvailability(r) !== (m.kind === "mission" ? "rotational" : "permanent"))
            throw new Error("Void Traces alternative methods changed: " + m.sourceId);
        if (m.key === "varzia-aya" && (r.context.tableId !== wikiVendorTableId("Varzia", 24)
            || !hasWikiVendorListingEvidence(r.evidence, "Varzia", 24)))
            throw new Error("Void Traces Varzia offer is missing its pinned storefront listing.");
    }
    if (bySource.size !== granum.length + methods.length) throw new Error("Void Traces source coverage changed.");
}

export function buildVoidTracesReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.rewardItemId === VOID_TRACES).sort((a,b) => a.sourceId.localeCompare(b.sourceId)).map(r => ({
        key: r.rewardItemId + "|" + r.sourceId, itemId: r.rewardItemId, sourceId: r.sourceId, routeIds: [r.id],
        fingerprint: researchFingerprint([r]), scope: "void-traces-acquisition", status: "in progress",
        nextAction: "Resolve the unpublished Isolation Vault container rate and check remaining alternative methods before certification.",
    }));
}
