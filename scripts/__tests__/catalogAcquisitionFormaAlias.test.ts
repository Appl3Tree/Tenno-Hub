import { describe, expect, it } from "vitest";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { buildCatalogAcquisitionAliases, FORMA_CANONICAL_ID, FORMA_STORE_ID, hasVerifiedFormaStoreAlias } from "../lib/catalogAcquisitionAliases";

describe("Forma catalog identity", () => {
    it("retains the store ID as a verified alias of built Forma", () => {
        expect(FULL_CATALOG.recordsById[FORMA_CANONICAL_ID]?.displayName).toBe("Forma");
        expect(FULL_CATALOG.recordsById[FORMA_STORE_ID]).toMatchObject({
            displayName: "Forma", displayAliasOf: FORMA_CANONICAL_ID, isDisplayable: false, isInventoryItem: true,
        });
        expect(buildCatalogAcquisitionAliases(FULL_CATALOG.recordsById)[FORMA_STORE_ID]).toBe(FORMA_CANONICAL_ID);
    });
    it("does not alias matching names without the exact exported link", () => {
        expect(hasVerifiedFormaStoreAlias({
            [FORMA_CANONICAL_ID]: { displayName: "Forma", raw: {} }, [FORMA_STORE_ID]: { displayName: "Forma" },
        })).toBe(false);
    });
});
