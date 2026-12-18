import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

const exo = ["exo-butcher", "exo-elite-lancer", "exo-eviscerator", "exo-gokstad-officer", "exo-raider",
    "exo-raider-carver", "exo-raider-eviscerator", "exo-roller-sentry"];
const containers = ["common-corpus-storage-container", "uncommon-corpus-storage-container", "uncommon-grineer-storage-container"];
type Spec = { source: string; label: string; section: string; values: Array<[number, number | undefined]>; reason: string; next: string };
const specs: Spec[] = [
    ...exo.map(slug => ({ source: "data:resourcebyavatar/" + slug, label: "Tellurium", section: "Resource Drops by Source",
        values: [[.0258, .07], [.0258, .01]] as Array<[number, number | undefined]>,
        reason: "The published tables both select Tellurium at 2.58%, but list resource rolls of 7% and 1%. The enemy variant for each roll is not identified.",
        next: "Identify the enemy variant and access conditions for each published resource roll." })),
    ...containers.map(slug => ({ source: "data:resourcebyavatar/" + slug, label: "Nav Coordinate", section: "Resource Drops by Source",
        values: [[.2256, .25], [.2211, .25]] as Array<[number, number | undefined]>,
        reason: "The published tables list 22.56% and 22.11% Nav Coordinate selection after a 25% resource roll. The container variant for each table is not identified.",
        next: "Identify the container variant associated with each published table." })),
    { source: "data:enemydrop/deimos-juggernaut", label: "Pherliac Pods Blueprint", section: "Blueprint/Item Drops by Source",
        values: [[1, .9], [1, .05]],
        reason: "The published tables list 90% and 5%. Hotfix 29.0.7 specifies 5% as the intended chance; the live chance is unverified.",
        next: "Verify the live Deimos Juggernaut blueprint chance against the intended 5% after Hotfix 29.0.7." },
];
const official: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables",
    sourceUrl: "https://www.warframe.com/droptables", field: "Conflicting published source tables", confidence: "verified" };
const patch: SourceEvidence = { source: "official", dataset: "Warframe Hotfix 29.0.7",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/29-0-7", field: "Intended Deimos Juggernaut blueprint chance of 5%", confidence: "verified" };

function validateRows(rows: readonly OfficialRow[]) {
    for (const spec of specs) {
        const actual = rows.filter(r => r.sourceId === spec.source && r.section === spec.section && r.label === spec.label);
        if (actual.length !== spec.values.length || spec.values.some(([chance, trigger]) => actual.filter(r =>
            Math.abs(r.chance - chance) < 1e-8 && r.trigger === trigger).length !== 1))
            throw new Error("Published conflicting tables changed: " + spec.source);
    }
}

const resourceSources = new Set(exo.map(slug => "data:resourcebyavatar/" + slug));
const resourceEvidence: SourceEvidence = { source: "wfcd", dataset: "external/warframe-drop-data/raw/resourceByAvatar.json",
    sourceUrl: "https://github.com/WFCD/warframe-drop-data", field: "Published Tellurium resource table", confidence: "verified" };
const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** The two published rolls are distinct, but their enemy variants remain unidentified.
 * Keep them informational until access can be established. */
function splitResourceRoute(route: AcquisitionRoute): AcquisitionRoute[] {
    return [.01, .07].map(trigger => ({ ...route,
        id: "resource-roll:" + researchFingerprint([route.id, trigger]).slice(0, 24),
        context: { ...route.context, variant: `Published ${trigger * 100}% resource roll, enemy variant unconfirmed` },
        chance: { kind: "conditional", value: .0258, semantics: "table-slot", condition: "Resource table selection",
            trigger: { kind: "known", value: trigger, semantics: "independent-roll" } },
        evidence: [...route.evidence.filter(e => e.field !== "drop chance conflict"), official, resourceEvidence],
    }));
}
export function validateResourceRollTables(raw: unknown) {
    const root = record(raw) ? raw.resourceByAvatar : raw;
    if (!Array.isArray(root)) throw new Error("Missing resource table source");
    for (const slug of exo) {
        const matches = root.filter(record).filter(r => typeof r.source === "string"
            && "data:resourcebyavatar/" + r.source.toLowerCase().replace(/ /g, "-") === "data:resourcebyavatar/" + slug);
        const values = matches.flatMap(r => Array.isArray(r.items) ? r.items.filter(record)
            .filter(item => item.item === "Tellurium").map(item => Number(item.chance)) : []);
        if (matches.length !== 2 || values.length !== 2 || !values.some(v => Math.abs(v - .18) < 1e-8)
            || !values.some(v => Math.abs(v - .03) < 1e-8)) throw new Error("Resource source table changed: " + slug);
    }
}

/** Preserve unidentified conflicting source facts without assigning an unverified variant. */
export function annotateConflictingTables(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], rawResources: unknown): AcquisitionRoute[] {
    validateRows(rows);
    validateResourceRollTables(rawResources);
    const replacements = new Map<string, AcquisitionRoute[]>();
    for (const spec of specs) {
        const matches = routes.filter(r => r.sourceId === spec.source && r.rewardAlias.value === spec.label);
        if (matches.length !== 1 || matches[0]!.chance.kind !== "unknown" || matches[0]!.availability !== "unknown")
            throw new Error("Conflicting route changed: " + spec.source);
        const route = matches[0]!;
        replacements.set(route.id, resourceSources.has(spec.source) ? splitResourceRoute(route) : [{ ...route,
            chance: { kind: "unknown", reasonCode: "unresolved", reason: spec.reason },
            evidence: [...route.evidence.filter(e => e.field !== "drop chance conflict"), official,
                ...(spec.source === "data:enemydrop/deimos-juggernaut" ? [patch] : [])] }]);
    }
    return routes.flatMap(r => replacements.get(r.id) ?? [r]);
}

export function buildConflictingTableReviews(routes: readonly AcquisitionRoute[]) {
    return specs.flatMap(spec => {
        const matches = routes.filter(r => r.sourceId === spec.source && r.rewardAlias.value === spec.label)
            .sort((a, b) => a.id.localeCompare(b.id));
        if (resourceSources.has(spec.source)) {
            const triggers = matches.map(r => r.chance.kind === "conditional" && r.chance.trigger.kind === "known" ? r.chance.trigger.value : null).sort();
            if (JSON.stringify(triggers) !== JSON.stringify([.01, .07]) || matches.some(r => r.availability !== "unknown"
                || !r.context.variant?.includes("unconfirmed") || !r.evidence.some(e => e.field === resourceEvidence.field)))
                throw new Error("Invalid resource roll review: " + spec.source);
        } else if (matches.length !== 1 || matches[0]!.chance.kind !== "unknown" || matches[0]!.chance.reason !== spec.reason
            || matches[0]!.availability !== "unknown" || !matches[0]!.evidence.some(e => e.field === official.field))
            throw new Error("Invalid conflicting table review: " + spec.source);
        return matches.map(route => ({ key: route.rewardItemId + "|" + route.sourceId + "|published-table-conflict|" + route.id,
            itemId: route.rewardItemId, sourceId: route.sourceId, routeIds: [route.id], fingerprint: researchFingerprint([route]),
            scope: "published-table-conflict", status: "in progress", nextAction: spec.next }));
    });
}
export function auditConflictingTables(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], rawResources: unknown) {
    validateRows(rows);
    validateResourceRollTables(rawResources);
    if (buildConflictingTableReviews(routes).length !== 20) throw new Error("Conflicting table review count changed.");
    const juggernaut = routes.find(r => r.sourceId === "data:enemydrop/deimos-juggernaut" && r.rewardAlias.value === "Pherliac Pods Blueprint");
    if (!juggernaut?.evidence.some(e => e.dataset === patch.dataset && e.sourceUrl === patch.sourceUrl))
        throw new Error("Missing Deimos Juggernaut patch evidence.");
}
