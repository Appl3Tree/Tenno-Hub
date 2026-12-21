// src/pages/Challenges.tsx
import { useMemo, useState } from "react";
import { InfoHint } from "../ui/components/InfoHint";
import CHALLENGES_RAW from "../data/_generated/challenges-lean.auto.json";
import { useTrackerStore } from "../store/store";
import { isChallengeProgressComplete as isChallengeComplete } from "../domain/account/challengeIdentity";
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

interface ChallengeEntry {
    uniqueName: string;
    name?: string;
    description?: string;
    icon?: string;
    requiredCount?: number;
    hidden?: boolean;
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

function classifyChallengeCategory(entry: ChallengeEntry): Exclude<ChallengeCategory, "All"> {
    const text = `${entry.uniqueName} ${loc(entry.name)} ${loc(entry.description)}`.toLowerCase();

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

function loc(value: string | undefined): string {
    if (!value) return "";
    return value
        .replace(/\|OPEN_COLOR\|.*?\|CLOSE_COLOR\|/g, "")
        .replace(/\|COUNT\|/g, "#")
        .replace(/\r?\n/g, " ")
        .trim();
}

const _imgModules = import.meta.glob<string>(
    "../assets/challenges/*.png",
    { eager: true, import: "default" }
);
const CHALLENGE_IMAGES: Record<string, string> = {};
for (const [path, url] of Object.entries(_imgModules)) {
    const filename = path.split("/").pop()!;
    CHALLENGE_IMAGES[filename] = url;
}

function getChallengeImage(entry: ChallengeEntry): string | null {
    if (!entry.icon) return null;
    const basename = entry.icon.split("/").pop() ?? "";
    return CHALLENGE_IMAGES[basename] ?? null;
}

// Filter: skip hidden, skip entries whose name resolves to empty or raw Lotus path
const ALL_CHALLENGES: ChallengeEntry[] = Object.values(
    CHALLENGES_RAW as Record<string, ChallengeEntry>
).filter(c => {
    if (c.hidden || !c.uniqueName) return false;
    const name = loc(c.name);
    return name !== "" && !name.startsWith("/Lotus/");
});

const EMPTY_PROGRESS: Record<string, number> = {};
const EMPTY_COMPLETED: Record<string, boolean> = {};
const CHALLENGES_PAGE_SIZE = 48;

type FilterMode = "all" | "completed" | "incomplete";

const CHALLENGE_CATEGORY_BY_ID = new Map<string, Exclude<ChallengeCategory, "All">>(
    ALL_CHALLENGES.map((c) => [c.uniqueName, classifyChallengeCategory(c)])
);

export default function Challenges() {
    const setActivePage = useTrackerStore((s) => s.setActivePage);
    const challengeProgress = useTrackerStore(s => s.state.challenges?.progress ?? EMPTY_PROGRESS);
    const challengeCompleted = useTrackerStore(s => s.state.challenges?.completed ?? EMPTY_COMPLETED);
    const [search, setSearch] = useState("");
    const [filter, setFilter] = useState<FilterMode>("all");
    const [category, setCategory] = useState<ChallengeCategory>("All");
    const [sortMode, setSortMode] = useState<ChallengeSortMode>("default");
    const [visibleLimit, setVisibleLimit] = useState(CHALLENGES_PAGE_SIZE);

    const hasImportedData = Object.keys(challengeProgress).length > 0 || Object.keys(challengeCompleted).length > 0;

    const completedCount = useMemo(() =>
        ALL_CHALLENGES.filter(c => isChallengeComplete(c, challengeProgress, challengeCompleted)).length,
        [challengeProgress, challengeCompleted]
    );

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        const matches = ALL_CHALLENGES.filter(c => {
            if (category !== "All" && CHALLENGE_CATEGORY_BY_ID.get(c.uniqueName) !== category) {
                return false;
            }
            const name = loc(c.name).toLowerCase();
            const desc = loc(c.description).toLowerCase();
            if (q && !name.includes(q) && !desc.includes(q)) return false;
            const done = isChallengeComplete(c, challengeProgress, challengeCompleted);
            if (filter === "completed") return done;
            if (filter === "incomplete") return !done;
            return true;
        });

        if (sortMode === "name-asc") {
            return [...matches].sort((a, b) => loc(a.name).localeCompare(loc(b.name)));
        }

        if (sortMode === "almost-complete") {
            return [...matches].sort((a, b) => {
                const aDone = isChallengeComplete(a, challengeProgress, challengeCompleted);
                const bDone = isChallengeComplete(b, challengeProgress, challengeCompleted);
                if (aDone !== bDone) return aDone ? 1 : -1;
                const aReq = a.requiredCount && a.requiredCount > 0 ? a.requiredCount : 0;
                const bReq = b.requiredCount && b.requiredCount > 0 ? b.requiredCount : 0;
                const aPct = aReq > 0 ? Math.min(1, (challengeProgress[a.uniqueName] ?? 0) / aReq) : -1;
                const bPct = bReq > 0 ? Math.min(1, (challengeProgress[b.uniqueName] ?? 0) / bReq) : -1;
                if (aPct !== bPct) return bPct - aPct;
                return loc(a.name).localeCompare(loc(b.name));
            });
        }

        return matches;
    }, [search, filter, category, sortMode, challengeProgress, challengeCompleted]);

    const completionPct = ALL_CHALLENGES.length > 0 ? Math.round((completedCount / ALL_CHALLENGES.length) * 100) : 0;

    return (
        <div className="space-y-4">
            <WorkspaceHero
                eyebrow="Progression Workspace"
                title="Challenges"
                titleId="challenges-page-title"
                description="Track Warframe account achievements, category milestones, and challenges closest to completion."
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
                            hint="Challenges completed on your imported profile."
                        />
                        <WorkspaceStat
                            label="Remaining"
                            value={(ALL_CHALLENGES.length - completedCount).toLocaleString()}
                            hint="Challenges not yet completed."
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
                            aria-label="Search challenges"
                            className="w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus:border-[color:var(--wf-accent-border)] focus:outline-none sm:w-64"
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            placeholder="Search challenges…"
                        />
                        {hasImportedData && (
                            <WorkspaceSegmented>
                                {(["all", "completed", "incomplete"] as const).map(f => (
                                    <WorkspaceSegmentedButton
                                        key={f}
                                        active={filter === f}
                                        onClick={() => setFilter(f)}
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
                            onChange={e => setSortMode(e.target.value as ChallengeSortMode)}
                            className="rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] focus:border-[color:var(--wf-accent-border)] focus:outline-none"
                        >
                            <option value="default">Sort: Default</option>
                            <option value="almost-complete">Sort: Almost Complete</option>
                            <option value="name-asc">Sort: Name A→Z</option>
                        </select>
                        <span className="text-xs text-[color:var(--wf-text-dim)] tabular-nums">{filtered.length} shown</span>
                    </WorkspaceFilterGroup>
                </WorkspaceFilterBar>

                <div className="flex flex-wrap gap-1.5 border-t border-[color:var(--wf-border-subtle)] pt-2.5" role="group" aria-label="Challenge categories">
                    {CHALLENGE_CATEGORIES.map((cat) => (
                        <WorkspacePillButton
                            key={cat}
                            label={cat}
                            active={category === cat}
                            onClick={() => setCategory(cat)}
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
                    }}
                />
            ) : (
                <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {filtered.slice(0, visibleLimit).map(c => {
                        const name = loc(c.name);
                        const desc = loc(c.description);
                        const progress = challengeProgress[c.uniqueName];
                        const done = isChallengeComplete(c, challengeProgress, challengeCompleted);
                        const hasRequired = c.requiredCount !== undefined && c.requiredCount > 0;
                        const imgUrl = getChallengeImage(c);
                        const cat = CHALLENGE_CATEGORY_BY_ID.get(c.uniqueName) ?? "General";
                        const pct = hasRequired && progress !== undefined
                            ? Math.min(100, Math.max(0, Math.round((progress / c.requiredCount!) * 100)))
                            : null;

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
                                    <div
                                        className={[
                                            "flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]",
                                            done ? "" : "opacity-75 grayscale",
                                        ].join(" ")}
                                    >
                                        {imgUrl ? (
                                            <img
                                                src={imgUrl}
                                                alt={name}
                                                loading="lazy"
                                                decoding="async"
                                                className="h-11 w-11 object-contain"
                                            />
                                        ) : (
                                            <svg className="h-7 w-7 text-[color:var(--wf-text-dim)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                                                <circle cx="12" cy="12" r="10" />
                                                <polyline points="12 6 12 12 16 14" />
                                            </svg>
                                        )}
                                    </div>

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
                                            {cat}
                                        </div>
                                    </div>
                                </div>

                                {desc && (
                                    <p className="mt-2.5 text-xs leading-relaxed text-[color:var(--wf-text-muted)] line-clamp-3">
                                        {desc}
                                    </p>
                                )}

                                {/* Progress bar / counter */}
                                {hasImportedData && (
                                    <div className="mt-auto pt-3">
                                        {done ? (
                                            <div className="text-[11px] font-medium text-[color:var(--wf-success)]">
                                                Completed
                                            </div>
                                        ) : hasRequired && progress !== undefined ? (
                                            <div className="space-y-1">
                                                <div className="flex items-center justify-between text-[11px] tabular-nums">
                                                    <span className="font-mono text-[color:var(--wf-text-strong)]">
                                                        {progress.toLocaleString()} / {c.requiredCount!.toLocaleString()}
                                                    </span>
                                                    <span className="text-[color:var(--wf-text-dim)]">{pct ?? 0}%</span>
                                                </div>
                                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[color:var(--wf-surface-strong)]">
                                                    <div
                                                        className="h-full rounded-full bg-[color:var(--wf-accent-primary)] transition-all"
                                                        style={{ width: `${pct ?? 0}%` }}
                                                    />
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="flex items-center">
                                                <InfoHint label="Numeric progress not provided by profile import">
                                                    Numeric progress not provided by profile import
                                                </InfoHint>
                                            </div>
                                        )}
                                    </div>
                                )}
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
                            Show more challenges ({Math.min(visibleLimit, filtered.length)} of {filtered.length} shown)
                        </button>
                    </div>
                ) : null}
                </div>
            )}
        </div>
    );
}
