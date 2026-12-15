import { createHash } from "node:crypto";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { dataSourceId, OFFICIAL_DROP_TABLE_URL } from "./normalizedAcquisitionRoutes";

export type OfficialRow = {
    section: string;
    sourceId: string;
    label: string;
    rotation?: string;
    refinement?: AcquisitionRoute["context"]["refinement"];
    stage?: string;
    gameMode?: string;
    isEvent?: boolean;
    chance: number;
    trigger?: number;
};

const clean = (value: string) => value.replace(/<[^>]*>/g, " ")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&(amp|quot|apos|lt|gt|nbsp|#39);/g, (_, n: string) => ({ amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ", "#39": "'" })[n] ?? " ")
    .replace(/\s+/g, " ").trim();
const norm = (value: string) => value.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
const bountyRegions: Record<string, string> = {
    "Cetus Bounty Rewards": "cetus", "Orb Vallis Bounty Rewards": "solaris",
    "Cambion Drift Bounty Rewards": "deimos", "Albrecht's Laboratories Bounty Rewards": "entrati-lab",
    "Hex Bounty Rewards": "hex", "Zariman Bounty Rewards": "zariman",
};

/** Parse only contexts whose identity can be mapped to a normalized source without guessing. */
export function parseOfficialDropTables(html: string): { rows: OfficialRow[]; sections: Record<string, number> } {
    const rows: OfficialRow[] = [];
    const sections: Record<string, number> = {};
    const blocks = /<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>|<table\b[^>]*>([\s\S]*?)<\/table>/gi;
    let section = "";
    for (const block of html.matchAll(blocks)) {
        if (block[1] !== undefined) { section = clean(block[1]).replace(/:\s*$/, ""); continue; }
        let sourceId: string | undefined;
        let rotation: string | undefined;
        let refinement: OfficialRow["refinement"];
        let stage: string | undefined;
        let trigger: number | undefined;
        let gameMode: string | undefined;
        let isEvent: boolean | undefined;
        for (const row of block[2].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
            const cells = [...row[1].matchAll(/<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((cell) => ({ tag: cell[1].toLowerCase(), value: clean(cell[2]) })).filter((cell) => cell.value);
            if (!cells.length) continue;
            if (cells[0].tag === "th") {
                const header = cells.length > 1 && cells[1].tag === "th" ? `${cells[0].value} ${cells[1].value}` : cells[0].value;
                const rot = header.match(/^Rotation\s+([A-Z])$/i);
                if (rot) { rotation = rot[1].toUpperCase(); stage = undefined; continue; }
                if (/^(?:Stage\s+\d+\b.*|Final stage)$/i.test(header)) { stage = header; continue; }
                const chance = header.match(/^(.+?)\s+(?:Mod|Blueprint\/Item|Resource|Additional Item|Sigil|Relic) Drop Chance:\s*([\d.]+)%$/i);
                if (chance) {
                    const kind = ({ "mod": "enemy-mod", "blueprint/item": "enemy-drop", "resource": "resource-by-avatar", "additional item": "additional-item-by-avatar", "sigil": "enemy-drop", "relic": "enemy-drop" } as Record<string, string>)[header.match(/\s+(Mod|Blueprint\/Item|Resource|Additional Item|Sigil|Relic) Drop Chance:/i)![1].toLowerCase()];
                    const expected = ({ "Mod Drops by Source": "enemy-mod", "Blueprint/Item Drops by Source": "enemy-drop", "Resource Drops by Source": "resource-by-avatar", "Additional Item Drops by Source": "additional-item-by-avatar" } as Record<string, string>)[section];
                    sourceId = kind === expected ? dataSourceId([kind, chance[1]]) : undefined;
                    trigger = Number(chance[2]) / 100;
                    continue;
                }
                sourceId = undefined; rotation = undefined; refinement = undefined; stage = undefined; trigger = undefined; gameMode = undefined; isEvent = undefined;
                if (section === "Missions") {
                    const m = header.match(/^(Event:\s*)?([^/]+)\/(.+?)\s+\(([^)]+)\)$/i);
                    if (m) { sourceId = dataSourceId(["node", m[2], m[3]]); gameMode = m[4]; isEvent = Boolean(m[1]); }
                } else if (section === "Relics") {
                    const m = header.match(/^(Lith|Meso|Neo|Axi|Requiem)\s+(\S+)\s+Relic\s+\((Intact|Exceptional|Flawless|Radiant)\)$/i);
                    if (m) { sourceId = dataSourceId(["relic", m[1], m[2]]); refinement = m[3].toLowerCase() as OfficialRow["refinement"]; }
                } else if (section === "Keys") sourceId = dataSourceId(["key", header]);
                else if (section === "Dynamic Location Rewards") sourceId = dataSourceId(["transient", header]);
                else if (section === "Sorties" && header === "Sortie") sourceId = dataSourceId(["sortie"]);
                else if (bountyRegions[section]) sourceId = dataSourceId(["bounty", bountyRegions[section], header]);
                continue;
            }
            if (!sourceId || cells.length !== 2) continue;
            const chance = cells[1].value.match(/\(([\d.]+)%\)\s*$/);
            if (!chance) continue;
            const value = Number(chance[1]) / 100;
            if (!Number.isFinite(value) || value < 0 || value > 1 || (trigger !== undefined && trigger > 1)) continue;
            rows.push({ section, sourceId, label: cells[0].value, chance: value, ...(rotation ? { rotation } : {}), ...(refinement ? { refinement } : {}), ...(stage ? { stage } : {}), ...(gameMode ? { gameMode, isEvent } : {}), ...(trigger !== undefined ? { trigger } : {}) });
            sections[section] = (sections[section] ?? 0) + 1;
        }
    }
    return { rows, sections };
}

export function officialRouteFingerprint(route: AcquisitionRoute): string {
    return createHash("sha256").update(JSON.stringify([route.id, route.rewardItemId, route.sourceId, route.context, route.rewardAlias.value, route.chance, route.quantityMin, route.quantityMax])).digest("hex");
}

type RouteQuantity = { quantityMin: number | null; quantityMax: number | null };
export type OfficialRoutePatch = { id: string; fingerprint: string; previousChance: AcquisitionRoute["chance"]; chance: AcquisitionRoute["chance"]; section: string; quantity?: RouteQuantity; previousQuantity?: RouteQuantity };
export type OfficialRouteVerification = [id: string, fingerprint: string, section: string];

/**
 * Add official mission or bounty rewards only when both the canonical display
 * name and an existing source context identify exactly one target. Relic
 * variants and unregistered sources need their own identity evidence.
 */
export function buildOfficialRouteAdditions(
    routes: AcquisitionRoute[],
    official: OfficialRow[],
    resolveName: (name: string) => { id: string; evidence: AcquisitionRoute["rewardAlias"]["evidence"] } | null,
): AcquisitionRoute[] {
    const bySource = new Map<string, AcquisitionRoute[]>();
    for (const route of routes) {
        const list = bySource.get(route.sourceId) ?? [];
        list.push(route); bySource.set(route.sourceId, list);
    }
    const additions = new Map<string, AcquisitionRoute>();
    const conflicts = new Set<string>();
    for (const row of official) {
        const flatSection = ["Sorties", "Dynamic Location Rewards", "Additional Item Drops by Source"].includes(row.section);
        if (row.section !== "Missions" && !bountyRegions[row.section] && !flatSection) continue;
        const quantityLabel = row.label.match(/^([\d,]+)\s*[xX]\s*(.+)$/);
        const quantity = quantityLabel ? Number(quantityLabel[1]!.replace(/,/g, "")) : null;
        const label = quantityLabel?.[2]?.trim() ?? row.label;
        const identity = resolveName(label);
        if (!identity || (quantity !== null && (!Number.isSafeInteger(quantity) || quantity < 1))) continue;
        const anchors = (bySource.get(row.sourceId) ?? []).filter((route) => {
            const c = route.context;
            if ((c.rotation ?? "") !== (row.rotation ?? "")) return false;
            if (flatSection) return Boolean(c.tableId) && !row.stage && !row.gameMode;
            if (row.section === "Missions") return route.sourceKind === "mission" && c.nodeId
                && norm(c.gameMode ?? "") === norm(row.gameMode ?? "") && (c.isEvent ?? false) === row.isEvent;
            return Boolean(c.bountyTier && row.stage && norm(c.stageLabel ?? "") === norm(row.stage));
        });
        if (!anchors.length || anchors.some((route) => route.rewardItemId === identity.id)) continue;
        const contexts = anchors.map((route) => {
            const c = route.context;
            if (flatSection) return { sourceKind: route.sourceKind, context: c };
            return { sourceKind: route.sourceKind, context: {
                ...(c.nodeId ? { nodeId: c.nodeId } : {}),
                ...(c.gameMode ? { gameMode: c.gameMode } : {}),
                ...(c.isEvent !== undefined ? { isEvent: c.isEvent } : {}),
                ...(c.rotation ? { rotation: c.rotation } : {}),
                ...(c.bountyTier ? { bountyTier: c.bountyTier } : {}),
                ...(c.bountyStage ? { bountyStage: c.bountyStage } : {}),
                ...(c.stageLabel ? { stageLabel: c.stageLabel } : {}),
            } };
        });
        if (new Set(contexts.map((context) => JSON.stringify(context))).size !== 1) continue;
        const { sourceKind, context } = contexts[0]!;
        const id = "official-route:" + createHash("sha256").update(JSON.stringify([row.sourceId, identity.id, context])).digest("hex").slice(0, 24);
        const evidence = { source: "official" as const, dataset: "Digital Extremes published drop tables", recordKey: row.section, sourceUrl: OFFICIAL_DROP_TABLE_URL, confidence: "verified" as const };
        const chance: AcquisitionRoute["chance"] = row.trigger === undefined
            ? { kind: "known", value: row.chance, semantics: "table-slot" }
            : { kind: "conditional", value: row.chance, semantics: "table-slot", condition: "Source drop roll", trigger: { kind: "known", value: row.trigger, semantics: "independent-roll" } };
        const candidate: AcquisitionRoute = {
            id, rewardItemId: identity.id, sourceId: row.sourceId, sourceKind, context,
            rewardAlias: { value: label, scope: "exact-source", sourceDataset: evidence.dataset,
                rationale: "Official reward label matches one canonical display name.", evidence: identity.evidence },
            quantityMin: quantity, quantityMax: quantity, chance, inputDisposition: "unknown", inputs: [],
            costsDisposition: "unknown", costs: [], prerequisitesDisposition: "unknown", prerequisites: [],
            availability: "unknown", evidence: [evidence, identity.evidence],
        };
        const previous = additions.get(id);
        // Conflicting official rows for one context are withheld for review.
        if (previous && JSON.stringify([previous.chance, previous.quantityMin]) !== JSON.stringify([chance, quantity])) {
            additions.delete(id);
            conflicts.add(id);
        } else if (!conflicts.has(id)) additions.set(id, candidate);
    }
    return [...additions.values()].sort((a, b) => a.id.localeCompare(b.id));
}

// WFCD can expose the same enemy table through several named views. A shared
// table key plus identical remaining context proves these are representations
// of one context; different table keys must remain ambiguous.
function sameEnemyTable(candidates: AcquisitionRoute[]): boolean {
    const keys = candidates.map((route) => {
        const table = route.context.tableId?.match(/\/([a-f0-9]{32})(?:\/mods)?$/i)?.[1];
        if (!table || !route.context.enemyId) return null;
        const { tableId: _tableId, ...context } = route.context;
        void _tableId;
        return JSON.stringify([route.rewardItemId, route.sourceId, route.sourceKind, table.toLowerCase(), context]);
    });
    return keys.length > 0 && keys.every((key) => key !== null && key === keys[0]);
}

/** Match by exact source and context before considering labels; ambiguous identities are never patched. */
export function reconcileOfficialDropTables(
    routes: AcquisitionRoute[], official: OfficialRow[], resolveRewardId?: (name: string) => string | null,
) {
    const bySource = new Map<string, AcquisitionRoute[]>();
    for (const route of routes) {
        const list = bySource.get(route.sourceId) ?? [];
        list.push(route); bySource.set(route.sourceId, list);
    }
    const proposals = new Map<string, { route: AcquisitionRoute; chance: AcquisitionRoute["chance"]; quantity?: RouteQuantity; section: string; conflicting: boolean }>();
    const report = { matched: 0, unchangedRoutes: 0, unmatched: 0, ambiguous: 0, correctedRoutes: 0, conflictingOfficialContexts: 0, bySection: {} as Record<string, { matched: number; unmatched: number; ambiguous: number }> };
    const gaps: Array<{ reason: string; row: OfficialRow; candidateIds?: string[] }> = [];
    for (const row of official) {
        const counts = report.bySection[row.section] ??= { matched: 0, unmatched: 0, ambiguous: 0 };
        const sourceRoutes = bySource.get(row.sourceId) ?? [];
        const quantityLabel = row.label.match(/^([\d,]+)\s*[xX]\s*(.+)$/);
        const quantityValue = quantityLabel ? Number(quantityLabel[1]!.replace(/,/g, "")) : 0;
        const explicitQuantity = Number.isSafeInteger(quantityValue) && quantityValue > 0 ? quantityValue : null;
        const rewardId = resolveRewardId?.(quantityLabel?.[2]?.trim() ?? row.label);
        const labelRoutes = sourceRoutes.filter((route) => rewardId ? route.rewardItemId === rewardId
            : norm(route.rewardAlias.value) === norm(row.label)
                || (explicitQuantity !== null && norm(route.rewardAlias.value) === norm(quantityLabel![2]!)));
        const candidates = labelRoutes.filter((route) => {
            const c = route.context;
            if ((c.rotation ?? "") !== (row.rotation ?? "")) return false;
            if (row.refinement && c.refinement !== row.refinement) return false;
            if (row.gameMode && (norm(c.gameMode ?? "") !== norm(row.gameMode) || (c.isEvent ?? false) !== row.isEvent)) return false;
            if (row.stage && norm(c.stageLabel ?? "") !== norm(row.stage)) return false;
            if (!row.stage && c.bountyStage) return false;
            return true;
        });
        if (!candidates.length) {
            report.unmatched++; counts.unmatched++;
            gaps.push({ reason: !sourceRoutes.length ? "source-not-mapped" : !labelRoutes.length ? "reward-label-not-mapped" : "context-mismatch", row });
            continue;
        }
        if (candidates.length !== 1 && !sameEnemyTable(candidates)) {
            report.ambiguous++; counts.ambiguous++;
            gaps.push({ reason: "multiple-route-candidates", row, candidateIds: candidates.map((r) => r.id).sort() });
            continue;
        }
        // Maintainer corrections remain authoritative. Official table percentages are rounded to two decimals.
        if (candidates.some((route) => route.evidence.some((e) => e.source === "maintainer"))) {
            report.ambiguous++; counts.ambiguous++;
            gaps.push({ reason: "maintainer-override", row, candidateIds: candidates.map((route) => route.id).sort() }); continue;
        }
        report.matched++; counts.matched++;
        const next: AcquisitionRoute["chance"] = row.trigger === undefined
            ? { kind: "known", value: row.chance, semantics: "table-slot" }
            : { kind: "conditional", value: row.chance, semantics: "table-slot", condition: "Source drop roll", trigger: { kind: "known", value: row.trigger, semantics: "independent-roll" } };
        for (const route of candidates) {
            const quantity = explicitQuantity !== null && norm(route.rewardAlias.value) === norm(quantityLabel![2]!)
                ? { quantityMin: explicitQuantity, quantityMax: explicitQuantity } : undefined;
            const prior = proposals.get(route.id);
            if (prior) {
                if (JSON.stringify(prior.chance) !== JSON.stringify(next) || JSON.stringify(prior.quantity) !== JSON.stringify(quantity)) prior.conflicting = true;
            } else proposals.set(route.id, { route, chance: next, quantity, section: row.section, conflicting: false });
        }
    }
    const patches: OfficialRoutePatch[] = [];
    const verified: OfficialRouteVerification[] = [];
    for (const { route, chance: next, quantity, section, conflicting } of proposals.values()) {
        if (conflicting) {
            report.conflictingOfficialContexts++;
            gaps.push({ reason: "conflicting-official-rows", row: { section, sourceId: route.sourceId, label: route.rewardAlias.value, chance: next.kind === "known" || next.kind === "conditional" ? next.value : 0 }, candidateIds: [route.id] });
            continue;
        }
        verified.push([route.id, officialRouteFingerprint(route), section]);
        const old = route.chance;
        const quantityChanged = quantity && (route.quantityMin !== quantity.quantityMin || route.quantityMax !== quantity.quantityMax);
        if (!quantityChanged && old.kind === "known" && next.kind === "known" && old.semantics === next.semantics && Math.abs(old.value - next.value) <= 0.00005001) { report.unchangedRoutes++; continue; }
        if (!quantityChanged && old.kind === "conditional" && next.kind === "conditional" && old.trigger.kind === "known" && next.trigger.kind === "known" && Math.abs(old.value - next.value) <= 0.00005001 && Math.abs(old.trigger.value - next.trigger.value) <= 0.00005001) { report.unchangedRoutes++; continue; }
        patches.push({ id: route.id, fingerprint: officialRouteFingerprint(route), previousChance: old, chance: next, section,
            ...(quantityChanged ? { quantity, previousQuantity: { quantityMin: route.quantityMin, quantityMax: route.quantityMax } } : {}) });
        report.correctedRoutes++;
    }
    gaps.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    return { patches: patches.sort((a, b) => a.id.localeCompare(b.id)), verified: verified.sort(([a], [b]) => a.localeCompare(b)), report, gaps };
}

export function applyOfficialDropPatches(routes: AcquisitionRoute[], patches: OfficialRoutePatch[], verified: OfficialRouteVerification[]): AcquisitionRoute[] {
    const byId = new Map(patches.map((p) => [p.id, p]));
    const verifiedById = new Map(verified.map(([id, fingerprint, section]) => [id, { fingerprint, section }]));
    const seen = new Set<string>();
    const result = routes.map((route) => {
        const patch = byId.get(route.id);
        const verification = verifiedById.get(route.id);
        if (!verification) return route;
        if (officialRouteFingerprint(route) !== verification.fingerprint || (patch && patch.fingerprint !== verification.fingerprint)) throw new Error(`Stale official drop verification: ${route.id}`);
        seen.add(route.id);
        return { ...route, ...patch?.quantity, chance: patch?.chance ?? route.chance, evidence: [...route.evidence, { source: "official" as const, dataset: "Digital Extremes published drop tables", recordKey: verification.section, field: patch?.quantity ? "drop chance and quantity" : "drop chance", sourceUrl: OFFICIAL_DROP_TABLE_URL, confidence: "verified" as const }] };
    });
    if (seen.size !== verifiedById.size || patches.some((patch) => !verifiedById.has(patch.id))) throw new Error("Official drop verification references missing routes.");
    return result;
}
