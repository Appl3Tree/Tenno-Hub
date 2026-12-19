// ===== FILE: src/catalog/items/acquisitionFromRecipeBuckets.ts =====
// src/catalog/items/acquisitionFromRecipeBuckets.ts

import { isAdversaryBlueprintWrapperId } from "../../domain/catalog/adversaryBlueprintWrappers";
import { FULL_CATALOG } from "../../domain/catalog/loadFullCatalog";
import { readField } from "./catalogRecordUtils";

export type AcquisitionDef = {
    sources: string[];
};

const BLUEPRINT_UNCLASSIFIED = "data:blueprint/unclassified";
const MARKET_CREDITS = "data:market/credits";

function safeString(v: unknown): string {
    return typeof v === "string" ? v : "";
}

function getRegularPrice(rec: unknown): number | null {
    const raw = readField(rec, "raw");
    const rawData = readField(raw, "data");
    const lotusData = readField(readField(raw, "rawLotus"), "data");
    const candidates = [
        readField(rawData, "RegularPrice"),
        readField(lotusData, "RegularPrice"),
        readField(rawData, "regularPrice"),
        readField(lotusData, "regularPrice"),
    ];

    for (const value of candidates) {
        if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
    }

    return null;
}

function isRecipeCatalogId(catalogId: string): boolean {
    return catalogId.includes(":/Lotus/Types/Recipes/");
}

function isBlueprintCatalogIdOrName(catalogId: string, rec: unknown): boolean {
    // Primary: Lotus path token convention
    if (catalogId.includes("Blueprint")) return true;

    // Secondary: display name convention
    const name = safeString(readField(rec, "displayName")) || safeString(readField(rec, "name"));
    if (name.toLowerCase().endsWith(" blueprint")) return true;

    return false;
}

/**
 * Broad placeholder layer.
 *
 * Policy:
 * - Do NOT invent real acquisition here.
 * - Only apply placeholder to *actual blueprints/recipes* (Blueprint entries).
 * - Do NOT apply placeholder to crafted outputs that merely live under /Recipes/.
 */
export function deriveRecipeBucketAcquisitionByCatalogId(): Record<string, AcquisitionDef> {
    const out: Record<string, AcquisitionDef> = {};

    const recordsById = FULL_CATALOG.recordsById;

    for (const [catalogId, rec] of Object.entries(recordsById)) {
        if (!isRecipeCatalogId(catalogId)) continue;
        if (!rec) continue;

        // Only bucket true blueprint-like entries; skip internal Kuva/Tenet Foundry delivery wrappers.
        if (!isBlueprintCatalogIdOrName(catalogId, rec)) continue;
        if (isAdversaryBlueprintWrapperId(catalogId)) continue;

        const displayName = safeString(rec.displayName) || safeString(readField(rec, "name"));

        if (displayName === "Cipher Blueprint") {
            out[catalogId] = { sources: [MARKET_CREDITS] };
            continue;
        }

        if (getRegularPrice(rec) != null) {
            out[catalogId] = { sources: [MARKET_CREDITS] };
            continue;
        }

        out[catalogId] = { sources: [BLUEPRINT_UNCLASSIFIED] };
    }

    return out;
}
