import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { auditOmniFormaSources } from "../lib/auditOmniFormaSources";
import { OMNI_FORMA_ID } from "../lib/omniFormaMarket";

const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString()).acquisitionRoutes;
const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString()).rows;

describe("Omni Forma acquisition sources", () => {
    it("checks built and blueprint rewards against official tables", () => {
        expect(auditOmniFormaSources(routes, official)).toEqual({ total: 18, official: 9, retired: 4 });
        const changed = routes.map((r: { rewardItemId: string; sourceId: string }) =>
            r.rewardItemId === OMNI_FORMA_ID && r.sourceId.includes("void-surplus")
                ? { ...r, costs: [{ currencyId: "currency:credits", amount: 0 }] } : r);
        expect(() => auditOmniFormaSources(changed, official)).toThrow();
        const wrongChance = routes.map((r: { rewardItemId: string; sourceId: string }) =>
            r.rewardItemId === OMNI_FORMA_ID && r.sourceId.includes("void-surplus")
                ? { ...r, chance: { kind: "known", value: 1, semantics: "table-slot" } } : r);
        expect(() => auditOmniFormaSources(wrongChance, official)).toThrow();
    });
});
