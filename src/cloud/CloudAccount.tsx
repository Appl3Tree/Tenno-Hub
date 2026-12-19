import { Fragment, useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { cloudSync } from "./cloudSync";

function useCloudView() {
    return useSyncExternalStore(cloudSync.subscribe, cloudSync.getSnapshot, cloudSync.getSnapshot);
}

const button = "rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] disabled:opacity-50";
const field = "mt-1 w-full rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-2 text-sm text-[color:var(--wf-text)]";

function errorText(error: unknown) {
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
    if (["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found"].includes(code)) return "Invalid email or password.";
    if (code === "auth/invalid-email") return "Enter a valid email address.";
    if (code === "auth/weak-password" || code === "auth/password-does-not-meet-requirements") return "Choose a stronger password that meets the project’s password policy.";
    if (code === "auth/email-already-in-use" || code === "auth/account-exists-with-different-credential" || code === "auth/credential-already-in-use") return "This credential is already associated with an account. Sign in using its existing method.";
    if (code === "auth/provider-already-linked") return "This sign-in method is already linked.";
    if (code === "auth/requires-recent-login") return "Verify your sign-in again before completing this sensitive account action.";
    if (code === "auth/too-many-requests") return "Too many attempts. Please try again later.";
    if (code === "auth/network-request-failed") return "Network unavailable. Please try again.";
    if (code === "auth/popup-closed-by-user") return "Sign-in was cancelled.";
    if (code === "auth/popup-blocked") return "Allow pop-ups for this site and try again.";
    if (code === "auth/unauthorized-domain") return "This domain is not authorized in Firebase Authentication.";
    return error instanceof Error ? error.message : String(error);
}

export function CloudBoundary({ children }: { children: ReactNode }) {
    const view = useCloudView();
    const [actionError, setActionError] = useState("");
    const choiceDialog = useRef<HTMLDialogElement>(null);
    useEffect(() => cloudSync.start(), []);
    useEffect(() => {
        const dialog = choiceDialog.current;
        if (!dialog) return;
        if (view.phase === "choose" && !dialog.open) dialog.showModal();
        else if (view.phase !== "choose" && dialog.open) dialog.close();
    }, [view.phase]);

    return (
        <>
            <Fragment key={view.user?.uid ?? "guest"}>{children}</Fragment>
            {(view.phase === "loading" || view.phase === "error") && (
                <aside className="wf-popover fixed bottom-4 right-4 z-[80] flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-xl border px-4 py-3 text-sm" role="status" aria-live="polite">
                    {view.phase === "loading" ? <>
                        <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-[color:var(--wf-border-strong)] border-t-[color:var(--wf-accent-primary)] motion-reduce:animate-none" aria-hidden="true" />
                        <span>Checking cloud progress…</span>
                    </> : <>
                        <div className="min-w-0">
                            <div className="font-medium text-[color:var(--wf-text-strong)]">Cloud sync unavailable</div>
                            <div className="mt-0.5 max-w-xs break-words text-xs text-[color:var(--wf-text-muted)]">{view.message}</div>
                        </div>
                        <button type="button" className={button} onClick={cloudSync.retry}>Retry</button>
                    </>}
                </aside>
            )}
            <dialog
                ref={choiceDialog}
                aria-labelledby="cloud-choice-title"
                onCancel={event => event.preventDefault()}
                className="wf-dialog fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-lg space-y-4 rounded-xl border p-6 text-[color:var(--wf-text)] backdrop:bg-black/60"
            >
                {view.phase === "choose" && <>
                    <h2 id="cloud-choice-title" className="text-lg font-semibold">Choose cloud progress</h2>
                    <p className="text-sm">{view.message}</p>
                    <p className="text-sm text-[color:var(--wf-text-muted)]">
                        {view.recovery ? "Replacing cloud progress will overwrite this account’s current profile. The guest copy will remain on this device." : view.conflict ? "Choose a version to keep. The other version will be replaced in this account." : "Copy this device’s local progress to your account, or begin with a new profile. Your guest data stays on this device."}
                    </p>
                    {view.recovery && <p className="text-sm">Guest profile {view.recovery.displayName || "Unnamed"} · MR {view.recovery.masteryRank ?? "—"} · {view.recovery.inventoryEntries} inventory entries</p>}
                    <div className="flex flex-wrap gap-2">
                        {view.hasCloud && <button type="button" className={button} onClick={() => cloudSync.choose("cloud")}>{view.recovery ? "Keep current cloud progress" : "Use cloud progress"}</button>}
                        <button type="button" className={button} onClick={() => cloudSync.choose("local")}>{view.recovery ? "Replace cloud with guest profile" : view.conflict ? "Keep pending local changes" : "Copy local progress"}</button>
                        {!view.hasCloud && <button type="button" className={button} onClick={() => cloudSync.choose("new")}>Start fresh</button>}
                        {view.user && <button type="button" className={button} onClick={() => {
                            void cloudSync.signOut().catch(error => setActionError(errorText(error)));
                        }}>Sign out</button>}
                    </div>
                    {actionError && <p role="alert">{actionError}</p>}
                </>}
            </dialog>
        </>
    );
}

export function CloudAccountControl() {
    const view = useCloudView();
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [mode, setMode] = useState<"signin" | "signup" | "reset" | "link" | "delete">("signin");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    function changeMode(next: typeof mode) {
        setMode(next);
        setPassword("");
        setConfirmPassword("");
        setError("");
        setNotice("");
    }
    async function runAction(action: () => Promise<void>, success?: string) {
        setBusy(true);
        setError("");
        setNotice("");
        try {
            await action();
            setPassword("");
            setConfirmPassword("");
            if (success) { setNotice(success); if (mode === "link" || mode === "delete") setMode("signin"); }
            else setOpen(false);
        }
        catch (e) { setError(errorText(e)); }
        finally { setBusy(false); }
    }
    function submitEmail(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if ((mode === "signup" || mode === "link") && password !== confirmPassword) {
            setError("Passwords do not match.");
            return;
        }
        if (mode === "reset") {
            void runAction(() => cloudSync.resetPassword(email.trim()), "If an account exists for this email, a reset link has been sent.");
        } else if (mode === "link" && view.user?.email) {
            void runAction(() => cloudSync.linkPassword(view.user!.email!, password), "Password sign-in linked.");
        } else if (mode === "delete") {
            if (!window.confirm("Permanently delete your Tenno-Hub cloud account and all saved cloud progress? Local guest data on this device will stay intact.")) return;
            void runAction(async () => { await cloudSync.deleteAccount({ password }); }, "Account deleted.");
        } else {
            void runAction(() => cloudSync.signInEmail(email.trim(), password, mode === "signup"));
        }
    }
    async function signOut() {
        setBusy(true);
        setError("");
        try {
            const saved = await cloudSync.flush();
            if (!saved && !window.confirm("Some changes are only saved on this device. Sign out and keep them here for your next sign-in?")) return;
            await cloudSync.signOut();
            setOpen(false);
        } catch (e) { setError(errorText(e)); }
        finally { setBusy(false); }
    }
    return <div className="relative">
        <button type="button" className={button} aria-expanded={open} onClick={() => {
            setOpen(v => !v);
            setError("");
            setNotice("");
            changeMode("signin");
        }}>
            {view.user ? "Cloud account" : "Sign in"}
        </button>
        {open && <section aria-label="Cloud account" className="absolute right-0 top-full z-[60] mt-2 max-h-[75dvh] w-72 max-w-[calc(100vw-2rem)] space-y-3 overflow-y-auto rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4 shadow-lg max-sm:fixed max-sm:left-4 max-sm:right-4 max-sm:top-16 max-sm:mt-0 max-sm:w-auto">
            {view.phase === "disabled" ? <p className="text-sm">Cloud sign-in is not configured yet. Your progress remains on this device.</p> : view.user ? <>
                <p className="break-all text-sm">{view.user.email ?? view.user.displayName ?? "Signed in"}</p>
                <p role="status" className="text-sm text-[color:var(--wf-text-muted)]">{view.message}</p>
                {!view.user.providerData.some(p => p.providerId === "google.com") &&
                    <button className={button} disabled={busy} onClick={() => { void runAction(cloudSync.linkGoogle, "Google sign-in linked."); }}>Link Google</button>}
                {!view.user.providerData.some(p => p.providerId === "password") && view.user.email && mode !== "link" &&
                    <button className={button} disabled={busy} onClick={() => changeMode("link")}>Add password sign-in</button>}
                {mode === "link" && <form className="space-y-2" onSubmit={submitEmail}>
                    <label className="block text-sm">New password
                        <input className={field} type="password" autoComplete="new-password" minLength={6} required value={password} onChange={e => setPassword(e.target.value)} />
                    </label>
                    <label className="block text-sm">Confirm password
                        <input className={field} type="password" autoComplete="new-password" required value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} />
                    </label>
                    <button className={button} disabled={busy} type="submit">Link password</button>
                    <button className={button} type="button" onClick={() => changeMode("signin")}>Cancel</button>
                </form>}
                {view.message.startsWith("Cloud save failed") && <button className={button} disabled={busy} onClick={() => { void cloudSync.flush(); }}>Retry sync</button>}
                <button className={button} disabled={busy || view.saving || view.message !== "Synced"} onClick={() => { setError(cloudSync.reviewGuest() ? "" : "No recoverable guest profile was found on this device."); }}>Review local guest profile</button>
                <button
                    type="button"
                    className={button}
                    disabled={busy || view.saving}
                    onClick={() => {
                        if (!window.confirm("Delete all saved cloud progress for this account and sign out? Local guest data on this device will stay intact.")) return;
                        void runAction(async () => { await cloudSync.deleteCloudProgress(); }, "Cloud progress deleted.");
                    }}
                >
                    Delete cloud progress
                </button>
                {mode === "delete" ? <form className="space-y-2" onSubmit={submitEmail}>
                    <label className="block text-sm">Current password to confirm deletion
                        <input className={field} type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} />
                    </label>
                    <button className={button} disabled={busy || view.saving} type="submit">Confirm delete account</button>
                    <button className={button} type="button" onClick={() => changeMode("signin")}>Cancel</button>
                </form> : <button
                    type="button"
                    className={button}
                    disabled={busy || view.saving}
                    onClick={() => {
                        const hasGoogle = view.user!.providerData.some(p => p.providerId === "google.com");
                        const hasPassword = view.user!.providerData.some(p => p.providerId === "password");
                        if (!hasGoogle && hasPassword) {
                            changeMode("delete");
                            return;
                        }
                        if (!window.confirm("Permanently delete your Tenno-Hub cloud account and all saved cloud progress? You will be asked to re-verify your sign-in. Local guest data on this device will stay intact.")) return;
                        void runAction(async () => { await cloudSync.deleteAccount(); }, "Account deleted.");
                    }}
                >
                    Delete account
                </button>}
                <button className={button} disabled={busy || view.saving} onClick={() => { void signOut(); }}>Sign out</button>
            </> : <>
                <p className="text-sm">Sign in to save your progress and use it across devices.</p>
                <button className={button} disabled={busy || view.phase !== "guest"} onClick={() => { void runAction(cloudSync.signIn); }}>Continue with Google</button>
                <form className="space-y-2" onSubmit={submitEmail}>
                    <h2 className="text-sm font-semibold">{mode === "signup" ? "Create an account" : mode === "reset" ? "Reset password" : "Email sign-in"}</h2>
                    <label className="block text-sm">Email
                        <input className={field} type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} />
                    </label>
                    {mode !== "reset" && <label className="block text-sm">Password
                        <input className={field} type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} minLength={mode === "signup" ? 6 : undefined} required value={password} onChange={e => setPassword(e.target.value)} />
                    </label>}
                    {mode === "signup" && <label className="block text-sm">Confirm password
                        <input className={field} type="password" autoComplete="new-password" required value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} />
                    </label>}
                    <button className={button} disabled={busy || view.phase !== "guest"} type="submit">{mode === "signup" ? "Create account" : mode === "reset" ? "Send reset email" : "Sign in with email"}</button>
                </form>
                <div className="flex flex-wrap gap-2">
                    <button className={button} type="button" disabled={busy} onClick={() => changeMode(mode === "signin" ? "signup" : "signin")}>{mode === "signin" ? "Create account" : "Back to sign in"}</button>
                    {mode === "signin" && <button className={button} type="button" disabled={busy} onClick={() => changeMode("reset")}>Forgot password?</button>}
                </div>
            </>}
            {notice && <p role="status" className="text-sm">{notice}</p>}
            {error && <p role="alert" className="text-sm">{error}</p>}
        </section>}
    </div>;
}
