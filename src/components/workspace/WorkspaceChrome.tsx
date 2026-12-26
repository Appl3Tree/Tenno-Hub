import type { ReactNode } from "react";
import { useEffect, useId, useRef } from "react";
import { hasOpenAccessibleDialogs, useAccessibleDialog } from "../../ui/hooks/useAccessibleDialog";

function joinClasses(...parts: Array<string | false | null | undefined>) {
    return parts.filter(Boolean).join(" ");
}

export function WorkspacePanel(props: {
    children: ReactNode;
    className?: string;
    "aria-labelledby"?: string;
}) {
    return (
        <section
            className={joinClasses(
                "rounded-2xl border border-[color:var(--wf-border-subtle)] border-t-[color:var(--wf-border-accent)] bg-[color:var(--wf-surface-1)] shadow-[var(--wf-shadow-panel)]",
                props.className
            )}
            aria-labelledby={props["aria-labelledby"]}
        >
            {props.children}
        </section>
    );
}

export function WorkspaceStat(props: {
    label: string;
    value: string | number;
    hint?: string;
    className?: string;
}) {
    return (
        <div
            className={joinClasses(
                "rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-3",
                props.className
            )}
        >
            <div className="text-[11px] uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">{props.label}</div>
            <div className="mt-1 font-mono text-lg tabular-nums text-[color:var(--wf-text-strong)]">{props.value}</div>
            {props.hint ? <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">{props.hint}</div> : null}
        </div>
    );
}

export function WorkspaceAction(props: {
    children: ReactNode;
    onClick?: () => void;
    className?: string;
    type?: "button" | "submit" | "reset";
    title?: string;
    disabled?: boolean;
    variant?: "default" | "primary" | "gold";
}) {
    const variantClass = props.variant === "primary"
        ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)]"
        : props.variant === "gold"
            ? "border-[color:var(--wf-accent-gold)]/50 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-text-strong)] hover:border-[color:var(--wf-accent-gold)]"
            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-surface-strong)]";
    return (
        <button
            type={props.type ?? "button"}
            onClick={props.onClick}
            title={props.title}
            disabled={props.disabled}
            className={joinClasses(
                "wf-touch-target inline-flex min-h-10 items-center justify-center rounded-xl border px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--wf-focus-ring)]",
                variantClass,
                props.disabled ? "cursor-not-allowed opacity-40" : null,
                props.className
            )}
        >
            {props.children}
        </button>
    );
}

export function WorkspaceHero(props: {
    eyebrow: string;
    title: string;
    titleId?: string;
    description: string;
    actions?: ReactNode;
    stats?: ReactNode;
    className?: string;
}) {
    const generatedTitleId = useId();
    const titleId = props.titleId ?? generatedTitleId;
    return (
        <WorkspacePanel className={joinClasses("px-4 py-4 sm:px-5", props.className)} aria-labelledby={titleId}>
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="max-w-3xl min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-accent-primary)]">
                        {props.eyebrow}
                    </div>
                    <h1 id={titleId} className="mt-1 text-xl font-semibold tracking-tight text-[color:var(--wf-text-strong)] sm:text-2xl">{props.title}</h1>
                    <p className="mt-1 max-w-2xl text-sm leading-5 text-[color:var(--wf-text-muted)]">{props.description}</p>
                </div>
                {props.actions ? <div className="flex flex-wrap items-center gap-2">{props.actions}</div> : null}
            </div>

            {props.stats ? (
                <div
                    className={joinClasses(
                        "mt-3 flex flex-wrap gap-x-6 gap-y-3 border-t border-[color:var(--wf-border-subtle)] pt-3",
                        "[&>*]:min-w-[120px] [&>*]:flex-1 [&>*]:rounded-none [&>*]:border-0 [&>*]:bg-transparent [&>*]:px-0 [&>*]:py-0 [&>*]:shadow-none",
                        "[&>*_div:first-child]:text-[10px] [&>*_div:first-child]:tracking-[0.18em]",
                        "[&>*_div:nth-child(2)]:mt-0.5 [&>*_div:nth-child(2)]:font-sans [&>*_div:nth-child(2)]:text-base [&>*_div:nth-child(2)]:font-semibold [&>*_div:nth-child(2)]:tabular-nums",
                        "[&>*_div:nth-child(3)]:mt-1 [&>*_div:nth-child(3)]:text-[11px] [&>*_div:nth-child(3)]:leading-5"
                    )}
                >
                    {props.stats}
                </div>
            ) : null}
        </WorkspacePanel>
    );
}

export function WorkspaceSection(props: {
    title: string;
    subtitle?: string;
    headingLevel?: 1 | 2;
    actions?: ReactNode;
    wrapActions?: boolean;
    children: ReactNode;
    className?: string;
    bodyClassName?: string;
}) {
    const headingId = useId();
    const Heading = props.headingLevel === 1 ? "h1" : "h2";
    return (
        <WorkspacePanel className={joinClasses("p-4", props.className)} aria-labelledby={headingId}>
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <Heading id={headingId} className="text-lg font-semibold text-[color:var(--wf-text-strong)]">{props.title}</Heading>
                    {props.subtitle ? <div className="mt-1 text-sm text-[color:var(--wf-text-muted)]">{props.subtitle}</div> : null}
                </div>
                {props.actions ? <div className={joinClasses("flex items-center gap-2", props.wrapActions && "w-full min-w-0 max-w-full flex-wrap sm:w-auto")}>{props.actions}</div> : null}
            </div>
            <div className={joinClasses("mt-4", props.bodyClassName)}>{props.children}</div>
        </WorkspacePanel>
    );
}

export function WorkspacePillButton(props: {
    label: string;
    active: boolean;
    onClick: () => void;
    className?: string;
}) {
    return (
        <button
            type="button"
            onClick={props.onClick}
            aria-pressed={props.active}
            className={joinClasses(
                "wf-touch-target inline-flex min-h-8 items-center justify-center rounded-full border px-3 py-1 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--wf-focus-ring)]",
                props.active
                    ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-surface-strong)]",
                props.className
            )}
        >
            {props.label}
        </button>
    );
}

export function WorkspaceSegmented(props: {
    children: ReactNode;
    className?: string;
}) {
    return (
        <div
            className={joinClasses(
                "flex w-fit gap-1 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-1 shadow-[var(--wf-shadow-panel)]",
                props.className
            )}
        >
            {props.children}
        </div>
    );
}

export function WorkspaceSegmentedButton(props: {
    children: ReactNode;
    active: boolean;
    onClick: () => void;
    className?: string;
    disabled?: boolean;
    title?: string;
    "aria-pressed"?: boolean;
}) {
    return (
        <button
            type="button"
            onClick={props.onClick}
            disabled={props.disabled}
            title={props.title}
            aria-pressed={props["aria-pressed"] ?? props.active}
            className={joinClasses(
                "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                props.active
                    ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                    : "text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]",
                props.disabled ? "cursor-not-allowed opacity-40" : null,
                props.className
            )}
        >
            {props.children}
        </button>
    );
}

export function WorkspaceFilterBar(props: {
    children: ReactNode;
    className?: string;
}) {
    return (
        <div className={joinClasses("flex flex-wrap items-center justify-between gap-3", props.className)}>
            {props.children}
        </div>
    );
}

export function WorkspaceFilterGroup(props: {
    children: ReactNode;
    className?: string;
}) {
    return (
        <div className={joinClasses("flex flex-wrap items-center gap-2", props.className)}>
            {props.children}
        </div>
    );
}

export function WorkspaceCommandBar(props: {
    children: ReactNode;
    className?: string;
}) {
    return (
        <div
            className={joinClasses(
                "rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-2 shadow-[var(--wf-shadow-panel)]",
                props.className
            )}
        >
            {props.children}
        </div>
    );
}

export function WorkspaceEmptyState(props: {
    title: string;
    description?: string;
    actionLabel?: string;
    onAction?: () => void;
    className?: string;
}) {
    return (
        <div
            className={joinClasses(
                "flex flex-col items-center justify-center rounded-2xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-6 py-10 text-center",
                props.className
            )}
        >
            <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">{props.title}</div>
            {props.description ? (
                <p className="mt-1 max-w-md text-xs leading-5 text-[color:var(--wf-text-muted)]">{props.description}</p>
            ) : null}
            {props.actionLabel && props.onAction ? (
                <WorkspaceAction variant="primary" onClick={props.onAction} className="mt-3 text-xs">
                    {props.actionLabel}
                </WorkspaceAction>
            ) : null}
        </div>
    );
}

export function WorkspaceSplitPane(props: {
    master: ReactNode;
    inspector: ReactNode | null;
    inspectorOpen: boolean;
    inspectorTitle?: string;
    onCloseInspector?: () => void;
    emptyInspector?: ReactNode;
    className?: string;
    masterClassName?: string;
    inspectorClassName?: string;
}) {
    const mobileSheetTitleId = useId();
    const { inspectorOpen, onCloseInspector } = props;

    useEffect(() => {
        if (!inspectorOpen || !onCloseInspector) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented || hasOpenAccessibleDialogs()) return;
            if (event.key === "Escape") {
                event.preventDefault();
                onCloseInspector();
            }
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [inspectorOpen, onCloseInspector]);

    return (
        <div
            className={joinClasses(
                "flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_420px] xl:grid-cols-[minmax(0,1fr)_460px] lg:gap-4",
                props.className
            )}
        >
            <div className={joinClasses("flex min-h-0 min-w-0 flex-1 flex-col", props.masterClassName)}>
                {props.master}
            </div>

            <aside
                aria-label={props.inspectorTitle ?? "Item inspector"}
                className={joinClasses(
                    "hidden min-h-0 flex-col overflow-hidden rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-inspector)] shadow-[var(--wf-shadow-panel)] lg:flex",
                    props.inspectorClassName
                )}
            >
                {props.inspectorOpen && props.inspector ? (
                    props.inspector
                ) : (
                    props.emptyInspector ?? (
                        <div className="flex flex-1 items-center justify-center p-6">
                            <WorkspaceEmptyState
                                title="Select an entry"
                                description="Choose any row on the left to inspect stats, crafting requirements, and acquisition routes."
                                className="w-full"
                            />
                        </div>
                    )
                )}
            </aside>

            {props.inspectorOpen && props.inspector ? (
                <div className="fixed inset-0 z-50 flex flex-col lg:hidden">
                    <div
                        className="wf-modal-backdrop absolute inset-0 backdrop-blur-sm"
                        aria-hidden="true"
                        onClick={() => props.onCloseInspector?.()}
                    />
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby={mobileSheetTitleId}
                        className="wf-dialog relative mt-auto flex max-h-[92dvh] min-h-[65dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] shadow-[var(--wf-shadow-overlay)]"
                    >
                        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[color:var(--wf-border-subtle)] px-4 py-2.5">
                            <h2 id={mobileSheetTitleId} className="truncate text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                {props.inspectorTitle ?? "Details"}
                            </h2>
                            {props.onCloseInspector ? (
                                <button
                                    type="button"
                                    onClick={props.onCloseInspector}
                                    aria-label="Close inspector"
                                    className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-sm font-semibold text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-surface-strong)]"
                                >
                                    ✕
                                </button>
                            ) : null}
                        </div>
                        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
                            {props.inspector}
                        </div>
                    </div>
                </div>
            ) : null}
        </div>
    );
}

export function WorkspaceConfirmModal(props: {
    open: boolean;
    title: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
    danger?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}) {
    const titleId = useId();
    const descId = useId();
    const dialogRef = useRef<HTMLDivElement | null>(null);
    const cancelRef = useRef<HTMLButtonElement | null>(null);
    const { open, onCancel } = props;

    useAccessibleDialog({
        isOpen: open,
        onClose: onCancel,
        dialogRef,
        initialFocusRef: cancelRef,
    });

    if (!open) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="wf-modal-backdrop absolute inset-0 backdrop-blur-sm" aria-hidden="true" onClick={onCancel} />
            <div
                ref={dialogRef}
                role="alertdialog"
                aria-modal="true"
                aria-labelledby={titleId}
                aria-describedby={descId}
                tabIndex={-1}
                className="wf-dialog relative w-full max-w-md rounded-2xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] p-5 shadow-[var(--wf-shadow-overlay)] focus:outline-none"
            >
                <h2 id={titleId} className="text-base font-semibold text-[color:var(--wf-text-strong)]">
                    {props.title}
                </h2>
                <p id={descId} className="mt-2 text-sm leading-relaxed text-[color:var(--wf-text-muted)]">
                    {props.message}
                </p>
                <div className="mt-5 flex flex-wrap justify-end gap-2">
                    <button
                        ref={cancelRef}
                        type="button"
                        onClick={onCancel}
                        className="min-h-11 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-2 text-sm font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-surface-strong)]"
                    >
                        {props.cancelLabel ?? "Cancel"}
                    </button>
                    <button
                        type="button"
                        onClick={props.onConfirm}
                        className={joinClasses(
                            "min-h-11 rounded-xl border px-4 py-2 text-sm font-semibold transition-colors",
                            props.danger
                                ? "border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)] hover:brightness-110"
                                : "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)]"
                        )}
                    >
                        {props.confirmLabel ?? "Confirm"}
                    </button>
                </div>
            </div>
        </div>
    );
}
