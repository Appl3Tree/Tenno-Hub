import { dataSourceId } from "./normalizedAcquisitionRoutes";
import type { OfficialRow } from "./officialDropTables";
import type { DeOfficialDropRowObservation, OnlineAcquisitionCorpus } from "./onlineAcquisitionCorpus";

const SECTION = "Resource Drops by Source";
const ANCHOR = "resourceByAvatar";

export const REGIONAL_BOSS_RESOURCE_ROUTE_PREFIX = "route:regional-boss-resource/";
export const DIRECT_BOSS_CELL_SLOT = "Direct Orokin Cell slot";
export const REGIONAL_BOSS_CELL_SLOT = "Regional Orokin Cell slot";

export function bossResourceTableId(sourceId: string): string {
    return `official/${SECTION}/${sourceId}`;
}

type ResourceTableWindow = {
    triggerChance: number;
    rows: DeOfficialDropRowObservation[];
    printedCopies: number;
};

export function indexOfficialResourceRows(rows: readonly OfficialRow[]): Map<string, OfficialRow[]> {
    const bySource = new Map<string, OfficialRow[]>();
    for (const row of rows) {
        if (row.section !== SECTION) continue;
        const group = bySource.get(row.sourceId);
        if (group) group.push(row);
        else bySource.set(row.sourceId, [row]);
    }
    return bySource;
}

export function isUnstagedResourceRow(row: OfficialRow): boolean {
    return row.rotation === undefined && row.stage === undefined && row.refinement === undefined
        && row.gameMode === undefined && row.isEvent === undefined;
}

export interface RegionalResourceRowEvidence {
    sha256: string;
    locator: string;
    excerpt: string;
}

export function quoteRegionalResourceRow(row: DeOfficialDropRowObservation, sha256: string): RegionalResourceRowEvidence {
    return { sha256, locator: row.locator,
        excerpt: `${row.section} | ${row.sourceHeader} | ${row.sourceDropChanceText} | ${row.rawItemCell} — ${row.rarityAndChanceCell}` };
}

/** Compare the entire source window to the independent print, before choosing any row. */
export function readPublishedRegionalResourceTables(corpus: Pick<OnlineAcquisitionCorpus, "getDeManifest" | "getDeDropRows">,
    officialRows: readonly OfficialRow[], sha256: string) {
    const manifest = corpus.getDeManifest()?.dropTables;
    if (manifest?.status !== "ok" || manifest.sha256 !== sha256) return null;
    const normalized = indexOfficialResourceRows(officialRows);
    const observed = new Map<string, DeOfficialDropRowObservation[]>();
    for (const row of corpus.getDeDropRows()) {
        if (row.section !== SECTION) continue;
        const id = dataSourceId(["resource-by-avatar", row.sourceHeader]);
        const group = observed.get(id);
        if (group) group.push(row);
        else observed.set(id, [row]);
    }
    return (sourceId: string, sourceHeader: string): readonly ResourceTableWindow[] | null => {
        const printed = observed.get(sourceId);
        const parsed = normalized.get(sourceId);
        if (!printed || !parsed || printed.length !== parsed.length) return null;

        const windows: ResourceTableWindow[] = [];
        const finish = (window: ResourceTableWindow) => {
            // Repeated printings are not additional rolls. Check all of each window's
            // raw cells, including sibling payouts, before using the shared values.
            const duplicate = windows.find(({ rows }) => rows.length === window.rows.length && rows.every((row, i) => {
                const other = window.rows[i]!;
                return row.sourceHeader === other.sourceHeader && row.sourceDropChanceText === other.sourceDropChanceText
                    && row.rawItemCell === other.rawItemCell && row.rarityAndChanceCell === other.rarityAndChanceCell;
            }));
            if (duplicate) duplicate.printedCopies++;
            else windows.push(window);
        };
        let window: ResourceTableWindow | undefined;
        for (const [i, row] of printed.entries()) {
            const current = parsed[i]!;
            const percent = /^Resource Drop Chance: (\d{1,3}\.\d{2})%$/.exec(row.sourceDropChanceText ?? "")?.[1];
            const triggerChance = Number(percent) / 100;
            if (row.sectionAnchor !== ANCHOR || row.sourceHeader.toLowerCase() !== sourceHeader.toLowerCase()
                || row.rotationOrStage !== null || !isUnstagedResourceRow(current) || percent === undefined
                || triggerChance <= 0 || triggerChance > 1 || current.trigger !== triggerChance
                || row.chanceFraction === null || current.chance !== row.chanceFraction || current.label !== row.rawItemCell
                || row.locator !== `${SECTION} :: ${row.sourceHeader} :: row[${row.rowIndex}]`) return null;
            if (row.rowIndex === 0) {
                if (window) finish(window);
                window = { triggerChance, rows: [row], printedCopies: 1 };
            } else {
                if (!window || row.rowIndex !== window.rows.length || row.sourceHeader !== window.rows[0]!.sourceHeader
                    || row.sourceDropChanceText !== window.rows[0]!.sourceDropChanceText) return null;
                window.rows.push(row);
            }
        }
        if (!window) return null;
        finish(window);
        return windows;
    };
}
