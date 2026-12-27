import { useId, useRef, useState, type KeyboardEvent } from "react";
import {
    exportMiniGameStatsJson,
    getAverageMoves,
    getWinRatePercent,
    MINI_GAME_DIFFICULTIES,
    type MiniGameId,
    type MiniGameStatBucket,
    type MiniGameStatsStore,
    type MiniGameTrainingLesson,
} from "../domain/logic/miniGameTraining";

export interface MiniGameDrillSummary {
    id: string;
    title: string;
    badge: string;
    objective: string;
    hint: string;
}

export interface MiniGameTrainingDrawerProps {
    game: MiniGameId;
    stats: MiniGameStatsStore;
    lessons: readonly MiniGameTrainingLesson[];
    drills: readonly MiniGameDrillSummary[];
    onLoadDrill: (drillId: string) => void;
    onResetStats: (scope: MiniGameId | "all") => void;
}

type DrawerTab = "tutorial" | "stats";

function formatKomiBreakdownLabel(key: string): string {
    const [size, diff] = key.split(":");
    const difficultyLabel = diff ? diff.charAt(0).toUpperCase() + diff.slice(1) : key;
    return size ? `${size} · ${difficultyLabel}` : difficultyLabel;
}

function formatPercent(bucket: MiniGameStatBucket): string {
    const pct = getWinRatePercent(bucket);
    return pct === null ? "—" : `${pct}%`;
}

function formatAvgMoves(bucket: MiniGameStatBucket): string {
    const avg = getAverageMoves(bucket);
    return avg === null ? "—" : `${avg}`;
}

export default function MiniGameTrainingDrawer({
    game,
    stats,
    lessons,
    drills,
    onLoadDrill,
    onResetStats,
}: MiniGameTrainingDrawerProps) {
    const [isOpen, setIsOpen] = useState(false);
    const [activeTab, setActiveTab] = useState<DrawerTab>("tutorial");
    const [confirmReset, setConfirmReset] = useState(false);
    const [announcement, setAnnouncement] = useState("");
    const baseId = useId();
    const tutorialTabRef = useRef<HTMLButtonElement>(null);
    const statsTabRef = useRef<HTMLButtonElement>(null);

    const panelId = `${baseId}-panel`;
    const tutorialTabId = `${baseId}-tab-tutorial`;
    const statsTabId = `${baseId}-tab-stats`;
    const tutorialPanelId = `${baseId}-panel-tutorial`;
    const statsPanelId = `${baseId}-panel-stats`;

    const gameLabel = game === "komi" ? "Komi" : "Portau";
    const overall = game === "komi" ? stats.komi.overall : stats.portau.overall;

    const breakdownRows: Array<{ key: string; label: string; bucket: MiniGameStatBucket }> =
        game === "komi"
            ? Object.entries(stats.komi.byKey)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([key, bucket]) => ({
                    key,
                    label: formatKomiBreakdownLabel(key),
                    bucket,
                }))
            : MINI_GAME_DIFFICULTIES.map((diff) => ({
                key: diff,
                label: diff.charAt(0).toUpperCase() + diff.slice(1),
                bucket: stats.portau.byDifficulty[diff],
            }));

    function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
        if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
            event.preventDefault();
            const next: DrawerTab = activeTab === "tutorial" ? "stats" : "tutorial";
            setActiveTab(next);
            (next === "tutorial" ? tutorialTabRef : statsTabRef).current?.focus();
        } else if (event.key === "Home") {
            event.preventDefault();
            setActiveTab("tutorial");
            tutorialTabRef.current?.focus();
        } else if (event.key === "End") {
            event.preventDefault();
            setActiveTab("stats");
            statsTabRef.current?.focus();
        }
    }

    function handleLoadDrill(drill: MiniGameDrillSummary) {
        onLoadDrill(drill.id);
        setAnnouncement(`Loaded drill: ${drill.title}. Practice mode is active.`);
    }

    function handleExportJson() {
        const json = exportMiniGameStatsJson(stats);
        try {
            const blob = new Blob([json], { type: "application/json;charset=utf-8" });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement("a");
            anchor.href = url;
            anchor.download = `tenno-hub-${game}-practice-stats.json`;
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            URL.revokeObjectURL(url);
            setAnnouncement("Practice stats exported as JSON.");
        } catch {
            setAnnouncement("Could not trigger JSON download in this browser.");
        }
    }

    function handleConfirmReset(scope: MiniGameId | "all") {
        onResetStats(scope);
        setConfirmReset(false);
        setAnnouncement(
            scope === "all"
                ? "All mini-game practice stats have been reset."
                : `${gameLabel} practice stats have been reset.`,
        );
    }

    return (
        <section
            aria-label={`${gameLabel} training and local practice stats`}
            className="mt-4 max-w-full overflow-x-hidden rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text)]"
        >
            <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setIsOpen((open) => !open)}
                className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-left transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
            >
                <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-accent-text)]">
                        Optional Training &amp; Stats
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold text-[color:var(--wf-text-strong)]">
                        <span>{gameLabel} Practice Tutorial, Drills &amp; Local Stats</span>
                        {overall.played > 0 && (
                            <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-accent-text)]">
                                {overall.wins}W–{overall.losses}L{overall.draws > 0 ? `–${overall.draws}D` : ""}
                            </span>
                        )}
                    </div>
                </div>
                <span
                    aria-hidden="true"
                    className="shrink-0 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-xs font-semibold text-[color:var(--wf-text-strong)]"
                >
                    {isOpen ? "Hide" : "Open"}
                </span>
            </button>

            <p role="status" aria-live="polite" className="sr-only">
                {announcement}
            </p>

            {isOpen && (
                <div
                    id={panelId}
                    className="border-t border-[color:var(--wf-border-subtle)] px-4 py-4 space-y-4"
                >
                    <div
                        role="tablist"
                        aria-label={`${gameLabel} training sections`}
                        className="flex flex-wrap gap-2 border-b border-[color:var(--wf-border-subtle)] pb-3"
                    >
                        <button
                            ref={tutorialTabRef}
                            id={tutorialTabId}
                            type="button"
                            role="tab"
                            aria-selected={activeTab === "tutorial"}
                            aria-controls={tutorialPanelId}
                            tabIndex={activeTab === "tutorial" ? 0 : -1}
                            onKeyDown={handleTabKeyDown}
                            onClick={() => setActiveTab("tutorial")}
                            className={[
                                "min-h-11 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                activeTab === "tutorial"
                                    ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]",
                            ].join(" ")}
                        >
                            Practice Tutorial &amp; Drills
                        </button>
                        <button
                            ref={statsTabRef}
                            id={statsTabId}
                            type="button"
                            role="tab"
                            aria-selected={activeTab === "stats"}
                            aria-controls={statsPanelId}
                            tabIndex={activeTab === "stats" ? 0 : -1}
                            onKeyDown={handleTabKeyDown}
                            onClick={() => setActiveTab("stats")}
                            className={[
                                "min-h-11 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                activeTab === "stats"
                                    ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]",
                            ].join(" ")}
                        >
                            Local Practice Stats
                        </button>
                    </div>

                    {announcement && (
                        <div className="rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-2 text-xs font-medium text-[color:var(--wf-text-strong)]">
                            {announcement}
                        </div>
                    )}

                    {activeTab === "tutorial" ? (
                        <div
                            id={tutorialPanelId}
                            role="tabpanel"
                            aria-labelledby={tutorialTabId}
                            className="space-y-4"
                        >
                            <div className="space-y-2.5">
                                <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-[color:var(--wf-accent-text)]">
                                    Playable Practice Drills
                                </h3>
                                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                                    {drills.map((drill) => (
                                        <div
                                            key={drill.id}
                                            className="flex min-w-0 flex-col justify-between gap-3 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3.5"
                                        >
                                            <div className="space-y-1.5">
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <h4 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                                        {drill.title}
                                                    </h4>
                                                    <span className="rounded border border-[color:var(--wf-border-strong)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                                                        {drill.badge}
                                                    </span>
                                                </div>
                                                <p className="text-xs leading-relaxed text-[color:var(--wf-text)]">
                                                    {drill.objective}
                                                </p>
                                                <p className="text-[11px] leading-relaxed text-[color:var(--wf-text-muted)]">
                                                    Hint: {drill.hint}
                                                </p>
                                            </div>
                                            <div>
                                                <button
                                                    type="button"
                                                    onClick={() => handleLoadDrill(drill)}
                                                    className="min-h-11 rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3.5 py-2 text-xs font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                >
                                                    Load Drill
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            <div className="space-y-2.5">
                                <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-[color:var(--wf-accent-text)]">
                                    Sourced Rules &amp; Concepts
                                </h3>
                                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                                    {lessons.map((lesson, index) => (
                                        <article
                                            key={lesson.id}
                                            className="min-w-0 space-y-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3.5"
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <h4 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                                    {index + 1}. {lesson.title}
                                                </h4>
                                            </div>
                                            <p className="text-xs leading-relaxed text-[color:var(--wf-text)]">
                                                {lesson.summary}
                                            </p>
                                            <p className="text-xs font-medium leading-relaxed text-[color:var(--wf-text-strong)]">
                                                {lesson.keyRule}
                                            </p>
                                            <div className="pt-0.5">
                                                <a
                                                    href={lesson.sourceUrl}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="inline-flex min-h-11 items-center text-[11px] font-semibold text-[color:var(--wf-accent-text)] underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                >
                                                    Source: {lesson.sourceLabel}
                                                </a>
                                            </div>
                                        </article>
                                    ))}
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div
                            id={statsPanelId}
                            role="tabpanel"
                            aria-labelledby={statsTabId}
                            className="space-y-4"
                        >
                            <p className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs text-[color:var(--wf-text-muted)]">
                                Stored locally in your browser — no telemetry or cloud upload.
                            </p>

                            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                                <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                                    <div className="text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                                        Matches Played
                                    </div>
                                    <div className="mt-1 text-lg font-bold text-[color:var(--wf-text-strong)]">
                                        {overall.played}
                                    </div>
                                    <div className="text-[11px] text-[color:var(--wf-text-muted)]">
                                        {overall.wins}W · {overall.losses}L · {overall.draws}D
                                    </div>
                                </div>
                                <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                                    <div className="text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                                        Win Rate
                                    </div>
                                    <div className="mt-1 text-lg font-bold text-[color:var(--wf-text-strong)]">
                                        {formatPercent(overall)}
                                    </div>
                                    <div className="text-[11px] text-[color:var(--wf-text-muted)]">
                                        Practice vs CPU
                                    </div>
                                </div>
                                <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                                    <div className="text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                                        Win Streak
                                    </div>
                                    <div className="mt-1 text-lg font-bold text-[color:var(--wf-text-strong)]">
                                        {overall.currentStreak}
                                    </div>
                                    <div className="text-[11px] text-[color:var(--wf-text-muted)]">
                                        Best: {overall.bestStreak}
                                    </div>
                                </div>
                                <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                                    <div className="text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                                        Avg Moves
                                    </div>
                                    <div className="mt-1 text-lg font-bold text-[color:var(--wf-text-strong)]">
                                        {formatAvgMoves(overall)}
                                    </div>
                                    <div className="text-[11px] text-[color:var(--wf-text-muted)]">
                                        Per completed match
                                    </div>
                                </div>
                            </div>

                            <div className="space-y-2">
                                <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-[color:var(--wf-accent-text)]">
                                    Breakdown
                                </h3>
                                {breakdownRows.length === 0 ? (
                                    <p className="text-xs text-[color:var(--wf-text-muted)]">
                                        Complete a practice match against the local CPU to record breakdown stats.
                                    </p>
                                ) : (
                                    <div className="space-y-1.5">
                                        {breakdownRows.map(({ key, label, bucket }) => (
                                            <div
                                                key={key}
                                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs"
                                            >
                                                <span className="font-semibold text-[color:var(--wf-text-strong)]">
                                                    {label}
                                                </span>
                                                <span className="text-[color:var(--wf-text-muted)]">
                                                    {bucket.played} played · {bucket.wins}W–{bucket.losses}L
                                                    {bucket.draws > 0 ? `–${bucket.draws}D` : ""} · Win rate{" "}
                                                    {formatPercent(bucket)} · Best streak {bucket.bestStreak}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                <button
                                    type="button"
                                    onClick={handleExportJson}
                                    className="min-h-11 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2 text-xs font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    Export JSON
                                </button>
                                {!confirmReset ? (
                                    <button
                                        type="button"
                                        onClick={() => setConfirmReset(true)}
                                        className="min-h-11 rounded-lg border border-[color:var(--wf-danger)] px-3.5 py-2 text-xs font-semibold text-[color:var(--wf-danger)] transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    >
                                        Reset Stats
                                    </button>
                                ) : (
                                    <div
                                        role="group"
                                        aria-label="Confirm stats reset"
                                        className="flex flex-wrap items-center gap-2 rounded-lg border border-[color:var(--wf-danger)] bg-[color:var(--wf-surface-soft)] px-3 py-2"
                                    >
                                        <span className="text-xs font-medium text-[color:var(--wf-warning)]">
                                            Reset local practice stats?
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => handleConfirmReset(game)}
                                            className="min-h-11 rounded-lg border border-[color:var(--wf-danger)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-danger)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                        >
                                            Confirm ({gameLabel})
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleConfirmReset("all")}
                                            className="min-h-11 rounded-lg border border-[color:var(--wf-danger)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-danger)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                        >
                                            Reset All Games
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setConfirmReset(false)}
                                            className="min-h-11 rounded-lg border border-[color:var(--wf-border-subtle)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                        >
                                            Cancel
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            )}
        </section>
    );
}
