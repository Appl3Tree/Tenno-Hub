import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    ACQUISITION_QUARANTINE_PUBLIC_PATH,
    QUARANTINE_REASONS,
    QUARANTINE_REASON_LABELS,
    filterQuarantinedRoutes,
    loadAcquisitionQuarantineLedger,
    parseAcquisitionQuarantineLedger,
    type AcquisitionQuarantineLedger,
    type QuarantinedAcquisitionRoute,
} from "../acquisitionQuarantine";
import { getActiveAcquisitionManifest, resolveAcquisitionAssetUrl, setActiveAcquisitionManifestForTesting } from "../acquisitionAssetManifest";

function makeEntry(overrides: Partial<QuarantinedAcquisitionRoute> = {}): QuarantinedAcquisitionRoute {
    return {
        routeId: "route:test:1",
        rewardItemId: "items:/Lotus/Types/Items/MiscItems/TestItem",
        rewardName: "Test Item",
        sourceId: "data:relay/vesper",
        sourceKind: "vendor",
        reason: "uncorroborated-secondary",
        explanation: "Secondary-only vendor listing with no primary confirmation.",
        originalSources: ["wfcd"],
        originalDatasets: ["external/warframe-items/data/json/All.json"],
        originalAvailability: "available",
        ...overrides,
    };
}

function makeRawLedger(entries: QuarantinedAcquisitionRoute[]): AcquisitionQuarantineLedger {
    const countsByReason = {
        "uncorroborated-secondary": 0,
        "invalid-source": 0,
        "retired-replaced": 0,
        "retired-obsolete": 0,
        "duplicate-alias": 0,
    };
    for (const entry of entries) {
        countsByReason[entry.reason] += 1;
    }
    return {
        schemaVersion: 1,
        generatedBy: "audit-acquisition-wave1",
        totalQuarantined: entries.length,
        countsByReason,
        entries,
    };
}

describe("acquisitionQuarantine", () => {
    afterEach(() => {
        setActiveAcquisitionManifestForTesting(null);
        vi.unstubAllGlobals();
    });

    it("parses a valid ledger, preserves optional fields, and computes reason counts", () => {
        const raw = makeRawLedger([
            makeEntry({
                routeId: "route:1",
                reason: "uncorroborated-secondary",
                originalTableId: "table-alpha",
            }),
            makeEntry({
                routeId: "route:2",
                rewardItemId: "items:/Lotus/Mods/BeginnerMod",
                rewardName: "Flawed Pressure Point",
                sourceId: "data:missionreward/mercury/apollodorus",
                reason: "retired-replaced",
                replacementSourceId: "data:vendor/iron-wake/dumpster",
                explanation: "Flawed mods moved to Iron Wake Dumpster.",
            }),
            makeEntry({
                routeId: "route:3",
                rewardItemId: "items:/Lotus/Types/Items/MiscItems/ScenarioBeacon",
                rewardName: "Scenario Beacon",
                sourceId: "data:event/scarlet-spear",
                reason: "retired-obsolete",
                explanation: "Scarlet Spear operation item no longer obtainable.",
            }),
        ]);

        const parsed = parseAcquisitionQuarantineLedger(raw);

        expect(parsed.schemaVersion).toBe(1);
        expect(parsed.generatedBy).toBe("audit-acquisition-wave1");
        expect(parsed.totalQuarantined).toBe(3);
        expect(parsed.countsByReason).toEqual({
            "uncorroborated-secondary": 1,
            "invalid-source": 0,
            "retired-replaced": 1,
            "retired-obsolete": 1,
            "duplicate-alias": 0,
        });
        expect(parsed.entries[0]?.originalTableId).toBe("table-alpha");
        expect(parsed.entries[1]?.replacementSourceId).toBe("data:vendor/iron-wake/dumpster");
        for (const reason of QUARANTINE_REASONS) {
            expect(QUARANTINE_REASON_LABELS[reason]).toBeTruthy();
        }
    });

    it("rejects malformed ledger payloads", () => {
        expect(() => parseAcquisitionQuarantineLedger(null)).toThrow(/object root/i);
        expect(() => parseAcquisitionQuarantineLedger([])).toThrow(/object root/i);
        expect(() => parseAcquisitionQuarantineLedger({ schemaVersion: 2, generatedBy: "x", entries: [] })).toThrow(
            /schemaVersion/i,
        );
        expect(() => parseAcquisitionQuarantineLedger({ schemaVersion: 1, generatedBy: "", entries: [] })).toThrow(
            /generatedBy/i,
        );
        expect(() =>
            parseAcquisitionQuarantineLedger({ schemaVersion: 1, generatedBy: "test", entries: "bad" }),
        ).toThrow(/entries/i);
        expect(() =>
            parseAcquisitionQuarantineLedger({
                schemaVersion: 1,
                generatedBy: "test",
                entries: [makeEntry({ reason: "not-a-real-reason" as QuarantinedAcquisitionRoute["reason"] })],
            }),
        ).toThrow(/reason/i);
        expect(() =>
            parseAcquisitionQuarantineLedger({
                schemaVersion: 1,
                generatedBy: "test",
                entries: [makeEntry({ routeId: "" })],
            }),
        ).toThrow(/routeId/i);
        expect(() =>
            parseAcquisitionQuarantineLedger({
                schemaVersion: 1,
                generatedBy: "test",
                entries: [makeEntry({ originalDatasets: [123 as unknown as string] })],
            }),
        ).toThrow(/originalDatasets/i);
    });

    it("filters quarantined routes by reason and case-insensitive search query", () => {
        const entries: QuarantinedAcquisitionRoute[] = [
            makeEntry({
                routeId: "r1",
                rewardName: "Arbiters Medallion",
                rewardItemId: "items:/Lotus/Types/Syndicate/ArbitersMedallion",
                sourceId: "data:relay/vesper",
                reason: "invalid-source",
                originalDatasets: ["alecaframe/medallions.json"],
                explanation: "Bogus Vesper Relay syndicate medallion entry.",
            }),
            makeEntry({
                routeId: "r2",
                rewardName: "Flawed Serration",
                rewardItemId: "items:/Lotus/Mods/FlawedSerration",
                sourceId: "data:quest/vors-prize",
                reason: "retired-replaced",
                replacementSourceId: "data:vendor/iron-wake-dumpster",
                originalDatasets: ["overframe/beginner-mods.json"],
                explanation: "Moved to Iron Wake Dumpster vendor.",
            }),
            makeEntry({
                routeId: "r3",
                rewardName: "Kuria Emblem",
                rewardItemId: "items:/Lotus/Cosmetics/Kuria",
                sourceId: "data:wfcd/unknown-node",
                reason: "uncorroborated-secondary",
                originalDatasets: ["wfcd/All.json"],
                explanation: "No primary wiki or DE drop table corroboration.",
            }),
        ];

        expect(filterQuarantinedRoutes(entries, { reason: "all", query: "   " })).toHaveLength(3);
        expect(filterQuarantinedRoutes(entries, { reason: "invalid-source" }).map((e) => e.routeId)).toEqual(["r1"]);
        expect(filterQuarantinedRoutes(entries, { query: "flawed serration" }).map((e) => e.routeId)).toEqual(["r2"]);
        expect(filterQuarantinedRoutes(entries, { query: "ArbitersMedallion" }).map((e) => e.routeId)).toEqual(["r1"]);
        expect(filterQuarantinedRoutes(entries, { query: "data:wfcd/unknown-node" }).map((e) => e.routeId)).toEqual([
            "r3",
        ]);
        expect(filterQuarantinedRoutes(entries, { query: "overframe/beginner" }).map((e) => e.routeId)).toEqual(["r2"]);
        expect(filterQuarantinedRoutes(entries, { query: "vesper relay" }).map((e) => e.routeId)).toEqual(["r1"]);
        expect(filterQuarantinedRoutes(entries, { query: "iron-wake-dumpster" }).map((e) => e.routeId)).toEqual(["r2"]);
        expect(
            filterQuarantinedRoutes(entries, { reason: "uncorroborated-secondary", query: "overframe" }),
        ).toEqual([]);
    });

    it("loads the build-bound quarantine ledger lazily and returns null when reload cannot recover it", async () => {
        const sample = makeRawLedger([makeEntry({ routeId: "r-fetch-1" })]);
        const json = JSON.stringify(sample);
        const gzip = gzipSync(json);
        const base = getActiveAcquisitionManifest();
        const quarantine = {
            path: ACQUISITION_QUARANTINE_PUBLIC_PATH,
            bytes: gzip.length,
            sha256: createHash("sha256").update(gzip).digest("hex"),
            uncompressedSha256: createHash("sha256").update(json).digest("hex"),
        };
        const activate = (variant: string) => setActiveAcquisitionManifestForTesting({
            ...base,
            manifestVersion: `${base.manifestVersion}-quarantine-test-${variant}`,
            assets: { ...base.assets, quarantine },
        });
        const url = await resolveAcquisitionAssetUrl("quarantine");
        const fetchMock = vi.fn<typeof fetch>();
        vi.stubGlobal("fetch", fetchMock);

        activate("decoded");
        fetchMock.mockResolvedValueOnce(new Response(json, { headers: { "content-encoding": "gzip" } }));
        await expect(loadAcquisitionQuarantineLedger()).resolves.toEqual(sample);
        await expect(loadAcquisitionQuarantineLedger()).resolves.toEqual(sample);
        expect(fetchMock.mock.calls).toEqual([[url]]);

        activate("gzip");
        fetchMock.mockResolvedValueOnce(new Response(gzip));
        await expect(loadAcquisitionQuarantineLedger()).resolves.toEqual(sample);
        expect(fetchMock.mock.calls).toEqual([[url], [url]]);

        activate("unavailable");
        fetchMock.mockResolvedValue(new Response(null, { status: 404 }));
        await expect(loadAcquisitionQuarantineLedger()).resolves.toBeNull();
        expect(fetchMock.mock.calls.slice(2)).toEqual([[url], [url, { cache: "reload" }]]);

        fetchMock.mockRejectedValue(new Error("offline"));
        await expect(loadAcquisitionQuarantineLedger()).resolves.toBeNull();
        expect(fetchMock.mock.calls.slice(4)).toEqual([[url], [url, { cache: "reload" }]]);
    });
});
