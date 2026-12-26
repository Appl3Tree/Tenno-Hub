import { initializeApp, getApps, getApp, type FirebaseApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaV3Provider, type AppCheck } from "firebase/app-check";
import {
    getAuth, GoogleAuthProvider, EmailAuthProvider, onAuthStateChanged, signInWithPopup, signOut,
    createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail,
    linkWithPopup, linkWithCredential, reauthenticateWithPopup, reauthenticateWithCredential,
    deleteUser, type User
} from "firebase/auth";
import { getFirestore, doc, runTransaction } from "firebase/firestore";
import { firebaseConfig } from "./cloudConfig";
import { decodeCloudState, encodeCloudState, MAX_CHUNKS } from "./codec";
import type { UserStateV2 } from "../domain/models/userState";

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

function readAppCheckSiteKey(): string {
    const raw = import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY;
    return typeof raw === "string" ? raw.trim() : "";
}

let appCheckInstance: AppCheck | null = null;

export function initializeOptionalAppCheck(
    targetApp: FirebaseApp = app,
    siteKey: string = readAppCheckSiteKey(),
): boolean {
    const trimmed = siteKey.trim();
    if (!trimmed || typeof window === "undefined") return false;
    if (appCheckInstance) return true;
    try {
        appCheckInstance = initializeAppCheck(targetApp, {
            provider: new ReCaptchaV3Provider(trimmed),
            isTokenAutoRefreshEnabled: true,
        });
        return true;
    } catch {
        appCheckInstance = null;
        return false;
    }
}

initializeOptionalAppCheck();

export function isFirebaseAppCheckEnabled(): boolean {
    return appCheckInstance !== null;
}

export { type User };
export const subscribeAuth = (next: (user: User | null) => void, error: (error: Error) => void) =>
    onAuthStateChanged(auth, next, error);
export const signIn = () => signInWithPopup(auth, new GoogleAuthProvider());
export const signInEmail = (email: string, password: string) => signInWithEmailAndPassword(auth, email, password);
export const registerEmail = (email: string, password: string) => createUserWithEmailAndPassword(auth, email, password);
export const resetPassword = (email: string) => sendPasswordResetEmail(auth, email);
export const linkGoogle = () => {
    if (!auth.currentUser) throw new Error("Sign in first.");
    return linkWithPopup(auth.currentUser, new GoogleAuthProvider());
};
export const linkPassword = (email: string, password: string) => {
    if (!auth.currentUser) throw new Error("Sign in first.");
    return linkWithCredential(auth.currentUser, EmailAuthProvider.credential(email, password));
};
export const logOut = () => signOut(auth);

export class CloudConflictError extends Error {
    constructor() { super("Progress changed on another device. Choose which version to keep."); }
}

export const LEGACY_CLOUD_FORMAT = 1;
export const CURRENT_CLOUD_FORMAT = 2;

export type DeleteAccountOptions = {
    password?: string;
    expectedUid?: string;
    onCloudErased?: () => void;
};

function manifestRef(uid: string) { return doc(db, "tennoProgress", uid); }
function chunkRef(uid: string, index: number) { return doc(db, "tennoProgress", uid, "chunks", String(index)); }

export async function loadCloud(uid: string): Promise<{ revision: number; state: UserStateV2 } | null> {
    return runTransaction(db, async tx => {
        const manifest = await tx.get(manifestRef(uid));
        if (!manifest.exists()) return null;
        const { revision, chunkCount, format } = manifest.data();
        if (
            (format !== LEGACY_CLOUD_FORMAT && format !== CURRENT_CLOUD_FORMAT) ||
            !Number.isSafeInteger(revision) ||
            revision < 1 ||
            !Number.isInteger(chunkCount) ||
            chunkCount < 1 ||
            chunkCount > MAX_CHUNKS
        ) {
            throw new Error("Unsupported cloud progress format.");
        }
        const chunks = await Promise.all(Array.from({ length: chunkCount }, (_, i) => tx.get(chunkRef(uid, i))));
        const payloads: string[] = [];
        for (const chunkSnap of chunks) {
            if (!chunkSnap.exists()) {
                throw new Error(
                    format === CURRENT_CLOUD_FORMAT
                        ? "Invalid cloud data chunks: missing chunk in format 2 snapshot. Your local data has been preserved."
                        : "Invalid cloud data chunks.",
                );
            }
            const data = chunkSnap.data();
            if (!data || typeof data.payload !== "string") {
                throw new Error("Invalid cloud data chunks.");
            }
            if (format === CURRENT_CLOUD_FORMAT) {
                if (!Number.isSafeInteger(data.revision) || data.revision !== revision) {
                    throw new Error("Cloud progress snapshot revision mismatch. Your local data has been preserved.");
                }
            } else if (data.revision !== undefined) {
                throw new Error("Cloud progress snapshot mixes legacy format with chunk revisions. Your local data has been preserved.");
            }
            payloads.push(data.payload);
        }
        return { revision, state: decodeCloudState(payloads) };
    });
}

export async function saveCloud(uid: string, state: UserStateV2, expectedRevision: number): Promise<number> {
    const chunks = encodeCloudState(state);
    return runTransaction(db, async tx => {
        const ref = manifestRef(uid);
        const manifest = await tx.get(ref);
        if (manifest.exists()) {
            const existingFormat = manifest.data().format;
            if (existingFormat !== LEGACY_CLOUD_FORMAT && existingFormat !== CURRENT_CLOUD_FORMAT) {
                throw new Error("Unsupported cloud progress format.");
            }
        }
        const revision = manifest.exists() ? manifest.data().revision : 0;
        if (!Number.isSafeInteger(revision) || revision < 0) throw new Error("Invalid cloud manifest.");
        if (revision !== expectedRevision) throw new CloudConflictError();
        const oldCount = manifest.exists() ? manifest.data().chunkCount : 0;
        if (!Number.isInteger(oldCount) || oldCount < 0 || (manifest.exists() && oldCount < 1) || oldCount > MAX_CHUNKS) {
            throw new Error("Invalid cloud manifest.");
        }
        const nextRevision = revision + 1;
        chunks.forEach((payload, i) => tx.set(chunkRef(uid, i), { payload, revision: nextRevision }));
        for (let i = chunks.length; i < oldCount; i++) tx.delete(chunkRef(uid, i));
        tx.set(ref, { format: CURRENT_CLOUD_FORMAT, revision: nextRevision, chunkCount: chunks.length });
        return nextRevision;
    });
}

export async function deleteCloudProgress(uid: string): Promise<boolean> {
    if (!uid) throw new Error("Missing user ID.");
    return runTransaction(db, async tx => {
        const ref = manifestRef(uid);
        const manifest = await tx.get(ref);
        // Rules allow chunk deletion whenever the manifest is deleted in the same
        // commit (or already absent), removing active, stale, and orphaned chunks.
        for (let i = 0; i < MAX_CHUNKS; i++) tx.delete(chunkRef(uid, i));
        if (manifest.exists()) tx.delete(ref);
        return manifest.exists();
    });
}

export async function deleteAccount(options?: DeleteAccountOptions): Promise<boolean> {
    const user = auth.currentUser;
    if (!user) throw new Error("Sign in first.");
    const targetUid = options?.expectedUid ?? user.uid;
    if (user.uid !== targetUid) {
        throw new Error("Active account changed. Sign in again before deleting this account.");
    }
    const providers = new Set((user.providerData ?? []).map(p => p.providerId));
    if (options?.password) {
        if (!user.email) throw new Error("Account email is required to reauthenticate with a password.");
        await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, options.password));
    } else if (providers.has("google.com")) {
        await reauthenticateWithPopup(user, new GoogleAuthProvider());
    } else if (providers.has("password")) {
        const error = new Error("Enter your current password to verify before deleting your account.") as Error & { code: string };
        error.code = "auth/requires-recent-login";
        throw error;
    }
    if (auth.currentUser?.uid !== targetUid) {
        throw new Error("Active account changed during verification. Account deletion was cancelled.");
    }
    const deletedCloud = await deleteCloudProgress(targetUid);
    options?.onCloudErased?.();
    try {
        await deleteUser(user);
    } catch (error) {
        const wrapped = (error instanceof Error ? error : new Error(String(error))) as Error & {
            cloudDeleted?: boolean;
            cloudErased?: boolean;
        };
        wrapped.cloudDeleted = deletedCloud;
        wrapped.cloudErased = true;
        throw wrapped;
    }
    return deletedCloud;
}
