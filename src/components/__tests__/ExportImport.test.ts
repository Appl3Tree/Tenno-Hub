// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ExportImport from "../ExportImport";
import * as googleDrive from "../../lib/googleDrive";
import { MAX_IMPORT_BYTES } from "../../lib/importBounds";
import { makeDefaultState } from "../../store/progressPack";
import { setStorageScope } from "../../store/scopedStorageCore";
import { useTrackerStore } from "../../store/store";

function findButton(root: ParentNode, textMatch: string | RegExp): HTMLButtonElement {
    const buttons = Array.from(root.querySelectorAll("button"));
    const found = buttons.find((btn) => {
        const label = (btn.textContent ?? "").replace(/\s+/g, " ").trim();
        return typeof textMatch === "string" ? label === textMatch : textMatch.test(label);
    });
    if (!found) {
        const available = buttons.map((b) => (b.textContent ?? "").replace(/\s+/g, " ").trim()).join(" | ");
        throw new Error(`Button matching ${String(textMatch)} not found. Available: [${available}]`);
    }
    return found;
}

function freshState(credits: number) {
    const state = structuredClone(makeDefaultState());
    state.inventory.credits = credits;
    return state;
}

function setTextareaValue(textarea: HTMLTextAreaElement, next: string): void {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
    descriptor?.set?.call(textarea, next);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    textarea.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("ExportImport Drive isolation, disclosures & SEC-008 byte bounds", () => {
    let container: HTMLDivElement;
    let root: Root | null = null;
    const revokeSpy = vi.fn((_token: string, done: () => void) => done());
    let nextGisToken: { token: string; expiresIn: number } | null = { token: "gis-tok-1", expiresIn: 3600 };

    beforeEach(() => {
        localStorage.clear();
        revokeSpy.mockClear();
        nextGisToken = { token: "gis-tok-1", expiresIn: 3600 };

        Object.assign(window, {
            google: {
                accounts: {
                    oauth2: {
                        initTokenClient(cfg: {
                            callback: (resp: { access_token: string; expires_in: number }) => void;
                        }) {
                            return {
                                requestAccessToken() {
                                    if (nextGisToken) {
                                        cfg.callback({
                                            access_token: nextGisToken.token,
                                            expires_in: nextGisToken.expiresIn,
                                        });
                                    }
                                },
                            };
                        },
                        revoke: revokeSpy,
                    },
                },
            },
        });

        vi.stubEnv("VITE_GOOGLE_CLIENT_ID", "synthetic-client-id.apps.googleusercontent.com");
        vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

        setStorageScope(null);
        googleDrive.resetDriveSessionForScopeSwitch();
        useTrackerStore.setState({ state: freshState(100) });

        container = document.createElement("div");
        document.body.appendChild(container);
    });

    afterEach(async () => {
        if (root) {
            await act(async () => {
                root?.unmount();
            });
            root = null;
        }
        container.remove();
        localStorage.clear();
        setStorageScope(null);
        googleDrive.resetDriveSessionForScopeSwitch();
        useTrackerStore.setState({ state: freshState(0) });
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it("clears busy, status, copied pack text, and modals on A->B and same-UID ABA switches without applying stale Restore", async () => {
        let resolveRestoreA!: (json: string) => void;
        let resolveConnectB!: () => void;
        vi.spyOn(googleDrive, "restoreFromGoogleDrive").mockImplementation(
            () => new Promise<string>((res) => { resolveRestoreA = res; }),
        );

        const restorePackSpy = vi.spyOn(useTrackerStore.getState(), "restoreProgressPackJson");
        setStorageScope("uid-a");
        useTrackerStore.setState({ state: freshState(1111) });

        root = createRoot(container);
        await act(async () => {
            root!.render(createElement(ExportImport));
        });

        // Copy UID A's Progress Pack into textarea
        await act(async () => {
            findButton(container, "Copy to Text Area").click();
        });
        const textarea = container.querySelector("textarea")!;
        expect(textarea.value).toContain("1111");

        // Connect Drive for UID A
        await act(async () => {
            findButton(container, "Connect Google Drive").click();
        });
        expect(container.textContent).toContain("Connected to Google Drive.");

        // Open Restore modal -> verify explicit Firebase Cloud Sync disclosure
        await act(async () => {
            findButton(container, "Restore from Drive").click();
        });
        const dialogA = document.body.querySelector('[role="alertdialog"]')!;
        expect(dialogA.textContent).toContain("Firebase Cloud Sync");

        // Confirm Restore -> enters async busy state
        await act(async () => {
            findButton(dialogA, "Restore from Drive").click();
        });
        expect(findButton(container, /Restoring…/).disabled).toBe(true);

        // Switch UID A -> UID B while UID A's restore is still pending
        await act(async () => {
            useTrackerStore.setState({ state: freshState(2222) });
            setStorageScope("uid-b");
        });

        // Busy, status, and UID A's exported textarea are cleared immediately
        const connectBtnB = findButton(container, "Connect Google Drive");
        expect(connectBtnB.disabled).toBe(false);
        expect(container.textContent).not.toContain("Connected to Google Drive.");
        expect(textarea.value).toBe("");

        // Start a pending Connect on UID B so B is now legitimately busy
        vi.spyOn(googleDrive, "connect").mockImplementationOnce(
            () => new Promise<void>((res) => { resolveConnectB = res; }),
        );
        await act(async () => {
            connectBtnB.click();
        });
        expect(findButton(container, "Connecting…").disabled).toBe(true);

        // Resolve UID A's stale restore payload -> must NOT apply to store, leak status, or clear UID B's busy state!
        const packFromA = freshState(9999);
        await act(async () => {
            resolveRestoreA(JSON.stringify(packFromA));
            await Promise.resolve();
        });
        expect(restorePackSpy).not.toHaveBeenCalled();
        expect(useTrackerStore.getState().state.inventory.credits).toBe(2222);
        expect(container.textContent).not.toContain("Progress restored from Google Drive.");
        expect(findButton(container, "Connecting…").disabled).toBe(true);

        // Finish UID B's connect, then test same-UID ABA (`uid-b -> null -> uid-b`)
        await act(async () => {
            resolveConnectB();
            await Promise.resolve();
        });
        await act(async () => {
            setStorageScope(null);
            setStorageScope("uid-b");
        });
        expect(findButton(container, "Connect Google Drive").disabled).toBe(false);
    });

    it("discloses guest vs Firebase Cloud Sync destination on Replace and distinguishes Disconnect (revoke) from Forget (no revoke) when active or expired", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-12-26T16:00:00.000Z"));
        nextGisToken = { token: "short-lived-token", expiresIn: 120 };

        setStorageScope(null);
        root = createRoot(container);
        await act(async () => {
            root!.render(createElement(ExportImport));
        });

        // Connect as Guest, then let token expire -> Forget clears browser refs with zero OAuth calls
        await act(async () => {
            findButton(container, "Connect Google Drive").click();
        });
        expect(googleDrive.isConnected()).toBe(true);

        await act(async () => {
            vi.advanceTimersByTime(65_000);
            window.dispatchEvent(new Event("focus"));
        });
        expect(container.textContent).toContain("Session expired");

        await act(async () => {
            findButton(container, "Forget this browser").click();
        });
        await act(async () => {
            const dialog = document.body.querySelector('[role="alertdialog"]')!;
            findButton(dialog, "Forget this browser").click();
        });
        expect(revokeSpy).not.toHaveBeenCalled();
        expect(container.textContent).not.toContain("Session expired");
        expect(googleDrive.wasConnected(null)).toBe(false);

        // Reconnect while active -> Disconnect DOES call OAuth revoke
        nextGisToken = { token: "active-revoke-token", expiresIn: 3600 };
        await act(async () => {
            findButton(container, "Connect Google Drive").click();
        });
        await act(async () => {
            findButton(container, "Disconnect").click();
        });
        await act(async () => {
            const dialog = document.body.querySelector('[role="alertdialog"]')!;
            findButton(dialog, "Disconnect").click();
        });
        expect(revokeSpy).toHaveBeenCalledWith("active-revoke-token", expect.any(Function));

        // Stage Replace from Backup File as Guest -> check Guest disclosure
        const packJson = JSON.stringify(freshState(777));
        const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;

        await act(async () => {
            findButton(container, "Replace from Backup File").click();
            Object.defineProperty(fileInput, "files", {
                configurable: true,
                value: [new File([packJson], "backup.json", { type: "application/json" })],
            });
            fileInput.dispatchEvent(new Event("change", { bubbles: true }));
            await Promise.resolve();
        });
        expect(container.querySelector('[role="alertdialog"]')?.textContent).toContain("guest profile");

        // Switch to signed-in UID -> staged guest replace dialog clears automatically
        await act(async () => {
            setStorageScope("uid-cloud");
        });
        expect(container.querySelector('[role="alertdialog"]')).toBeNull();

        // Stage Replace from Backup File as signed-in UID -> check Firebase Cloud Sync disclosure
        await act(async () => {
            findButton(container, "Replace from Backup File").click();
            Object.defineProperty(fileInput, "files", {
                configurable: true,
                value: [new File([packJson], "backup.json", { type: "application/json" })],
            });
            fileInput.dispatchEvent(new Event("change", { bubbles: true }));
            await Promise.resolve();
        });
        expect(container.querySelector('[role="alertdialog"]')?.textContent).toContain("Firebase Cloud Sync");
    });

    it("enforces SEC-008 byte bounds on file selection, spoofed-size file streams, and multibyte textarea imports without mutating store", async () => {
        const importSpy = vi.spyOn(useTrackerStore.getState(), "importProgressPackJson");
        const restoreSpy = vi.spyOn(useTrackerStore.getState(), "restoreProgressPackJson");

        root = createRoot(container);
        await act(async () => {
            root!.render(createElement(ExportImport));
        });

        const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;

        // 1. Declared file.size > MAX_IMPORT_BYTES rejected pre-read without calling stream() or text()
        const textCalled = vi.fn(async () => "{}");
        const streamCalled = vi.fn();
        await act(async () => {
            findButton(container, "Merge from File").click();
            Object.defineProperty(fileInput, "files", {
                configurable: true,
                value: [{ name: "huge.json", size: MAX_IMPORT_BYTES + 1, text: textCalled, stream: streamCalled }],
            });
            fileInput.dispatchEvent(new Event("change", { bubbles: true }));
            await Promise.resolve();
        });
        expect(textCalled).not.toHaveBeenCalled();
        expect(streamCalled).not.toHaveBeenCalled();
        expect(importSpy).not.toHaveBeenCalled();
        expect(container.textContent).toMatch(/byte limit/i);

        // 2. Spoofed small file.size whose stream exceeds MAX_IMPORT_BYTES in Replace mode cancelled mid-stream before JSON.parse
        let cancelledSpoofedStream = false;
        const half = Math.floor(MAX_IMPORT_BYTES / 2) + 1024;
        await act(async () => {
            findButton(container, "Replace from Backup File").click();
            Object.defineProperty(fileInput, "files", {
                configurable: true,
                value: [{
                    name: "spoofed.json",
                    size: 16,
                    text: async () => "{}",
                    stream: () => new ReadableStream<Uint8Array>({
                        start(controller) {
                            controller.enqueue(new Uint8Array(half));
                            controller.enqueue(new Uint8Array(half));
                        },
                        cancel() {
                            cancelledSpoofedStream = true;
                        },
                    }),
                }],
            });
            fileInput.dispatchEvent(new Event("change", { bubbles: true }));
            await Promise.resolve();
        });
        expect(cancelledSpoofedStream).toBe(true);
        expect(restoreSpy).not.toHaveBeenCalled();
        expect(container.querySelector('[role="alertdialog"]')).toBeNull();
        expect(container.textContent).toMatch(/byte limit/i);

        // 3. Multibyte UTF-8 text exceeding MAX_IMPORT_BYTES (< MAX_IMPORT_BYTES UTF-16 code units, > MAX_IMPORT_BYTES UTF-8 bytes)
        const multibyteOversized = "⚡".repeat(Math.floor(MAX_IMPORT_BYTES / 3) + 64);
        expect(multibyteOversized.length).toBeLessThan(MAX_IMPORT_BYTES);
        const textarea = container.querySelector("textarea")!;

        await act(async () => {
            setTextareaValue(textarea, multibyteOversized);
        });
        expect(textarea.value).toBe("");
        expect(container.textContent).toMatch(/byte limit/i);
        expect(importSpy).not.toHaveBeenCalled();
        expect(useTrackerStore.getState().state.inventory.credits).toBe(100);
    });
});
