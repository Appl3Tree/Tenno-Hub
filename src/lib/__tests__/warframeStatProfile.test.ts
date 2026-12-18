import { describe, expect, it, vi } from "vitest";
import { fetchWarframeStatProfile, getWarframeStatProfileUrl } from "../warframeStatProfile";

describe("fetchWarframeStatProfile", () => {
    it("opens the same service URL used by import", () => {
        expect(getWarframeStatProfileUrl(" test/id ")).toBe("https://api.warframestat.us/profile/test%2Fid");
        expect(getWarframeStatProfileUrl(" ")).toBe("");
    });
    it("requests the previous profile endpoint and returns its payload", async () => {
        const profile = { displayName: "Test Pilot", masteryRank: 3 };
        const fetchFn = vi.fn(async () => new Response(JSON.stringify(profile)));
        await expect(fetchWarframeStatProfile(" test/id ", fetchFn as typeof fetch)).resolves.toEqual({ ...profile, accountId: "test/id" });
        expect(fetchFn).toHaveBeenCalledWith("https://api.warframestat.us/profile/test%2Fid");
    });

    it("rejects empty IDs without making a request", async () => {
        const fetchFn = vi.fn();
        await expect(fetchWarframeStatProfile(" ", fetchFn as typeof fetch)).rejects.toThrow("Account ID");
        expect(fetchFn).not.toHaveBeenCalled();
    });

    it("rejects a response for a different account", async () => {
        const fetchFn = vi.fn(async () => new Response(JSON.stringify({ displayName: "Test Pilot", AccountId: { $oid: "other" } })));
        await expect(fetchWarframeStatProfile("test", fetchFn as typeof fetch)).rejects.toThrow("different account");
    });

    it("rejects HTTP errors and invalid profile responses", async () => {
        const failed = vi.fn(async () => new Response("", { status: 503 }));
        const invalid = vi.fn(async () => new Response(JSON.stringify({ error: "missing" })));
        await expect(fetchWarframeStatProfile("test", failed as typeof fetch)).rejects.toThrow("503");
        await expect(fetchWarframeStatProfile("test", invalid as typeof fetch)).rejects.toThrow("invalid profile");
    });
});
