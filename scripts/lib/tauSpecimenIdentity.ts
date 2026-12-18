import specimenEvidence from "../data/acquisition-overhaul/tau-specimen-identity.v1.json";
import { TAU_COLEOPTERA_ID, TAU_SPECIMEN_BASE_ID } from "../../src/domain/items/tauSpecimenIdentity";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { PR } from "../../src/domain/ids/prereqIds";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

const sources = ["data:resourcebyavatar/sandstorm-commander", "data:node/perita/basalt",
    "data:node/perita/coral", "data:node/perita/ooid", "data:node/perita/olivine", "data:node/perita/silica"];
const path = (id: string) => id.slice("items:".length);
type Specimen = { uniqueName?: string; name?: string; imageName?: string; description?: string; drops?: unknown[] };

/** The pinned WFCD records repeat the same six drops. The base uses the generic
 * icon while A has the named carrier icon, alongside the B-F named specimens. */
export function validateTauSpecimenSource(raw: unknown) {
    if (!Array.isArray(raw)) throw new Error("Invalid WFCD Misc source.");
    const find = (id: string) => raw.filter((r: Specimen) => r.uniqueName === path(id)) as Specimen[];
    const a = find(TAU_COLEOPTERA_ID), base = find(TAU_SPECIMEN_BASE_ID);
    if (a.length !== 1 || base.length !== 1 || a[0]!.name !== "Coleoptera Lashalus"
        || base[0]!.name !== a[0]!.name || a[0]!.imageName !== "Pbugs-Icons-Carrier.png"
        || base[0]!.imageName !== "BaseBugIcon.png" || !a[0]!.description
        || base[0]!.description !== a[0]!.description || a[0]!.drops?.length !== 6
        || JSON.stringify(a[0]!.drops) !== JSON.stringify(base[0]!.drops)
        || researchFingerprint([a[0], base[0]]) !== specimenEvidence.recordFingerprint
        || specimenEvidence.canonicalId !== TAU_COLEOPTERA_ID || specimenEvidence.aliasId !== TAU_SPECIMEN_BASE_ID)
        throw new Error("Tau specimen upstream identity evidence changed.");
}

const patch: SourceEvidence = { source: "official", dataset: "Warframe Update 45: Tau",
    field: "Rare Specimens from Perita missions and Sandstorm Commanders; Tau quest access",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/45-0-0", confidence: "verified" };
const identity: SourceEvidence = { source: "wfcd", dataset: "WFCD Misc.json Tau specimen projections",
    recordPath: path(TAU_COLEOPTERA_ID), field: "Named carrier icon and six matching reward contexts",
    sourceUrl: specimenEvidence.sourceUrl, confidence: "verified" };
const priorNodes: Record<string, string> = { ooid: "olivine", coral: "ooid", silica: "coral", basalt: "silica" };

export function reconcileTauSpecimen(routes: readonly AcquisitionRoute[]) {
    return routes.map(r => {
        if (r.rewardItemId !== TAU_COLEOPTERA_ID || !sources.includes(r.sourceId)) return r;
        const node = r.sourceId.startsWith("data:node/perita/") ? r.sourceId.split("/").pop()! : null;
        const prior = node ? priorNodes[node] : undefined;
        const title = node ? node.charAt(0).toUpperCase() + node.slice(1) : null;
        return AcquisitionRouteSchema.parse({ ...r, sourceKind: node ? "mission" : "enemy",
            context: node ? { ...r.context, locationLabel: "Perita / " + title,
                tableId: "perita/specimens/" + node + "/" + (r.context.rotation ?? "completion") }
                : { ...r.context, locationLabel: "Perita, Tau", stageLabel: "Defeat Sandstorm Commander" },
            quantityMin: 1, quantityMax: 1, inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "quest", id: PR.TAU_QUEST },
                ...(prior ? [{ kind: "node" as const, id: "node:mr/perita/" + prior }] : [])],
            availability: "available", evidence: [...r.evidence, patch, identity] });
    });
}

export function auditTauSpecimen(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const published = rows.filter(r => r.label === "Coleoptera Lashalus" && sources.includes(r.sourceId));
    const actual = routes.filter(r => r.rewardItemId === TAU_COLEOPTERA_ID && sources.includes(r.sourceId));
    if (published.length !== 6 || actual.length !== 6 || published.some(row => actual.filter(r =>
        r.sourceId === row.sourceId && (r.chance.kind === "known" || r.chance.kind === "conditional")
        && Math.abs(r.chance.value - row.chance) < 1e-9
        && r.quantityMin === 1 && r.quantityMax === 1 && r.availability === "available"
        && r.prerequisites.some(p => p.id === PR.TAU_QUEST)
        && (r.context.rotation ?? "") === (row.rotation ?? "")
        && (row.trigger === undefined || (r.chance.kind === "conditional" && r.chance.trigger.kind === "known"
            && Math.abs(r.chance.trigger.value - row.trigger) < 1e-9))).length !== 1)
        || routes.some(r => r.rewardItemId === TAU_SPECIMEN_BASE_ID))
        throw new Error("Invalid Tau specimen reward routes.");
}

export function buildTauSpecimenReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.rewardItemId === TAU_COLEOPTERA_ID && sources.includes(r.sourceId))
        .sort((a,b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|tau-specimen", itemId: r.rewardItemId, sourceId: r.sourceId,
            routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "tau-specimen-reward", status: "in progress",
            nextAction: "Verify specimen pickups and remaining acquisition alternatives."
        }));
}
