import { useTrackerStore } from "../store/store";
import { makeDefaultState } from "../store/progressPack";
import { readScopedState, setStorageScope, storageKey } from "../store/scopedStorage";
import type { UserStateV2 } from "../domain/models/userState";
import type { User } from "firebase/auth";
import { cloudConfigured } from "./cloudConfig";
import { collectLegacyProgressExtras } from "../store/progressExtras";

type Runtime = typeof import("./firebaseRuntime");
type Meta = { revision: number; dirty: boolean };
export type CloudView = {
    phase: "disabled" | "loading" | "guest" | "choose" | "ready" | "error";
    user: User | null;
    message: string;
    saving: boolean;
    hasCloud?: boolean;
    conflict?: boolean;
    recovery?: { displayName: string; masteryRank: number | null; inventoryEntries: number } | null;
};

function metaKey(uid: string) { return `${storageKey(uid)}_sync`; }
function readMeta(uid: string): Meta | null {
    try {
        const value = JSON.parse(localStorage.getItem(metaKey(uid)) ?? "null");
        return value && Number.isSafeInteger(value.revision) && value.revision >= 0 && typeof value.dirty === "boolean" ? value : null;
    } catch { return null; }
}
function writeMeta(uid: string, meta: Meta) {
    localStorage.setItem(metaKey(uid), JSON.stringify(meta));
}
function clearAccountStorage(uid: string) {
    try {
        localStorage.removeItem?.(storageKey(uid));
        localStorage.removeItem?.(metaKey(uid));
    } catch {
        // Ignore storage cleanup errors in restricted environments.
    }
}
function message(error: unknown) { return error instanceof Error ? error.message : String(error); }
function equalExcept(a: object, b: object, excluded: string[]) {
    const left = a as Record<string, unknown>;
    const right = b as Record<string, unknown>;
    return [...new Set([...Object.keys(left), ...Object.keys(right)])]
        .every(key => excluded.includes(key) || left[key] === right[key]);
}

export class CloudSync {
    private view: CloudView = { phase: cloudConfigured ? "loading" : "disabled", user: null, message: "", saving: false };
    private listeners = new Set<() => void>();
    private runtime: Runtime | null = null;
    private activeUid: string | null = null;
    private epoch = 0;
    private revision = 0;
    private dirty = false;
    private edit = 0;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private saving: Promise<boolean> | null = null;
    private remote: { revision: number; state: UserStateV2 } | null = null;
    private candidate: UserStateV2 | null = null;
    private candidateRevision = 0;
    private applying = false;
    private guestEditedDuringLoad = false;
    private guestDuringLoad: UserStateV2 | null = null;
    private pageDuringLoad: UserStateV2["ui"]["activePage"] | null = null;

    private replaceState(state: UserStateV2) {
        this.applying = true;
        try { useTrackerStore.setState({ state }); }
        finally { this.applying = false; }
    }

    getSnapshot = () => this.view;
    subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
    private update(patch: Partial<CloudView>) {
        this.view = { ...this.view, ...patch };
        this.listeners.forEach(fn => fn());
    }
    private cancelTimer() { if (this.timer) clearTimeout(this.timer); this.timer = undefined; }
    private schedule() {
        this.cancelTimer();
        this.timer = setTimeout(() => { void this.flush(); }, 1200);
    }
    private restoreGuest() {
        if (!this.activeUid) return;
        const guest = readScopedState(null) ?? makeDefaultState();
        this.activeUid = null;
        this.dirty = false;
        this.revision = 0;
        this.edit = 0;
        setStorageScope(null);
        this.replaceState(guest);
    }
    private activate(state: UserStateV2, revision: number, dirty: boolean) {
        const uid = this.view.user?.uid;
        if (!uid) return;
        this.activeUid = uid;
        this.revision = revision;
        this.dirty = dirty;
        this.edit = 0;
        if (this.pageDuringLoad !== null) {
            state = { ...state, ui: { ...state.ui, activePage: this.pageDuringLoad } };
        }
        this.pageDuringLoad = null;
        this.guestEditedDuringLoad = false;
        this.guestDuringLoad = null;
        setStorageScope(uid);
        this.replaceState(state);
        writeMeta(uid, { revision, dirty });
        this.update({ phase: "ready", saving: false, message: dirty ? "Waiting to sync" : "Synced", conflict: false, recovery: null });
        if (dirty) this.schedule();
    }
    private async open(user: User | null, pending?: { state: UserStateV2; revision: number }) {
        const epoch = ++this.epoch;
        if (this.view.user && this.view.user.uid !== user?.uid) this.pageDuringLoad = null;
        this.cancelTimer();
        this.saving = null;
        this.restoreGuest();
        this.remote = null;
        this.candidate = null;
        this.guestDuringLoad = null;
        this.update({ recovery: null });
        if (!user) {
            this.guestEditedDuringLoad = false;
            this.pageDuringLoad = null;
            this.update({ phase: "guest", user: null, message: "Stored on this device", saving: false, conflict: false });
            return;
        }
        this.update({ phase: "loading", user, message: "Loading cloud progress", saving: false, conflict: false });
        // Show this account's last saved copy immediately. Until the cloud revision
        // is known, edits remain local and cannot be uploaded.
        const metaAtOpen = readMeta(user.uid);
        const cachedAtOpen = pending?.state ?? readScopedState(user.uid);
        const revisionAtOpen = pending?.revision ?? metaAtOpen?.revision;
        if (this.guestEditedDuringLoad) {
            this.guestDuringLoad = readScopedState(null) ?? useTrackerStore.getState().state;
        }
        if (cachedAtOpen && revisionAtOpen !== undefined) {
            this.activeUid = user.uid;
            this.revision = revisionAtOpen;
            this.dirty = !!pending || !!metaAtOpen?.dirty;
            this.edit = 0;
            setStorageScope(user.uid);
            this.replaceState(cachedAtOpen);
            if (this.dirty) writeMeta(user.uid, { revision: this.revision, dirty: true });
        }
        try {
            const remote = await this.runtime!.loadCloud(user.uid);
            if (epoch !== this.epoch) return;
            this.remote = remote;
            const meta = readMeta(user.uid);
            const cached = this.activeUid === user.uid ? useTrackerStore.getState().state : pending?.state ?? readScopedState(user.uid);
            const pendingRevision = this.activeUid === user.uid ? this.revision : pending?.revision ?? meta?.revision;
            if ((this.dirty || pending || meta?.dirty) && cached && pendingRevision !== undefined) {
                if (pendingRevision === (remote?.revision ?? 0)) {
                    this.activate(cached, pendingRevision, true);
                    return;
                }
                this.candidate = cached;
                this.candidateRevision = remote?.revision ?? 0;
                this.update({ phase: "choose", hasCloud: !!remote, conflict: true, message: "Local changes and cloud progress differ." });
                return;
            }
            if ((this.guestDuringLoad || this.guestEditedDuringLoad) && remote) {
                const guest = this.guestDuringLoad ?? readScopedState(null) ?? useTrackerStore.getState().state;
                this.candidate = { ...guest, progressExtras: collectLegacyProgressExtras(guest.progressExtras) };
                this.candidateRevision = remote.revision;
                this.update({ phase: "choose", hasCloud: true, conflict: true, message: "Guest changes and cloud progress differ." });
                return;
            }
            if (!remote && this.activeUid === user.uid && cached && pendingRevision !== undefined) {
                this.candidate = cached;
                this.candidateRevision = 0;
                this.update({ phase: "choose", hasCloud: false, conflict: true, message: "Cloud progress was not found. A local account copy is available." });
                return;
            }
            this.guestEditedDuringLoad = false;
            this.guestDuringLoad = null;
            if (remote) {
                this.activate(remote.state, remote.revision, false);
                return;
            }
            const guest = readScopedState(null) ?? useTrackerStore.getState().state;
            this.candidate = { ...guest, progressExtras: collectLegacyProgressExtras(guest.progressExtras) };
            this.candidateRevision = 0;
            this.update({ phase: "choose", hasCloud: false, conflict: false, message: "Choose how to initialize your cloud profile." });
        } catch (error) {
            if (epoch === this.epoch) this.update({ phase: "error", message: `Could not load cloud progress: ${message(error)}` });
        }
    }
    start = () => {
        if (!cloudConfigured) return () => {};
        let alive = true;
        let unsubscribeAuth: (() => void) | undefined;
        const unsubscribeStore = useTrackerStore.subscribe((next, previous) => {
            if (this.applying || next.state === previous.state) return;
            if ((this.view.phase === "loading" || this.view.phase === "error") &&
                next.state.ui.activePage !== previous.state.ui.activePage &&
                equalExcept(next.state, previous.state, ["ui", "meta"]) &&
                equalExcept(next.state.ui, previous.state.ui, ["activePage"])) {
                this.pageDuringLoad = next.state.ui.activePage;
                return;
            }
            if (!this.activeUid && (this.view.phase === "loading" || this.view.phase === "error")) {
                // Navigation and timestamps alone should not trigger a conflict.
                const keys = new Set([...Object.keys(next.state), ...Object.keys(previous.state)]);
                this.guestEditedDuringLoad ||= [...keys].some(key =>
                    key !== "ui" && key !== "meta" &&
                    next.state[key as keyof UserStateV2] !== previous.state[key as keyof UserStateV2]);
                return;
            }
            if (!this.activeUid || !["ready", "loading", "error"].includes(this.view.phase)) return;
            this.edit++;
            this.dirty = true;
            try { writeMeta(this.activeUid, { revision: this.revision, dirty: true }); }
            catch { this.update({ message: "Local storage is full. Export a Progress Pack before closing this tab." }); }
            if (this.view.phase === "ready") {
                this.update({ message: "Waiting to sync" });
                this.schedule();
            }
        });
        const online = () => { if (this.dirty && this.view.phase === "ready") void this.flush(); };
        window.addEventListener("online", online);
        void import("./firebaseRuntime").then(runtime => {
            if (!alive) return;
            this.runtime = runtime;
            unsubscribeAuth = runtime.subscribeAuth(
                user => { if (this.view.user?.uid !== user?.uid || this.view.phase === "loading") void this.open(user); },
                error => { this.update({ phase: "error", message: message(error) }); }
            );
        }).catch(error => { if (alive) this.update({ phase: "error", message: message(error) }); });
        return () => {
            alive = false;
            ++this.epoch;
            this.cancelTimer();
            unsubscribeAuth?.();
            unsubscribeStore();
            window.removeEventListener("online", online);
        };
    };
    signIn = async () => {
        if (!this.runtime) throw new Error("Firebase is not ready.");
        await this.runtime.signIn();
    };
    signInEmail = async (email: string, password: string, create: boolean) => {
        if (!this.runtime) throw new Error("Firebase is not ready.");
        if (create) await this.runtime.registerEmail(email, password);
        else await this.runtime.signInEmail(email, password);
    };
    resetPassword = async (email: string) => {
        if (!this.runtime) throw new Error("Firebase is not ready.");
        await this.runtime.resetPassword(email);
    };
    linkGoogle = async () => {
        if (!this.runtime) throw new Error("Firebase is not ready.");
        await this.runtime.linkGoogle();
    };
    linkPassword = async (email: string, password: string) => {
        if (!this.runtime) throw new Error("Firebase is not ready.");
        await this.runtime.linkPassword(email, password);
    };
    signOut = async () => {
        if (!this.runtime) return;
        await this.runtime.logOut();
    };
    deleteCloudProgress = async (): Promise<boolean> => {
        const uid = this.view.user?.uid;
        if (!uid || !this.runtime) throw new Error("Sign in first.");
        this.cancelTimer();
        if (this.saving) await this.saving.catch(() => false);
        const epoch = ++this.epoch;
        this.update({ saving: true, message: "Deleting cloud progress" });
        try {
            const deleted = await this.runtime.deleteCloudProgress(uid);
            if (epoch !== this.epoch) return false;
            clearAccountStorage(uid);
            this.remote = null;
            this.candidate = null;
            this.candidateRevision = 0;
            this.guestEditedDuringLoad = false;
            this.guestDuringLoad = null;
            this.pageDuringLoad = null;
            this.restoreGuest();
            await this.runtime.logOut();
            if (epoch === this.epoch) {
                this.update({
                    phase: "guest",
                    user: null,
                    saving: false,
                    hasCloud: false,
                    conflict: false,
                    recovery: null,
                    message: deleted ? "Cloud progress deleted." : "Stored on this device",
                });
            }
            return deleted;
        } catch (error) {
            if (epoch === this.epoch) {
                this.update({ saving: false, message: `Cloud delete failed: ${message(error)}` });
            }
            throw error;
        }
    };
    deleteAccount = async (options?: { password?: string }): Promise<boolean> => {
        const uid = this.view.user?.uid;
        if (!uid || !this.runtime) throw new Error("Sign in first.");
        this.cancelTimer();
        if (this.saving) await this.saving.catch(() => false);
        const epoch = ++this.epoch;
        this.update({ saving: true, message: "Deleting account" });
        try {
            const deletedCloud = await this.runtime.deleteAccount(options);
            // deleteUser triggers onAuthStateChanged(null), which increments this.epoch.
            clearAccountStorage(uid);
            this.remote = null;
            this.candidate = null;
            this.candidateRevision = 0;
            this.guestEditedDuringLoad = false;
            this.guestDuringLoad = null;
            this.pageDuringLoad = null;
            if (this.activeUid === uid) this.restoreGuest();
            this.update({
                phase: "guest",
                user: null,
                saving: false,
                hasCloud: false,
                conflict: false,
                recovery: null,
                message: "Account deleted.",
            });
            return deletedCloud;
        } catch (error) {
            if (epoch === this.epoch) {
                this.update({ saving: false, message: `Account delete failed: ${message(error)}` });
            }
            throw error;
        }
    };
    retry = () => { void this.open(this.view.user); };
    reviewGuest = (): boolean => {
        if (this.view.phase !== "ready" || this.dirty || this.saving) return false;
        const guest = readScopedState(null);
        if (!guest) return false;
        this.remote = { revision: this.revision, state: useTrackerStore.getState().state };
        this.candidate = { ...guest, progressExtras: collectLegacyProgressExtras(guest.progressExtras) };
        this.candidateRevision = this.revision;
        this.update({
            phase: "choose", hasCloud: true, conflict: false,
            message: "Review this device’s guest profile before replacing cloud progress.",
            recovery: {
                displayName: guest.player.displayName,
                masteryRank: guest.player.masteryRank,
                inventoryEntries: Object.keys(guest.inventory.counts).length,
            },
        });
        return true;
    };
    choose = (choice: "local" | "cloud" | "new") => {
        if (this.view.phase !== "choose") return;
        if (choice === "cloud" && this.remote) this.activate(this.remote.state, this.remote.revision, false);
        else if (choice === "local" && this.candidate) this.activate(this.candidate, this.candidateRevision, true);
        else if (choice === "new" && !this.remote) this.activate(makeDefaultState(), 0, true);
    };
    flush = (): Promise<boolean> => {
        this.cancelTimer();
        if (this.saving) return this.saving;
        if (!this.dirty || !this.activeUid || !this.runtime || this.view.phase !== "ready") return Promise.resolve(!this.dirty);
        const uid = this.activeUid;
        const epoch = this.epoch;
        const edit = this.edit;
        const state = useTrackerStore.getState().state;
        this.update({ saving: true, message: "Saving to cloud" });
        const task = this.runtime.saveCloud(uid, state, this.revision).then(revision => {
            if (epoch !== this.epoch) return false;
            this.revision = revision;
            this.dirty = this.edit !== edit;
            writeMeta(uid, { revision, dirty: this.dirty });
            this.update({ saving: false, message: this.dirty ? "Waiting to sync" : "Synced" });
            if (this.dirty) this.schedule();
            return !this.dirty;
        }).catch(async error => {
            if (epoch !== this.epoch) return false;
            if (error instanceof this.runtime!.CloudConflictError) {
                await this.open(this.view.user, { state: useTrackerStore.getState().state, revision: this.revision });
            } else {
                this.update({ saving: false, message: `Cloud save failed: ${message(error)}` });
            }
            return false;
        }).finally(() => { if (epoch === this.epoch) this.saving = null; });
        this.saving = task;
        return task;
    };
}

export const cloudSync = new CloudSync();
