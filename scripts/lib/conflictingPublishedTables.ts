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
        next: "Obtain controlled live Deimos Juggernaut drop evidence. The official 5% intent conflicts with the 90% table and Wiki bug report; keep the route unverified until resolved." },
];
const official: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables",
    sourceUrl: "https://www.warframe.com/droptables", field: "Conflicting published source tables", confidence: "verified" };
const patch: SourceEvidence = { source: "official", dataset: "Warframe Hotfix 29.0.7",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/29-0-7", field: "Intended Deimos Juggernaut blueprint chance of 5%", confidence: "verified" };

const juggernautWiki: SourceEvidence[] = [
    { source: "warframe-wiki", dataset: "Warframe Wiki: Juggernaut",
        sourceUrl: "https://wiki.warframe.com/w/Juggernaut?oldid=2825458",
        field: "Reports a possible live 90% Deimos Juggernaut blueprint chance", confidence: "verified" },
    { source: "warframe-wiki", dataset: "Warframe Wiki: Pherliac Pod",
        sourceUrl: "https://wiki.warframe.com/w/Pherliac_Pod?oldid=2821190",
        field: "Reports the intended 5% and possible unresolved 90% bug", confidence: "verified" },
];

function validateRows(rows: readonly OfficialRow[]) {
    for (const spec of specs) {
        const actual = rows.filter(r => r.sourceId === spec.source && r.section === spec.section && r.label === spec.label);
        if (actual.length !== spec.values.length || spec.values.some(([chance, trigger]) => actual.filter(r =>
            Math.abs(r.chance - chance) < 1e-8 && r.trigger === trigger).length !== 1))
            throw new Error("Published conflicting tables changed: " + spec.source);
    }
}

const resourceSources = new Set([...exo, ...containers].map(slug => "data:resourcebyavatar/" + slug));
const resourceEvidence: SourceEvidence = { source: "wfcd", dataset: "external/warframe-drop-data/raw/resourceByAvatar.json",
    sourceUrl: "https://github.com/WFCD/warframe-drop-data", field: "Published resource table and selection", confidence: "verified" };
const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** The two published rolls are distinct, but their enemy variants remain unidentified.
 * Keep them informational until access can be established. */
function splitResourceRoute(route: AcquisitionRoute, spec: Spec): AcquisitionRoute[] {
    const isExo = spec.label === "Tellurium";
    return spec.values.map(([value, trigger], index) => {
        if (trigger === undefined) throw new Error("Missing resource trigger: " + spec.source);
        return { ...route,
            id: "resource-roll:" + researchFingerprint(isExo ? [route.id, trigger] : [route.id, trigger, value]).slice(0, 24),
            context: { ...route.context, variant: isExo ? `Published ${trigger * 100}% resource roll, enemy variant unconfirmed`
                : `Published resource table ${index + 1}, container variant unconfirmed` },
            chance: { kind: "conditional", value, semantics: "table-slot", condition: "Resource table selection",
                trigger: { kind: "known", value: trigger, semantics: "independent-roll" } },
            evidence: [...route.evidence.filter(e => e.field !== "drop chance conflict"), official, resourceEvidence],
        };
    });
}
export function validateResourceRollTables(raw: unknown) {
    const root = record(raw) ? raw.resourceByAvatar : raw;
    if (!Array.isArray(root)) throw new Error("Missing resource table source");
    for (const slug of [...exo, ...containers]) {
        const isExo = exo.includes(slug), label = isExo ? "Tellurium" : "Nav Coordinate";
        const matches = root.filter(record).filter(r => typeof r.source === "string"
            && r.source.toLowerCase().replace(/ /g, "-") === slug && Array.isArray(r.items)
            && r.items.some(item => record(item) && item.item === label));
        const values = matches.flatMap(r => Array.isArray(r.items) ? r.items.filter(record)
            .filter(item => item.item === label).map(item => Number(item.chance)) : []);
        const expected = isExo ? [.18, .03] : [5.64, 5.53];
        if (matches.length !== 2 || values.length !== 2 || expected.some(v => !values.some(actual => Math.abs(actual - v) < 1e-8)))
            throw new Error("Resource source table changed: " + slug);
        if (!isExo) {
            const signatures = matches.map(r => (r.items as unknown[]).filter(record)
                .map(item => `${item.item}:${item.chance}`).sort().join("|"));
            if (!signatures.includes("Nav Coordinate:5.64|Region Resource:19.36")
                || !signatures.includes("Nav Coordinate:5.53|Oxium:0.5|Region Resource:18.97"))
                throw new Error("Container distribution changed: " + slug);
        }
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
        replacements.set(route.id, resourceSources.has(spec.source) ? splitResourceRoute(route, spec) : [{ ...route,
            chance: { kind: "unknown", reasonCode: "unresolved", reason: spec.reason },
            evidence: [...route.evidence.filter(e => e.field !== "drop chance conflict"), official,
                ...(spec.source === "data:enemydrop/deimos-juggernaut" ? [patch, ...juggernautWiki] : [])] }]);
    }
    return routes.flatMap(r => replacements.get(r.id) ?? [r]);
}

export function buildConflictingTableReviews(routes: readonly AcquisitionRoute[]) {
    return specs.flatMap(spec => {
        const matches = routes.filter(r => r.sourceId === spec.source && r.rewardAlias.value === spec.label)
            .sort((a, b) => a.id.localeCompare(b.id));
        if (resourceSources.has(spec.source)) {
            const rolls = matches.map(r => r.chance.kind === "conditional" && r.chance.trigger.kind === "known"
                ? [r.chance.value, r.chance.trigger.value] : null).sort((a, b) => (a?.[0] ?? 0) - (b?.[0] ?? 0) || (a?.[1] ?? 0) - (b?.[1] ?? 0));
            const expected = [...spec.values].sort((a, b) => a[0] - b[0] || (a[1] ?? 0) - (b[1] ?? 0));
            if (JSON.stringify(rolls) !== JSON.stringify(expected) || matches.some(r => r.availability !== "unknown"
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
    if (buildConflictingTableReviews(routes).length !== 23) throw new Error("Conflicting table review count changed.");
    const juggernaut = routes.find(r => r.sourceId === "data:enemydrop/deimos-juggernaut" && r.rewardAlias.value === "Pherliac Pods Blueprint");
    if (!juggernaut?.evidence.some(e => e.dataset === patch.dataset && e.sourceUrl === patch.sourceUrl)
        || juggernautWiki.some(expected => !juggernaut.evidence.some(e => e.sourceUrl === expected.sourceUrl)))
        throw new Error("Missing Deimos Juggernaut patch evidence.");
}
