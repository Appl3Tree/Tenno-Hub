import { readProgressExtra } from "../../store/progressExtras";
import { FULL_CATALOG, type CatalogId } from "../catalog/loadFullCatalog";
import type { Inventory } from "../types";
import type { SyndicateOffering } from "../catalog/syndicates/syndicateVendorCatalog";
import { offeringKey, ownedStorageKey } from "./ownedOfferings";
import offeringIdentities from "../../data/_generated/syndicate-offering-identities.auto.json";

/** Currency and consumable bundles are acquisition options, not collection goals. */
export function isConsumableOfferingName(name: string): boolean {
    return /^(?:[\d,]+ (?:Credits|Kuva|Nitain Extract)|\d+ Aya bundle|\d+x .+ Specter|Kuva(?: \([\d,]+\))?|Vosfor Cache(?: \([\d,]+x?\))?|\d+ Day .+ Booster)$/i.test(name.trim());
}

/** Vendor ownership requires an explicit or source-linked identity. */
export function resolveOfferingIdentity(offering: Pick<SyndicateOffering, "name" | "catalogId">, vendorId?: string, syndicateId?: string): string | undefined {
    if (offering.catalogId) return FULL_CATALOG.recordsById[offering.catalogId as CatalogId] ? offering.catalogId : undefined;
    const key = syndicateId && vendorId ? syndicateId + "::" + vendorId + "::" + offering.name : "";
    const mapped = (offeringIdentities as Record<string, string>)[key];
    if (mapped) return FULL_CATALOG.recordsById[mapped as CatalogId] ? mapped : undefined;
    return undefined;
}

export type OfferingOwnership = {
    catalogId?: string;
    quantity?: number;
    wallet?: "credits";
    status: "owned" | "missing" | "unknown";
    repeatable: boolean;
    previousAcquisition: boolean;
    manual: boolean;
    rankProgress?: { required: number; highestKnown?: number; unknownCopies: number };
};

export function getOfferingOwnership(
    offering: Pick<SyndicateOffering, "name" | "catalogId" | "repeatable" | "collectionRank">, vendorId: string, syndicateId: string,
    inventory: Inventory, evidence: Record<string, boolean> = {}
): OfferingOwnership {
    const catalogId = resolveOfferingIdentity(offering, vendorId, syndicateId);
    const key = syndicateId + "::" + offeringKey(vendorId, offering.name);
    const record = catalogId ? FULL_CATALOG.recordsById[catalogId as CatalogId] : undefined;
    const repeatable = offering.repeatable ?? (isConsumableOfferingName(offering.name) ||
        Boolean(record?.categories.some(c => /^(resources?|consumables?|relics?|gear)$/i.test(c))));
    const wallet = /^[\d,]+ Credits$/i.test(offering.name) ? "credits" : undefined;
    // Inventory uses an absent count for zero owned copies throughout the app.
    // Unresolved identities remain unknown, and rank details can still be unknown.
    const quantity = wallet ? inventory[wallet] : catalogId ? inventory.counts[catalogId] ?? 0 : undefined;
    const previousAcquisition = evidence[key] === true;
    const manualValue = !catalogId && !wallet ? evidence["manual::" + key] : undefined;
    let rankProgress: OfferingOwnership["rankProgress"];
    let rankStatus: OfferingOwnership["status"] | undefined;
    if (record && offering.collectionRank !== undefined && Number.isSafeInteger(offering.collectionRank) && offering.collectionRank >= 0) {
        const path = record.path;
        const isMod = catalogId?.startsWith("mods:") === true &&
            !path.startsWith("/Lotus/Upgrades/CosmeticEnhancers/") &&
            !record.categories.some(category => category.toLowerCase().includes("arcane"));
        const counts = (isMod ? inventory.modRankCounts : inventory.arcaneRankCounts)?.[path];
        const unknown = (isMod ? inventory.modUnknownRankCounts : inventory.arcaneUnknownRankCounts)?.[path];
        const known = Object.entries(counts ?? {}).filter(([rank, count]) =>
            Number.isSafeInteger(Number(rank)) && Number(rank) >= 0 && count > 0);
        const knownCopies = known.reduce((sum, [, count]) => sum + count, 0);
        const unknownCopies = Math.max(unknown ?? 0, quantity === undefined ? 0 : quantity - knownCopies);
        const highestKnown = known.length ? Math.max(...known.map(([rank]) => Number(rank))) : undefined;
        rankProgress = { required: offering.collectionRank, highestKnown, unknownCopies };
        rankStatus = quantity === 0 ? "missing" : highestKnown !== undefined && highestKnown >= offering.collectionRank ? "owned"
            : quantity === undefined || unknownCopies > 0 ? "unknown" : "missing";
    }
    return { catalogId, quantity, wallet, repeatable, previousAcquisition, manual: manualValue !== undefined,
        rankProgress, status: wallet ? "unknown" : rankStatus ?? (quantity === undefined
            ? manualValue === undefined ? "unknown" : manualValue ? "owned" : "missing"
            : quantity > 0 ? "owned" : "missing") };
}

/** Read legacy checkboxes once. Keep them as acquisition evidence without inventing quantities. */
export function readLegacyVendorEvidence(ids: readonly string[]): Record<string, boolean> {
    const result: Record<string, boolean> = {};
    if (typeof localStorage === "undefined") return result;
    for (const id of ids) {
        try {
            const raw = readProgressExtra(ownedStorageKey(id));
            const parsed: unknown = raw ? JSON.parse(raw) : null;
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
            for (const [key, value] of Object.entries(parsed)) {
                if (value === true) result[id + "::" + key] = true;
            }
        } catch { /* Leave malformed legacy data untouched. */ }
    }
    return result;
}
