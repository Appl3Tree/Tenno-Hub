// @vitest-environment happy-dom
import { webcrypto } from "node:crypto";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UserStateV2 } from "../../domain/models/userState";
import { makeDefaultState } from "../../store/progressPack";
import { setStorageScope, storageKey } from "../../store/scopedStorageCore";
import { useTrackerStore } from "../../store/store";
import Topbar from "../../app/layout/Topbar";
import { PROFILE_EXTENSION_VERSION, PROFILE_EXTENSION_ZIP_FILENAME, _resetProfileExtensionDetectionForTests } from "../../lib/profileExtension";
import Diagnostics from "../Diagnostics";
import Imports from "../Imports";
import Settings from "../Settings";

const audits = vi.hoisted(() => ({ registryLoad: vi.fn(), plannerLoad: vi.fn(), deriveDropMap: vi.fn(() => ({})) }));
vi.mock("../../domain/logic/defectRegistry", async (load) => {
    audits.registryLoad();
    return load();
});
vi.mock("../../domain/logic/requirementEngine", async (load) => {
    audits.plannerLoad();
    return load();
});
vi.mock("../../catalog/items/acquisitionFromDropData", () => ({
    deriveDropDataAcquisitionByCatalogId: audits.deriveDropMap,
}));

const ACCOUNT = "aaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER_ACCOUNT = "bbbbbbbbbbbbbbbbbbbbbbbb";
const MOD = "/Lotus/Powersuits/Jade/SelfBulletAttractorAugmentCard";
const WEAPON = "/Lotus/Weapons/Tenno/Pistol/Pistol";
const ALLOY_PLATE = "/Lotus/Types/Items/MiscItems/AlloyPlate";
const OROKIN_CELL = "items:/Lotus/Types/Items/MiscItems/OrokinCell";
const receiptSelector = '[role="status"][aria-label="Import result"]';

function fixture(credits = 100, accountId = ""): UserStateV2 {
    const state = makeDefaultState();
    return {
        ...state,
        player: { ...state.player, accountId },
        inventory: { credits, platinum: 12, counts: {} },
        mastery: { mastered: {}, overLevelMastered: {}, xpByItem: {} },
        syndicates: [],
    };
}

function officialProfile(accountId = ACCOUNT) {
    return JSON.stringify({ Results: [{ AccountId: { $oid: accountId }, DisplayName: "Synthetic Tenno", PlayerLevel: 11,
        LoadOutInventory: { Weapons: [{ ItemType: WEAPON, XP: 500_000 }] },
        Mods: [{ ItemType: MOD, ItemCount: 2 }], Missions: [{ Tag: "SolNode720", Completes: 1 }],
        DailyAffiliationKahl: 100,
    }] });
}

function changeText(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
    const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
}

function selectFile(input: HTMLInputElement, file: Pick<File, "name" | "size"> & Partial<File>) {
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    input.dispatchEvent(new Event("change", { bubbles: true }));
}

function press(element: HTMLElement, key: string) {
    element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

async function alecaFile(source: object = { MiscItems: [{ ItemType: ALLOY_PLATE, ItemCount: 42 }] }): Promise<File> {
    const key = await webcrypto.subtle.importKey("raw", new TextEncoder().encode("LEO-ALEC\tEO-ALEC"), { name: "AES-CBC" }, false, ["encrypt"]);
    const iv = new Uint8Array([49, 50, 70, 71, 66, 51, 54, 45, 76, 69, 51, 45, 113, 61, 57, 0]);
    const json = JSON.stringify(source);
    const encrypted = await webcrypto.subtle.encrypt({ name: "AES-CBC", iv }, key, new TextEncoder().encode(json));
    return new File([encrypted], "lastData.dat");
}

let container: HTMLDivElement;
let root: Root | null;

function button(label: string | RegExp, context: ParentNode = container) {
    const found = Array.from(context.querySelectorAll("button")).find((candidate) => {
        const name = candidate.getAttribute("aria-label") ?? candidate.textContent?.trim() ?? "";
        return typeof label === "string" ? name === label : label.test(name);
    });
    if (!found) throw new Error(`Button not found: ${String(label)}`);
    return found;
}

async function render(element: ReactElement) {
    root = createRoot(container);
    await act(async () => { root!.render(element); });
}

async function unmount() {
    await act(async () => { root?.unmount(); });
    root = null;
}

function captureDownloads(): Blob[] {
    const blobs: Blob[] = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation((value) => {
        blobs.push(value as Blob);
        return "blob:test-download";
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    return blobs;
}

beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    localStorage.clear();
    setStorageScope(null);
    useTrackerStore.setState({ state: fixture() });
    container = document.createElement("div");
    document.body.append(container);
});

afterEach(async () => {
    await unmount();
    container.remove();
    localStorage.clear();
    setStorageScope(null);
    _resetProfileExtensionDetectionForTests();
    delete document.documentElement.dataset.tennoHubProfileExtension;
    delete document.documentElement.dataset.tennoHubProfileExtensionVersion;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe("Imports & Backups", () => {
    it.each([390, 1280])("offers one linked four-tab source selector at %dpx and supports Arrow/Home/End", async (width) => {
        window.resizeTo(width, 800);
        await render(createElement(Imports));
        const lists = container.querySelectorAll('[role="tablist"]');
        expect(lists).toHaveLength(1);
        expect(lists[0].getAttribute("aria-label")).toBe("Import source");
        const tabs = Array.from(lists[0].querySelectorAll<HTMLButtonElement>('[role="tab"]'));
        expect(tabs.map((tab) => tab.getAttribute("aria-label"))).toEqual(["WarframeStatus API", "Profile JSON", "AlecaFrame", "Tenno-Hub Backup"]);
        const sourceControls = Array.from(container.querySelectorAll("button")).filter((control) => tabs.some((tab) =>
            (control.getAttribute("aria-label") ?? control.textContent?.trim())?.startsWith(tab.getAttribute("aria-label")!),
        ));
        expect(sourceControls).toEqual(tabs);
        for (const tab of tabs) {
            const panel = document.getElementById(tab.getAttribute("aria-controls")!);
            expect(panel?.getAttribute("role")).toBe("tabpanel");
            expect(panel?.getAttribute("aria-labelledby")).toBe(tab.id);
        }
        function expectSelected(index: number) {
            expect(document.activeElement).toBe(tabs[index]);
            expect(container.querySelector('[role="tabpanel"]:not([hidden])')?.getAttribute("aria-labelledby")).toBe(tabs[index].id);
            expect(tabs.map((tab) => tab.tabIndex)).toEqual(tabs.map((_, i) => i === index ? 0 : -1));
            expect(tabs.map((tab) => tab.getAttribute("aria-selected"))).toEqual(tabs.map((_, i) => String(i === index)));
        }
        tabs[0].focus();
        await act(async () => press(tabs[0], "ArrowRight"));
        expectSelected(1);
        const profileText = container.querySelector("textarea")!;
        expect(profileText.labels?.[0].textContent?.trim()).toBe("Paste Official Profile JSON");
        expect(container.querySelector('input[type="file"]')?.getAttribute("aria-label")).toBe("Select official profile JSON or HTML file");
        await act(async () => press(tabs[1], "End"));
        expectSelected(3);
        expect(container.querySelector("textarea")?.labels?.[0].textContent?.trim()).toBe("Progress Pack JSON");
        expect(container.querySelector('input[type="file"]')?.getAttribute("aria-label")).toBe("Select Progress Pack file");
        await act(async () => press(tabs[3], "Home"));
        expectSelected(0);
        await act(async () => press(tabs[0], "ArrowLeft"));
        expectSelected(3);
    });

    it("does not show an applied diff for account, platform, inventory, or cancelled preview edits", async () => {
        vi.setSystemTime(new Date("2026-02-01T00:00:00Z"));
        await render(createElement(Imports));
        const initialState = useTrackerStore.getState().state;
        await act(async () => button("Profile JSON").click());
        await act(async () => {
            useTrackerStore.getState().setAccountId(ACCOUNT);
            useTrackerStore.getState().setCredits(123);
            const platform = container.querySelector("select")!;
            platform.value = "Xbox";
            platform.dispatchEvent(new Event("change", { bubbles: true }));
        });
        expect(useTrackerStore.getState().state).not.toBe(initialState);
        expect(useTrackerStore.getState().state.player).toMatchObject({ accountId: ACCOUNT, platform: "Xbox" });
        expect(container.querySelector(receiptSelector)).toBeNull();
        const before = useTrackerStore.getState().state;
        await act(async () => changeText(container.querySelector("textarea")!, officialProfile()));
        await act(async () => button("Review & Preview Changes").click());
        expect(container.textContent).toContain("Ready to apply");
        expect(container.querySelector(receiptSelector)).toBeNull();
        await act(async () => button("Cancel").click());
        expect(container.textContent).not.toContain("Ready to apply");
        expect(container.querySelector(receiptSelector)).toBeNull();
        expect(useTrackerStore.getState().state).toBe(before);
    });

    it("announces the completed Profile Viewing Data import once, and never claims changes on replay or mismatch", async () => {
        await render(createElement(Imports));
        await act(async () => button("Profile JSON").click());
        async function preview(raw: string) {
            await act(async () => changeText(container.querySelector("textarea")!, raw));
            await act(async () => button("Review & Preview Changes").click());
        }
        await preview(officialProfile());
        expect(container.querySelector(receiptSelector)).toBeNull();
        // The preview counted one mod, but a manual record entered before confirmation must be preserved.
        await act(async () => useTrackerStore.getState().setModCount(MOD, 3));
        await act(async () => {
            button("Confirm & Apply Import").click();
            // The import awaits its parser; this edit lands before the guarded write.
            useTrackerStore.getState().setCredits(199);
        });
        expect(container.querySelectorAll(receiptSelector)).toHaveLength(1);
        expect(container.querySelector(receiptSelector)?.textContent).toBe("Applied import diff: Profile Viewing Data JSON (pasted JSON) · Mastery Rank — → 11 · +1 mastered (XP claimed) · Profile details · Account observations · Missions & Star Chart");
        expect(useTrackerStore.getState().state.player.accountId).toBe(ACCOUNT);
        expect(useTrackerStore.getState().state.inventory.counts[`mods:${MOD}`]).toBe(3);

        vi.setSystemTime(new Date("2026-12-01T00:00:00Z"));
        await preview(officialProfile());
        await act(async () => button("Confirm & Apply Import").click());
        expect(container.querySelector(receiptSelector)?.textContent).toBe("Import complete: Profile Viewing Data JSON (pasted JSON) · No new changes");

        await preview(officialProfile(OTHER_ACCOUNT));
        const before = useTrackerStore.getState().state;
        const persisted = localStorage.getItem(storageKey(null));
        const changed = vi.fn();
        const unsubscribe = useTrackerStore.subscribe(changed);
        try {
            await act(async () => button("Confirm & Apply Import").click());
            expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/account identit|different account/i);
            expect(changed).not.toHaveBeenCalled();
            expect(useTrackerStore.getState().state).toBe(before);
            expect(localStorage.getItem(storageKey(null))).toBe(persisted);
            expect(container.querySelector(receiptSelector)).toBeNull();
        } finally {
            unsubscribe();
        }
    });

    it("drops a pending WarframeStatus fetch on scope ABA and reports a subsequent confirmed import", async () => {
        const stale = Promise.withResolvers<Response>();
        const fetch = vi.fn<typeof globalThis.fetch>().mockReturnValueOnce(stale.promise).mockImplementation(async () =>
            Response.json({ displayName: "Synthetic Tenno", accountId: ACCOUNT, missions: [{ nodeKey: "SolNode720" }] }),
        );
        vi.stubGlobal("fetch", fetch);
        useTrackerStore.setState({ state: fixture(100, ACCOUNT) });
        await render(createElement(Imports));
        await act(async () => button("Fetch & Preview Profile").click());
        await act(async () => {
            setStorageScope("synthetic-other");
            setStorageScope(null);
            stale.resolve(Response.json({ displayName: "Stale profile", accountId: ACCOUNT }));
        });
        expect(container.textContent).not.toContain("Stale profile");
        expect(container.querySelector(receiptSelector)).toBeNull();
        expect(useTrackerStore.getState().state.player.displayName).toBe("");
        await act(async () => button("Fetch & Preview Profile").click());
        expect(container.textContent).toContain("Ready to apply");
        expect(container.querySelector(receiptSelector)).toBeNull();
        await act(async () => button("Confirm & Apply Import").click());
        expect(container.querySelector(receiptSelector)?.textContent).toBe("Applied import diff: WarframeStatus API · Profile details · Account observations · Missions & Star Chart");
    });

    it("focuses Cancel before AlecaFrame apply, restores focus on Escape, and discards scoped previews", async () => {
        vi.stubGlobal("crypto", webcrypto);
        const file = await alecaFile();
        await render(createElement(Imports));
        await act(async () => { button("AlecaFrame").click(); await vi.dynamicImportSettled(); });
        const input = container.querySelector<HTMLInputElement>('input[aria-label="Select AlecaFrame lastData.dat"]')!;
        const decrypt = vi.spyOn(webcrypto.subtle, "decrypt");
        async function loadFile() {
            decrypt.mockClear();
            await act(async () => {
                selectFile(input, file);
                await vi.waitFor(() => expect(decrypt).toHaveBeenCalledOnce(), { interval: 5 });
                await decrypt.mock.results[0].value;
            });
        }
        await loadFile();
        const review = button(/^Review \d+ planned changes$/);
        await act(async () => review.click());
        const dialog = container.querySelector('[role="dialog"]')!;
        expect(document.activeElement).toBe(button("Cancel", dialog));
        await act(async () => press(button("Cancel", dialog), "Escape"));
        expect(document.activeElement).toBe(review);
        expect(container.querySelector('[role="dialog"]')).toBeNull();
        expect(container.querySelector(receiptSelector)).toBeNull();
        expect(useTrackerStore.getState().state.inventory.counts[`items:${ALLOY_PLATE}`]).toBeUndefined();

        await act(async () => review.click());
        await act(async () => setStorageScope("another-scope"));
        expect(container.querySelector('[role="dialog"]')).toBeNull();
        expect(container.textContent).not.toContain("Review inventory values");
        expect(container.querySelector(receiptSelector)).toBeNull();
        await loadFile();
        await act(async () => button(/^Review \d+ planned changes$/).click());
        await act(async () => button("Import without backup").click());
        expect(useTrackerStore.getState().state.inventory.counts[`items:${ALLOY_PLATE}`]).toBe(42);
        expect(container.querySelector(receiptSelector)?.textContent).toMatch(/^Applied import diff: AlecaFrame lastData\.dat · \+1 owned items$/);
        await loadFile();
        expect(container.textContent).toContain("No new changes to apply.");
        expect(container.querySelector(receiptSelector)).toBeNull();
    });

    it("reviews Foundry-only additions and removals separately and rechecks a changed queue before applying", async () => {
        vi.stubGlobal("crypto", webcrypto);
        const cipherId = "items:/Lotus/Types/Restoratives/Cipher";
        const queued = await alecaFile({ PendingRecipes: [{ ItemType: "/Lotus/Types/StoreItems/Consumables/TenCipherBlueprint" }] });
        const empty = await alecaFile({ PendingRecipes: [] });
        const initial = fixture();
        initial.inventory.counts[cipherId] = 2;
        useTrackerStore.setState({ state: initial });
        await render(createElement(Imports));
        await act(async () => { button("AlecaFrame").click(); await vi.dynamicImportSettled(); });
        const input = container.querySelector<HTMLInputElement>('input[aria-label="Select AlecaFrame lastData.dat"]')!;
        const decrypt = vi.spyOn(webcrypto.subtle, "decrypt");
        async function loadFile(file: File) {
            decrypt.mockClear();
            await act(async () => {
                selectFile(input, file);
                await vi.waitFor(() => expect(decrypt).toHaveBeenCalledOnce(), { interval: 5 });
                await decrypt.mock.results[0].value;
            });
        }
        await loadFile(queued);
        expect(container.textContent).toContain("10 copies to add, 0 copies to remove from In Foundry.");
        await act(async () => button("Review 1 planned changes").click());
        await act(async () => button("Import without backup").click());
        expect(useTrackerStore.getState().state.inventory.foundryCounts).toEqual({ [cipherId]: 10 });
        expect(container.querySelector(receiptSelector)?.textContent).toContain("In Foundry: +10 copies");

        await loadFile(empty);
        const keepCount = container.querySelector<HTMLInputElement>('input[aria-label^="Keep local In Foundry count for "]')!;
        await act(async () => keepCount.click());
        expect(button("Review 0 planned changes").disabled).toBe(true);
        await act(async () => keepCount.click());
        await act(async () => button("Review 1 planned changes").click());
        expect(container.querySelector('[role="dialog"]')?.textContent).toContain("0 copies to add, 10 copies to remove from In Foundry.");
        await act(async () => useTrackerStore.getState().adjustFoundryCount(cipherId, 1));
        await act(async () => button("Import without backup").click());
        expect(useTrackerStore.getState().state.inventory.foundryCounts).toEqual({ [cipherId]: 11 });
        expect(container.querySelector(receiptSelector)).toBeNull();
        await act(async () => button("Review 1 planned changes").click());
        await act(async () => button("Import without backup").click());
        expect(useTrackerStore.getState().state.inventory.foundryCounts).toEqual({});
        expect(useTrackerStore.getState().state.inventory.counts[cipherId]).toBe(2);
        expect(container.querySelector(receiptSelector)?.textContent).toContain("In Foundry: −11 copies");
    });

    it("discards a Replace picker result after the scope changes instead of merging it into the new profile", async () => {
        useTrackerStore.setState({ state: fixture(999, ACCOUNT) });
        const staleBackup = useTrackerStore.getState().exportProgressPackJson();
        await render(createElement(Imports));
        await act(async () => button("Tenno-Hub Backup").click());
        const input = container.querySelector<HTMLInputElement>('input[aria-label="Select Progress Pack file"]')!;
        await act(async () => button("Replace from Backup File").click());
        await act(async () => {
            setStorageScope("different-tenant");
            useTrackerStore.setState({ state: fixture(200, ACCOUNT) });
        });

        const before = useTrackerStore.getState().state;
        const saved = localStorage.getItem(storageKey("different-tenant"));
        const storageWrite = vi.spyOn(Storage.prototype, "setItem");
        const stateChange = vi.fn();
        const unsubscribe = useTrackerStore.subscribe(stateChange);
        const read = vi.fn(async () => staleBackup);
        try {
            await act(async () => selectFile(input, { name: "stale-backup.json", size: staleBackup.length, text: read }));
            expect(read).not.toHaveBeenCalled();
            expect(stateChange).not.toHaveBeenCalled();
            expect(storageWrite).not.toHaveBeenCalled();
            expect(useTrackerStore.getState().state).toBe(before);
            expect(localStorage.getItem(storageKey("different-tenant"))).toBe(saved);
            expect(container.querySelector('[role="alertdialog"]')).toBeNull();
            expect(container.querySelector(receiptSelector)).toBeNull();
        } finally {
            unsubscribe();
        }
    });

    it("backs up, merges, reloads, and restores the exact prior content through confirmed replacement", async () => {
        const state = fixture(100, ACCOUNT);
        state.player.displayName = "Before import";
        state.inventory.counts[OROKIN_CELL] = 5;
        state.goals = [{ id: "retain-goal", type: "item", catalogId: OROKIN_CELL, qty: 4, isActive: true, note: "Local only", createdAtIso: state.meta.createdAtIso, updatedAtIso: state.meta.updatedAtIso }];
        expect(useTrackerStore.getState().restoreProgressPackJson(JSON.stringify(state)).ok).toBe(true);
        const downloads = captureDownloads();
        await render(createElement(Imports));
        await act(async () => button("Tenno-Hub Backup").click());
        await act(async () => button("Download Backup").click());
        const baseline = JSON.parse(await downloads[0].text()) as UserStateV2;

        const merge = { ...baseline, inventory: { ...baseline.inventory, credits: 800, counts: { [OROKIN_CELL]: 11 } } };
        await act(async () => changeText(container.querySelector("textarea")!, JSON.stringify(merge)));
        await act(async () => button("Merge from Text").click());
        expect(container.querySelector(receiptSelector)?.textContent, container.querySelector('[aria-live="polite"]')?.textContent ?? "No merge result").toContain("Applied import diff: Progress Pack (merge) · +700 Credits");
        expect(useTrackerStore.getState().state.inventory.counts[OROKIN_CELL]).toBe(11);
        await act(async () => button("Merge from Text").click());
        expect(container.querySelector(receiptSelector)?.textContent).toBe("Import complete: Progress Pack (merge) · No new changes");

        await unmount();
        const persisted = localStorage.getItem(storageKey(null))!;
        useTrackerStore.setState({ state: fixture(0) });
        localStorage.setItem(storageKey(null), persisted);
        await useTrackerStore.persist.rehydrate();
        expect(useTrackerStore.getState().state.inventory.credits).toBe(800);
        expect(useTrackerStore.getState().state.goals[0].note).toBe("Local only");
        await render(createElement(Imports));
        await act(async () => button("Tenno-Hub Backup").click());
        expect(container.querySelector(receiptSelector)).toBeNull();
        const input = container.querySelector<HTMLInputElement>('input[aria-label="Select Progress Pack file"]')!;
        const trigger = button("Replace from Backup File");
        const backupFile = new File([downloads[0]], "backup.json", { type: "application/json" });
        async function stageReplacement() {
            await act(async () => { trigger.click(); selectFile(input, backupFile); });
            return container.querySelector('[role="alertdialog"]')!;
        }
        let dialog = await stageReplacement();
        expect(document.activeElement).toBe(button("Cancel", dialog));
        await act(async () => press(button("Cancel", dialog), "Escape"));
        expect(document.activeElement).toBe(trigger);
        expect(useTrackerStore.getState().state.inventory.credits).toBe(800);
        expect(container.querySelector(receiptSelector)).toBeNull();

        dialog = await stageReplacement();
        await act(async () => button("Replace progress", dialog).click());
        expect(document.activeElement).toBe(trigger);
        expect(container.querySelector(receiptSelector)?.textContent).toContain("Applied import diff: Progress Pack (replace) · -700 Credits");
        const restored = JSON.parse(useTrackerStore.getState().exportProgressPackJson()) as UserStateV2;
        expect(restored).toEqual({ ...baseline, meta: { ...baseline.meta, updatedAtIso: restored.meta.updatedAtIso } });
    });

    it("serves a direct website .zip download instead of GitHub links and cleans up Topbar profile data & stale extension errors", async () => {
        const seeded = fixture(0, ACCOUNT);
        seeded.inventory.platinum = 0;
        seeded.player = {
            ...seeded.player,
            accountId: ACCOUNT,
            platform: "Xbox",
            displayName: "Skyrish",
            clanName: "Starborn Legion#195",
            masteryRank: 34,
        };
        seeded.accountObservations = {
            source: "warframe-profile",
            importedAt: "2026-12-30T12:00:00.000Z",
            accountId: ACCOUNT,
        };
        // Legacy unscoped timestamp from another profile must never leak into the drawer
        localStorage.setItem("wft_last_profile_import", "LEAKED_UNSCOPED_TIMESTAMP");
        useTrackerStore.setState({ state: seeded });

        await render(createElement(Topbar));
        const toggle = button(/Open profile settings for Skyrish/);
        // MR 34 renders as LR 4, and 0/0 unimported currencies are hidden on the topbar pill
        expect(toggle.textContent).toContain("LR 4");
        expect(toggle.textContent).not.toContain("MR 34");
        expect(toggle.textContent).not.toContain("₢");

        await act(async () => toggle.click());
        const popover = container.querySelector("#profile-popover")!;
        expect(popover.textContent).toContain("Clan: Starborn Legion#195");
        expect(popover.textContent).toContain("LR 4");
        expect(popover.textContent).toContain("Official API");
        expect(popover.textContent).toContain("Saved balances");
        expect(popover.textContent).toContain("AlecaFrame or manual");
        expect(popover.textContent).not.toContain("LEAKED_UNSCOPED_TIMESTAMP");

        // Non-PC platform disables PC-only WarframeStatus sync
        const wsBtn = button(/WarframeStatus \(PC only\)/, popover) as HTMLButtonElement;
        expect(wsBtn.disabled).toBe(true);

        // No GitHub links or defunct warframe.com/api/user-data links anywhere in the profile popover; direct .zip download is exposed
        const anchors = Array.from(popover.querySelectorAll("a"));
        expect(anchors.some((a) => a.href.includes("github.com"))).toBe(false);
        expect(anchors.some((a) => a.href.includes("/api/user-data"))).toBe(false);
        expect(anchors.some((a) => a.getAttribute("href") === "https://www.warframe.com/")).toBe(true);
        expect(popover.textContent).toContain("24-character hex string");
        expect(popover.textContent).toContain("gid");
        expect(popover.textContent).toContain("Enable Account ID detection");
        const zipLinks = anchors.filter((a) => a.getAttribute("download") === PROFILE_EXTENSION_ZIP_FILENAME);
        expect(zipLinks.length).toBeGreaterThanOrEqual(1);
        expect(zipLinks[0].getAttribute("href")).toContain(`downloads/${PROFILE_EXTENSION_ZIP_FILENAME}`);

        // Simulate an outdated v1.2.0 extension responding and throwing Extension context invalidated.
        await act(async () => {
            window.dispatchEvent(
                new MessageEvent("message", {
                    source: window,
                    origin: window.location.origin,
                    data: { type: "tenno-hub:profile-extension-pong", version: "1.2.0" },
                }),
            );
        });
        expect(popover.textContent).toContain(`Extension update available (v${PROFILE_EXTENSION_VERSION}).`);

        const origPostMessage = window.postMessage.bind(window);
        vi.spyOn(window, "postMessage").mockImplementation((message: unknown, targetOrigin: unknown) => {
            const payload = message as { type?: string; requestId?: string };
            if (payload?.type === "tenno-hub:profile-extension-fetch" && payload.requestId) {
                queueMicrotask(() => {
                    window.dispatchEvent(
                        new MessageEvent("message", {
                            source: window,
                            origin: window.location.origin,
                        data: {
                            type: "tenno-hub:profile-extension-result",
                            requestId: payload.requestId,
                            ok: false,
                            error: "The extension was reloaded or updated. Refresh this Tenno Hub tab and try again.",
                        },
                        }),
                    );
                });
                return;
            }
            origPostMessage(message, targetOrigin as string);
        });

        await act(async () => {
            button("Sync Official Profile (Extension)", popover).click();
            await vi.dynamicImportSettled();
            await Promise.resolve();
        });
        const alertBox = popover.querySelector('[role="alert"]')!;
        expect(alertBox.textContent).toContain("The extension was reloaded or updated. Refresh this Tenno Hub tab and try again.");
        expect(alertBox.textContent).not.toContain("Extension sync failed:");
        expect(alertBox.textContent).not.toContain("..");
        expect(button("Reload page", alertBox)).toBeDefined();
    });

    it("provides accurate gid Account ID guidance on Imports and Settings without defunct api/user-data links", async () => {
        await render(createElement(Imports));
        // WarframeStatus tab
        expect(container.textContent).toContain("How to find your Warframe Account ID");
        expect(Array.from(container.querySelectorAll("a")).some((a) => a.href.includes("/api/user-data"))).toBe(false);

        // Profile JSON tab
        await act(async () => button("Profile JSON").click());
        expect(container.textContent).toContain("How to find your Warframe Account ID");
        expect(container.textContent).toContain("gid");
        expect(container.textContent).not.toContain("user_id");
        expect(Array.from(container.querySelectorAll("a")).some((a) => a.href.includes("/api/user-data"))).toBe(false);
        expect(Array.from(container.querySelectorAll("a")).some((a) => a.getAttribute("download") === PROFILE_EXTENSION_ZIP_FILENAME)).toBe(true);

        await unmount();

        // Settings Troubleshooting tab
        await render(createElement(Settings));
        await act(async () => button("Troubleshooting").click());
        expect(container.textContent).toContain("Account ID help");
        expect(container.textContent).toContain("24-character hex string");
        expect(container.textContent).toContain("gid");
        expect(container.textContent).not.toContain("If support asks");
        expect(Array.from(container.querySelectorAll("a")).some((a) => a.href.includes("/api/user-data"))).toBe(false);
    });
});

describe("Troubleshooting and Diagnostics", () => {
    it("shows a selectable redacted fallback and downloads the same payload when clipboard access is denied", async () => {
        const state = fixture(100, ACCOUNT);
        state.player.displayName = "Do not share this name";
        state.inventory.counts[OROKIN_CELL] = 5;
        useTrackerStore.setState({ state });
        const writeText = vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new DOMException("Permission denied", "NotAllowedError"));
        const downloads = captureDownloads();
        await render(createElement(Settings));
        await act(async () => button("Troubleshooting").click());
        await act(async () => button("Copy Troubleshooting Info").click());
        const fallback = container.querySelector<HTMLTextAreaElement>("textarea[readonly]")!;
        expect(fallback.labels?.[0].textContent).toContain("Redacted troubleshooting info");
        expect(fallback.checkVisibility()).toBe(true);
        expect(JSON.parse(fallback.value)).toEqual({ build: "unknown", profile: "saved", goals: 0, inventory: 1, platform: "PC" });
        expect(fallback.value).not.toMatch(new RegExp(`${ACCOUNT}|Do not share|OrokinCell`));
        expect(writeText).toHaveBeenCalledWith(fallback.value);
        fallback.focus();
        expect(fallback.selectionEnd - fallback.selectionStart).toBe(fallback.value.length);
        await act(async () => button("Download Troubleshooting Info").click());
        expect(await downloads[0].text()).toBe(fallback.value);
    });

    it("reports an actionable size error and avoids clipboard/download for oversized support exports", async () => {
        const build = document.createElement("meta");
        build.name = "wfpt-build-id";
        // A payload below 16 KiB in UTF-16 code units but over the UTF-8 budget.
        build.content = "⚡".repeat(6_000);
        document.head.append(build);
        try {
            const writeText = vi.spyOn(navigator.clipboard, "writeText");
            const downloads = captureDownloads();
            await render(createElement(Settings));
            await act(async () => button("Troubleshooting").click());
            await act(async () => button("Copy Troubleshooting Info").click());
            expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/exceeds 16 KiB.*Reload/);
            expect(writeText).not.toHaveBeenCalled();
            expect(container.querySelector("textarea")).toBeNull();
            expect(downloads).toHaveLength(0);
        } finally {
            build.remove();
        }
    });

    it("skips unopened audits and never substitutes a source after a failed exact-ID lookup", async () => {
        await render(createElement(Diagnostics));
        expect(container.textContent).toContain("Choose a diagnostic section");
        expect(container.querySelector("table, pre, progress")).toBeNull();
        expect(audits.registryLoad).not.toHaveBeenCalled();
        expect(audits.plannerLoad).not.toHaveBeenCalled();
        expect(audits.deriveDropMap).not.toHaveBeenCalled();
        await act(async () => button("All Sections").click());
        expect(container.querySelectorAll("details:not([open])")).toHaveLength(5);
        expect(container.querySelector("table, pre, progress")).toBeNull();
        expect(audits.deriveDropMap).not.toHaveBeenCalled();
        await act(async () => { button("Snapshots & Sanity").click(); await vi.dynamicImportSettled(); });
        const section = Array.from(container.querySelectorAll("section")).find((entry) => entry.querySelector("h2")?.textContent === "Source ID lookup")!;
        const input = section.querySelector("input")!;
        await act(async () => changeText(input, "data:node/earth/cetus"));
        await act(async () => button("Look up source", section).click());
        expect(section.querySelector('[aria-label="Source lookup result"]')?.textContent).toContain("Node: Earth - Cetus");
        await act(async () => changeText(input, "data:node/nonexistent"));
        await act(async () => button("Look up source", section).click());
        expect(section.querySelector('[role="alert"]')?.textContent).toMatch(/Unknown source ID.*data:node\/nonexistent.*Copy the exact ID/);
        expect(section.querySelector('[aria-label="Source lookup result"]')).toBeNull();
        expect(section.textContent).not.toContain("Node: Earth - Cetus");
        expect(audits.registryLoad).not.toHaveBeenCalled();
        expect(audits.plannerLoad).not.toHaveBeenCalled();
        expect(audits.deriveDropMap).not.toHaveBeenCalled();
    });
});
