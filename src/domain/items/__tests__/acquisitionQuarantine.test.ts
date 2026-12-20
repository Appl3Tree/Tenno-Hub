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

    it("loads quarantine ledger lazily with graceful null fallback on HTTP/network failure", async () => {
        const sample = makeRawLedger([makeEntry({ routeId: "r-fetch-1" })]);
        const fetchMock = vi.fn().mockResolvedValueOnce({
            ok: true,
            headers: new Headers({ "content-encoding": "gzip" }),
            json: async () => sample,
        });
        vi.stubGlobal("fetch", fetchMock);

        const loaded = await loadAcquisitionQuarantineLedger();
        expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining(ACQUISITION_QUARANTINE_PUBLIC_PATH));
        expect(loaded?.totalQuarantined).toBe(1);
        expect(loaded?.entries[0]?.routeId).toBe("r-fetch-1");

        fetchMock.mockResolvedValueOnce({ ok: false, status: 404 });
        expect(await loadAcquisitionQuarantineLedger()).toBeNull();

        if (typeof CompressionStream !== "undefined" && typeof DecompressionStream !== "undefined") {
            const gzStream = new Blob([JSON.stringify(sample)])
                .stream()
                .pipeThrough(new CompressionStream("gzip"));
            fetchMock.mockResolvedValueOnce({
                ok: true,
                headers: new Headers(),
                body: gzStream,
            });
            const decompressed = await loadAcquisitionQuarantineLedger();
            expect(decompressed?.totalQuarantined).toBe(1);
            expect(decompressed?.entries[0]?.routeId).toBe("r-fetch-1");
        }

        fetchMock.mockRejectedValueOnce(new Error("offline"));
        expect(await loadAcquisitionQuarantineLedger()).toBeNull();
    });
});
