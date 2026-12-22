import { useEffect, useId, useMemo, useRef, useState } from "react";
import { getCodexReleaseRegistry } from "../../domain/codex/codexDataLoader";
import {
    resolveCodexReleaseFilter,
    searchCodexMajorFamilies,
    searchCodexReleases,
    type CodexReleaseEndpoint,
    type CodexReleaseFilter,
    type CodexReleaseFilterMode,
} from "../../domain/codex/releaseVersion";

export interface CodexReleasePickerProps {
    value: CodexReleaseFilter;
    onChange: (next: CodexReleaseFilter) => void;
    compact?: boolean;
    labelPrefix?: string;
}

const ADVANCED_MODES: ReadonlyArray<{ mode: Exclude<CodexReleaseFilterMode, "any">; label: string }> = [
    { mode: "family", label: "Update cycle" },
    { mode: "exact", label: "Exact patch" },
    { mode: "since", label: "Since…" },
    { mode: "before", label: "Before…" },
    { mode: "after", label: "After…" },
    { mode: "between", label: "Between…" },
];

export function CodexReleasePicker({
    value,
    onChange,
    compact = false,
    labelPrefix = "Added in",
}: CodexReleasePickerProps) {
    const registry = useMemo(() => getCodexReleaseRegistry(), []);
    const resolved = useMemo(() => resolveCodexReleaseFilter(registry, value), [registry, value]);

    const [open, setOpen] = useState(false);
    const [searchText, setSearchText] = useState("");
    const [showAdvanced, setShowAdvanced] = useState(
        () => value.mode !== "any" && value.mode !== "family",
    );
    const [activeMode, setActiveMode] = useState<Exclude<CodexReleaseFilterMode, "any">>(
        () => (value.mode === "any" ? "family" : value.mode),
    );
    const [endpointGranularity, setEndpointGranularity] = useState<"family" | "release">(
        () => (value.mode === "exact" || value.from?.kind === "release" ? "release" : "family"),
    );

    const containerRef = useRef<HTMLDivElement | null>(null);
    const triggerButtonRef = useRef<HTMLButtonElement | null>(null);
    const searchInputRef = useRef<HTMLInputElement | null>(null);
    const popoverId = useId();

    const closePickerAndRestoreFocus = () => {
        setOpen(false);
        requestAnimationFrame(() => triggerButtonRef.current?.focus());
    };

    useEffect(() => {
        if (!open) return;
        function onMouseDown(e: MouseEvent) {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setOpen(false);
            }
        }
        function onKeyDown(e: KeyboardEvent) {
            if (e.key === "Escape") {
                e.stopPropagation();
                closePickerAndRestoreFocus();
            }
        }
        document.addEventListener("mousedown", onMouseDown);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("mousedown", onMouseDown);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [open]);

    const filteredFamilies = useMemo(
        () => searchCodexMajorFamilies(registry, searchText),
        [registry, searchText],
    );

    const selectedFamilyMajor = useMemo(() => {
        if (value.from?.kind === "family" && /^\d+$/.test(value.from.value)) {
            return Number.parseInt(value.from.value, 10);
        }
        if (value.from?.kind === "release") {
            return registry.byId.get(value.from.value)?.majorFamily ?? null;
        }
        return null;
    }, [registry, value.from]);

    const filteredReleases = useMemo(
        () => searchCodexReleases(registry, searchText, null),
        [registry, searchText],
    );

    const activePatchNotesRecord = useMemo(() => {
        if (value.from?.kind === "release") {
            return registry.byId.get(value.from.value) ?? null;
        }
        if (selectedFamilyMajor !== null) {
            const fam = registry.familyByMajor.get(selectedFamilyMajor);
            if (!fam) return null;
            return {
                officialName: fam.label,
                patchNotesUrl: fam.patchNotesUrl,
                wikiUrl: fam.wikiUrl,
            };
        }
        return null;
    }, [registry, selectedFamilyMajor, value.from]);

    const isActive = value.mode !== "any";

    function openPicker() {
        if (value.mode !== "any" && value.mode !== "family") {
            setShowAdvanced(true);
            setActiveMode(value.mode);
            setEndpointGranularity(value.mode === "exact" || value.from?.kind === "release" ? "release" : "family");
        } else {
            setShowAdvanced(false);
            setActiveMode("family");
            setEndpointGranularity("family");
        }
        setSearchText("");
        setOpen(true);
        requestAnimationFrame(() => searchInputRef.current?.focus());
    }

    function handleGranularitySwitch(nextGranularity: "family" | "release") {
        setEndpointGranularity(nextGranularity);
        if (activeMode === "family" || activeMode === "exact") return;
        const convertEndpoint = (ep: CodexReleaseEndpoint | undefined, fallbackMajor: number): CodexReleaseEndpoint => {
            if (nextGranularity === "family") {
                if (ep?.kind === "family") return ep;
                const maj = ep?.kind === "release" ? registry.byId.get(ep.value)?.majorFamily ?? fallbackMajor : fallbackMajor;
                return { kind: "family", value: String(maj) };
            }
            if (ep?.kind === "release") return ep;
            const maj = ep?.kind === "family" && /^\d+$/.test(ep.value) ? Number.parseInt(ep.value, 10) : fallbackMajor;
            const relId = registry.familyByMajor.get(maj)?.releaseIds[0] ?? registry.releases[registry.releases.length - 1]!.id;
            return { kind: "release", value: relId };
        };
        const nextFrom = convertEndpoint(value.from, selectedFamilyMajor ?? 42);
        if (activeMode === "between") {
            const nextTo = convertEndpoint(value.to, registry.latestMajorFamily);
            onChange({ mode: "between", from: nextFrom, to: nextTo });
        } else {
            onChange({ mode: activeMode, from: nextFrom });
        }
    }

    function selectSimpleFamily(major: number) {
        onChange({
            mode: "family",
            from: { kind: "family", value: String(major) },
        });
        setOpen(false);
    }

    function applyPrimaryEndpoint(ep: CodexReleaseEndpoint) {
        if (activeMode === "family") {
            onChange({ mode: "family", from: { kind: "family", value: ep.value } });
            if (!showAdvanced) setOpen(false);
            return;
        }
        if (activeMode === "exact") {
            onChange({ mode: "exact", from: { kind: "release", value: ep.value } });
            return;
        }
        if (activeMode === "since" || activeMode === "before" || activeMode === "after") {
            onChange({ mode: activeMode, from: ep });
            return;
        }
        // between
        const defaultTo: CodexReleaseEndpoint =
            value.to ??
            (ep.kind === "family"
                ? { kind: "family", value: String(registry.latestMajorFamily) }
                : { kind: "release", value: registry.releases[registry.releases.length - 1]!.id });
        onChange({
            mode: "between",
            from: ep,
            to: defaultTo,
        });
    }

    function handleModeSwitch(nextMode: Exclude<CodexReleaseFilterMode, "any">) {
        setActiveMode(nextMode);
        if (nextMode === "exact") {
            setEndpointGranularity("release");
            const fallbackRelId =
                value.from?.kind === "release"
                    ? value.from.value
                    : selectedFamilyMajor !== null
                        ? registry.familyByMajor.get(selectedFamilyMajor)?.releaseIds[0] ?? "u42.0"
                        : registry.releases[registry.releases.length - 1]?.id ?? "u45.0";
            onChange({ mode: "exact", from: { kind: "release", value: fallbackRelId } });
            return;
        }
        if (nextMode === "family") {
            setEndpointGranularity("family");
            const maj = selectedFamilyMajor ?? registry.latestMajorFamily;
            onChange({ mode: "family", from: { kind: "family", value: String(maj) } });
            return;
        }
        const currentFrom: CodexReleaseEndpoint =
            value.from ?? { kind: "family", value: String(selectedFamilyMajor ?? 42) };
        if (nextMode === "between") {
            const currentTo: CodexReleaseEndpoint =
                value.to ?? { kind: currentFrom.kind, value: currentFrom.kind === "family" ? String(registry.latestMajorFamily) : registry.releases[registry.releases.length - 1]!.id };
            onChange({ mode: "between", from: currentFrom, to: currentTo });
        } else {
            onChange({ mode: nextMode, from: currentFrom });
        }
    }

    return (
        <div ref={containerRef} className="relative inline-flex items-center">
            <div className="inline-flex items-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] shadow-sm transition-colors hover:border-[color:var(--wf-border-strong)]">
                <button
                    ref={triggerButtonRef}
                    type="button"
                    aria-haspopup="dialog"
                    aria-expanded={open}
                    aria-controls={open ? popoverId : undefined}
                    onClick={() => (open ? setOpen(false) : openPicker())}
                    className={[
                        "inline-flex min-h-11 sm:min-h-9 items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                        isActive
                            ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                            : "text-[color:var(--wf-text)] hover:text-[color:var(--wf-text-strong)]",
                    ].join(" ")}
                >
                    <span className="text-[color:var(--wf-text-muted)]">{labelPrefix}:</span>
                    <span className="font-semibold">
                        {isActive ? resolved.chipLabel : compact ? "Any" : "Any update"}
                    </span>
                    <svg
                        className={["h-3.5 w-3.5 opacity-75 transition-transform", open ? "rotate-180" : ""].join(" ")}
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        aria-hidden="true"
                    >
                        <path d="m6 9 6 6 6-6" />
                    </svg>
                </button>
                {isActive && (
                    <button
                        type="button"
                        aria-label="Clear Added in update filter"
                        onClick={(e) => {
                            e.stopPropagation();
                            onChange({ mode: "any" });
                        }}
                        className="mr-1 inline-flex h-8 w-8 sm:h-6 sm:w-6 items-center justify-center rounded-lg text-xs text-[color:var(--wf-text-muted)] transition-colors hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    >
                        ✕
                    </button>
                )}
            </div>

            {open && (
                <div
                    id={popoverId}
                    role="dialog"
                    aria-label="Filter by Warframe update or patch"
                    className="wf-popover absolute left-0 top-full z-50 mt-2 w-[min(430px,calc(100vw-1.5rem))] rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-dialog)] p-3 shadow-2xl"
                >
                    <div className="flex items-center justify-between gap-2 pb-2">
                        <span className="text-xs font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-muted)]">
                            Added in Warframe Update
                        </span>
                        <div className="flex items-center gap-2">
                            {isActive && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        onChange({ mode: "any" });
                                        setOpen(false);
                                    }}
                                    className="rounded-lg px-2 py-1 text-xs font-medium text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    Any update
                                </button>
                            )}
                            <button
                                type="button"
                                aria-expanded={showAdvanced}
                                onClick={() => setShowAdvanced((v) => !v)}
                                className={[
                                    "rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                    showAdvanced
                                        ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)]",
                                ].join(" ")}
                            >
                                {showAdvanced ? "Simple cycle list" : "Exact patch or range…"}
                            </button>
                        </div>
                    </div>

                    <div className="relative mb-2.5">
                        <input
                            ref={searchInputRef}
                            type="search"
                            value={searchText}
                            onChange={(e) => setSearchText(e.target.value)}
                            placeholder={
                                showAdvanced && (activeMode === "exact" || endpointGranularity === "release")
                                    ? "Find patch: 42.0.6, 43.5, Specters of the Rail…"
                                    : "Find update: 42, U42, Update 42, Shadowgrapher…"
                            }
                            aria-label="Search Warframe updates and patches"
                            className="h-10 w-full rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 text-xs text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus:border-[color:var(--wf-accent-border)] focus:outline-none focus:ring-2 focus:ring-[color:var(--wf-focus-ring)]"
                        />
                    </div>

                    {showAdvanced && (
                        <div className="mb-2.5 space-y-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-2.5">
                            <div className="flex flex-wrap gap-1" role="group" aria-label="Release boundary mode">
                                {ADVANCED_MODES.map((m) => {
                                    const selected = activeMode === m.mode;
                                    return (
                                        <button
                                            key={m.mode}
                                            type="button"
                                            aria-pressed={selected}
                                            onClick={() => handleModeSwitch(m.mode)}
                                            className={[
                                                "rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                                selected
                                                    ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                    : "border-transparent bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]",
                                            ].join(" ")}
                                        >
                                            {m.label}
                                        </button>
                                    );
                                })}
                            </div>

                            {activeMode !== "family" && activeMode !== "exact" && (
                                <div className="flex items-center gap-2 text-[11px]">
                                    <span className="text-[color:var(--wf-text-muted)]">Boundary unit:</span>
                                    <button
                                        type="button"
                                        aria-pressed={endpointGranularity === "family"}
                                        onClick={() => handleGranularitySwitch("family")}
                                        className={[
                                            "rounded-md px-2 py-0.5 font-medium",
                                            endpointGranularity === "family"
                                                ? "bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                                : "text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]",
                                        ].join(" ")}
                                    >
                                        Major cycle
                                    </button>
                                    <button
                                        type="button"
                                        aria-pressed={endpointGranularity === "release"}
                                        onClick={() => handleGranularitySwitch("release")}
                                        className={[
                                            "rounded-md px-2 py-0.5 font-medium",
                                            endpointGranularity === "release"
                                                ? "bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                                : "text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]",
                                        ].join(" ")}
                                    >
                                        Individual patch
                                    </button>
                                </div>
                            )}

                            {activeMode === "between" && (
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                    <label className="block text-[11px] text-[color:var(--wf-text-muted)]">
                                        <span className="mb-1 block font-semibold">Start</span>
                                        {endpointGranularity === "family" ? (
                                            <select
                                                aria-label="Range start update"
                                                value={value.from?.kind === "family" ? value.from.value : String(selectedFamilyMajor ?? 42)}
                                                onChange={(e) =>
                                                    onChange({
                                                        mode: "between",
                                                        from: { kind: "family", value: e.target.value },
                                                        to: value.to ?? { kind: "family", value: String(registry.latestMajorFamily) },
                                                    })
                                                }
                                                className="h-9 w-full rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-dialog)] px-2 text-xs text-[color:var(--wf-text-strong)]"
                                            >
                                                {[...registry.families].reverse().map((f) => (
                                                    <option key={f.majorFamily} value={String(f.majorFamily)}>
                                                        {f.label}{f.title ? ` — ${f.title}` : ""}
                                                    </option>
                                                ))}
                                            </select>
                                        ) : (
                                            <select
                                                aria-label="Range start patch"
                                                value={value.from?.kind === "release" ? value.from.value : "u42.0"}
                                                onChange={(e) =>
                                                    onChange({
                                                        mode: "between",
                                                        from: { kind: "release", value: e.target.value },
                                                        to: value.to?.kind === "release" ? value.to : { kind: "release", value: registry.releases[registry.releases.length - 1]!.id },
                                                    })
                                                }
                                                className="h-9 w-full rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-dialog)] px-2 text-xs text-[color:var(--wf-text-strong)]"
                                            >
                                                {registry.releases.map((r) => (
                                                    <option key={r.id} value={r.id}>
                                                        {r.officialName} ({r.date})
                                                    </option>
                                                ))}
                                            </select>
                                        )}
                                    </label>
                                    <label className="block text-[11px] text-[color:var(--wf-text-muted)]">
                                        <span className="mb-1 block font-semibold">End</span>
                                        {endpointGranularity === "family" ? (
                                            <select
                                                aria-label="Range end update"
                                                value={value.to?.kind === "family" ? value.to.value : String(registry.latestMajorFamily)}
                                                onChange={(e) =>
                                                    onChange({
                                                        mode: "between",
                                                        from: value.from ?? { kind: "family", value: "42" },
                                                        to: { kind: "family", value: e.target.value },
                                                    })
                                                }
                                                className="h-9 w-full rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-dialog)] px-2 text-xs text-[color:var(--wf-text-strong)]"
                                            >
                                                {[...registry.families].reverse().map((f) => (
                                                    <option key={f.majorFamily} value={String(f.majorFamily)}>
                                                        {f.label}{f.title ? ` — ${f.title}` : ""}
                                                    </option>
                                                ))}
                                            </select>
                                        ) : (
                                            <select
                                                aria-label="Range end patch"
                                                value={value.to?.kind === "release" ? value.to.value : registry.releases[registry.releases.length - 1]!.id}
                                                onChange={(e) =>
                                                    onChange({
                                                        mode: "between",
                                                        from: value.from?.kind === "release" ? value.from : { kind: "release", value: "u42.0" },
                                                        to: { kind: "release", value: e.target.value },
                                                    })
                                                }
                                                className="h-9 w-full rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-dialog)] px-2 text-xs text-[color:var(--wf-text-strong)]"
                                            >
                                                {registry.releases.map((r) => (
                                                    <option key={r.id} value={r.id}>
                                                        {r.officialName} ({r.date})
                                                    </option>
                                                ))}
                                            </select>
                                        )}
                                    </label>
                                </div>
                            )}

                            {!resolved.valid && resolved.errorMessage && (
                                <div
                                    role="alert"
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger)]/10 px-2.5 py-2 text-xs text-[color:var(--wf-danger)]"
                                >
                                    <span>{resolved.errorMessage}</span>
                                    {resolved.swappedFilter && (
                                        <button
                                            type="button"
                                            onClick={() => onChange(resolved.swappedFilter!)}
                                            className="rounded-md border border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-surface-dialog)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)]"
                                        >
                                            Swap endpoints
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    {/* List of selectable cycles or individual patches */}
                    <div
                        role="listbox"
                        aria-label={
                            showAdvanced && (activeMode === "exact" || endpointGranularity === "release")
                                ? "Individual Warframe patches and hotfixes"
                                : "Major Warframe update cycles"
                        }
                        className="max-h-[290px] space-y-1 overflow-y-auto pr-1"
                    >
                        {showAdvanced && (activeMode === "exact" || endpointGranularity === "release") ? (
                            filteredReleases.length === 0 ? (
                                <div className="px-3 py-6 text-center text-xs text-[color:var(--wf-text-muted)]">
                                    No Warframe patch matches “{searchText}”.
                                </div>
                            ) : (
                                filteredReleases.slice(0, 120).map((rel) => {
                                    const selected = value.from?.kind === "release" && value.from.value === rel.id;
                                    return (
                                        <button
                                            key={rel.id}
                                            type="button"
                                            role="option"
                                            aria-selected={selected}
                                            onClick={() => applyPrimaryEndpoint({ kind: "release", value: rel.id })}
                                            className={[
                                                "flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                                selected
                                                    ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                    : "hover:bg-[color:var(--wf-hover)] text-[color:var(--wf-text)]",
                                            ].join(" ")}
                                        >
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate font-semibold text-[color:var(--wf-text-strong)]">
                                                    {rel.officialName}
                                                    {rel.updateTitle ? ` · ${rel.updateTitle}` : ""}
                                                </span>
                                                <span className="block text-[11px] text-[color:var(--wf-text-muted)]">
                                                    {rel.date} · Cycle U{rel.majorFamily}
                                                </span>
                                            </span>
                                            <span className="shrink-0 rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[10px] font-mono text-[color:var(--wf-text-muted)]">
                                                {(rel.additionCount ?? 0) === 0 ? "0 added" : `${rel.additionCount} added`}
                                            </span>
                                        </button>
                                    );
                                })
                            )
                        ) : filteredFamilies.length === 0 ? (
                            <div className="px-3 py-6 text-center text-xs text-[color:var(--wf-text-muted)]">
                                No Warframe update cycle matches “{searchText}”.
                            </div>
                        ) : (
                            filteredFamilies.map((fam) => {
                                const selected =
                                    (value.mode === "family" || (!showAdvanced && value.mode !== "any")) &&
                                    selectedFamilyMajor === fam.majorFamily;
                                return (
                                    <button
                                        key={fam.majorFamily}
                                        type="button"
                                        role="option"
                                        aria-selected={selected}
                                        onClick={() =>
                                            showAdvanced
                                                ? applyPrimaryEndpoint({ kind: "family", value: String(fam.majorFamily) })
                                                : selectSimpleFamily(fam.majorFamily)
                                        }
                                        className={[
                                            "flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                            selected
                                                ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                : "hover:bg-[color:var(--wf-hover)] text-[color:var(--wf-text)]",
                                        ].join(" ")}
                                    >
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate font-semibold text-[color:var(--wf-text-strong)]">
                                                {fam.label}
                                                {fam.title ? `: ${fam.title}` : ""}
                                            </span>
                                            <span className="block text-[11px] text-[color:var(--wf-text-muted)]">
                                                {fam.startDate === fam.endDate ? fam.startDate : `${fam.startDate} → ${fam.endDate}`}
                                                {fam.majorFamily > 0 ? ` · all ${fam.majorFamily}.x (${fam.releaseIds.length} patches)` : ""}
                                            </span>
                                        </span>
                                        <span className="shrink-0 rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[10px] font-mono text-[color:var(--wf-text-muted)]">
                                            {fam.releaseIds.length} {fam.releaseIds.length === 1 ? "patch" : "patches"}
                                        </span>
                                    </button>
                                );
                            })
                        )}
                    </div>

                    {/* Footer: Plain-language scope + Return to full family + Release notes link */}
                    <div className="mt-2.5 border-t border-[color:var(--wf-border-subtle)] pt-2.5 text-[11px] text-[color:var(--wf-text-muted)]">
                        <p className="leading-relaxed">{resolved.plainLanguageScope}</p>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                                {value.mode === "exact" && selectedFamilyMajor !== null && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setActiveMode("family");
                                            setEndpointGranularity("family");
                                            setShowAdvanced(false);
                                            onChange({
                                                mode: "family",
                                                from: { kind: "family", value: String(selectedFamilyMajor) },
                                            });
                                        }}
                                        className="font-semibold text-[color:var(--wf-accent-text)] hover:underline"
                                    >
                                        ← Full Update {selectedFamilyMajor} cycle
                                    </button>
                                )}
                                {activePatchNotesRecord?.patchNotesUrl && (
                                    <a
                                        href={activePatchNotesRecord.patchNotesUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="font-medium text-[color:var(--wf-accent-text)] hover:underline"
                                    >
                                        Official patch notes ↗
                                    </a>
                                )}
                                {activePatchNotesRecord?.wikiUrl && (
                                    <a
                                        href={activePatchNotesRecord.wikiUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="font-medium text-[color:var(--wf-accent-text)] hover:underline"
                                    >
                                        Wiki update page ↗
                                    </a>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={closePickerAndRestoreFocus}
                                className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 font-semibold text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)]"
                            >
                                Done
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
