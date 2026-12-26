import { createHash } from "node:crypto";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import missionIdentities from "../../src/data/_generated/acquisition-mission-identities.v1.auto.json";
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
    tableFingerprint?: string;
    sourceTableId?: string;
    suppressedDuplicate?: true;
    /** Row handled by a verified source-specific reconciliation. */
    handledCurated?: true;
    /** Published mutually exclusive mission slots combined for this reward. */
    combinedSlotChances?: number[];
    originalSlotChance?: number;
    /** Distinct bundle sizes in the same cache reward table. */
    cacheQuantity?: number;
};

export type PrintedOfficialTableRange = {
    start: number;
    length: number;
    duplicateOfStart?: number;
    distinctTable?: true;
};

export type OfficialRewardIdentityResolution =
    | { status: "resolved"; id: string }
    | { status: "ambiguous"; candidateIds: string[] }
    | { status: "missing" };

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

type OfficialSourceIdentity = { label: string; prereqIds?: string[] };

export function parseQuantityLabel(label: string): { quantity: number; rewardLabel: string } | null {
    const match = label.trim().match(/^([\d,]+)(?:\s*[xX]\s*|\s+)(.+)$/);
    if (!match) return null;
    const quantity = Number(match[1]!.replace(/,/g, ""));
    const rewardLabel = match[2]!.trim();
    return Number.isSafeInteger(quantity) && quantity > 0 && rewardLabel ? { quantity, rewardLabel } : null;
}

export function sourceKindForOfficialSection(section: string): AcquisitionRoute["sourceKind"] | null {
    if (section === "Missions" || section === "Sorties" || bountyRegions[section]) return "mission";
    if (section === "Mod Drops by Source" || section === "Blueprint/Item Drops by Source"
        || section === "Resource Drops by Source" || section === "Additional Item Drops by Source") return "enemy";
    if (section === "Keys") return "mission";
    if (section === "Dynamic Location Rewards") return "other";
    return null;
}

function officialContextIdentity(route: Pick<AcquisitionRoute, "sourceId" | "sourceKind" | "context">): string {
    const context = route.context;
    return JSON.stringify([route.sourceId, route.sourceKind, {
        nodeId: context.nodeId, enemyId: context.enemyId, vendorId: context.vendorId,
        baseRelicId: context.baseRelicId, refinement: context.refinement, rotation: context.rotation,
        bountyStage: context.bountyStage, bountyTier: context.bountyTier, stageLabel: context.stageLabel,
        gameMode: context.gameMode, isEvent: context.isEvent, difficulty: context.difficulty,
        availabilityWindow: context.availabilityWindow,
        ...(!context.baseRelicId ? { variant: context.variant } : {}),
    }]);
}

export function officialRowContext(row: OfficialRow, source: OfficialSourceIdentity, sourceKind: AcquisitionRoute["sourceKind"]): AcquisitionRoute["context"] | null {
    const context: AcquisitionRoute["context"] = { locationLabel: source.label };
    if (row.section === "Missions") {
        if (!row.sourceId.startsWith("data:node/") || !row.gameMode) return null;
        context.nodeId = row.sourceId;
        context.gameMode = row.gameMode;
        context.isEvent = row.isEvent ?? false;
        if (row.rotation) context.rotation = row.rotation;
        return context;
    }
    if (bountyRegions[row.section]) {
        const tier = source.label.replace(/^[^:]+:\s*/, "").trim();
        if (!tier) return null;
        context.bountyTier = tier;
        if (row.stage) {
            context.stageLabel = row.stage;
            const stageNumber = row.stage.match(/^Stage\s+(\d+)\b/i)?.[1];
            if (stageNumber) context.bountyStage = Number(stageNumber);
        }
        if (row.rotation) context.rotation = row.rotation;
        return context;
    }
    if (sourceKind === "enemy") {
        context.enemyId = row.sourceId;
        context.tableId = row.sourceTableId && row.section === "Mod Drops by Source"
            ? `enemyModTables/${source.label}/${row.sourceTableId}`
            : `official/${row.section}/${row.sourceId}`;
        if (row.rotation) context.rotation = row.rotation;
        if (row.stage) context.stageLabel = row.stage;
        return context;
    }
    if (row.section === "Sorties") {
        context.tableId = "sortieRewards";
        if (row.rotation) context.rotation = row.rotation;
        if (row.stage) context.stageLabel = row.stage;
        return context;
    }
    if (row.section === "Keys") {
        context.tableId = `keyRewards/${row.sourceId}`;
        context.variant = source.label.replace(/^Key Rewards:\s*/i, "").trim() || source.label;
        if (row.rotation) context.rotation = row.rotation;
        if (row.stage) context.stageLabel = row.stage;
        return context;
    }
    if (row.section === "Dynamic Location Rewards") {
        context.tableId = `dynamic-location/${row.sourceId}`;
        context.variant = source.label.replace(/^Transient Reward:\s*/i, "").trim() || source.label;
        if (row.rotation) context.rotation = row.rotation;
        if (row.stage) context.stageLabel = row.stage;
        return context;
    }
    return null;
}

function missionToken(value: string): string {
    return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
        .replace(/[^a-z0-9 ]+/g, "").replace(/\s+/g, "-").replace(/^-+|-+$/g, "");
}

function officialMissionSourceId(region: string, node: string, gameMode: string, isEvent: boolean): string | null {
    const base = `data:node/${missionToken(region)}/${missionToken(node)}`;
    const suffix = missionToken(gameMode);
    const candidates = [...new Set([base, `${base}-${suffix}`])];
    const byNode = missionIdentities.byNode as unknown as Record<string, Array<[string, boolean]>>;
    const matches = candidates.filter((sourceId) => (byNode[sourceId] ?? []).some(([mode, event]) =>
        mode.toLowerCase() === gameMode.trim().toLowerCase() && event === isEvent));
    return matches.length === 1 ? matches[0]! : null;
}

/** Canonicalize mission IDs already present in the checked-in parsed snapshot. */
export function normalizeOfficialMissionRows(rows: OfficialRow[]): OfficialRow[] {
    const byNode = missionIdentities.byNode as unknown as Record<string, Array<[string, boolean]>>;
    return rows.map((row) => {
        if (row.section !== "Missions" || !row.gameMode || !row.sourceId.startsWith("data:node/")) return row;
        const [, region, ...nodeParts] = row.sourceId.split("/");
        if (!region || !nodeParts.length) return row;
        const base = `data:node/${region}/${nodeParts.join("/")}`;
        const suffix = missionToken(row.gameMode);
        const candidates = [...new Set([base, `${base}-${suffix}`])];
        const matches = candidates.filter((sourceId) => (byNode[sourceId] ?? []).some(([mode, event]) =>
            mode.toLowerCase() === row.gameMode!.trim().toLowerCase() && event === (row.isEvent ?? false)));
        return matches.length === 1 ? { ...row, sourceId: matches[0]! } : row;
    });
}

/** Combine repeated reward slots only for complete, single mission rotation tables.
 * Published percentages are rounded, so the table total may differ slightly from 1.
 * Keep every source row and its original slot probabilities for reconciliation.
 */
export function combineVerifiedMissionSlots(rows: OfficialRow[], printedTableByRow?: ReadonlyMap<number, PrintedOfficialTableRange>): OfficialRow[] {
    const tables = new Map<string, number[]>();
    const cacheBundles = new Map<string, Array<{ index: number; quantity: number }>>();
    for (const [index, row] of rows.entries()) {
        if (row.section !== "Missions" || !row.gameMode || row.trigger !== undefined) continue;
        const printedTable = printedTableByRow?.get(index);
        if (printedTable?.duplicateOfStart !== undefined) continue;
        const tableStart = printedTable?.distinctTable ? printedTable.start : null;
        const key = JSON.stringify([row.sourceId, row.gameMode, row.isEvent ?? false, row.rotation ?? null, tableStart]);
        const indexes = tables.get(key) ?? [];
        indexes.push(index); tables.set(key, indexes);
        if (row.gameMode !== "Caches") continue;
        const parsed = parseQuantityLabel(row.label);
        const cacheKey = JSON.stringify([row.sourceId, row.rotation ?? null, norm(parsed?.rewardLabel ?? row.label), tableStart]);
        const group = cacheBundles.get(cacheKey) ?? [];
        group.push({ index, quantity: parsed?.quantity ?? 1 }); cacheBundles.set(cacheKey, group);
    }
    const combined = new Map<number, OfficialRow>();
    for (const group of cacheBundles.values()) {
        if (new Set(group.map(slot => slot.quantity)).size < 2) continue;
        for (const slot of group) combined.set(slot.index, { ...rows[slot.index]!, cacheQuantity: slot.quantity });
    }
    for (const indexes of tables.values()) {
        const total = indexes.reduce((sum, index) => sum + rows[index]!.chance, 0);
        if (Math.abs(total - 1) > indexes.length * 0.00005001) continue;
        const labels = new Map<string, number[]>();
        for (const index of indexes) {
            if (/\b(?:Endo|Credits(?: Cache)?)$/i.test(rows[index]!.label)) continue;
            const key = norm(rows[index]!.label);
            const slots = labels.get(key) ?? [];
            slots.push(index); labels.set(key, slots);
        }
        for (const slots of labels.values()) {
            if (slots.length < 2) continue;
            const chances = slots.map(index => rows[index]!.chance);
            const chance = chances.reduce((sum, value) => sum + value, 0);
            if (chance > 1) continue;
            for (const index of slots) combined.set(index, { ...(combined.get(index) ?? rows[index]!), chance, combinedSlotChances: chances });
        }
    }
    return rows.map((row, index) => combined.get(index) ?? row);
}

/** Combine repeated non-currency rewards in the complete Hallowed Flame
 * cache rotations. Keep each original row and its published slot chance. */
export function combineHallowedFlameItemSlots(rows: OfficialRow[], printedTableByRow?: ReadonlyMap<number, PrintedOfficialTableRange>): OfficialRow[] {
    const tables = new Map<string, number[]>();
    for (const [index, row] of rows.entries()) {
        if (row.section !== "Dynamic Location Rewards"
            || !["data:transient/hallowed-flame-mission-caches", "data:transient/hallowed-flame-endurance-caches"].includes(row.sourceId)) continue;
        const printedTable = printedTableByRow?.get(index);
        if (printedTable?.duplicateOfStart !== undefined) continue;
        const key = JSON.stringify([row.sourceId, row.rotation, printedTable?.distinctTable ? printedTable.start : null]);
        const table = tables.get(key) ?? []; table.push(index); tables.set(key, table);
    }
    const replacements = new Map<number, OfficialRow>();
    for (const indexes of tables.values()) {
        const total = indexes.reduce((sum, index) => sum + rows[index]!.chance, 0);
        if (Math.abs(total - 1) > indexes.length * .00005001 || indexes.some(index => rows[index]!.trigger !== undefined))
            throw new Error("Hallowed Flame item table changed.");
        const labels = new Map<string, number[]>();
        for (const index of indexes) {
            const row = rows[index]!;
            if (/\b(?:Endo|Credits(?: Cache)?)$/i.test(row.label)) continue;
            const group = labels.get(norm(row.label)) ?? []; group.push(index); labels.set(norm(row.label), group);
        }
        for (const group of labels.values()) {
            if (group.length < 2) continue;
            const chances = group.map(index => rows[index]!.chance);
            const chance = chances.reduce((sum, value) => sum + value, 0);
            if (chance > 1) throw new Error("Invalid Hallowed Flame item slots.");
            for (const index of group) replacements.set(index, { ...rows[index]!, chance,
                originalSlotChance: rows[index]!.chance, combinedSlotChances: chances });
        }
    }
    return rows.map((row, index) => replacements.get(index) ?? row);
}

export function auditHallowedFlameItemSlots(routes: readonly AcquisitionRoute[], official: OfficialRow[]): void {
    const combined = combineHallowedFlameItemSlots(official);
    const seen = new Set<string>();
    for (const row of combined) {
        if (row.originalSlotChance === undefined) continue;
        const key = JSON.stringify([row.sourceId, row.rotation, row.label]);
        if (seen.has(key)) continue;
        seen.add(key);
        const parsed = parseQuantityLabel(row.label);
        const label = parsed?.rewardLabel ?? row.label;
        const quantity = parsed?.quantity ?? 1;
        const matches = routes.filter(r => r.sourceId === row.sourceId && r.context.rotation === row.rotation
            && (r.rewardAlias.value.toLowerCase() === label.toLowerCase() || r.rewardAlias.value.toLowerCase() === row.label.toLowerCase()));
        if (matches.length !== 1 || matches[0]!.context.isEvent !== true || matches[0]!.quantityMin !== quantity || matches[0]!.quantityMax !== quantity
            || matches[0]!.chance.kind !== "known" || Math.abs(matches[0]!.chance.value - row.chance) > 1e-8)
            throw new Error("Invalid Hallowed Flame item slots: " + key);
    }
    if (seen.size !== 6) throw new Error("Hallowed Flame item slot inventory changed.");
    for (const route of routes.filter(r => ["data:transient/hallowed-flame-mission-caches", "data:transient/hallowed-flame-endurance-caches"].includes(r.sourceId))) {
        if (route.context.isEvent !== true || !route.prerequisites.some(p => p.id === "activity_hallowed_flame"))
            throw new Error("Missing Hallowed Flame event access: " + route.id);
    }
}

/** Fingerprint the complete table, preserving repeated slots and published precision. */
export function modTableFingerprint(rows: Array<{ label: string; chance: number; trigger?: number }>): string {
    const slots = rows.map((row) => [norm(row.label), Math.round(row.chance * 10000),
        row.trigger === undefined ? null : Math.round(row.trigger * 10000)]);
    slots.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    return createHash("sha256").update(JSON.stringify(slots)).digest("hex");
}

export function parseOfficialDropTables(html: string): { rows: OfficialRow[]; sections: Record<string, number>; printedTables: PrintedOfficialTableRange[] } {
    const rows: OfficialRow[] = [];
    const sections: Record<string, number> = {};
    const modTables = new Map<string, OfficialRow[][]>();
    type RawPrintedTable = { section: string; sourceId: string; header: string; start: number; length: number };
    const rawPrintedTables: RawPrintedTable[] = [];
    const blocks = /<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>|<table\b[^>]*>([\s\S]*?)<\/table>/gi;
    let section = "";
    for (const block of html.matchAll(blocks)) {
        if (block[1] !== undefined) { section = clean(block[1]).replace(/:\s*$/, ""); continue; }
        let sourceId: string | undefined;
        let currentHeader = "";
        let rotation: string | undefined;
        let refinement: OfficialRow["refinement"];
        let stage: string | undefined;
        let trigger: number | undefined;
        let gameMode: string | undefined;
        let isEvent: boolean | undefined;
        let modTable: OfficialRow[] | undefined;
        let activeTable: RawPrintedTable | undefined;
        const finishActiveTable = () => {
            if (activeTable && activeTable.length > 0) rawPrintedTables.push(activeTable);
            activeTable = undefined;
        };
        for (const row of block[2].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
            const cells = [...row[1].matchAll(/<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((cell) => ({ tag: cell[1].toLowerCase(), value: clean(cell[2]) })).filter((cell) => cell.value);
            if (!cells.length) continue;
            if (cells[0].tag === "th") {
                const header = cells.length > 1 && cells[1].tag === "th" ? `${cells[0].value} ${cells[1].value}` : cells[0].value;
                const rot = header.match(/^Rotation\s+([A-Z])$/i);
                if (rot) { rotation = rot[1].toUpperCase(); stage = undefined; continue; }
                if (/^(?:Stage\s+\d+\b.*|Final stage)$/i.test(header)) { stage = header; continue; }
                finishActiveTable();
                currentHeader = header;
                const chance = header.match(/^(.+?)\s+(?:Mod|Blueprint\/Item|Resource|Additional Item|Sigil|Relic) Drop Chance:\s*([\d.]+)%$/i);
                if (chance) {
                    const kind = ({ "mod": "enemy-mod", "blueprint/item": "enemy-drop", "resource": "resource-by-avatar", "additional item": "additional-item-by-avatar", "sigil": "enemy-drop", "relic": "enemy-drop" } as Record<string, string>)[header.match(/\s+(Mod|Blueprint\/Item|Resource|Additional Item|Sigil|Relic) Drop Chance:/i)![1].toLowerCase()];
                    const expected = ({ "Mod Drops by Source": "enemy-mod", "Blueprint/Item Drops by Source": "enemy-drop", "Resource Drops by Source": "resource-by-avatar", "Additional Item Drops by Source": "additional-item-by-avatar" } as Record<string, string>)[section];
                    sourceId = kind === expected ? dataSourceId([kind, chance[1]]) : undefined;
                    trigger = Number(chance[2]) / 100;
                    if (section === "Mod Drops by Source" && sourceId) {
                        modTable = [];
                        const tables = modTables.get(sourceId) ?? [];
                        tables.push(modTable); modTables.set(sourceId, tables);
                    }
                    continue;
                }
                sourceId = undefined; rotation = undefined; refinement = undefined; stage = undefined; trigger = undefined; gameMode = undefined; isEvent = undefined;
                if (section === "Missions") {
                    const m = header.match(/^(Event:\s*)?([^/]+)\/(.+?)\s+\(([^)]+)\)$/i);
                    if (m) {
                        gameMode = m[4];
                        isEvent = Boolean(m[1]);
                        sourceId = officialMissionSourceId(m[2]!, m[3]!, gameMode, isEvent)
                            ?? dataSourceId(["node", m[2], m[3]]);
                    }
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
            if (!activeTable) {
                activeTable = { section, sourceId, header: currentHeader, start: rows.length, length: 0 };
            }
            const parsedRow: OfficialRow = { section, sourceId, label: cells[0].value, chance: value, ...(rotation ? { rotation } : {}), ...(refinement ? { refinement } : {}), ...(stage ? { stage } : {}), ...(gameMode ? { gameMode, isEvent } : {}), ...(trigger !== undefined ? { trigger } : {}) };
            rows.push(parsedRow);
            activeTable.length += 1;
            if (section === "Mod Drops by Source") modTable?.push(parsedRow);
            sections[section] = (sections[section] ?? 0) + 1;
        }
        finishActiveTable();
    }
    // Same-name enemies can have distinct tables. Preserve their complete
    // distributions so a later crosswalk can identify each table safely.
    for (const tables of modTables.values()) {
        const fingerprints = tables.map((table) => modTableFingerprint(table.map((r) => ({
            label: r.label, chance: r.chance, trigger: r.trigger,
        }))));
        if (new Set(fingerprints).size < 2) continue;
        tables.forEach((table, index) => table.forEach((row) => { row.tableFingerprint = fingerprints[index]; }));
    }
    // Classify repeated printed HTML tables per (section, sourceId): verbatim copies
    // point back to the first printed table; distinct tables under one label stay isolated.
    const printedBySource = new Map<string, RawPrintedTable[]>();
    for (const entry of rawPrintedTables) {
        const key = JSON.stringify([entry.section, entry.sourceId]);
        const list = printedBySource.get(key) ?? [];
        list.push(entry);
        printedBySource.set(key, list);
    }
    const printedTables: PrintedOfficialTableRange[] = [];
    for (const group of printedBySource.values()) {
        if (group.length < 2) continue;
        const firstStartBySig = new Map<string, number>();
        const sigs = group.map((entry) => {
            const slice = rows.slice(entry.start, entry.start + entry.length).map((r) => [
                r.label,
                r.chance,
                r.trigger ?? null,
                r.rotation ?? null,
                r.refinement ?? null,
                r.stage ?? null,
                r.gameMode ?? null,
                r.isEvent ?? null,
            ]);
            return JSON.stringify([entry.header, slice]);
        });
        const uniqueSigCount = new Set(sigs).size;
        for (let i = 0; i < group.length; i++) {
            const entry = group[i]!;
            const sig = sigs[i]!;
            const firstStart = firstStartBySig.get(sig);
            if (firstStart !== undefined) {
                printedTables.push({ start: entry.start, length: entry.length, duplicateOfStart: firstStart });
            } else {
                firstStartBySig.set(sig, entry.start);
                if (uniqueSigCount >= 2) {
                    printedTables.push({ start: entry.start, length: entry.length, distinctTable: true });
                }
            }
        }
    }
    printedTables.sort((a, b) => a.start - b.start);
    return { rows, sections, printedTables };
}

export function officialRouteFingerprint(route: AcquisitionRoute): string {
    return createHash("sha256").update(JSON.stringify([route.id, route.rewardItemId, route.sourceId, route.context, route.rewardAlias.value, route.chance, route.quantityMin, route.quantityMax])).digest("hex");
}

type RouteQuantity = { quantityMin: number | null; quantityMax: number | null };
export type OfficialRoutePatch = { id: string; fingerprint: string; previousChance: AcquisitionRoute["chance"]; chance: AcquisitionRoute["chance"]; section: string; quantity?: RouteQuantity; previousQuantity?: RouteQuantity };
export type OfficialRouteVerification = [id: string, fingerprint: string, section: string];

/** Add official rewards when exact item and registered source identities establish their context. */
export function buildOfficialRouteAdditionReport(
    routes: AcquisitionRoute[],
    official: OfficialRow[],
    resolveName: (name: string, row: OfficialRow) => { id: string; evidence: AcquisitionRoute["rewardAlias"]["evidence"] } | null,
    sources?: Record<string, OfficialSourceIdentity>,
    onlyRowIndexes?: ReadonlySet<number>,
): { routes: AcquisitionRoute[]; coveredRowIndexes: number[]; conflictingRowIndexes: number[] } {
    const bySource = new Map<string, AcquisitionRoute[]>();
    for (const route of routes) {
        const list = bySource.get(route.sourceId) ?? [];
        list.push(route); bySource.set(route.sourceId, list);
    }
    const additions = new Map<string, AcquisitionRoute>();
    const conflicts = new Set<string>();
    const rowIndexesByRoute = new Map<string, number[]>();
    const conflictingRowIndexes = new Set<number>();
    for (const [rowIndex, row] of official.entries()) {
        if (row.suppressedDuplicate || row.handledCurated) continue;
        if (row.tableFingerprint && !row.sourceTableId) continue;
        if (onlyRowIndexes && !onlyRowIndexes.has(rowIndex)) continue;
        const sourceKind = sourceKindForOfficialSection(row.section);
        if (!sourceKind) continue;
        const directIdentity = resolveName(row.label, row);
        const sourceRoutes = (bySource.get(row.sourceId) ?? []).filter((route) => !row.sourceTableId
            || route.context.tableId?.endsWith("/" + row.sourceTableId));
        const exactAliases = sourceRoutes.filter((route) => route.rewardAlias.scope === "exact-source"
            && norm(route.rewardAlias.value) === norm(row.label));
        const exactAliasIds = [...new Set(exactAliases.map((route) => route.rewardItemId))];
        const quantityLabel = directIdentity || exactAliasIds.length ? null : parseQuantityLabel(row.label);
        const quantityIdentity = quantityLabel ? resolveName(quantityLabel.rewardLabel, row) : null;
        const quantityAliases = quantityLabel ? sourceRoutes.filter((route) => route.rewardAlias.scope === "exact-source"
            && norm(route.rewardAlias.value) === norm(quantityLabel.rewardLabel)) : [];
        const quantityAliasIds = [...new Set(quantityAliases.map((route) => route.rewardItemId))];
        const identity = directIdentity ?? (exactAliasIds.length === 1
            ? { id: exactAliasIds[0]!, evidence: exactAliases.find((route) => route.rewardItemId === exactAliasIds[0])!.rewardAlias.evidence }
            : exactAliasIds.length > 1 ? null : quantityIdentity ?? (quantityAliasIds.length === 1
                ? { id: quantityAliasIds[0]!, evidence: quantityAliases.find((route) => route.rewardItemId === quantityAliasIds[0])!.rewardAlias.evidence }
                : null));
        if (!identity || exactAliasIds.length > 1 || (quantityLabel && !quantityIdentity && quantityAliasIds.length > 1)) continue;
        const parsedQuantity = !directIdentity && !exactAliasIds.length && quantityLabel ? quantityLabel.quantity : null;
        const quantity = row.cacheQuantity ?? parsedQuantity;
        const label = parsedQuantity !== null ? quantityLabel!.rewardLabel : row.label;
        const source = sources?.[row.sourceId];
        if (sources && !source) continue;
        const directContext = source ? officialRowContext(row, source, sourceKind) : null;
        const anchors = (bySource.get(row.sourceId) ?? []).filter((route) => {
            const c = route.context;
            if ((c.rotation ?? "") !== (row.rotation ?? "")) return false;
            if (["Sorties", "Dynamic Location Rewards", "Additional Item Drops by Source", "Mod Drops by Source",
                "Blueprint/Item Drops by Source", "Resource Drops by Source"].includes(row.section)) return Boolean(c.tableId) && !row.stage && !row.gameMode;
            if (row.section === "Missions") return route.sourceKind === "mission" && c.nodeId
                && norm(c.gameMode ?? "") === norm(row.gameMode ?? "") && (c.isEvent ?? false) === row.isEvent;
            return Boolean(c.bountyTier && row.stage && norm(c.stageLabel ?? "") === norm(row.stage));
        });
        const tableAnchor = row.sourceTableId
            ? [...anchors]
                .filter((route) => route.context.tableId?.endsWith("/" + row.sourceTableId))
                .sort((a, b) => (a.context.tableId ?? "").localeCompare(b.context.tableId ?? ""))[0]
            : undefined;
        const exactEnemyTableContext: AcquisitionRoute["context"] | null = row.sourceTableId && sourceKind === "enemy"
            ? {
                ...(source ? { locationLabel: source.label } : {}),
                enemyId: row.sourceId,
                tableId: `enemyModTables/${source?.label ?? row.sourceId}/${row.sourceTableId}`,
                ...(row.rotation ? { rotation: row.rotation } : {}),
                ...(row.stage ? { stageLabel: row.stage } : {}),
            }
            : null;
        const context = row.sourceTableId
            ? tableAnchor?.context ?? exactEnemyTableContext
            : directContext ?? (anchors.length === 1 ? anchors[0]!.context : null);
        if (!context) continue;
        const candidateIdentity = { sourceId: row.sourceId, sourceKind, context };
        if (row.sourceTableId
            ? sourceRoutes.some((route) => route.rewardItemId === identity.id)
            : routes.some((route) => route.rewardItemId === identity.id && officialContextIdentity(route) === officialContextIdentity(candidateIdentity)
                && (quantity === null || route.quantityMin === quantity && route.quantityMax === quantity))) continue;
        const id = "official-route:" + createHash("sha256")
            .update(JSON.stringify([identity.id, officialContextIdentity(candidateIdentity), ...(row.sourceTableId ? [row.sourceTableId] : []),
                ...(row.cacheQuantity !== undefined ? ["quantity", quantity] : [])]))
            .digest("hex").slice(0, 24);
        const evidence = { source: "official" as const, dataset: "Digital Extremes published drop tables", recordKey: row.section, sourceUrl: OFFICIAL_DROP_TABLE_URL, confidence: "verified" as const };
        const chance: AcquisitionRoute["chance"] = row.trigger === undefined
            ? { kind: "known", value: row.chance, semantics: "table-slot" }
            : { kind: "conditional", value: row.chance, semantics: "table-slot", condition: "Source drop roll", trigger: { kind: "known", value: row.trigger, semantics: "independent-roll" } };
        const candidate: AcquisitionRoute = {
            id, rewardItemId: identity.id, sourceId: row.sourceId, sourceKind, context,
            rewardAlias: { value: label, scope: "exact-source", sourceDataset: evidence.dataset,
                rationale: "Official reward label or exact source alias resolves to one canonical item identity.", evidence: identity.evidence },
            quantityMin: quantity, quantityMax: quantity, chance, inputDisposition: "unknown", inputs: [],
            costsDisposition: "unknown", costs: [], prerequisitesDisposition: "unknown", prerequisites: [],
            availability: "unknown", evidence: [evidence, identity.evidence],
        };
        const previous = additions.get(id);
        // Conflicting official rows for one context are withheld for review.
        if (previous && JSON.stringify([previous.chance, previous.quantityMin]) !== JSON.stringify([chance, quantity])) {
            additions.delete(id);
            conflicts.add(id);
            for (const conflictingIndex of rowIndexesByRoute.get(id) ?? []) conflictingRowIndexes.add(conflictingIndex);
            conflictingRowIndexes.add(rowIndex);
            rowIndexesByRoute.delete(id);
        } else if (!conflicts.has(id)) {
            additions.set(id, candidate);
            const indexes = rowIndexesByRoute.get(id) ?? [];
            indexes.push(rowIndex);
            rowIndexesByRoute.set(id, indexes);
        }
    }
    return {
        routes: [...additions.values()].sort((a, b) => a.id.localeCompare(b.id)),
        coveredRowIndexes: [...rowIndexesByRoute.values()].flat().sort((a, b) => a - b),
        conflictingRowIndexes: [...conflictingRowIndexes].sort((a, b) => a - b),
    };
}

export function buildOfficialRouteAdditions(
    routes: AcquisitionRoute[], official: OfficialRow[],
    resolveName: (name: string, row: OfficialRow) => { id: string; evidence: AcquisitionRoute["rewardAlias"]["evidence"] } | null,
    sources?: Record<string, OfficialSourceIdentity>,
    onlyRowIndexes?: ReadonlySet<number>,
): AcquisitionRoute[] {
    return buildOfficialRouteAdditionReport(routes, official, resolveName, sources, onlyRowIndexes).routes;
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
    routes: AcquisitionRoute[], official: OfficialRow[],
    resolveRewardIdentity?: (name: string, row: OfficialRow) => OfficialRewardIdentityResolution,
    sourceExists?: (sourceId: string) => boolean,
) {
    const bySource = new Map<string, AcquisitionRoute[]>();
    for (const route of routes) {
        const list = bySource.get(route.sourceId) ?? [];
        list.push(route); bySource.set(route.sourceId, list);
    }
    const proposals = new Map<string, { route: AcquisitionRoute; chance: AcquisitionRoute["chance"]; quantity?: RouteQuantity; section: string; conflicting: boolean }>();
    const report = { matched: 0, unchangedRoutes: 0, unmatched: 0, ambiguous: 0, correctedRoutes: 0, conflictingOfficialContexts: 0,
        gapCountsByReason: {} as Record<string, number>, gapCountsByIdentityResolution: {} as Record<string, number>,
        bySection: {} as Record<string, { matched: number; unmatched: number; ambiguous: number }> };
    const gaps: Array<{ reason: string; identityResolution: "canonical-exact" | "source-alias-exact" | "canonical-ambiguous" | "canonical-missing";
        sourceRouteCount: number; rewardRouteCount: number; contextRouteCount: number; row: OfficialRow; rowIndex?: number; candidateIds?: string[] }> = [];
    const addGap = (gap: typeof gaps[number]) => {
        gaps.push(gap);
        report.gapCountsByReason[gap.reason] = (report.gapCountsByReason[gap.reason] ?? 0) + 1;
        report.gapCountsByIdentityResolution[gap.identityResolution] = (report.gapCountsByIdentityResolution[gap.identityResolution] ?? 0) + 1;
    };
    for (const [rowIndex, row] of official.entries()) {
        if (row.suppressedDuplicate || row.handledCurated) continue;
        const counts = report.bySection[row.section] ??= { matched: 0, unmatched: 0, ambiguous: 0 };
        if (row.tableFingerprint && !row.sourceTableId) {
            report.ambiguous++; counts.ambiguous++;
            addGap({ reason: "source-table-identity-unresolved", identityResolution: "canonical-ambiguous",
                sourceRouteCount: (bySource.get(row.sourceId) ?? []).length, rewardRouteCount: 0, contextRouteCount: 0, row, rowIndex });
            continue;
        }
        const sourceRoutes = (bySource.get(row.sourceId) ?? []).filter((route) => !row.sourceTableId
            || route.context.tableId?.endsWith("/" + row.sourceTableId));
        const directResolution = resolveRewardIdentity?.(row.label, row) ?? { status: "missing" as const };
        const fullSourceAlias = sourceRoutes.some((route) => route.rewardAlias.scope === "exact-source"
            && norm(route.rewardAlias.value) === norm(row.label));
        const parsedQuantity = directResolution.status === "resolved" || fullSourceAlias ? null : parseQuantityLabel(row.label);
        const quantityResolution = parsedQuantity
            ? resolveRewardIdentity?.(parsedQuantity.rewardLabel, row) ?? { status: "missing" as const }
            : { status: "missing" as const };
        const quantitySourceAlias = parsedQuantity && sourceRoutes.some((route) => route.rewardAlias.scope === "exact-source"
            && norm(route.rewardAlias.value) === norm(parsedQuantity.rewardLabel));
        const useQuantity = quantityResolution.status === "resolved" || Boolean(quantitySourceAlias);
        const resolution = parsedQuantity && quantityResolution.status !== "missing" ? quantityResolution : directResolution;
        const explicitQuantity = useQuantity ? parsedQuantity!.quantity : null;
        const rewardLabel = useQuantity ? parsedQuantity!.rewardLabel : row.label;
        const aliasMatches = (route: AcquisitionRoute) => norm(route.rewardAlias.value) === norm(row.label)
            || (explicitQuantity !== null && norm(route.rewardAlias.value) === norm(rewardLabel));
        // A collision in the global display-name catalog may still have one exact
        // source-scoped alias at this context. Keep that evidence; never guess a
        // preferred canonical identity from the name alone.
        const canonicalRoutes = resolution.status === "resolved"
            ? sourceRoutes.filter((route) => route.rewardItemId === resolution.id) : [];
        const sourceAliasRoutes = sourceRoutes.filter(aliasMatches);
        const labelRoutes = resolution.status === "resolved" ? canonicalRoutes : sourceAliasRoutes;
        const identityResolution = canonicalRoutes.length ? "canonical-exact"
            : labelRoutes.length ? "source-alias-exact"
                : resolution.status === "resolved" ? "canonical-exact"
                    : resolution.status === "ambiguous" ? "canonical-ambiguous" : "canonical-missing";
        const candidates = labelRoutes.filter((route) => {
            // Cache tables can award the same item in distinct bundle sizes.
            // An unprefixed item is one; unknown legacy quantities may match only that single.
            if (row.cacheQuantity !== undefined) {
                const expected = row.cacheQuantity;
                if (route.quantityMin !== null && (route.quantityMin !== expected || route.quantityMax !== expected)) return false;
                if (route.quantityMin === null && expected !== 1) return false;
            }
            // Mission rewards and regional pickups are distinct rolls on the same node.
            if (row.section === "Missions" && route.evidence.some(e => e.dataset === "Warframe Wiki: Region Resource")) return false;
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
            const reason = !sourceRoutes.length ? sourceExists && !sourceExists(row.sourceId) ? "source-identity-unregistered" : "source-route-missing"
                : !labelRoutes.length ? resolution.status === "resolved" ? "reward-route-missing"
                    : resolution.status === "ambiguous" ? "ambiguous-reward-identity" : "reward-label-not-mapped"
                    : "context-mismatch";
            addGap({ reason, identityResolution, sourceRouteCount: sourceRoutes.length,
                rewardRouteCount: labelRoutes.length, contextRouteCount: candidates.length, row, rowIndex,
                ...(resolution.status === "ambiguous" ? { candidateIds: resolution.candidateIds } : {}) });
            continue;
        }
        if (candidates.length !== 1 && !sameEnemyTable(candidates)) {
            report.ambiguous++; counts.ambiguous++;
            addGap({ reason: "multiple-route-candidates", identityResolution, sourceRouteCount: sourceRoutes.length,
                rewardRouteCount: labelRoutes.length, contextRouteCount: candidates.length, row, rowIndex, candidateIds: candidates.map((r) => r.id).sort() });
            continue;
        }
        // Maintainer corrections remain authoritative. Official table percentages are rounded to two decimals.
        if (candidates.some((route) => route.evidence.some((e) => e.source === "maintainer"))) {
            report.ambiguous++; counts.ambiguous++;
            addGap({ reason: "maintainer-override", identityResolution, sourceRouteCount: sourceRoutes.length,
                rewardRouteCount: labelRoutes.length, contextRouteCount: candidates.length, row, rowIndex, candidateIds: candidates.map((route) => route.id).sort() }); continue;
        }
        report.matched++; counts.matched++;
        const next: AcquisitionRoute["chance"] = row.trigger === undefined
            ? { kind: "known", value: row.chance, semantics: "table-slot" }
            : { kind: "conditional", value: row.chance, semantics: "table-slot", condition: "Source drop roll", trigger: { kind: "known", value: row.trigger, semantics: "independent-roll" } };
        for (const route of candidates) {
            const cacheQuantity = row.cacheQuantity ?? null;
            // Legacy mission labels can carry a count from a different mode.
            // The exact node, mode, rotation and canonical reward were already joined above;
            // only the base label, not the old count, needs to agree with the DE cell.
            const priorLabel = route.rewardAlias.value;
            const payoutLabel = row.section === "Missions" && explicitQuantity !== null
                ? parseQuantityLabel(priorLabel)?.rewardLabel ?? priorLabel : priorLabel;
            const quantity = cacheQuantity !== null || explicitQuantity !== null && norm(payoutLabel) === norm(rewardLabel)
                ? { quantityMin: cacheQuantity ?? explicitQuantity!, quantityMax: cacheQuantity ?? explicitQuantity! } : undefined;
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
            addGap({ reason: "conflicting-official-rows", identityResolution: "source-alias-exact", sourceRouteCount: 1,
                rewardRouteCount: 1, contextRouteCount: 1,
                row: { section, sourceId: route.sourceId, label: route.rewardAlias.value, chance: next.kind === "known" || next.kind === "conditional" ? next.value : 0 }, candidateIds: [route.id] });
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
