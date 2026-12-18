import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildCipherResearchRoute, CIPHER_BATCH_ID, CIPHER_BATCH_PATH } from "../lib/cipherResearch";

const bytes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");
const catalog = { [CIPHER_BATCH_ID]: { displayName: "100x Cipher Blueprint" } };

describe("100x Cipher blueprint research", () => {
    it("records the Tenno Lab source and records the documented replication price", () => {
        const route = buildCipherResearchRoute(bytes, catalog);
        expect(route).toMatchObject({ rewardItemId: CIPHER_BATCH_ID, sourceId: "data:clan/tenno-lab",
            quantityMin: 1, quantityMax: 1, costsDisposition: "known", costs: [{ currencyId: "currency:credits", amount: 15000 }],
            prerequisites: [{ kind: "other", id: "system_clan_dojo_access" }] });
        expect(route.evidence.map(e => e.source)).toEqual(["official", "warframe-wiki", "maintainer", "public-export"]);
    });
    it("requires the exact exported batch and catalog identity", () => {
        const data = JSON.parse(bytes.toString("utf8"));
        data[CIPHER_BATCH_PATH].num = 10;
        expect(() => buildCipherResearchRoute(Buffer.from(JSON.stringify(data)), catalog)).toThrow();
        expect(() => buildCipherResearchRoute(bytes, {})).toThrow();
    });
});
