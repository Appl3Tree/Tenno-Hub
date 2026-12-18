// ===== FILE: src/domain/logic/sourceToItemsIndex.ts =====

import { TIMED_BOOSTER_EFFECT_IDS } from "../items/timedBoosterEffects";
import type { CatalogId } from "../catalog/loadFullCatalog";
import { FULL_CATALOG } from "../catalog/loadFullCatalog";
import { getAcquisitionByCatalogId } from "../../catalog/items/itemAcquisition";

export type SourceItemRow = {
    catalogId: CatalogId;
    name: string;
};

export type SourceToItemsIndex = Record<string, SourceItemRow[]>;

function uniqByCatalogId(rows: SourceItemRow[]): SourceItemRow[] {
    const seen = new Set<string>();
    const out: SourceItemRow[] = [];
    for (const r of rows) {
        const k = String(r.catalogId);
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(r);
    }
    return out;
}

export function buildSourceToItemsIndex(): SourceToItemsIndex {
    const out: Record<string, SourceItemRow[]> = Object.create(null);

    const ids = [...FULL_CATALOG.displayableInventoryItemIds, ...TIMED_BOOSTER_EFFECT_IDS];
    for (const cid of ids) {
        const rec = FULL_CATALOG.recordsById[cid];
        const name = rec?.displayName ?? cid;

        const acq = getAcquisitionByCatalogId(cid);
        const sources = Array.isArray(acq?.sources) ? acq!.sources : [];

        for (const sid of sources) {
            const key = String(sid);
            if (!out[key]) out[key] = [];
            out[key].push({ catalogId: cid, name });
        }
    }

    for (const [sid, rows] of Object.entries(out)) {
        const deduped = uniqByCatalogId(rows);
        deduped.sort((a, b) => a.name.localeCompare(b.name));
        out[sid] = deduped;
    }

    return out;
}

// Build once. This is what the UI should use.
export const SOURCE_TO_ITEMS_INDEX: SourceToItemsIndex = buildSourceToItemsIndex();

export function getItemsForSourceId(sourceId: string): SourceItemRow[] {
    return SOURCE_TO_ITEMS_INDEX[String(sourceId)] ?? [];
}

