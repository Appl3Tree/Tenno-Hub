import { afterEach, describe, expect, it, vi } from "vitest";
import type { CodexProvenanceEntry } from "../codexTypes";

const provenance: CodexProvenanceEntry = {
    cid: "mods:/Lotus/Upgrades/Mods/Melee/WeaponDamageMod",
    precision: "exact",
    releaseId: "u42.0",
    majorFamily: 42,
    releaseLabel: "Update 42.0",
    updateTitle: null,
    releaseDate: "2026-04-01",
    sourceAuthority: "digital_extremes",
    evidenceUrl: "https://www.warframe.com/patch-notes/pc/42-0-0",
    sourceSection: "New Mods",
    derivation: "Listed in patch notes",
    reviewDate: "2026-04-02",
    conflictResolution: null,
    investigationNote: null,
    fingerprint: "patch42-melee-mod",
};

// Import the loader inside each case to exercise its module-level caches from a clean start.
afterEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe("Codex static assets", () => {
    it("requests the index and provenance bucket under the app base with the build version", async () => {
        const buildId = "test-build-deadbeef";
        vi.stubGlobal("__BUILD_ID__", buildId);
        vi.stubEnv("BASE_URL", "/Tenno-Hub/");
        const fetchMock = vi.fn()
            .mockResolvedValueOnce(Response.json({ entries: [] }))
            .mockResolvedValueOnce(Response.json({ [provenance.cid]: provenance }));
        vi.stubGlobal("fetch", fetchMock);
        const { loadCodexDataset, loadCodexProvenance } = await import("../codexDataLoader");

        await loadCodexDataset();
        expect(await loadCodexProvenance(provenance.cid)).toEqual(provenance);

        const [index, bucket] = fetchMock.mock.calls.map(([url]) => new URL(url, "https://tenno-hub.test"));
        expect(index.pathname).toBe("/Tenno-Hub/data/codex-index.v1.auto.json.gz");
        expect(bucket.pathname).toMatch(/^\/Tenno-Hub\/data\/codex-provenance\/v1\/bucket-\d{3}\.json$/);
        expect(index.searchParams.get("version")).toBe(buildId);
        expect(bucket.searchParams.get("version")).toBe(buildId);
    });

    it.each(["HTTP 503", "network error"])("evicts the failed bucket after %s so the next call can retry", async (failure) => {
        const fetchMock = vi.fn();
        if (failure === "HTTP 503") fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
        else fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
        fetchMock.mockResolvedValueOnce(Response.json({ [provenance.cid]: provenance }));
        vi.stubGlobal("fetch", fetchMock);
        const { loadCodexProvenance } = await import("../codexDataLoader");

        expect(await Promise.all([
            loadCodexProvenance(provenance.cid),
            loadCodexProvenance(provenance.cid),
        ])).toEqual([null, null]);
        expect(await loadCodexProvenance(provenance.cid)).toEqual(provenance);
        expect(await loadCodexProvenance(provenance.cid)).toEqual(provenance);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
});
