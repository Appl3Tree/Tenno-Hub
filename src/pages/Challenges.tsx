// src/pages/Challenges.tsx
import { useMemo, useRef, useState } from "react";
import CHALLENGES_RAW from "../data/_generated/challenges-lean.auto.json";
import { CatalogThumb } from "../components/media/CatalogThumb";
import { useTrackerStore } from "../store/store";
import { isChallengeProgressComplete as isChallengeComplete, localizeChallengeText, publishedChallengeThreshold } from "../domain/account/challengeIdentity";
import {
    WorkspaceAction,
    WorkspaceCommandBar,
    WorkspaceEmptyState,
    WorkspaceFilterBar,
    WorkspaceFilterGroup,
    WorkspaceHero,
    WorkspacePillButton,
    WorkspaceSection,
    WorkspaceSegmented,
    WorkspaceSegmentedButton,
    WorkspaceStat,
} from "../components/workspace/WorkspaceChrome";

interface ChallengeSourceEntry {
    uniqueName: string;
    name?: string;
    description?: string;
    requiredCount?: number;
    hidden?: boolean;
}

interface ChallengeRow {
    uniqueName: string;
    name: string;
    description: string;
    requiredCount?: number;
    category: Exclude<ChallengeCategory, "All">;
    searchText: string;
}

type ChallengeCategory =
    | "All"
    | "Combat"
    | "Exploration"
    | "Mastery"
    | "Syndicate"
    | "Eidolon & Open World"
    | "Railjack & Endgame"
    | "General";

const CHALLENGE_CATEGORIES: ChallengeCategory[] = [
    "All",
    "Combat",
    "Exploration",
    "Mastery",
    "Syndicate",
    "Eidolon & Open World",
    "Railjack & Endgame",
    "General",
];

type ChallengeSortMode = "default" | "almost-complete" | "name-asc";

function classifyChallengeCategory(text: string): Exclude<ChallengeCategory, "All"> {
    if (/(railjack|proxima|dry dock|crewship|command rank|kuva lich|sisters of parvos|tenet weapon|sortie|nightmare|void fissure|void exterminate|dark sector|invasion|focus skill tree|lua)/.test(text)) {
        return "Railjack & Endgame";
    }
    if (/(eidolon|teralyst|plains of|ostron|orb vallis|solaris|ventkids|k-drive|cambion drift|deimos|dargyn|raknoid|velocipod|ganglion|haptic frond|catch \d+ fish|deposits|conservation|zaw|moa companion|plague|archwing)/.test(text)) {
        return "Eidolon & Open World";
    }
    if (/(syndicate|top standing)/.test(text)) {
        return "Syndicate";
    }
    if (/(mastery|proficiency|reach rank|achieve the rank|obtain .*warframe|obtain a sentinel|foundry|polarize|mods?\b|mod transmute)/.test(text)) {
        return "Mastery";
    }
    if (/(complete quest:|cipher|spy mission|data caches|seven principles|caves|hostages)/.test(text)) {
        return "Exploration";
    }
    if (/(kill|headshot|stealth|deflect|explosion|melee|boss|saviour of|phorid|defense|hijack|interception|hive|revive|helmets|security cameras)/.test(text)) {
        return "Combat";
    }
    return "General";
}

const ALL_CHALLENGES: ChallengeRow[] = [];
for (const entry of Object.values(CHALLENGES_RAW as Record<string, ChallengeSourceEntry>)) {
    if (entry.hidden || !entry.uniqueName) continue;
    const requiredCount = publishedChallengeThreshold(entry.requiredCount);
    const name = localizeChallengeText(entry.name, requiredCount);
    if (!name || name.startsWith("/Lotus/")) continue;
    const description = localizeChallengeText(entry.description, requiredCount);
    const searchText = `${name} ${description}`.toLowerCase();
    ALL_CHALLENGES.push({
        uniqueName: entry.uniqueName, name, description, requiredCount, searchText,
        category: classifyChallengeCategory(`${entry.uniqueName.toLowerCase()} ${searchText}`),
    });
}

const EMPTY_PROGRESS: Record<string, number> = {};
const EMPTY_COMPLETED: Record<string, boolean> = {};
const CHALLENGES_PAGE_SIZE = 48;

type FilterMode = "all" | "completed" | "incomplete";

export default function Challenges() {
    const setActivePage = useTrackerStore((s) => s.setActivePage);
    const challengeProgress = useTrackerStore(s => s.state.challenges?.progress ?? EMPTY_PROGRESS);
    const challengeCompleted = useTrackerStore(s => s.state.challenges?.completed ?? EMPTY_COMPLETED);
    const [search, setSearch] = useState("");
    const [filter, setFilter] = useState<FilterMode>("all");
    const [category, setCategory] = useState<ChallengeCategory>("All");
    const [sortMode, setSortMode] = useState<ChallengeSortMode>("default");
    const [visibleLimit, setVisibleLimit] = useState(CHALLENGES_PAGE_SIZE);
    const searchInput = useRef<HTMLInputElement>(null);

    const hasImportedData = Object.keys(challengeProgress).length > 0 || Object.keys(challengeCompleted).length > 0;
    const statusFilter = hasImportedData ? filter : "all";

    const completedCount = useMemo(() =>
        ALL_CHALLENGES.filter(c => isChallengeComplete(c, challengeProgress, challengeCompleted)).length,
        [challengeProgress, challengeCompleted]
    );

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        const matches = ALL_CHALLENGES.filter(c => {
            if (category !== "All" && c.category !== category) return false;
            if (q && !c.searchText.includes(q)) return false;
            return statusFilter === "all" || isChallengeComplete(c, challengeProgress, challengeCompleted) === (statusFilter === "completed");
        });

        if (sortMode === "name-asc") {
            return matches.sort((a, b) => a.name.localeCompare(b.name));
        }

        if (sortMode === "almost-complete") {
            return matches.sort((a, b) => {
                const aDone = isChallengeComplete(a, challengeProgress, challengeCompleted);
                const bDone = isChallengeComplete(b, challengeProgress, challengeCompleted);
                if (aDone !== bDone) return aDone ? 1 : -1;
                const aProgress = challengeProgress[a.uniqueName];
                const bProgress = challengeProgress[b.uniqueName];
                const aPct = a.requiredCount !== undefined && aProgress !== undefined ? Math.min(1, aProgress / a.requiredCount) : -1;
                const bPct = b.requiredCount !== undefined && bProgress !== undefined ? Math.min(1, bProgress / b.requiredCount) : -1;
                return bPct - aPct || a.name.localeCompare(b.name);
            });
        }

        return matches;
    }, [search, statusFilter, category, sortMode, challengeProgress, challengeCompleted]);

    const completionPct = ALL_CHALLENGES.length > 0 ? Math.round((completedCount / ALL_CHALLENGES.length) * 100) : 0;
    const visibleCount = Math.min(visibleLimit, filtered.length);

    return (
        <div className="space-y-4">
            <WorkspaceHero
                eyebrow="Progression Workspace"
                title="Challenges"
                titleId="challenges-page-title"
                description="Review Warframe account challenges. Imported progress is historical and does not verify current or cross-platform achievement availability."
                actions={
                    <WorkspaceAction variant="primary" onClick={() => setActivePage("imports")}>
                        Open Import
                    </WorkspaceAction>
                }
                stats={
                    <>
                        <WorkspaceStat
                            label="Challenges"
                            value={ALL_CHALLENGES.length.toLocaleString()}
                            hint="Total trackable account challenges."
                        />
                        <WorkspaceStat
                            label="Completed"
                            value={completedCount.toLocaleString()}
                            hint="Completion reported by or calculated from the imported profile."
                        />
                        <WorkspaceStat
                            label="Remaining"
                            value={(ALL_CHALLENGES.length - completedCount).toLocaleString()}
                            hint="Challenges without recorded or calculable completion."
                        />
                        <WorkspaceStat
                            label="Completion"
                            value={hasImportedData ? `${completionPct}%` : "No import"}
                            hint="Import your profile to track completion."
                        />
                    </>
                }
            />

            <WorkspaceSection
                title="Challenge Progress"
                subtitle={
                    hasImportedData
                        ? `${ALL_CHALLENGES.length} total — ${completedCount} completed · ${ALL_CHALLENGES.length - completedCount} remaining`
                        : `${ALL_CHALLENGES.length} total`
                }
                actions={
                    hasImportedData ? (
                        <div className="text-right">
                            <div className="text-2xl font-bold text-[color:var(--wf-text-strong)] tabular-nums">
                                {completionPct}%
                            </div>
                            <div className="text-xs text-[color:var(--wf-text-dim)]">completion</div>
                        </div>
                    ) : undefined
                }
            >
                {hasImportedData ? (
                    <div
                        role="progressbar"
                        aria-label="Overall challenge completion"
                        aria-valuenow={completedCount}
                        aria-valuemin={0}
                        aria-valuemax={ALL_CHALLENGES.length}
                        className="h-2.5 w-full overflow-hidden rounded-full bg-[color:var(--wf-surface-strong)]"
                    >
                        <div
                            className="h-full rounded-full bg-[color:var(--wf-success)] transition-all"
                            style={{ width: `${(completedCount / ALL_CHALLENGES.length) * 100}%` }}
                        />
                    </div>
                ) : (
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2.5 text-sm text-[color:var(--wf-text-muted)]">
                        Import your profile on the <span className="font-medium text-[color:var(--wf-text-strong)]">Imports & Backups</span> page to track your challenge progress.
                    </div>
                )}
            </WorkspaceSection>

            {/* Command & Filter Bar */}
            <WorkspaceCommandBar className="space-y-2.5 p-3">
                <WorkspaceFilterBar>
                    <WorkspaceFilterGroup className="w-full sm:w-auto">
                        <input
                            ref={searchInput}
                            aria-label="Search challenges"
                            className="w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus:border-[color:var(--wf-accent-border)] focus:outline-none sm:w-64"
                            value={search}
                            onChange={e => {
                                setSearch(e.target.value);
                                setVisibleLimit(CHALLENGES_PAGE_SIZE);
                            }}
                            placeholder="Search challenges…"
                        />
                        {hasImportedData && (
                            <WorkspaceSegmented>
                                {(["all", "completed", "incomplete"] as const).map(f => (
                                    <WorkspaceSegmentedButton
                                        key={f}
                                        active={filter === f}
                                        onClick={() => {
                                            if (filter === f) return;
                                            setFilter(f);
                                            setVisibleLimit(CHALLENGES_PAGE_SIZE);
                                        }}
                                    >
                                        {f === "all" ? "All" : f === "completed" ? "Completed" : "Incomplete"}
                                    </WorkspaceSegmentedButton>
                                ))}
                            </WorkspaceSegmented>
                        )}
                    </WorkspaceFilterGroup>
                    <WorkspaceFilterGroup>
                        <select
                            aria-label="Sort challenges"
                            value={sortMode}
                            onChange={e => {
                                setSortMode(e.target.value as ChallengeSortMode);
                                setVisibleLimit(CHALLENGES_PAGE_SIZE);
                            }}
                            className="rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] focus:border-[color:var(--wf-accent-border)] focus:outline-none"
                        >
                            <option value="default">Sort: Default</option>
                            <option value="almost-complete">Sort: Almost Complete</option>
                            <option value="name-asc">Sort: Name A→Z</option>
                        </select>
                        <span role="status" className="text-xs text-[color:var(--wf-text-dim)] tabular-nums">{visibleCount} of {filtered.length} shown</span>
                    </WorkspaceFilterGroup>
                </WorkspaceFilterBar>

                <div className="flex flex-wrap gap-1.5 border-t border-[color:var(--wf-border-subtle)] pt-2.5" role="group" aria-label="Challenge categories">
                    {CHALLENGE_CATEGORIES.map((cat) => (
                        <WorkspacePillButton
                            key={cat}
                            label={cat}
                            active={category === cat}
                            onClick={() => {
                                if (category === cat) return;
                                setCategory(cat);
                                setVisibleLimit(CHALLENGES_PAGE_SIZE);
                            }}
                        />
                    ))}
                </div>
            </WorkspaceCommandBar>

            {/* Grid */}
            {filtered.length === 0 ? (
                <WorkspaceEmptyState
                    title="No challenges match your filter"
                    description="Try clearing your search or selecting another category."
                    actionLabel="Reset filters"
                    onAction={() => {
                        setSearch("");
                        setFilter("all");
                        setCategory("All");
                        setVisibleLimit(CHALLENGES_PAGE_SIZE);
                        searchInput.current?.focus();
                    }}
                />
            ) : (
                <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {filtered.slice(0, visibleCount).map(c => {
                        const { name, description, requiredCount } = c;
                        const progress = challengeProgress[c.uniqueName];
                        const done = isChallengeComplete(c, challengeProgress, challengeCompleted);
                        const pct = requiredCount !== undefined && progress !== undefined
                            ? Math.min(100, Math.max(0, Math.round((progress / requiredCount) * 100)))
                            : undefined;

                        return (
                            <article
                                key={c.uniqueName}
                                className={[
                                    "relative flex flex-col rounded-2xl border p-3.5 transition-colors",
                                    done
                                        ? "border-[color:var(--wf-success)]/45 bg-[color:var(--wf-success-soft)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] hover:border-[color:var(--wf-border-strong)]",
                                ].join(" ")}
                            >
                                <div className="flex items-start gap-3">
                                    <CatalogThumb
                                        catalogId={`challenge:${c.uniqueName}`}
                                        entityKind="challenge"
                                        name={name}
                                        size="md"
                                        className={done ? "" : "opacity-75 grayscale"}
                                    />

                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-start justify-between gap-2">
                                            <h2
                                                className={[
                                                    "text-sm font-semibold leading-snug break-words",
                                                    done ? "text-[color:var(--wf-success)]" : "text-[color:var(--wf-text-strong)]",
                                                ].join(" ")}
                                            >
                                                {name}
                                            </h2>
                                            {done && hasImportedData && (
                                                <span
                                                    aria-label="Completed"
                                                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[color:var(--wf-success)] text-white"
                                                >
                                                    <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                                                        <polyline points="20 6 9 17 4 12" />
                                                    </svg>
                                                </span>
                                            )}
                                        </div>
                                        <div className="mt-1 inline-flex rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[10px] font-medium text-[color:var(--wf-text-muted)]">
                                            {c.category}
                                        </div>
                                    </div>
                                </div>

                                {description && (
                                    <p className="mt-2.5 text-xs leading-relaxed text-[color:var(--wf-text-muted)] line-clamp-3">
                                        {description}
                                    </p>
                                )}

                                <div className="mt-auto space-y-1 pt-3 text-[11px] text-[color:var(--wf-text-muted)]">
                                    {done && (
                                        <div className="font-medium text-[color:var(--wf-success)]">
                                            Completed · {challengeCompleted[c.uniqueName] === true ? "Reported in profile import" : "Calculated from imported progress"}
                                        </div>
                                    )}
                                    {requiredCount === undefined ? (
                                        <div>Numeric progress threshold not published by provider</div>
                                    ) : !done && progress !== undefined && pct !== undefined ? (
                                        <>
                                            <div className="flex items-center justify-between tabular-nums">
                                                <span className="font-mono text-[color:var(--wf-text-strong)]">
                                                    {progress.toLocaleString()} / {requiredCount.toLocaleString()}
                                                </span>
                                                <span>{pct}%</span>
                                            </div>
                                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[color:var(--wf-surface-strong)]">
                                                <div className="h-full rounded-full bg-[color:var(--wf-accent-primary)] transition-all" style={{ width: `${pct}%` }} />
                                            </div>
                                        </>
                                    ) : (
                                        <div>Progress threshold: {requiredCount.toLocaleString()}{!done && hasImportedData ? " · Progress not recorded" : ""}</div>
                                    )}
                                </div>
                            </article>
                        );
                    })}
                </div>
                {filtered.length > visibleLimit ? (
                    <div className="flex justify-center">
                        <button
                            type="button"
                            onClick={() => setVisibleLimit((n) => n + CHALLENGES_PAGE_SIZE)}
                            className="min-h-10 rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-4 py-2 text-xs font-semibold text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)]"
                        >
                            Show more challenges ({visibleCount} of {filtered.length} shown)
                        </button>
                    </div>
                ) : null}
                </div>
            )}
        </div>
    );
}
