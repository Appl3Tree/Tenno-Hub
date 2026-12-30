/// <reference lib="es2024.promise" />

import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import productionManifest from "../../../extensions/profile-sync/manifest.json";
import developmentManifest from "../../../extensions/profile-sync/manifest.dev.json";
import { buildVerifiedProfileSyncZip, listZipEntryNames, RELEASE_EXTENSION_FILES, stageProfileSyncRelease, verifyProfileSyncReleaseDir } from "../../../scripts/packageProfileSyncExtension.mjs";

const PLAYER_ID = "51c925bd1a4d80502e000046";
const OTHER_PLAYER_ID = "51c925bd1a4d80502e000047";
const COOLDOWN_MS = 15 * 60 * 1000;
const ALLOWED_URL = "https://appl3tree.github.io/Tenno-Hub/#/imports";
const POPUP_URL = "chrome-extension://profile-sync/popup.html";
const PAGE = { frameId: 0, url: ALLOWED_URL, tab: { id: 1 } };
const SECOND_TAB = { ...PAGE, tab: { id: 2 } };
const POPUP = { url: POPUP_URL };
const STATUS = { type: "tenno-hub:get-consent-status" };
const ENABLE = { type: "tenno-hub:set-consent", consented: true };
const REVOKE = { type: "tenno-hub:revoke-consent" };
const DETECT = { type: "tenno-hub:detect-account-id" };
const PROFILE = { type: "tenno-hub:fetch-official-profile", playerId: PLAYER_ID, platform: "pc" };

function profileResponse() {
    return Response.json({ Results: [{ DisplayName: "Tenno", PlayerLevel: 30 }] });
}

type Result = { ok: boolean; raw?: string; code?: string; consented?: boolean; retryAt?: number; status?: number };
type Sender = { frameId?: number; url?: string; origin?: string; tab?: { id?: number; url?: string } };
type Message = { type: string; [key: string]: unknown };
type Listener = (message: Message, sender: Sender, respond: (result: Result) => void) => Promise<Result> | boolean | undefined;

async function startWorker({
    manifest = productionManifest,
    data = {} as Record<string, unknown>,
    apiName = "chrome",
} = {}) {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => profileResponse());
    const cookies = { get: vi.fn<(_details: { url: string; name: string }) => Promise<Record<string, unknown> | null>>(async () => null) };
    const permissions = { contains: vi.fn(async () => false) };
    const storage = {
        async get(key: string) { return { [key]: structuredClone(data[key]) }; },
        async set(items: Record<string, unknown>) { Object.assign(data, structuredClone(items)); },
        async remove(key: string) { delete data[key]; },
    };
    let listener: Listener;
    const runtime = {
        getManifest: () => manifest,
        getURL: (file: string) => `chrome-extension://profile-sync/${file}`,
        onMessage: { addListener: (registered: Listener) => { listener = registered; } },
    };
    vi.resetModules();
    vi.stubGlobal("fetch", fetch);
    vi.stubGlobal("browser", undefined);
    vi.stubGlobal(apiName, { cookies, permissions, runtime, storage: { local: storage } });
    // Exercise cold starts. A static import would run before the browser APIs are installed.
    // @ts-expect-error The unpacked WebExtension worker is plain JavaScript.
    await import("../../../extensions/profile-sync/background.js");

    function send(message: Message, sender: Sender = PAGE): Promise<Result> {
        const { promise, resolve, reject } = Promise.withResolvers<Result>();
        const response = listener(message, sender, resolve);
        if (response && typeof response !== "boolean") void response.then(resolve, reject);
        else if (response !== true) reject(new Error(`Worker did not handle ${message.type}`));
        return promise;
    }
    return { send, fetch, cookies, permissions, data, storage };
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe("Tenno Hub official profile extension", () => {
    it("relays only allowed page messages with explicit triggers and worker error metadata", async () => {
        const { send } = await startWorker();
        const origin = "https://appl3tree.github.io";
        const posted: unknown[] = [];
        let onPageMessage!: (event: unknown) => Promise<void>;
        const fakeWindow = {
            location: { origin },
            dispatchEvent: vi.fn(),
            postMessage: (data: unknown, target: string) => {
                if (target === origin) posted.push(data);
            },
            addEventListener: (type: string, handler: typeof onPageMessage) => {
                if (type === "message") onPageMessage = handler;
            },
        };
        vi.stubGlobal("document", { documentElement: { dataset: {} } });
        vi.stubGlobal("window", fakeWindow);
        vi.stubGlobal("chrome", {
            runtime: { getManifest: () => productionManifest, sendMessage: (payload: Message) => send(payload) },
        });
        // Content scripts install their bridge at evaluation time.
        // @ts-expect-error The unpacked WebExtension content script is plain JavaScript.
        await import("../../../extensions/profile-sync/content.js");

        await onPageMessage({ source: fakeWindow, origin, data: { type: "tenno-hub:profile-extension-ping" } });
        await onPageMessage({ source: fakeWindow, origin, data: { type: "tenno-hub:profile-extension-set-consent", requestId: "ignored", consented: true } });
        await onPageMessage({ source: fakeWindow, origin, data: { type: "tenno-hub:profile-extension-fetch", requestId: "fetch-1", playerId: PLAYER_ID, platform: "pc" } });
        await send(ENABLE, POPUP);
        await onPageMessage({ source: fakeWindow, origin, data: { type: "tenno-hub:profile-extension-get-consent-status", requestId: "status-1" } });
        await onPageMessage({ source: fakeWindow, origin, data: { type: "tenno-hub:profile-extension-revoke-consent", requestId: "revoke-1" } });

        expect(posted).toEqual([
            { type: "tenno-hub:profile-extension-pong", version: productionManifest.version },
            expect.objectContaining({ type: "tenno-hub:profile-extension-result", requestId: "fetch-1", ok: false, code: "CONSENT_REQUIRED" }),
            expect.objectContaining({ type: "tenno-hub:profile-extension-get-consent-status-result", requestId: "status-1", ok: true, consented: true }),
            expect.objectContaining({ type: "tenno-hub:profile-extension-revoke-consent-result", requestId: "revoke-1", ok: true, consented: false }),
        ]);
    });

    it("ships production without loopback or mandatory cookie access and keeps the dev manifest separate", () => {
        expect(productionManifest.name).toBe("Tenno Hub Profile Sync");
        expect(productionManifest.short_name).toBe("Tenno Hub Sync");
        expect(productionManifest.version).toBe("1.2.1");
        expect(developmentManifest.version).toBe(productionManifest.version);
        expect(productionManifest.icons).toEqual({
            "16": "icons/icon-16.png",
            "32": "icons/icon-32.png",
            "48": "icons/icon-48.png",
            "128": "icons/icon-128.png",
        });
        expect(JSON.stringify(productionManifest)).not.toMatch(/localhost|127\.0\.0\.1/);
        expect(productionManifest.content_scripts[0].matches).toEqual([
            "https://appl3tree.github.io/Tenno-Hub", "https://appl3tree.github.io/Tenno-Hub/*",
        ]);
        expect(productionManifest.permissions).not.toContain("cookies");
        expect(productionManifest.optional_permissions).toContain("cookies");
        expect(developmentManifest.name).toBe("Tenno Hub Profile Sync (Development Only)");
        expect(developmentManifest.short_name).toBe("Tenno Hub Dev");
        expect(developmentManifest.content_scripts[0].include_globs).toEqual([
            "http://localhost:5173/Tenno-Hub", "http://localhost:5173/Tenno-Hub/*",
            "http://127.0.0.1:5173/Tenno-Hub", "http://127.0.0.1:5173/Tenno-Hub/*",
        ]);
    });

    it("rejects unauthorized sender URLs and frames without touching DE or cookies even after consent", async () => {
        const { send, fetch, cookies, permissions } = await startWorker();
        await expect(send(ENABLE, POPUP)).resolves.toEqual({ ok: true, consented: true });
        const denied: Sender[] = [
            { ...PAGE, frameId: 1 },
            { ...PAGE, frameId: undefined },
            { ...PAGE, url: undefined, tab: { url: ALLOWED_URL } },
            { ...PAGE, url: "https://other.example/Tenno-Hub/", tab: { url: ALLOWED_URL } },
            { ...PAGE, url: "https://appl3tree.github.io/Tenno-Hub-preview/" },
            { ...PAGE, url: "https://appl3tree.github.io:444/Tenno-Hub/" },
            { ...PAGE, origin: "null" },
            { ...PAGE, url: "http://localhost:5173/Tenno-Hub/" },
            { ...PAGE, url: "http://127.0.0.1:5173/Tenno-Hub/" },
        ];
        for (const sender of denied) {
            await expect(send(DETECT, sender)).resolves.toMatchObject({ ok: false, code: "UNAUTHORIZED_SENDER" });
            await expect(send(PROFILE, sender)).resolves.toMatchObject({ ok: false, code: "UNAUTHORIZED_SENDER" });
        }
        expect(fetch).not.toHaveBeenCalled();
        expect(permissions.contains).not.toHaveBeenCalled();
        expect(cookies.get).not.toHaveBeenCalled();
    });

    it("limits the development worker to its declared port and app path", async () => {
        const { send } = await startWorker({ manifest: developmentManifest, apiName: "browser" });
        for (const url of ["http://localhost:5173/Tenno-Hub?local", "http://127.0.0.1:5173/Tenno-Hub/imports"]) {
            await expect(send(STATUS, { ...PAGE, url })).resolves.toEqual({ ok: true, consented: false });
        }
        for (const url of [ALLOWED_URL, "http://localhost:80/Tenno-Hub/", "http://localhost:5173/other"]) {
            await expect(send(STATUS, { ...PAGE, url })).resolves.toMatchObject({ ok: false, code: "UNAUTHORIZED_SENDER" });
        }
    });

    it("requires popup consent for detection and profile fetch regardless of trigger", async () => {
        const { send, fetch, cookies, permissions } = await startWorker();
        await expect(send({ type: "tenno-hub:ping" })).resolves.toEqual({ ok: true, version: productionManifest.version });
        await expect(send(ENABLE)).resolves.toMatchObject({ ok: false, code: "UNAUTHORIZED_SENDER" });
        await expect(send(STATUS)).resolves.toEqual({ ok: true, consented: false });
        for (const message of [DETECT, PROFILE, { ...PROFILE, trigger: "manual" }]) {
            await expect(send(message)).resolves.toMatchObject({ ok: false, code: "CONSENT_REQUIRED", error: expect.any(String) });
        }
        expect(fetch).not.toHaveBeenCalled();
        expect(cookies.get).not.toHaveBeenCalled();
        expect(permissions.contains).not.toHaveBeenCalled();
    });

    it("looks up the consented Account ID and returns only the importer's gameplay fields", async () => {
        const { send, fetch, cookies, permissions } = await startWorker();
        const equipped = { ItemType: "/Lotus/Powersuits/Excalibur/Excalibur", XP: 90_000, ItemId: { $oid: "equip-1" }, Polarized: 2 };
        const mastery = { ItemType: "/Lotus/Weapons/Tenno/Rifle/Braton", XP: 45_000 };
        const mod = { ItemType: "/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod", ItemCount: 3 };
        const stats = { TimePlayedSec: 500, Weapons: [{ type: mastery.ItemType, kills: 8 }], Races: { RaceA: { highScore: 12 } } };
        const expected = {
            AccountId: { $oid: PLAYER_ID }, DisplayName: "Tenno", PlayerLevel: 30, GuildName: "Clan",
            Created: { $date: { $numberLong: "1650000000000" } }, AllianceId: null,
            DailyAffiliationTaufornax: 1000, UnlockedOperator: true,
            LoadOutPreset: { FocusSchool: "AP_ATTACK", s: { ItemId: equipped.ItemId, mod: 1 } },
            LoadOutInventory: { Suits: [equipped], XPInfo: [mastery] }, Mods: [mod],
            Missions: [{ Tag: "SolNode21", Completes: 1, Tier: 1 }],
            Affiliations: [{ Tag: "TauFornaxSyndicate", Title: 2, Standing: 20_000 }],
            ChallengeProgress: [{ Name: "Apply4Mods", Progress: 1, Completed: false }],
            PlayerSkills: { LPS_PILOTING: 3, LPP_SPACE: 20 },
        };
        await send(ENABLE, POPUP);
        permissions.contains.mockResolvedValueOnce(true);
        cookies.get.mockResolvedValueOnce({ value: PLAYER_ID, domain: "warframe.com", httpOnly: true, session: true });
        await expect(send(DETECT)).resolves.toEqual({ ok: true, playerId: PLAYER_ID, source: "warframe-gid-cookie" });
        expect(fetch).not.toHaveBeenCalled();
        expect(cookies.get.mock.calls).toEqual([[{ url: "https://www.warframe.com/", name: "gid" }]]);

        fetch.mockResolvedValueOnce(Response.json({
            cookies: ["session"],
            Stats: { ...stats, Email: "private", Weapons: [{ ...stats.Weapons[0], cookie: "session" }] },
            Results: [{
                ...expected, Email: "private", Password: "not-for-import",
                AccountId: { ...expected.AccountId, session: "hidden" },
                Mods: [{ ...mod, Cookie: "session" }],
                LoadOutInventory: {
                    Suits: [{ ...equipped, ItemId: { ...equipped.ItemId, Cookie: "session" }, PrivateLoadout: { email: "private" } }],
                    AlternateGear: [{ ...mastery, ItemId: { $oid: "unneeded-instance" } }],
                },
                LoadOutPreset: { ...expected.LoadOutPreset, l: { mod: { Cookie: "session" } } },
            }, { DisplayName: "Another user", Email: "private" }],
        }));
        const result = await send({ ...PROFILE, platform: "PlayStation", trigger: "manual" });
        expect(result).toEqual({ ok: true, status: 200, raw: expect.any(String) });
        expect(JSON.parse(result.raw ?? "")).toEqual({ Results: [expected], Stats: stats });
        expect(fetch).toHaveBeenNthCalledWith(1, `https://api-ps4.warframe.com/cdn/getProfileViewingData.php?playerId=${PLAYER_ID}`,
            expect.objectContaining({ credentials: "omit", redirect: "error" }));
        await expect(send({ ...PROFILE, playerId: "../invalid-id" })).resolves.toMatchObject({ ok: false, code: "INVALID_REQUEST" });
        await expect(send({ ...PROFILE, platform: "unknown" })).resolves.toMatchObject({ ok: false, code: "INVALID_REQUEST" });
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("detects only 24-hex gid cookies without network requests and allows manual ID sync without cookie permission", async () => {
        const { send, fetch, cookies, permissions } = await startWorker();
        await send(ENABLE, POPUP);

        // Optional cookie permission denied/not granted: no cookies or network touched.
        await expect(send(DETECT)).resolves.toMatchObject({
            ok: false,
            code: "COOKIE_PERMISSION_REQUIRED",
            error: expect.stringMatching(/^Enter your Warframe Account ID manually.*Enable Account ID detection/),
        });
        expect(cookies.get).not.toHaveBeenCalled();
        expect(fetch).not.toHaveBeenCalled();

        // Manually supplied Account ID profile fetch still works without optional cookie permission.
        await expect(send({ ...PROFILE, trigger: "manual" })).resolves.toMatchObject({ ok: true, status: 200 });
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(cookies.get).not.toHaveBeenCalled();

        // Granted cookie permission with missing gid cookie on both www and apex.
        permissions.contains.mockResolvedValueOnce(true);
        cookies.get.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
        await expect(send({ ...DETECT, trigger: "manual" })).resolves.toMatchObject({
            ok: false,
            code: "ACCOUNT_NOT_FOUND",
            error: expect.stringMatching(/^Sign in to https:\/\/www\.warframe\.com/),
        });
        expect(cookies.get.mock.calls).toEqual([
            [{ url: "https://www.warframe.com/", name: "gid" }],
            [{ url: "https://warframe.com/", name: "gid" }],
        ]);

        // Non-24-hex gid cookie values are rejected (never accepted as Account IDs).
        cookies.get.mockClear();
        permissions.contains.mockResolvedValueOnce(true);
        cookies.get
            .mockResolvedValueOnce({ value: "not-a-24-hex-id" })
            .mockResolvedValueOnce({ value: "51c925bd1a4d80502e00004z" });
        await expect(send({ ...DETECT, trigger: "manual" })).resolves.toMatchObject({
            ok: false,
            code: "ACCOUNT_NOT_FOUND",
        });

        // Falls through from non-ID www cookie to valid 24-hex apex cookie.
        cookies.get.mockClear();
        permissions.contains.mockResolvedValueOnce(true);
        cookies.get
            .mockResolvedValueOnce({ value: "51c925bd1a4d80502e0000460" })
            .mockResolvedValueOnce({ value: PLAYER_ID, domain: "warframe.com", httpOnly: true, session: true });
        await expect(send({ ...DETECT, trigger: "manual" })).resolves.toEqual({
            ok: true,
            playerId: PLAYER_ID,
            source: "warframe-gid-cookie",
        });
        expect(cookies.get.mock.calls).toEqual([
            [{ url: "https://www.warframe.com/", name: "gid" }],
            [{ url: "https://warframe.com/", name: "gid" }],
        ]);
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("revokes consent, aborts pending profile delivery and lets a subsequent grant bind a different ID", async () => {
        const { send, fetch, cookies } = await startWorker();
        const started = Promise.withResolvers<RequestInit["signal"]>();
        const pending = Promise.withResolvers<Response>();
        await send(ENABLE, POPUP);
        fetch.mockImplementationOnce(async (_url, options) => {
            started.resolve(options?.signal);
            return pending.promise;
        });
        const request = send({ ...PROFILE, trigger: "manual" });
        const signal = await started.promise;
        await expect(send(REVOKE, SECOND_TAB)).resolves.toEqual({ ok: true, consented: false });
        expect(signal?.aborted).toBe(true);
        pending.resolve(profileResponse());
        await expect(request).resolves.toMatchObject({ ok: false, code: "CONSENT_REQUIRED" });
        await expect(send(STATUS)).resolves.toEqual({ ok: true, consented: false });
        await expect(send(DETECT)).resolves.toMatchObject({ ok: false, code: "CONSENT_REQUIRED" });
        await expect(send(PROFILE)).resolves.toMatchObject({ ok: false, code: "CONSENT_REQUIRED" });
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(cookies.get).not.toHaveBeenCalled();

        await send(ENABLE, POPUP);
        await expect(send({ ...PROFILE, playerId: OTHER_PLAYER_ID, trigger: "manual" })).resolves.toMatchObject({ ok: true });
    });

    it("does not start a lookup queued behind a storage write if consent is revoked meanwhile", async () => {
        const { send, fetch, storage } = await startWorker();
        await send(ENABLE, POPUP);
        const bindingStarted = Promise.withResolvers<void>();
        const release = Promise.withResolvers<void>();
        const save = storage.set;
        vi.spyOn(storage, "set").mockImplementationOnce(async (items) => {
            bindingStarted.resolve();
            await release.promise;
            await save(items);
        });
        const profile = send({ ...PROFILE, trigger: "manual" });
        await bindingStarted.promise;
        const revoked = send(REVOKE, SECOND_TAB);
        release.resolve();
        await expect(profile).resolves.toMatchObject({ ok: false, code: "CONSENT_REQUIRED" });
        await expect(revoked).resolves.toEqual({ ok: true, consented: false });
        expect(fetch).not.toHaveBeenCalled();
    });

    it("clears persisted binding when detection observes a different signed-in Account ID", async () => {
        const { send, fetch, cookies, permissions, data } = await startWorker();
        await send(ENABLE, POPUP);
        permissions.contains.mockResolvedValue(true);
        cookies.get.mockResolvedValueOnce({ value: PLAYER_ID });
        await expect(send(DETECT)).resolves.toMatchObject({ ok: true, playerId: PLAYER_ID, source: "warframe-gid-cookie" });
        cookies.get.mockResolvedValueOnce({ value: OTHER_PLAYER_ID });
        const changed = await send({ ...DETECT, trigger: "manual" });
        expect(changed).toMatchObject({ ok: false, code: "CONSENT_REQUIRED" });
        expect(changed).not.toHaveProperty("playerId");
        expect(fetch).not.toHaveBeenCalled();

        const restarted = await startWorker({ data });
        await expect(restarted.send(STATUS)).resolves.toEqual({ ok: true, consented: false });
        await expect(restarted.send(PROFILE)).resolves.toMatchObject({ ok: false, code: "CONSENT_REQUIRED" });
        expect(restarted.fetch).not.toHaveBeenCalled();
    });

    it("throttles staggered automatic Account ID discovery across tabs without blocking profile fetches or manual retries", async () => {
        vi.useFakeTimers();
        const start = Date.parse("2026-12-24T20:00:00Z");
        vi.setSystemTime(start);
        const { send, fetch, cookies, permissions, data } = await startWorker();
        await send(ENABLE, POPUP);
        permissions.contains.mockResolvedValue(true);
        cookies.get.mockResolvedValue({ value: PLAYER_ID });
        const autoDetect = { ...DETECT, trigger: "auto" };
        const found = { ok: true, playerId: PLAYER_ID, source: "warframe-gid-cookie" };
        await expect(send(autoDetect, PAGE)).resolves.toEqual(found);
        expect(fetch).not.toHaveBeenCalled();

        vi.setSystemTime(start + COOLDOWN_MS / 2);
        const cooldown = { ok: false, code: "AUTO_SYNC_COOLDOWN", retryAt: start + COOLDOWN_MS };
        await expect(send(autoDetect, SECOND_TAB)).resolves.toMatchObject(cooldown);
        expect(cookies.get).toHaveBeenCalledTimes(1);

        const restarted = await startWorker({ data });
        restarted.permissions.contains.mockResolvedValue(true);
        restarted.cookies.get.mockResolvedValue({ value: PLAYER_ID });
        await expect(restarted.send(autoDetect, SECOND_TAB)).resolves.toMatchObject(cooldown);
        expect(restarted.cookies.get).not.toHaveBeenCalled();
        expect(restarted.fetch).not.toHaveBeenCalled();
        await expect(restarted.send({ ...PROFILE, trigger: "auto" }, SECOND_TAB)).resolves.toMatchObject({ ok: true });
        await expect(restarted.send({ ...DETECT, trigger: "manual" }, SECOND_TAB)).resolves.toEqual(found);
        await expect(restarted.send(autoDetect, PAGE)).resolves.toMatchObject(cooldown);
        expect(restarted.cookies.get).toHaveBeenCalledTimes(1);
        expect(restarted.fetch).toHaveBeenCalledTimes(1);

        vi.setSystemTime(start + COOLDOWN_MS);
        await expect(restarted.send(autoDetect, SECOND_TAB)).resolves.toEqual(found);
        expect(restarted.cookies.get).toHaveBeenCalledTimes(2);
        expect(restarted.fetch).toHaveBeenCalledTimes(1);
    });

    it("coalesces two tabs, persists failed auto attempts across worker restarts and never extends cooldown on manual sync", async () => {
        vi.useFakeTimers();
        const start = Date.parse("2026-12-24T20:00:00Z");
        vi.setSystemTime(start);
        const { send, fetch, data } = await startWorker();
        await send(ENABLE, POPUP);
        const release = Promise.withResolvers<Response>();
        const started = Promise.withResolvers<void>();
        fetch.mockImplementationOnce(async () => {
            started.resolve();
            return release.promise;
        });
        const first = send({ ...PROFILE, trigger: "auto" });
        const overlapping = send({ ...PROFILE, playerId: PLAYER_ID.toUpperCase(), platform: "PC" }, SECOND_TAB);
        await started.promise;
        await vi.advanceTimersByTimeAsync(0);
        expect(fetch).toHaveBeenCalledTimes(1);
        release.resolve(new Response(null, { status: 429 }));
        expect(await Promise.all([first, overlapping])).toMatchObject([{ ok: false, status: 429 }, { ok: false, status: 429 }]);

        const restarted = await startWorker({ data });
        vi.setSystemTime(start + COOLDOWN_MS - 1);
        const cooldown = { ok: false, code: "AUTO_SYNC_COOLDOWN", retryAt: start + COOLDOWN_MS };
        await expect(restarted.send(PROFILE, SECOND_TAB)).resolves.toMatchObject(cooldown);
        expect(restarted.fetch).not.toHaveBeenCalled();
        await expect(restarted.send({ ...PROFILE, trigger: "manual" }, SECOND_TAB)).resolves.toMatchObject({ ok: true });
        await expect(restarted.send(PROFILE)).resolves.toMatchObject(cooldown);
        expect(restarted.fetch).toHaveBeenCalledTimes(1);

        vi.setSystemTime(start + COOLDOWN_MS);
        await expect(restarted.send(PROFILE)).resolves.toMatchObject({ ok: true });
        await expect(restarted.send(PROFILE, SECOND_TAB)).resolves.toMatchObject({ ...cooldown, retryAt: start + 2 * COOLDOWN_MS });
        expect(restarted.fetch).toHaveBeenCalledTimes(2);
    });

    it("stages a clean release package without manifest.dev.json or loopback origins and rejects tampered artifacts", () => {
        const tmpDir = mkdtempSync(path.join(os.tmpdir(), "tenno-hub-ext-test-"));
        try {
            const staged = stageProfileSyncRelease(tmpDir);
            expect(staged.ok).toBe(true);
            expect(staged.manifest.version).toBe(productionManifest.version);
            expect(staged.files.map((f: { file: string }) => f.file).sort()).toEqual([...RELEASE_EXTENSION_FILES].sort());

            // Negative control 1: leaking manifest.dev.json into the release package must fail verification.
            cpSync(
                path.resolve(process.cwd(), "extensions/profile-sync/manifest.dev.json"),
                path.join(tmpDir, "manifest.dev.json"),
            );
            const withDev = verifyProfileSyncReleaseDir(tmpDir);
            expect(withDev.ok).toBe(false);
            expect(withDev.errors.some((e: string) => e.includes("manifest.dev.json"))).toBe(true);
            rmSync(path.join(tmpDir, "manifest.dev.json"));

            // Negative control 2: injecting a loopback origin into manifest.json must fail verification.
            const tampered = structuredClone(productionManifest);
            tampered.content_scripts[0].matches.push("http://localhost:5173/Tenno-Hub/*");
            writeFileSync(path.join(tmpDir, "manifest.json"), JSON.stringify(tampered, null, 2), "utf8");
            const withLoopback = verifyProfileSyncReleaseDir(tmpDir);
            expect(withLoopback.ok).toBe(false);
            expect(withLoopback.errors.some((e: string) => /loopback/i.test(e))).toBe(true);

            // Negative control 3: promoting cookies into mandatory permissions must fail verification.
            const mandatoryCookies = structuredClone(productionManifest);
            mandatoryCookies.permissions.push("cookies");
            writeFileSync(path.join(tmpDir, "manifest.json"), JSON.stringify(mandatoryCookies, null, 2), "utf8");
            const withCookies = verifyProfileSyncReleaseDir(tmpDir);
            expect(withCookies.ok).toBe(false);
            expect(withCookies.errors.some((e: string) => /permissions/i.test(e))).toBe(true);

            // Negative control 4: refusing to overwrite an existing directory outside dist-extension/ or tmpdir.
            expect(() => stageProfileSyncRelease(path.resolve(process.cwd(), "extensions/profile-sync"))).toThrow(/Refusing to overwrite/i);

            // Website-hosted deterministic ZIP verification
            const zipA = buildVerifiedProfileSyncZip();
            const zipB = buildVerifiedProfileSyncZip();
            expect(zipA.zipFile).toBe(`tenno-hub-profile-sync-v${productionManifest.version}.zip`);
            expect(zipA.publicPath).toBe(`downloads/tenno-hub-profile-sync-v${productionManifest.version}.zip`);
            expect(zipA.zipSha256).toBe(zipB.zipSha256);
            expect(listZipEntryNames(zipA.zipBytes)).toEqual([...RELEASE_EXTENSION_FILES].sort());
        } finally {
            rmSync(tmpDir, { recursive: true, force: true });
        }
    });
});
