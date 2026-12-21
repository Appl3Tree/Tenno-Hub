import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DevProductDashboard } from "./DevProductDashboard";
import { loadProductTracker } from "./tracker/loadProductTracker";

function hasDevQaUrlFlag(): boolean {
    if (typeof window === "undefined") return false;
    const searchParams = new URLSearchParams(window.location.search);
    const searchVal = searchParams.get("dev-qa");
    if (searchVal === "1" || searchVal === "true") return true;

    const hash = window.location.hash;
    const queryIndex = hash.indexOf("?");
    if (queryIndex >= 0) {
        const hashParams = new URLSearchParams(hash.slice(queryIndex + 1));
        const hashVal = hashParams.get("dev-qa");
        if (hashVal === "1" || hashVal === "true") return true;
    }

    const strippedHash = hash.replace(/^#\/?/, "");
    if (strippedHash.startsWith("dev-qa=")) {
        const bareParams = new URLSearchParams(strippedHash);
        const bareVal = bareParams.get("dev-qa");
        if (bareVal === "1" || bareVal === "true") return true;
    }

    return false;
}

function clearDevQaUrlFlag(): void {
    if (typeof window === "undefined") return;
    let changed = false;

    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.has("dev-qa")) {
        searchParams.delete("dev-qa");
        changed = true;
    }

    let nextHash = window.location.hash;
    const queryIndex = nextHash.indexOf("?");
    if (queryIndex >= 0) {
        const hashParams = new URLSearchParams(nextHash.slice(queryIndex + 1));
        if (hashParams.has("dev-qa")) {
            hashParams.delete("dev-qa");
            const rebuilt = hashParams.toString();
            nextHash = rebuilt ? `${nextHash.slice(0, queryIndex)}?${rebuilt}` : nextHash.slice(0, queryIndex);
            changed = true;
        }
    } else if (nextHash.replace(/^#\/?/, "").startsWith("dev-qa=")) {
        nextHash = "";
        changed = true;
    }

    if (changed) {
        const nextSearch = searchParams.toString();
        const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${nextHash}`;
        window.history.replaceState(window.history.state, "", nextUrl);
    }
}

function DevDashboardTriggerInner() {
    const [open, setOpen] = useState<boolean>(() => hasDevQaUrlFlag());
    const buttonRef = useRef<HTMLButtonElement | null>(null);
    const snapshot = useMemo(() => loadProductTracker(), []);

    const handleClose = useCallback(() => {
        setOpen(false);
        clearDevQaUrlFlag();
    }, []);

    useEffect(() => {
        const syncFromLocation = () => {
            if (hasDevQaUrlFlag()) {
                setOpen(true);
            }
        };

        window.addEventListener("hashchange", syncFromLocation);
        window.addEventListener("popstate", syncFromLocation);
        return () => {
            window.removeEventListener("hashchange", syncFromLocation);
            window.removeEventListener("popstate", syncFromLocation);
        };
    }, []);

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            const isDKey = event.key.toLowerCase() === "d" || event.code === "KeyD";
            if (!isDKey || !event.shiftKey) return;
            const usesShortcut = (event.ctrlKey && !event.metaKey) || (event.altKey && !event.metaKey);
            if (!usesShortcut) return;

            event.preventDefault();
            setOpen((current) => {
                if (current) {
                    clearDevQaUrlFlag();
                }
                return !current;
            });
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, []);

    const openDefects = snapshot.counts.openDefects;
    const hasP0 = snapshot.counts.p0Defects > 0;
    const dotClass = hasP0
        ? "bg-[color:var(--wf-danger)]"
        : openDefects > 0
            ? "bg-[color:var(--wf-warning)]"
            : "bg-[color:var(--wf-success)]";

    return (
        <>
            <button
                ref={buttonRef}
                type="button"
                onClick={() => setOpen((current) => !current)}
                aria-expanded={open}
                aria-haspopup="dialog"
                aria-label={`Open developer QA dashboard (${openDefects} open defects). Shortcut: Ctrl+Shift+D or Alt+Shift+D`}
                title="Developer Product QA Dashboard (Ctrl+Shift+D / Alt+Shift+D)"
                className="fixed bottom-20 right-3 z-50 inline-flex min-h-11 items-center gap-2 rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-dialog)] px-3 text-xs font-semibold text-[color:var(--wf-text-strong)] shadow-[var(--wf-shadow-overlay)] transition-colors hover:bg-[color:var(--wf-selection)] hover:text-[color:var(--wf-selection-text)] lg:bottom-4 lg:right-4"
            >
                <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} />
                <span className="font-mono tabular-nums">DEV QA · {openDefects} open</span>
            </button>

            {open ? (
                <DevProductDashboard
                    onClose={handleClose}
                    triggerRef={buttonRef}
                    snapshot={snapshot}
                />
            ) : null}
        </>
    );
}

export function DevDashboardTrigger() {
    if (!import.meta.env.DEV) return null;
    return <DevDashboardTriggerInner />;
}

export default DevDashboardTrigger;
