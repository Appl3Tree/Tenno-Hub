/* eslint-disable react-refresh/only-export-components */

import { Fragment, useMemo, useState } from "react";
import { QUEST_GUIDE_ENTRIES, QUEST_GUIDE_GROUPS, type QuestClassification } from "../../catalog/quests/questCatalog";
import { describePrereqCondition, PREREQ_REGISTRY } from "../../catalog/prereqs/prereqRegistry";
import { deriveCompletedMap } from "../../domain/logic/syndicatePrereqs";
import {
    DUVIRI_INTRINSICS_MAX_RANKS,
    DUVIRI_INTRINSICS_MAX_XP,
    INTRINSICS_XP_PER_RANK,
    RAILJACK_INTRINSICS_MAX_RANKS,
    RAILJACK_INTRINSICS_MAX_XP,
    TOTAL_INTRINSICS_MAX_XP,
} from "../../domain/logic/intrinsicsMasteryConstants";
import { getSyndicateDisplayName } from "../../domain/ids/syndicateIds";
import { useTrackerStore } from "../../store/store";
import SpoilerVeil, { SpoilerBadge } from "./SpoilerVeil";
import { HANDBOOK_MYTHS } from "./handbookMythsData";
import { HANDBOOK_FAQS } from "./handbookFaqData";
import { HANDBOOK_TIPS_SECTIONS } from "./handbookTipsData";
import {
    FAQ_CATEGORIES,
    MYTH_DOMAINS,
    type FaqCategory,
    type HandbookArticle,
    type HandbookFaq,
    type HandbookMyth,
    type HandbookRenderContext,
    type HandbookSearchResult,
    type HandbookSourceRef,
    type MythDomain,
} from "./handbookTypes";

// ─────────────────────────────────────────────────────────────────────────────
// Semantic Typography & Layout Primitives (--wf-* only, WCAG AA Dark + Light)
// ─────────────────────────────────────────────────────────────────────────────

function P({ children }: { children: React.ReactNode }) {
    return <p className="text-[15px] leading-7 text-[color:var(--wf-text)]">{children}</p>;
}

function B({ children }: { children: React.ReactNode }) {
    return <span className="font-semibold text-[color:var(--wf-text-strong)]">{children}</span>;
}

function Tag({ children }: { children: React.ReactNode }) {
    return (
        <span className="inline-block whitespace-nowrap rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-1.5 py-0.5 text-xs font-mono text-[color:var(--wf-text-strong)]">
            {children}
        </span>
    );
}

function Steps({ items }: { items: React.ReactNode[] }) {
    return (
        <ol className="ml-5 list-decimal space-y-2.5 text-[15px] leading-7 text-[color:var(--wf-text)] marker:font-semibold marker:text-[color:var(--wf-accent-text)]">
            {items.map((item, i) => (
                <li key={i} className="pl-1">
                    {item}
                </li>
            ))}
        </ol>
    );
}

function Bullets({ items }: { items: React.ReactNode[] }) {
    return (
        <ul className="ml-5 list-disc space-y-2.5 text-[15px] leading-7 text-[color:var(--wf-text)] marker:text-[color:var(--wf-accent-text)]">
            {items.map((item, i) => (
                <li key={i} className="pl-1">
                    {item}
                </li>
            ))}
        </ul>
    );
}

function SectionHeading({ id, children }: { id?: string; children: React.ReactNode }) {
    return (
        <h2
            id={id}
            className="scroll-mt-6 border-b border-[color:var(--wf-border-subtle)] pt-3 pb-2 text-lg font-semibold tracking-tight text-[color:var(--wf-text-strong)]"
        >
            {children}
        </h2>
    );
}

function SubHeading({ id, children }: { id?: string; children: React.ReactNode }) {
    return (
        <h3 id={id} className="scroll-mt-6 pt-2 text-sm font-semibold text-[color:var(--wf-text-strong)]">
            {children}
        </h3>
    );
}

type CalloutTone = "blue" | "amber" | "green" | "red";

const CALLOUT_TONE_CLASSES: Record<CalloutTone, string> = {
    blue: "border-[color:var(--wf-info)]/35 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-text)]",
    amber: "border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-text)]",
    green: "border-[color:var(--wf-success)]/35 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-text)]",
    red: "border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-text)]",
};

const CALLOUT_LABEL_CLASSES: Record<CalloutTone, string> = {
    blue: "text-[color:var(--wf-info)]",
    amber: "text-[color:var(--wf-warning)]",
    green: "text-[color:var(--wf-success)]",
    red: "text-[color:var(--wf-danger)]",
};

function Callout({
    children,
    color = "blue",
    label,
}: {
    children: React.ReactNode;
    color?: CalloutTone;
    label?: string;
}) {
    return (
        <div className={`rounded-xl border px-4 py-3 text-sm leading-relaxed ${CALLOUT_TONE_CLASSES[color]}`}>
            {label && (
                <div className={`mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] ${CALLOUT_LABEL_CLASSES[color]}`}>
                    {label}
                </div>
            )}
            <div>{children}</div>
        </div>
    );
}

function TableWrap({ children }: { children: React.ReactNode }) {
    return (
        <div className="overflow-x-auto rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)]">
            {children}
        </div>
    );
}

function DataTable({ headers, rows }: { headers: string[]; rows: React.ReactNode[][] }) {
    return (
        <TableWrap>
            <table className="w-full min-w-[440px] text-left text-xs">
                <thead className="border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]">
                    <tr>
                        {headers.map((header) => (
                            <th key={header} className="px-3.5 py-2.5 font-semibold text-[color:var(--wf-text-strong)]">
                                {header}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {rows.map((cells, rIdx) => (
                        <tr key={rIdx} className="border-t border-[color:var(--wf-border-subtle)]/70 first:border-t-0">
                            {cells.map((cell, cIdx) => (
                                <td
                                    key={cIdx}
                                    className={
                                        cIdx === 0
                                            ? "px-3.5 py-2.5 font-semibold text-[color:var(--wf-text-strong)]"
                                            : "px-3.5 py-2.5 text-[color:var(--wf-text)]"
                                    }
                                >
                                    {cell}
                                </td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
        </TableWrap>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Interactive Quest Order Checklist (preserved for store sync & questCatalog test)
// ─────────────────────────────────────────────────────────────────────────────

type QuestType = QuestClassification;
type QuestRequirement = { text: string; alternative?: boolean };
type Quest = {
    prereqId: string;
    name: string;
    type: QuestType;
    note: string;
    subgroup?: string;
    chapterIndex?: number;
    partOf?: string;
    requirements: QuestRequirement[];
};

const PREREQ_BY_ID: ReadonlyMap<string, (typeof PREREQ_REGISTRY)[number]> = new Map(
    PREREQ_REGISTRY.map((definition) => [definition.id, definition]),
);

const QUESTS: Quest[] = QUEST_GUIDE_ENTRIES.map((entry) => {
    const definition = PREREQ_BY_ID.get(entry.prereqId);
    if (!definition) {
        throw new Error(`Handbook quest ${entry.prereqId} is missing from the progression registry.`);
    }

    const requirements: QuestRequirement[] = definition.prerequisites.map((id) => ({
        text: PREREQ_BY_ID.get(id)?.label ?? id,
    }));
    if (definition.anyPrerequisites?.length) {
        requirements.push({
            text: `Either ${definition.anyPrerequisites.map((id) => PREREQ_BY_ID.get(id)?.label ?? id).join(" or ")}`,
            alternative: true,
        });
    }
    for (const condition of definition.conditions ?? []) {
        requirements.push({
            text: describePrereqCondition(condition, (id) => PREREQ_BY_ID.get(id)?.label ?? id),
        });
    }

    return {
        prereqId: entry.prereqId,
        name: definition.label,
        type: entry.classification,
        note: entry.summary,
        subgroup: entry.subgroup,
        chapterIndex: definition.chapterIndex,
        partOf: definition.partOf,
        requirements,
    };
});

const TYPE_BADGE_CLASS: Record<QuestType, string> = {
    main: "border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]",
    side: "border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]",
    warframe: "border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]",
};

const TYPE_LABEL: Record<QuestType, string> = {
    main: "Main",
    side: "Side",
    warframe: "Warframe",
};

function QuestBadge({ type }: { type: QuestType }) {
    return (
        <span className={`inline-block shrink-0 rounded px-1.5 py-0.5 text-xs font-mono ${TYPE_BADGE_CLASS[type]}`}>
            {TYPE_LABEL[type]}
        </span>
    );
}

function QuestEntry({ quest, index, completed }: { quest: Quest; index: number; completed: boolean }) {
    return (
        <li className="border-b border-[color:var(--wf-border-subtle)] py-3 last:border-0">
            <div className="flex items-start gap-2.5">
                <span className="mt-0.5 w-6 shrink-0 text-right text-xs tabular-nums text-[color:var(--wf-text-dim)]">{index}.</span>
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[color:var(--wf-text-strong)] text-sm">{quest.name}</span>
                        <QuestBadge type={quest.type} />
                        {completed && (
                            <span className="rounded-full border border-[color:var(--wf-success)]/35 bg-[color:var(--wf-success-soft)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-success)]">
                                Completed
                            </span>
                        )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[color:var(--wf-text-muted)]">{quest.note}</p>
                    {quest.requirements.length > 0 && (
                        <p className="mt-1.5 text-xs text-[color:var(--wf-info)]">
                            <span className="font-semibold">Required to unlock: </span>
                            {quest.requirements.map((requirement) => requirement.text).join("; ")}
                        </p>
                    )}
                    {quest.requirements.length === 0 && (
                        <p className="mt-1.5 text-xs text-[color:var(--wf-text-dim)]">Available from the start.</p>
                    )}
                    {quest.partOf && (
                        <p className="mt-1 text-xs text-[color:var(--wf-text-dim)]">
                            {quest.chapterIndex ? `Chapter ${quest.chapterIndex} of ${quest.partOf}.` : `Part of ${quest.partOf}.`}
                        </p>
                    )}
                </div>
            </div>
        </li>
    );
}

function QuestOrderSection() {
    const [filter, setFilter] = useState<"all" | QuestType>("all");
    const [hideCompleted, setHideCompleted] = useState(false);
    const prereqs = useTrackerStore((s) => s.state.prereqs.completed);
    const syndicates = useTrackerStore((s) => s.state.syndicates);
    const masteryRank = useTrackerStore((s) => s.state.player.masteryRank);
    const nodes = useTrackerStore((s) => s.state.missions.nodeCompleted);
    const railjack = useTrackerStore((s) => s.state.intrinsics?.railjack);
    const inventoryCounts = useTrackerStore((s) => s.state.inventory.counts);

    const completed = useMemo(
        () => deriveCompletedMap(prereqs, syndicates, masteryRank, nodes, railjack, inventoryCounts),
        [prereqs, syndicates, masteryRank, nodes, railjack, inventoryCounts],
    );

    const counts = {
        all: QUESTS.length,
        main: QUESTS.filter((q) => q.type === "main").length,
        side: QUESTS.filter((q) => q.type === "side").length,
        warframe: QUESTS.filter((q) => q.type === "warframe").length,
    };

    const visibleGroups = QUEST_GUIDE_GROUPS
        .map((group) => ({
            ...group,
            quests: group.entries
                .filter((entry) => filter === "all" || entry.classification === filter)
                .map((entry) => QUESTS.find((quest) => quest.prereqId === entry.prereqId)!)
                .filter((quest): quest is Quest => Boolean(quest) && (!hideCompleted || completed[quest.prereqId] !== true)),
        }))
        .filter((group) => group.quests.length > 0);

    const filterBtnCls = (f: "all" | QuestType) =>
        f === filter
            ? "shrink-0 rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-selection-text)] transition-colors"
            : "shrink-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs font-medium text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] transition-colors";

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap gap-2 text-xs">
                <span className={`rounded px-2 py-1 font-mono ${TYPE_BADGE_CLASS.main}`}>Main — primary storyline</span>
                <span className={`rounded px-2 py-1 font-mono ${TYPE_BADGE_CLASS.side}`}>Side — optional quests</span>
                <span className={`rounded px-2 py-1 font-mono ${TYPE_BADGE_CLASS.warframe}`}>Warframe — optional Warframe stories</span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => setFilter("all")} className={filterBtnCls("all")}>
                        All ({counts.all})
                    </button>
                    <button type="button" onClick={() => setFilter("main")} className={filterBtnCls("main")}>
                        Main ({counts.main})
                    </button>
                    <button type="button" onClick={() => setFilter("side")} className={filterBtnCls("side")}>
                        Side ({counts.side})
                    </button>
                    <button type="button" onClick={() => setFilter("warframe")} className={filterBtnCls("warframe")}>
                        Warframe ({counts.warframe})
                    </button>
                </div>

                <div className="flex items-center gap-2">
                    <input
                        id="handbook-hide-completed"
                        type="checkbox"
                        checked={hideCompleted}
                        onChange={(event) => setHideCompleted(event.target.checked)}
                        className="h-4 w-4 accent-[color:var(--wf-accent-primary)]"
                    />
                    <label htmlFor="handbook-hide-completed" className="text-xs text-[color:var(--wf-text-muted)]">
                        Hide completed
                    </label>
                </div>
            </div>

            <p className="text-xs text-[color:var(--wf-text-dim)]">
                Quest order and unlock gates sync with your Tenno-Hub progression state. The Prologue to Tau group lists its three permanent chapters: Lua, Vessel, and Eris Mortem.
            </p>

            <ol className="list-none m-0 p-0">
                {visibleGroups.map((group) => (
                    <Fragment key={group.id}>
                        <li role="presentation" className="pt-4 pb-1 text-sm font-semibold text-[color:var(--wf-text-strong)]">
                            <h3 id={`quest-group-${group.id}`} className="scroll-mt-6">{group.title}</h3>
                        </li>
                        {group.quests.map((quest, index) => (
                            <Fragment key={quest.prereqId}>
                                {quest.subgroup && quest.subgroup !== group.quests[index - 1]?.subgroup && (
                                    <li role="presentation" className="pt-3 pb-1 text-xs font-semibold text-[color:var(--wf-text-dim)]">
                                        <h4>{quest.subgroup}</h4>
                                    </li>
                                )}
                                <QuestEntry
                                    quest={quest}
                                    completed={completed[quest.prereqId] === true}
                                    index={QUESTS.findIndex((item) => item.prereqId === quest.prereqId) + 1}
                                />
                            </Fragment>
                        ))}
                    </Fragment>
                ))}
            </ol>
        </div>
    );
}

function SyndicateHandbookProgress({ onNavigatePage }: { onNavigatePage: (page: HandbookRenderContext["onNavigatePage"] extends (p: infer P) => void ? P : never) => void }) {
    const syndicates = useTrackerStore((s) => s.state.syndicates);
    return (
        <details className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-3.5 text-sm">
            <summary className="cursor-pointer font-semibold text-[color:var(--wf-text-strong)]">
                Your tracked syndicate ranks ({syndicates.length})
            </summary>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {syndicates.map((s) => (
                    <div key={s.id} className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-2.5">
                        <div className="font-medium text-[color:var(--wf-text-strong)]">
                            {getSyndicateDisplayName(s.id)} · Rank {s.rank}
                        </div>
                        <div className="text-xs text-[color:var(--wf-text-muted)]">
                            {s.standingKnown !== false && s.standing !== undefined
                                ? `${s.standing.toLocaleString()} standing`
                                : "Standing unknown"}
                        </div>
                    </div>
                ))}
            </div>
            <button
                type="button"
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)]"
                onClick={() => onNavigatePage("syndicates")}
            >
                Open Syndicates →
            </button>
        </details>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Interactive Myths & Obscure Mechanics Browser
// ─────────────────────────────────────────────────────────────────────────────

function SourceCitationsFooter({
    sources,
    reviewedDate,
}: {
    sources: readonly HandbookSourceRef[];
    reviewedDate: string;
}) {
    if (sources.length === 0) return null;

    return (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--wf-border-subtle)]/60 pt-2 text-[11px] text-[color:var(--wf-text-dim)]">
            <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium">Sources:</span>
                {sources.map((src) => (
                    <a
                        key={src.url}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-1.5 py-0.5 text-[11px] font-medium text-[color:var(--wf-text-muted)] transition-colors hover:border-[color:var(--wf-accent-border)] hover:text-[color:var(--wf-accent-text)]"
                    >
                        <span>{src.label}</span>
                        <span aria-hidden="true">↗</span>
                    </a>
                ))}
            </div>
            <span className="shrink-0 font-mono text-[10px] opacity-80">Verified {reviewedDate}</span>
        </div>
    );
}

function MythCard({
    entry,
    onNavigatePage,
}: {
    entry: HandbookMyth;
    onNavigatePage: HandbookRenderContext["onNavigatePage"];
}) {
    const cardBody = (
        <article
            id={entry.id}
            className="scroll-mt-6 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4 shadow-[var(--wf-shadow-panel)] transition-colors hover:border-[color:var(--wf-border-strong)] sm:p-5"
        >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[color:var(--wf-text-muted)]">
                    {entry.domain}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                    {entry.spoilerMilestone && <SpoilerBadge milestone={entry.spoilerMilestone} compact />}
                    {entry.toolLink && (
                        <button
                            type="button"
                            onClick={() => onNavigatePage(entry.toolLink!.page)}
                            className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-selection)]"
                        >
                            {entry.toolLink.label}
                        </button>
                    )}
                </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-[color:var(--wf-danger)]/30 bg-[color:var(--wf-danger-soft)] p-3.5">
                    <div className="mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[color:var(--wf-danger)]">
                        Common Assumption
                    </div>
                    <p className="text-sm font-medium leading-relaxed text-[color:var(--wf-text-strong)]">
                        {entry.myth}
                    </p>
                </div>

                <div className="rounded-xl border border-[color:var(--wf-success)]/30 bg-[color:var(--wf-success-soft)] p-3.5">
                    <div className="mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[color:var(--wf-success)]">
                        Reality in Warframe
                    </div>
                    <p className="text-sm leading-relaxed text-[color:var(--wf-text-strong)]">
                        {entry.reality}
                    </p>
                </div>
            </div>

            {(entry.edgeCases || entry.sources.length > 0) && (
                <details className="mt-3 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5 text-xs">
                    <summary className="cursor-pointer font-semibold text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]">
                        Why / Edge Cases
                    </summary>
                    {entry.edgeCases && (
                        <p className="mt-2 leading-relaxed text-[color:var(--wf-text)]">{entry.edgeCases}</p>
                    )}
                    <SourceCitationsFooter sources={entry.sources} reviewedDate={entry.reviewedDate} />
                </details>
            )}
        </article>
    );

    if (entry.spoilerMilestone) {
        return (
            <SpoilerVeil milestone={entry.spoilerMilestone} compact>
                {cardBody}
            </SpoilerVeil>
        );
    }
    return cardBody;
}

function MythsBrowserSection({ onNavigatePage }: { onNavigatePage: HandbookRenderContext["onNavigatePage"] }) {
    const [selectedDomain, setSelectedDomain] = useState<"All" | MythDomain>("All");
    const [localFilter, setLocalFilter] = useState("");

    const filteredMyths = useMemo(() => {
        const q = localFilter.trim().toLowerCase();
        return HANDBOOK_MYTHS.filter((m) => {
            if (selectedDomain !== "All" && m.domain !== selectedDomain) return false;
            if (!q) return true;
            return (
                m.myth.toLowerCase().includes(q) ||
                m.reality.toLowerCase().includes(q) ||
                (m.edgeCases ?? "").toLowerCase().includes(q) ||
                m.keywords.some((k) => k.toLowerCase().includes(q))
            );
        });
    }, [selectedDomain, localFilter]);

    return (
        <div className="space-y-4">
            <Callout color="blue" label="Veteran POV">
                Warframe hides some of its most impactful math behind legacy assumptions and undocumented patch reworks. Each entry below contrasts the common misconception against the current in-game mechanics.
            </Callout>

            <div className="flex flex-col gap-3 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-3.5">
                <div className="flex flex-wrap gap-1.5">
                    <button
                        type="button"
                        onClick={() => setSelectedDomain("All")}
                        className={
                            selectedDomain === "All"
                                ? "rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] px-3 py-1 text-xs font-semibold text-[color:var(--wf-selection-text)]"
                                : "rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1 text-xs font-medium text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                        }
                    >
                        All ({HANDBOOK_MYTHS.length})
                    </button>
                    {MYTH_DOMAINS.map((domain) => {
                        const count = HANDBOOK_MYTHS.filter((m) => m.domain === domain).length;
                        const active = selectedDomain === domain;
                        return (
                            <button
                                key={domain}
                                type="button"
                                onClick={() => setSelectedDomain(domain)}
                                className={
                                    active
                                        ? "rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] px-3 py-1 text-xs font-semibold text-[color:var(--wf-selection-text)]"
                                        : "rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1 text-xs font-medium text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                                }
                            >
                                {domain} ({count})
                            </button>
                        );
                    })}
                </div>

                <input
                    type="search"
                    value={localFilter}
                    onChange={(e) => setLocalFilter(e.target.value)}
                    placeholder="Filter myths… (e.g. 2700, shield gate, valence, heat inherit)"
                    aria-label="Filter myths and obscure mechanics"
                    className="w-full rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)]"
                />
            </div>

            {filteredMyths.length === 0 ? (
                <p className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4 text-sm text-[color:var(--wf-text-muted)]">
                    No myths match the current domain and filter.
                </p>
            ) : (
                <div className="space-y-3">
                    {filteredMyths.map((entry) => (
                        <MythCard key={entry.id} entry={entry} onNavigatePage={onNavigatePage} />
                    ))}
                </div>
            )}
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Interactive Quick Start & FAQ Section
// ─────────────────────────────────────────────────────────────────────────────

function FaqBrowserSection({
    onNavigatePage,
    onSelectArticle,
}: HandbookRenderContext) {
    const [selectedCategory, setSelectedCategory] = useState<"All" | FaqCategory>("All");
    const [localFilter, setLocalFilter] = useState("");

    const filteredFaqs = useMemo(() => {
        const q = localFilter.trim().toLowerCase();
        return HANDBOOK_FAQS.filter((faq) => {
            if (selectedCategory !== "All" && faq.category !== selectedCategory) return false;
            if (!q) return true;
            return (
                faq.question.toLowerCase().includes(q) ||
                faq.answer.toLowerCase().includes(q) ||
                faq.keywords.some((k) => k.toLowerCase().includes(q))
            );
        });
    }, [selectedCategory, localFilter]);

    return (
        <div className="space-y-5">
            <SectionHeading id="quick-start-checklist">First 5 Hours: High-Leverage Priorities</SectionHeading>
            <Steps
                items={[
                    <>
                        <B>Starter 50 Platinum:</B> spend 20p on 1 Warframe Slot and 24p on 4 Weapon Slots. Never rush Foundry timers.
                    </>,
                    <>
                        <B>Clear Star Chart Junctions</B> toward Uranus (<B>Natah → The Second Dream</B>) while leveling Market Credit-blueprint weapons for Mastery Rank.
                    </>,
                    <>
                        <B>Join a Clan with a completed Dojo</B> to grab Wukong, Nezha, Zephyr, Dragon Key blueprints, and the Railjack Dry Dock without grinding solo.
                    </>,
                    <>
                        <B>Install mods with intent:</B> rank one base Damage mod + Multishot + Elemental combo (Viral/Heat or Corrosive) before adding filler utility mods.
                    </>,
                    <>
                        <B>Check Myths &amp; Obscure Mechanics</B> whenever Warframe's tooltips feel vague—{" "}
                        <button
                            type="button"
                            onClick={() => onSelectArticle("myths-mechanics")}
                            className="font-semibold text-[color:var(--wf-accent-text)] underline underline-offset-2 hover:text-[color:var(--wf-text-strong)]"
                        >
                            open the 33-entry Myth-Busting index →
                        </button>
                    </>,
                ]}
            />

            <SectionHeading id="top-faqs">Frequently Asked Questions</SectionHeading>
            <div className="flex flex-col gap-3 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-3.5">
                <div className="flex flex-wrap gap-1.5">
                    <button
                        type="button"
                        onClick={() => setSelectedCategory("All")}
                        className={
                            selectedCategory === "All"
                                ? "rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] px-3 py-1 text-xs font-semibold text-[color:var(--wf-selection-text)]"
                                : "rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1 text-xs font-medium text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                        }
                    >
                        All ({HANDBOOK_FAQS.length})
                    </button>
                    {FAQ_CATEGORIES.map((category) => {
                        const count = HANDBOOK_FAQS.filter((f) => f.category === category).length;
                        const active = selectedCategory === category;
                        return (
                            <button
                                key={category}
                                type="button"
                                onClick={() => setSelectedCategory(category)}
                                className={
                                    active
                                        ? "rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] px-3 py-1 text-xs font-semibold text-[color:var(--wf-selection-text)]"
                                        : "rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1 text-xs font-medium text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                                }
                            >
                                {category} ({count})
                            </button>
                        );
                    })}
                </div>

                <input
                    type="search"
                    value={localFilter}
                    onChange={(e) => setLocalFilter(e.target.value)}
                    placeholder="Filter FAQs… (e.g. starter platinum, steel path, trades)"
                    aria-label="Filter frequently asked questions"
                    className="w-full rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)]"
                />
            </div>

            <div className="space-y-2.5">
                {filteredFaqs.map((faq) => {
                    const item = (
                        <details
                            key={faq.id}
                            id={faq.id}
                            className="group scroll-mt-6 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-4 py-3 transition-colors open:border-[color:var(--wf-border-strong)]"
                        >
                            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-[color:var(--wf-text-strong)] [&::-webkit-details-marker]:hidden">
                                <span className="min-w-0 flex-1">{faq.question}</span>
                                <span className="flex shrink-0 items-center gap-2">
                                    <span className="hidden sm:inline rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[10px] font-medium text-[color:var(--wf-text-muted)]">
                                        {faq.category}
                                    </span>
                                    <svg
                                        className="h-4 w-4 text-[color:var(--wf-text-dim)] transition-transform group-open:rotate-180"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="2"
                                        aria-hidden="true"
                                    >
                                        <path d="M6 9l6 6 6-6" />
                                    </svg>
                                </span>
                            </summary>
                            <div className="mt-3 border-t border-[color:var(--wf-border-subtle)]/70 pt-3 text-sm leading-relaxed text-[color:var(--wf-text)]">
                                <p>{faq.answer}</p>
                                {faq.toolLink && (
                                    <button
                                        type="button"
                                        onClick={() => onNavigatePage(faq.toolLink!.page)}
                                        className="mt-2.5 inline-flex items-center gap-1 rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-1 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)]"
                                    >
                                        {faq.toolLink.label}
                                    </button>
                                )}
                                <SourceCitationsFooter sources={faq.sources} reviewedDate={faq.reviewedDate} />
                            </div>
                        </details>
                    );

                    return faq.spoilerMilestone ? (
                        <SpoilerVeil key={faq.id} milestone={faq.spoilerMilestone} compact>
                            {item}
                        </SpoilerVeil>
                    ) : (
                        item
                    );
                })}
            </div>
        </div>
    );
}

function TipsAndTricksSection() {
    return (
        <div className="space-y-5">
            <Callout color="blue" label="Veteran habit">
                Warframe rewards preparation and account space more than impulse spending. These are small habits that keep compounding after the early Star Chart.
            </Callout>
            {HANDBOOK_TIPS_SECTIONS.map((section) => (
                <section key={section.id} className="space-y-3">
                    <SectionHeading id={section.id}>{section.title}</SectionHeading>
                    <P>{section.summary}</P>
                    <div className="grid gap-3 md:grid-cols-2">
                        {section.tips.map((tip) => (
                            <article
                                key={tip.label}
                                className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-3.5"
                            >
                                <SubHeading>{tip.label}</SubHeading>
                                <p className="mt-1 text-sm leading-6 text-[color:var(--wf-text)]">{tip.detail}</p>
                                {tip.note && (
                                    <p className="mt-2 border-l-2 border-[color:var(--wf-accent-border)] pl-2.5 text-xs leading-5 text-[color:var(--wf-text-muted)]">
                                        {tip.note}
                                    </p>
                                )}
                            </article>
                        ))}
                    </div>
                </section>
            ))}
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Full 5-Track Knowledge Base Articles
// ─────────────────────────────────────────────────────────────────────────────

export const HANDBOOK_ARTICLES: readonly HandbookArticle[] = [
    // ── Track 1: Start Here & FAQs ───────────────────────────────────────────
    {
        id: "quick-start-faq",
        trackId: "start-here",
        title: "Quick Start & Top FAQs",
        eyebrow: "Start Here",
        summary: "What to spend your starter 50 Platinum on, early progression priorities, and concise answers to the 22 questions players ask most.",
        readTimeMinutes: 5,
        lastUpdated: "2026-12",
        keywords: ["faq", "quick start", "starter platinum", "new player", "rhino", "slots", "steel path", "arbitrations"],
        toolLinks: [
            { label: "Open Dashboard →", page: "dashboard", description: "Daily/weekly checklist & next milestones" },
            { label: "Open Mastery →", page: "mastery", description: "See unmastered gear ready to craft" },
            { label: "Open Build Planner →", page: "build_planner", description: "Test mods and multiplicative damage" },
        ],
        headings: [
            { id: "quick-start-checklist", text: "First 5 Hours: High-Leverage Priorities", level: 2 },
            { id: "top-faqs", text: "Frequently Asked Questions", level: 2 },
        ],
        render: (ctx) => <FaqBrowserSection {...ctx} />,
    },
    {
        id: "tips-tricks",
        trackId: "start-here",
        title: "Tips & Tricks",
        eyebrow: "Veteran Field Notes",
        summary: "High-leverage habits for Platinum and slot economy, efficient mod capacity, faster movement, repeatable standing routines, and Foundry preparation.",
        readTimeMinutes: 7,
        lastUpdated: "2026-12",
        keywords: [
            "tips",
            "tricks",
            "veteran",
            "starter platinum",
            "platinum",
            "warframe slot",
            "weapon slots",
            "nightwave",
            "foundry",
            "rush",
            "quest-only",
            "crafting ingredients",
            "modding",
            "capacity",
            "aura polarity",
            "stance polarity",
            "forma",
            "orokin reactor",
            "orokin catalyst",
            "potato",
            "base damage",
            "multishot",
            "critical",
            "status",
            "elemental combo",
            "bullet jump",
            "aim glide",
            "roll",
            "slam cancel",
            "cipher",
            "Y hotkey",
            "energy squad restore",
            "ammo squad restore",
            "gear wheel",
            "synthesis scanner",
            "sol-battery widget",
            "infinite scans",
            "standing",
            "syndicate pledge",
            "zero balancing",
            "four syndicate",
            "2:1 balance",
            "ducats",
            "warframe.market",
            "market",
            "nightwave creds",
            "nitain extract",
            "maroo",
            "ayatan",
            "clem",
            "radshare",
            "intact share",
            "forma every 24h",
            "dojo blueprint",
            "credit blueprint",
            "sanctuary onslaught",
            "hydron",
            "railjack affinity",
            "prerequisites",
            "steel path",
            "arbitrations",
            "zariman",
            "sanctum anatomica",
            "duviri",
        ],
        toolLinks: [
            { label: "Open Inventory →", page: "inventory", description: "Protect slots and track owned gear" },
            { label: "Open Build Planner →", page: "build_planner", description: "Plan capacity, Forma, and damage buckets" },
            { label: "Open Syndicates →", page: "syndicates", description: "Compare pledges and standing balances" },
            { label: "Open Prerequisites →", page: "prereqs", description: "Check gates before endgame farming" },
        ],
        headings: HANDBOOK_TIPS_SECTIONS.map((section) => ({
            id: section.id,
            text: section.title,
            level: 2 as const,
        })),
        render: () => <TipsAndTricksSection />,
    },
    {
        id: "myths-mechanics",
        trackId: "start-here",
        title: "Myths & Obscure Mechanics (“Actually…”)",
        eyebrow: "Myth-Busting Reference",
        summary: "33 high-impact Warframe mechanics where common intuition is wrong—covering GunCO, Heat Inherit, 2,700 armor cap, Shield Gating, Valence math, and more.",
        readTimeMinutes: 8,
        lastUpdated: "2026-12",
        keywords: ["myths", "obscure", "actually", "gunco", "heat inherit", "2700", "shield gate", "valence", "radshare", "overguard"],
        toolLinks: [
            { label: "Open Build Planner →", page: "build_planner", description: "Verify damage buckets & status math" },
            { label: "Open Relic Planner →", page: "relic_planner", description: "Plan Radshares and trace optimization" },
            { label: "Open Syndicates →", page: "syndicates", description: "Simulate the 4-Syndicate setup" },
        ],
        headings: [
            { id: "myth-gunco-additive-vs-multiplicative", text: "Damage & Modding Quirks", level: 2 },
            { id: "myth-shield-gate-formula", text: "Defense & Shield Gating", level: 2 },
            { id: "myth-mastery-xp-values", text: "Mastery & Affinity Math", level: 2 },
            { id: "myth-vaulted-relics-deleted", text: "Relics & Trading Rules", level: 2 },
            { id: "myth-valence-fusion-math", text: "Adversaries, Helminth & Endgame", level: 2 },
        ],
        render: ({ onNavigatePage }) => <MythsBrowserSection onNavigatePage={onNavigatePage} />,
    },

    // ── Track 2: Story & Unlocks ─────────────────────────────────────────────
    {
        id: "quest-order",
        trackId: "story-unlocks",
        title: "Quest Order & Prerequisites Checklist",
        eyebrow: "Story & Unlocks",
        summary: "Every Warframe main, side, and Warframe quest in chronological order—synced directly with your Tenno-Hub progression state.",
        readTimeMinutes: 4,
        lastUpdated: "2026-12",
        keywords: ["quest", "story", "order", "prerequisites", "second dream", "new war", "the hex", "prologue to tau"],
        toolLinks: [
            { label: "Open Prerequisites →", page: "prereqs", description: "Check and toggle quest & junction unlocks" },
            { label: "Open Star Chart →", page: "starchart", description: "Inspect planet nodes and junction gates" },
        ],
        headings: [
            { id: "quest-group-main", text: "Main Storyline Quests", level: 2 },
            { id: "quest-group-side", text: "Side Quests", level: 2 },
            { id: "quest-group-warframe", text: "Warframe Quests", level: 2 },
        ],
        render: () => <QuestOrderSection />,
    },
    {
        id: "star-chart-steel-path",
        trackId: "story-unlocks",
        title: "Star Chart, Steel Path & Arbitrations",
        eyebrow: "Story & Unlocks",
        summary: "How the Pluto → Eris Junction Focus Lens task unlocks Arbitrations, how Star Chart completion unlocks Steel Path, commonly missed hidden nodes, and Arbitration rotation rules.",
        readTimeMinutes: 5,
        lastUpdated: "2026-12",
        keywords: ["steel path", "arbitrations", "teshin", "star chart", "lua", "kuva fortress", "tyana pass", "vitus essence", "steel essence"],
        toolLinks: [
            { label: "Open Star Chart →", page: "starchart", description: "Track completed and missing Star Chart nodes" },
            { label: "Open Prerequisites →", page: "prereqs", description: "Check Chimera Prologue & New War gates" },
        ],
        headings: [
            { id: "sp-unlock-requirements", text: "Steel Path Unlock Requirements", level: 2 },
            { id: "sp-missed-nodes", text: "Commonly Missed Nodes That Block Unlock", level: 2 },
            { id: "sp-arbitrations", text: "Arbitrations vs Steel Path", level: 2 },
            { id: "sp-rewards", text: "Key Steel Path & Arbitration Rewards", level: 2 },
        ],
        render: () => (
            <>
                <SectionHeading id="sp-unlock-requirements">Steel Path Unlock Requirements</SectionHeading>
                <P>
                    <B>Steel Path</B> adds <B>+100 enemy levels</B> and <B>+150% enemy health, armor, and shields</B> (2.5× base durability), along with +100% Resource and Mod Drop Chance boosters. To unlock it, you must clear every pre-New War node on the standard Star Chart (Zariman, Sanctum Anatomica, and Höllvania nodes are not required for the initial unlock).
                </P>
                <Callout color="amber" label="Fastest Missing-Node Check">
                    Speak to <B>Teshin</B> in any Relay and select <B>&quot;Steel Path?&quot;</B>—he immediately lists every single incomplete node blocking your unlock.
                </Callout>

                <SectionHeading id="sp-missed-nodes">Commonly Missed Nodes That Block Unlock</SectionHeading>
                <Bullets
                    items={[
                        <>
                            <B>Lua &amp; Kuva Fortress nodes</B> — hidden until you advance through <B>The War Within</B> and <B>Chimera Prologue</B>.
                        </>,
                        <>
                            <B>Ropalolyst (Jupiter)</B> — assassination node unlocked only after <B>Chimera Prologue</B>.
                        </>,
                        <>
                            <B>Tyana Pass (Mars)</B> — Mirror Defense node unlocked via <B>Heart of Deimos</B>; easy to overlook on an early planet.
                        </>,
                        <>
                            <B>Saya&apos;s Visions (Earth)</B> — Koumei&apos;s node tied to Cetus and <B>Saya&apos;s Vigil</B>.
                        </>,
                        <>
                            <B>Oro (Earth, Vay Hek)</B> — gated by Mastery Rank 5, so many players skip past Earth before hitting MR 5.
                        </>,
                        <>
                            <B>Deepmines (Venus)</B> — check with Nightcap in Fortuna if Venus still shows incomplete in your profile.
                        </>,
                    ]}
                />

                <SectionHeading id="sp-arbitrations">Arbitrations vs Steel Path</SectionHeading>
                <P>
                    Since Update 39, <B>Arbitrations</B> unlock earlier than Steel Path by completing the <B>Pluto → Eris Junction</B> task (<B>&quot;Equip a Focus Lens&quot;</B>) rather than clearing every Star Chart node—the full Eris Junction is not required, though entering a mission still requires a Rank 30 Warframe (or MR30 Forma bypass). Arbitrations are your primary source of <B>Vitus Essence</B> (Galvanized Mods) and high-volume Endo. Unlike normal endless missions, Arbitrations use an <B>AABB → endless C</B> rotation cadence, Defense rotates every 5 waves, Excavation every 2 excavators, and you <B>cannot self-revive</B> (squadmates must pick up 5 Resurgence Tokens from Arbitration Shield Drones).
                </P>

                <SectionHeading id="sp-rewards">Key Steel Path &amp; Arbitration Rewards</SectionHeading>
                <Bullets
                    items={[
                        <>
                            <B>Galvanized Mods</B> (Arbiters of Hexis Relay shop for Vitus Essence) — core mandatory upgrades for primary, secondary, and melee builds.
                        </>,
                        <>
                            <B>Steel Essence &amp; Arcane Adapters</B> (Teshin&apos;s Steel Path Honors) — Primary/Secondary Arcane Adapters, weekly Umbra Forma rotation, Kuva, and Relic Packs.
                        </>,
                        <>
                            <B>Acolytes</B> — spawn every ~4–6 minutes in Steel Path endless missions, dropping 2 Steel Essence (4 with booster) and Primary/Secondary Merciless, Deadhead, or Dexterity Arcanes.
                        </>,
                        <>
                            <B>Daily Steel Path Incursions</B> — 5–6 highlighted alerts awarding +5 Steel Essence each, ignoring whether you&apos;ve unlocked that planet in Steel Path yet.
                        </>,
                    ]}
                />
            </>
        ),
    },
    {
        id: "hex-relationships",
        trackId: "story-unlocks",
        title: "The Hex & 1999 Relationships",
        eyebrow: "Story & Unlocks",
        summary: "Dating guide for the six Protoframe members of The Hex in Höllvania—KIM chats, gift preferences, birthdays, and the New Year's Eve finale.",
        readTimeMinutes: 6,
        lastUpdated: "2026-12",
        spoilerMilestone: "Post-The New War & The Hex (Warframe: 1999)",
        keywords: ["hex", "1999", "protoframe", "arthur", "eleanor", "lettie", "amir", "aoi", "quincy", "kim", "dating", "gifts", "techrot encore"],
        toolLinks: [
            { label: "Open Prerequisites →", page: "prereqs", description: "Check Duviri Paradox & The Hex prerequisites" },
            { label: "Open Syndicates →", page: "syndicates", description: "Track The Hex syndicate standing" },
        ],
        headings: [
            { id: "hex-members", text: "The Hex — Dateable Members", level: 2 },
            { id: "hex-roundtable", text: "Techrot Encore Additions (Non-Dateable)", level: 2 },
            { id: "hex-gifts", text: "Gift Preferences & Chemistry", level: 2 },
            { id: "hex-finale", text: "Standing Levels & New Year's Eve Finale", level: 2 },
        ],
        render: () => (
            <SpoilerVeil milestone="Post-The New War & The Hex (Warframe: 1999)">
                <div className="space-y-5">
                    <Callout color="blue">
                        <B>Prerequisite:</B> Complete both <B>The Duviri Paradox</B> and <B>The Hex</B> mainline quests before relationship progression unlocks.
                    </Callout>

                    <SectionHeading id="hex-members">The Hex — Dateable Members</SectionHeading>
                    <DataTable
                        headers={["Name", "Alias / Handle", "Protoframe of", "Birthday"]}
                        rows={[
                            ["Arthur", <span key="a" className="font-mono text-[11px]">Broadsword</span>, "Excalibur", "November 3"],
                            ["Eleanor", <span key="e" className="font-mono text-[11px]">Salem</span>, "Nyx", "November 2"],
                            ["Lettie", <span key="l" className="font-mono text-[11px]">Belladonna</span>, "Trinity", "February 14 (Valentine's Day)"],
                            ["Amir", <span key="am" className="font-mono text-[11px]">H16h V0l7463</span>, "Volt", "May 23"],
                            ["Aoi", <span key="ao" className="font-mono text-[11px]">xX GLIMMER Xx</span>, "Mag", "July 10"],
                            ["Quincy", <span key="q" className="font-mono text-[11px]">Soldja1Shot1kil</span>, "Cyte-09", "December 4"],
                        ]}
                    />

                    <SectionHeading id="hex-roundtable">Techrot Encore Additions (Non-Dateable)</SectionHeading>
                    <P>
                        Four additional Protoframes joined The Roundtable in Techrot Encore. Their birthdays appear on the 1999 Calendar, though they are <B>not dateable</B>:
                    </P>
                    <DataTable
                        headers={["Name", "Protoframe of", "Birthday"]}
                        rows={[
                            ["Kaya Velasco", "Nova", "January 1"],
                            ["Minerva Hendricks", "Saryn", "March 15"],
                            ["Flare Varleon", "Temple", "June 15"],
                            ["Velimir Volkov II", "Frost", "December 21"],
                        ]}
                    />

                    <SectionHeading id="hex-gifts">Gift Preferences &amp; Chemistry</SectionHeading>
                    <P>
                        Check each member&apos;s <B>Profile</B> before chatting on KIM. Status progresses independently of syndicate rank: <Tag>Neutral → Friendly → Liked → Trusted → Close → Best Friends → Loved</Tag>.
                    </P>
                    <DataTable
                        headers={["Member", "Best Gifts", "Notes"]}
                        rows={[
                            ["Arthur", "Food / cooking items (toaster, etc.)", "Never buy coffee items for him"],
                            ["Lettie", "Coffee-related items", "Match her daily routine"],
                            ["Eleanor", "Paper, pen, pencil, sticky notes, highlighter", "Enjoys longer KIM conversations"],
                            ["Quincy", "Entrati poster", "Best chemistry return"],
                            ["Amir", "Tech & games (GPU, air hockey, headphones)", "Anything tech or game related"],
                            ["Aoi", "Bicycle (80,000 Hollars)", "Massive early chemistry jump"],
                        ]}
                    />
                    <Bullets
                        items={[
                            <><B>KIM Chat:</B> Use the computer on the second floor of your Backroom daily.</>,
                            <><B>Höllvania Bounties &amp; Calendar:</B> Pair bounties with your preferred character and grab Wrench Boost days on the 1999 Calendar.</>,
                            <><B>Birthdays:</B> Interact on a member&apos;s calendar birthday for a large chemistry spike.</>,
                        ]}
                    />

                    <SectionHeading id="hex-finale">Standing Levels &amp; New Year&apos;s Eve Finale</SectionHeading>
                    <Steps
                        items={[
                            <>Reach <B>Liked</B> with every Hex member and <B>Standing Level 3 (&quot;2-For-1&quot;)</B> to unlock the Hex Finale quest.</>,
                            <>Reach <B>Close</B> (and <B>Standing Level 5 &quot;Pizza Party&quot;</B>) with your chosen partner so they move into your Backroom.</>,
                            <>When in-game January arrives, choose <B>REMEMBER</B> to stay exclusive or <B>FORGET</B> to reset and pursue another member next cycle.</>,
                        ]}
                    />
                    <Callout color="red">
                        Breaking up resets that character&apos;s relationship status all the way back to <B>Neutral</B>.
                    </Callout>
                </div>
            </SpoilerVeil>
        ),
    },

    // ── Track 3: Damage, Modding & Combat ────────────────────────────────────
    {
        id: "damage-modding",
        trackId: "damage-combat",
        title: "Damage Buckets, CO & Crit Tiers",
        eyebrow: "Damage, Modding & Combat",
        summary: "How multiplicative damage buckets work, GunCO projectile vs radial quirks, Faction double-dipping, Crit Tiers, and Aura capacity.",
        readTimeMinutes: 7,
        lastUpdated: "2026-12",
        keywords: ["damage buckets", "multiplicative", "condition overload", "galvanized aptitude", "bane", "roar", "crit tiers", "aura", "forma", "potato"],
        toolLinks: [
            { label: "Open Build Planner →", page: "build_planner", description: "Optimize damage buckets & TTK" },
            { label: "Open Mods →", page: "mods", description: "Browse Corrupted, Primed, and Galvanized mods" },
        ],
        headings: [
            { id: "dm-buckets", text: "The 6 Multiplicative Damage Buckets", level: 2 },
            { id: "dm-gunco", text: "Condition Overload & GunCO Quirks", level: 2 },
            { id: "dm-crit-tiers", text: "Crit Tiers (Yellow → Orange → Red → !)", level: 2 },
            { id: "dm-capacity", text: "Capacity, Potatoes & Aura Polarity", level: 2 },
        ],
        render: () => (
            <>
                <SectionHeading id="dm-buckets">The 6 Multiplicative Damage Buckets</SectionHeading>
                <P>
                    Mods in the <B>same bucket add together</B> (diminishing returns), while mods in <B>different buckets multiply</B> exponentially. A balanced endgame weapon spreads slots across every bucket rather than stacking three base-damage mods:
                </P>
                <DataTable
                    headers={["Bucket", "Representative Mods / Buffs", "Key Rule"]}
                    rows={[
                        ["1. Base Damage", "Serration, Hornet Strike, Primary Merciless, Chroma Vex Armor", "Keep 1 source (usually Arcane Merciless/Deadhead) once you have GunCO"],
                        ["2. Multishot", "Split Chamber, Galvanized Chamber, Barrel Diffusion", "Directly multiplies hits AND status procs per shot"],
                        ["3. Elemental", "90% elements, 60/60 dual-stats, Primed Cryo Rounds", "Shapes combined elements & weights status proc distribution"],
                        ["4. Critical", "Critical Delay, Vital Sense, Galvanized Crosshairs", "Crit Tiers scale multiplicatively with Crit Damage"],
                        ["5. Fire Rate / Attack Speed", "Speed Trigger, Arcane Acceleration, Wisp Haste", "Multiplies sustained DPS and status application rate"],
                        ["6. Faction / Roar", "Primed Bane mods, Rhino Roar", "Applies twice to damaging status procs (Hit × Tick = Faction²)"],
                    ]}
                />

                <SectionHeading id="dm-gunco">Condition Overload &amp; GunCO Quirks</SectionHeading>
                <P>
                    Melee <Tag>Condition Overload</Tag> stacks additively with Pressure Point. On guns, <Tag>Galvanized Aptitude</Tag>, <Tag>Galvanized Shot</Tag>, and <Tag>Galvanized Savvy</Tag> behave differently depending on projectile type:
                </P>
                <Bullets
                    items={[
                        <><B>Hitscan &amp; Beam weapons:</B> additive with Serration/Merciless. Drop Serration once Galvanized stacks are up.</>,
                        <><B>Non-hitscan Projectile weapons (many bows, plasma, throwing, Incarnon projectiles):</B> direct projectile hits apply GunCO <B>multiplicatively</B> to base damage mods—making both Serration and Galvanized Aptitude strong together.</>,
                        <><B>Radial AoE explosions:</B> completely ignore GunCO bonuses.</>,
                    ]}
                />

                <SectionHeading id="dm-crit-tiers">Crit Tiers (Yellow → Orange → Red → !)</SectionHeading>
                <P>
                    Critical Chance over 100% is never wasted. Every 100% step advances your <B>Crit Tier</B>: <Tag>1–100% Yellow (Tier 1)</Tag>, <Tag>101–200% Orange (Tier 2)</Tag>, <Tag>201–300% Red (Tier 3)</Tag>, followed by <Tag>!</Tag>, <Tag>!!</Tag>, and <Tag>!!!</Tag>.
                </P>
                <Callout color="blue" label="Exact Formula">
                    <Tag>Total Crit Multiplier = 1 + Tier × (Modded Crit Damage − 1)</Tag>. Example: a 4.0× Crit Damage weapon hits for 4.0× on Yellow, 7.0× on Orange, and 10.0× on Red crits.
                </Callout>

                <SectionHeading id="dm-capacity">Capacity, Potatoes &amp; Aura Polarity</SectionHeading>
                <Bullets
                    items={[
                        <>Install an <B>Orokin Reactor</B> (Warframe) or <B>Orokin Catalyst</B> (weapon) to double capacity from 30 to 60.</>,
                        <>A <B>matching Aura polarity</B> doubles the bonus capacity (+7 → +14); an <B>unpolarized slot</B> grants the base value (+7); a <B>mismatched polarity</B> reduces it (~80% rounded down, +7 → +5).</>,
                        <>Matching a standard slot polarity halves drain (rounded up); mismatching increases drain by +25%.</>,
                    ]}
                />
            </>
        ),
    },
    {
        id: "armor-shields-gating",
        trackId: "damage-combat",
        title: "Armor (2,700 Cap), Shields & Shield Gating",
        eyebrow: "Damage, Modding & Combat",
        summary: "Post-Jade-Shadows 2,700 armor cap (90% DR), 80% vs 100% Corrosive strip, Shield Gate duration formula, and Overguard mechanics.",
        readTimeMinutes: 6,
        lastUpdated: "2026-12",
        keywords: ["armor", "2700", "2,700", "90%", "corrosive", "shield gate", "catalyzing shields", "overguard", "adaptation", "rolling guard"],
        toolLinks: [
            { label: "Open Build Planner →", page: "build_planner", description: "Compare armor strip vs viral setups" },
            { label: "Open Mods →", page: "mods", description: "Check Catalyzing Shields, Brief Respite & Rolling Guard" },
        ],
        headings: [
            { id: "asg-armor-cap", text: "Enemy Armor Cap (2,700 = 90% DR)", level: 2 },
            { id: "asg-shield-gate", text: "Shield Gating Formula vs Catalyzing Shields", level: 2 },
            { id: "asg-overguard", text: "Overguard Rules & Interactions", level: 2 },
        ],
        render: () => (
            <>
                <SectionHeading id="asg-armor-cap">Enemy Armor Cap (2,700 = 90% DR)</SectionHeading>
                <P>
                    Following the Jade Shadows enemy scaling rework, enemy Armor is strictly <B>capped at 2,700</B>, corresponding to a <B>90% Damage Reduction ceiling</B> (<Tag>DR = Armor / (Armor + 300)</Tag>). Enemies no longer scale to 99.9% DR at level cap, and partial armor strip now dramatically lowers EHP:
                </P>
                <DataTable
                    headers={["Enemy Armor", "Damage Reduction", "Effective Health (EHP) Multiplier"]}
                    rows={[
                        ["2,700 (Hard Cap)", "90.0% DR", "10.0× Health"],
                        ["1,350 (50% Strip)", "81.8% DR", "5.5× Health"],
                        ["540 (10 Corrosive Stacks = 80% Strip)", "64.3% DR", "2.8× Health"],
                        ["0 (14 Corrosive Stacks / Full Ability Strip)", "0.0% DR", "1.0× Health"],
                    ]}
                />
                <Callout color="amber">
                    10 Corrosive stacks strip <B>80%</B> armor, leaving 540 armor at cap. You need <B>14 Corrosive stacks</B> (via two Emerald Archon Shards or Hydroid) for a full 100% strip from Corrosive alone.
                </Callout>

                <SectionHeading id="asg-shield-gate">Shield Gating Formula vs Catalyzing Shields</SectionHeading>
                <P>
                    Player shields natively reduce incoming damage by <B>50%</B> and grant an invulnerability window when depleted:
                </P>
                <Bullets
                    items={[
                        <>
                            <B>Standard Shield Gate:</B> scales from <B>0.33s</B> (at ≤37 max shields) up to <B>2.5s</B> (at ≥1,150 max shields). Reaching 100% shields resets the full gate; breaking after only a partial recharge scales the gate down proportionally.
                        </>,
                        <>
                            <B>Catalyzing Shields:</B> cuts max shields by 80% and locks a full shield-break gate to a <B>fixed 1.33s</B> regardless of total shield value—making <Tag>Brief Respite</Tag> + <Tag>Augur</Tag> mods refill 100% shields in a single cast.
                        </>,
                        <>
                            <B>Toxin Bypass Warning:</B> Toxin damage bypasses Shields directly into Health. Pair <Tag>Rolling Guard</Tag> (cleanses status + 3s invulnerability) or Overguard against Infested/Corpus Toxin clouds.
                        </>,
                    ]}
                />

                <SectionHeading id="asg-overguard">Overguard Rules &amp; Interactions</SectionHeading>
                <Bullets
                    items={[
                        <><B>0.5s Break Gate:</B> Losing your player Overguard grants a separate 0.5-second invulnerability window before Shields/Health take damage.</>,
                        <><B>Full Status &amp; Knockdown Immunity:</B> Active Overguard prevents knockdowns, staggers, Toxin/Slash procs, and Magnetic energy drain.</>,
                        <><B>Adaptation &amp; Combat Discipline:</B> Overguard does NOT benefit from Armor or Adaptation DR and does not stack Adaptation. Self-damage from Combat Discipline hits Overguard first instead of Health.</>,
                    ]}
                />
            </>
        ),
    },
    {
        id: "status-effects",
        trackId: "damage-combat",
        title: "Status Effects & Post-Jade-Shadows Rework",
        eyebrow: "Damage, Modding & Combat",
        summary: "Exact mechanics for Viral, Heat Inherit, Slash vs Toxin, Blast 10-stack AoE, Magnetic vs Overguard, and Cold crit damage.",
        readTimeMinutes: 6,
        lastUpdated: "2026-12",
        keywords: ["status", "viral", "heat inherit", "slash", "toxin", "blast", "magnetic", "cold", "corrosive", "electricity", "gas"],
        toolLinks: [
            { label: "Open Build Planner →", page: "build_planner", description: "Simulate status DPS & elemental combos" },
        ],
        headings: [
            { id: "se-matrix", text: "Status Effect Cheat Sheet", level: 2 },
            { id: "se-heat-inherit", text: "Heat Inherit & Primer Setup", level: 2 },
            { id: "se-reworks", text: "Key Post-Jade-Shadows Status Reworks", level: 2 },
        ],
        render: () => (
            <>
                <SectionHeading id="se-matrix">Status Effect Cheat Sheet</SectionHeading>
                <DataTable
                    headers={["Status", "Max Stacks", "Mechanical Effect"]}
                    rows={[
                        ["Viral", "10", "+100% → +325% Health damage (does NOT amplify Shields or Overguard)"],
                        ["Corrosive", "10 (14 w/ Shards)", "26% → 80% Armor strip (100% at 14 stacks)"],
                        ["Heat", "Unlimited", "Strips up to 50% Armor, panics enemies, refreshes all stacks, inherits 1st proc's Heat+Faction%"],
                        ["Slash", "Unlimited", "True-damage Bleed bypassing Armor completely (still hits Shields)"],
                        ["Toxin", "Unlimited", "Bypasses Shields directly into Health (still reduced by Armor)"],
                        ["Blast", "10", "Detonates after 1.5s or on kill; 10 stacks triggers instant 300% total base-damage AoE burst"],
                        ["Magnetic", "10", "+100% → +325% Shield & Overguard damage; stops regen; Electric burst on break"],
                        ["Cold", "10", "Slows enemies (freezes solid at 10 stacks) & adds +0.1× → +0.5× flat Crit Damage"],
                        ["Electricity", "Unlimited", "Immediate tick + 3m AoE Tesla chain; stuns"],
                        ["Gas", "10", "Lingering 3m–6m AoE damage cloud (ignores Faction double-dip quirks cleanly for area clear)"],
                    ]}
                />

                <SectionHeading id="se-heat-inherit">Heat Inherit &amp; Primer Setup</SectionHeading>
                <P>
                    Every active Heat stack refreshes its duration when a new Heat proc lands and <B>inherits the Heat mod% and Faction mod%</B> of the very first Heat proc applied. If you prime a target with a high-Heat + Primed Bane secondary (e.g., Epitaph or Kuva Nukor) and then switch to a high-base-damage Heat primary or melee, every subsequent Heat tick inherits your primer&apos;s huge multipliers until the Heat stack expires.
                </P>

                <SectionHeading id="se-reworks">Key Post-Jade-Shadows Status Reworks</SectionHeading>
                <Bullets
                    items={[
                        <><B>Blast AoE:</B> High-fire-rate guns and beams with Blast turn single-target shots into repeating 5m explosions every 10 stacks.</>,
                        <><B>Magnetic Overguard Shred:</B> Magnetic is now premier anti-Eximus and anti-Thrax tech—amplifying Overguard damage up to +325% and bursting on break.</>,
                        <><B>Cold Solid Freeze:</B> Reaching 10 Cold stacks freezes enemies solid and boosts final Critical Damage by +0.5×.</>,
                    ]}
                />
            </>
        ),
    },
    {
        id: "affinity-focus-eximus",
        trackId: "damage-combat",
        title: "Affinity Sharing, Focus & Eximus",
        eyebrow: "Damage, Modding & Combat",
        summary: "Exact Affinity split percentages, 50m vs ESO range, Convergence Orbs, Focus schools & Way-Bounds, and Eximus Overguard rules.",
        readTimeMinutes: 7,
        lastUpdated: "2026-12",
        keywords: ["affinity", "focus", "zenurik", "madurai", "unairu", "vazarin", "naramon", "way-bound", "convergence", "eximus", "mercy"],
        spoilerMilestone: "Post-The Second Dream (Operator & Focus)",
        toolLinks: [
            { label: "Open Prerequisites →", page: "prereqs", description: "Check The Second Dream & War Within unlocks" },
        ],
        headings: [
            { id: "afe-affinity", text: "Affinity Split & Range Rules", level: 2 },
            { id: "afe-eximus", text: "Eximus Units & Mercy Thresholds", level: 2 },
            { id: "afe-focus", text: "Focus Schools & Way-Bound Passives", level: 2 },
        ],
        render: () => (
            <>
                <SectionHeading id="afe-affinity">Affinity Split &amp; Range Rules</SectionHeading>
                <DataTable
                    headers={["Kill Source", "To Warframe", "To Weapons"]}
                    rows={[
                        ["Your Warframe Ability Kill", "100%", "0% (weapons earn nothing)"],
                        ["Your Weapon Kill", "50%", "50% to the killing weapon"],
                        ["Ally Kill (within Affinity Range)", "25%", "75% split evenly across all equipped weapons"],
                        ["Companion Kill / Ability", "0% / 50%", "50% to companion (50/50 split on precept vs weapon)"],
                    ]}
                />
                <Bullets
                    items={[
                        <><B>Affinity Range:</B> 50m in normal missions (check the 3-wave HUD icon), 200m with Fosfor flares / Open Worlds / Railjack, and <B>infinite</B> in Sanctuary Onslaught &amp; ESO.</>,
                        <><B>Rank-30 Gear Does Not Redirect:</B> Unequip maxed weapons when leveling a single weapon in squads so it receives the full 75% share.</>,
                    ]}
                />

                <SectionHeading id="afe-eximus">Eximus Units &amp; Mercy Thresholds</SectionHeading>
                <P>
                    Eximus units spawn with <B>Overguard</B>, granting immunity to crowd-control abilities (except cold slows and select exceptions) until Overguard breaks. Breaking Overguard staggers them and opens them to normal CC; dropping their Health below <B>40%</B> (or 60% on certain heavy units) enables a Parazon <B>Mercy Kill</B> that triggers Parazon mods (<Tag>Blood for Energy</Tag>, <Tag>Out of Sight</Tag>, <Tag>Power Drain</Tag>).
                </P>

                <SectionHeading id="afe-focus">Focus Schools &amp; Way-Bound Passives</SectionHeading>
                <SpoilerVeil milestone="Post-The Second Dream (Operator & Focus)">
                    <div className="space-y-4">
                        <P>
                            Install <B>Focus Lenses</B> on Rank-30 frames/weapons to convert Affinity into Focus. <B>Convergence Orbs</B> grant 5,000 Focus immediately and a <B>10× Focus multiplier for 45 seconds</B>. Daily cap is <Tag>250,000 + 5,000 × MR</Tag> (Eidolon Shard conversions bypass the daily cap).
                        </P>
                        <DataTable
                            headers={["School", "Identity", "Signature Strength", "Way-Bound Passives"]}
                            rows={[
                                ["Zenurik", "Energy / Caster", "Wellspring energy zone + Inner Might free cast", "Void Flow (+energy), Temporal Step (+1 Sling charge)"],
                                ["Madurai", "Amp / Burst DPS", "Void Strike (+1,000% damage burst) & cast speed", "Phoenix Penumbra (cloak), Swift Specter"],
                                ["Unairu", "Armor / Self-Revive", "Last Gasp self-revive + 100% Armor/Shield strip + Poise", "Stone Skin (+Operator armor), Poise (knockdown immunity)"],
                                ["Vazarin", "Immunity / Healing", "Protective Sling 5s invulnerability + instant revives", "Protective Sling, Rejuvenating Tides (Operator regen)"],
                                ["Naramon", "Melee Combo", "Power Spike slow combo decay", "Shadow Step (cloak), Surging Dash (+combo)"],
                            ]}
                        />
                    </div>
                </SpoilerVeil>
            </>
        ),
    },

    // ── Track 4: Mastery, Relics & Economy ───────────────────────────────────
    {
        id: "mastery-forma",
        trackId: "mastery-economy",
        title: "Mastery XP, Forma & Rank-40 Rules",
        eyebrow: "Mastery, Relics & Economy",
        summary: "Exact Mastery XP per rank (100 vs 200), modular gilding rules, and which gear actually awards MR past Rank 30.",
        readTimeMinutes: 5,
        lastUpdated: "2026-12",
        keywords: ["mastery", "mr", "xp", "forma", "rank 40", "gild", "kitgun", "zaw", "amp", "intrinsics", "star chart"],
        toolLinks: [
            { label: "Open Mastery →", page: "mastery", description: "Find unmastered items you can craft now" },
            { label: "Open Intrinsics →", page: "intrinsics", description: "Track Railjack & Duviri Intrinsic MR" },
        ],
        headings: [
            { id: "mf-sources", text: "Mastery XP Breakdown by Item Type", level: 2 },
            { id: "mf-rank40", text: "Forma & Rank-40 Overleveling Rules", level: 2 },
            { id: "mf-modular", text: "Modular Gear & Gilding", level: 2 },
        ],
        render: () => (
            <>
                <SectionHeading id="mf-sources">Mastery XP Breakdown by Item Type</SectionHeading>
                <DataTable
                    headers={["Category", "MR per Rank", "Max Base MR", "Notes"]}
                    rows={[
                        ["Primary / Secondary / Melee / Archgun / Archmelee", "100", "3,000", "Standard weapons stop granting MR at Rank 30"],
                        ["Amps & Sentinel Weapons", "100", "3,000", "Amps must be Gilded before earning MR"],
                        ["Warframes / Archwings / K-Drives", "200", "6,000", "Excalibur Umbra grants 6,000 MR pre-leveled"],
                        ["Companions (Beasts / Sentinels / MOAs / Hounds)", "200", "6,000", "Sentinels also come with a 3,000 MR weapon (9,000 total)"],
                        ["Necramechs (Voidrig / Bonewidow)", "200", "8,000 (at R40)", "Overlevels to Rank 40 (+2,000 extra MR)"],
                        ["Kuva / Tenet / Coda Weapons & Paracesis", "100", "4,000 (at R40)", "Overlevels to Rank 40 (+1,000 extra MR)"],
                        [
                            "Railjack & Duviri Intrinsics",
                            `${INTRINSICS_XP_PER_RANK.toLocaleString("en-US")} / rank`,
                            `${RAILJACK_INTRINSICS_MAX_XP.toLocaleString("en-US")} + ${DUVIRI_INTRINSICS_MAX_XP.toLocaleString("en-US")}`,
                            `Railjack (5 disciplines, ${RAILJACK_INTRINSICS_MAX_RANKS} ranks = ${RAILJACK_INTRINSICS_MAX_XP.toLocaleString("en-US")} XP) + Duviri (4 disciplines, ${DUVIRI_INTRINSICS_MAX_RANKS} ranks = ${DUVIRI_INTRINSICS_MAX_XP.toLocaleString("en-US")} XP) = ${TOTAL_INTRINSICS_MAX_XP.toLocaleString("en-US")} XP total`,
                        ],
                        ["Star Chart Nodes & Junctions", "Varies / 1,000", "~28,000", "Steel Path nodes also grant MR once per node"],
                    ]}
                />

                <SectionHeading id="mf-rank40">Forma &amp; Rank-40 Overleveling Rules</SectionHeading>
                <P>
                    Installing a <B>Forma</B> resets an item to Rank 0 so you can add a polarity. On standard Warframes and weapons, re-leveling gives <B>zero additional Mastery XP</B>. Only <B>Kuva, Tenet, Technocyte Coda weapons, Paracesis, and Necramechs</B> raise their max rank by +2 per Forma up to <B>Rank 40 (5 Forma)</B>, awarding Mastery XP for Ranks 31–40.
                </P>

                <SectionHeading id="mf-modular">Modular Gear &amp; Gilding</SectionHeading>
                <P>
                    Modular items (<B>Zaws, Kitguns, Operator Amps, Vulpaphyla/Predasites, MOAs, and Sister Hounds</B>) award <B>0 Mastery XP</B> on their initial climb to Rank 30. Visit the vendor (Hok, Rude Zuud, Onkko/Little Duck, Son, Legs) to <B>Gild</B> them at Rank 30, then level them to 30 a second time to claim the Mastery XP. Only the primary component (Strike, Chamber, Prism, Subspecies, Model) is tracked for Mastery.
                </P>
            </>
        ),
    },
    {
        id: "relics-vaulting",
        trackId: "mastery-economy",
        title: "Void Relics, Radshares & Vaulting",
        eyebrow: "Mastery, Relics & Economy",
        summary: "Relic refinement probabilities, why 4-player Radshares hit 34.39%, Prime Vault rules, and Prime Resurgence Aya.",
        readTimeMinutes: 5,
        lastUpdated: "2026-12",
        keywords: ["relics", "radshare", "radiant", "void traces", "vaulted", "resurgence", "varzia", "aya", "fissures"],
        toolLinks: [
            { label: "Open Relic Planner →", page: "relic_planner", description: "Check drop nodes and trace probabilities" },
        ],
        headings: [
            { id: "rv-odds", text: "Refinement Odds & 4-Player Radshare Math", level: 2 },
            { id: "rv-vaulting", text: "Prime Vault & Prime Resurgence (Aya)", level: 2 },
            { id: "rv-traces", text: "Void Traces & Fast Fissure Tips", level: 2 },
        ],
        render: () => (
            <>
                <SectionHeading id="rv-odds">Refinement Odds &amp; 4-Player Radshare Math</SectionHeading>
                <DataTable
                    headers={["Refinement (Trace Cost)", "Common (×3)", "Uncommon (×2)", "Rare (×1)", "4-Player Rare Odds"]}
                    rows={[
                        ["Intact (0)", "76.0% (25.3% ea)", "22.0% (11.0% ea)", "2.0%", "7.76%"],
                        ["Exceptional (25)", "70.0% (23.3% ea)", "26.0% (13.0% ea)", "4.0%", "15.07%"],
                        ["Flawless (50)", "60.0% (20.0% ea)", "34.0% (17.0% ea)", "6.0%", "21.93%"],
                        ["Radiant (100)", "50.0% (16.7% ea)", "40.0% (20.0% ea)", "10.0%", "34.39%"],
                    ]}
                />
                <Callout color="green" label="Golden Rule">
                    Never crack Radiant relics for rare Gold parts solo if you can recruit a <B>Radshare</B> in Recruitment chat (e.g., <Tag>H [Axi A1 Rad] 1/4</Tag>). Four Radiants turn a 10% roll into <B>34.39%</B> per run—more than tripling value per Relic.
                </Callout>

                <SectionHeading id="rv-vaulting">Prime Vault &amp; Prime Resurgence (Aya)</SectionHeading>
                <P>
                    When the oldest unvaulted Prime enters the <B>Prime Vault</B>, its Relics stop dropping from missions—<B>your existing Relics are never deleted</B>. You can crack Vaulted Relics anytime in Void Fissures or buy rotating vaulted Relics from <B>Varzia</B> (Maroo&apos;s Bazaar) using <B>Aya</B> earned from Void missions and Open-World bounties.
                </P>

                <SectionHeading id="rv-traces">Void Traces &amp; Fast Fissure Tips</SectionHeading>
                <Bullets
                    items={[
                        <>Always collect all <B>10 Reactant</B> before finishing the objective—or your Relic won&apos;t open and you earn 0 Void Traces.</>,
                        <>Resource Boosters (and Smeeta/Retriever? Note: only <B>Resource Boosters</B> double Void Traces) double trace gains from ~6–30 to ~12–60 per crack.</>,
                        <>Wait a few seconds in Exterminate/Capture if enemies haven&apos;t Corrupted yet so every squadmate hits 10/10 Reactant.</>,
                    ]}
                />
            </>
        ),
    },
    {
        id: "syndicates-standing",
        trackId: "mastery-economy",
        title: "Syndicate Standing & 4-Faction Trick",
        eyebrow: "Mastery, Relics & Economy",
        summary: "How pledge alliances work, keeping 4 Syndicates at Rank 5 simultaneously, and why Medallions ignore the daily Standing cap.",
        readTimeMinutes: 5,
        lastUpdated: "2026-12",
        keywords: ["syndicate", "standing", "4 syndicate", "pledge", "medallions", "daily cap", "steel meridian", "red veil"],
        toolLinks: [
            { label: "Open Syndicates →", page: "syndicates", description: "Simulate pledges and preview rank offerings" },
        ],
        headings: [
            { id: "ss-progress", text: "Your Tracked Syndicates", level: 2 },
            { id: "ss-matrix", text: "6-Faction Opposing Matrix", level: 2 },
            { id: "ss-four-trick", text: "The 4-Syndicate Rank 5 Setup", level: 2 },
        ],
        render: ({ onNavigatePage }) => (
            <>
                <SectionHeading id="ss-progress">Your Tracked Syndicates</SectionHeading>
                <SyndicateHandbookProgress onNavigatePage={onNavigatePage} />

                <SectionHeading id="ss-matrix">6-Faction Opposing Matrix</SectionHeading>
                <P>
                    Once pledged, <B>15% of all mission Affinity</B> converts into Standing for your pledged Syndicate, <B>+50%</B> goes to its Ally, <B>-50%</B> to its Opposed faction, and <B>-100%</B> to its Enemy. Your daily cap is <Tag>16,000 + 500 × MR</Tag> (resets 00:00 UTC). <B>Syndicate Medallions</B> found in daily Syndicate Alerts bypass the daily cap completely.
                </P>
                <DataTable
                    headers={["Syndicate", "Ally (+50%)", "Opposed (-50%)", "Enemy (-100%)"]}
                    rows={[
                        ["Steel Meridian", "Red Veil", "New Loka", "Perrin Sequence"],
                        ["Arbiters of Hexis", "Cephalon Suda", "Perrin Sequence", "Red Veil"],
                        ["Cephalon Suda", "Arbiters of Hexis", "Red Veil", "New Loka"],
                        ["Perrin Sequence", "New Loka", "Arbiters of Hexis", "Steel Meridian"],
                        ["Red Veil", "Steel Meridian", "Cephalon Suda", "Arbiters of Hexis"],
                        ["New Loka", "Perrin Sequence", "Steel Meridian", "Cephalon Suda"],
                    ]}
                />

                <SectionHeading id="ss-four-trick">The 4-Syndicate Rank 5 Setup</SectionHeading>
                <Callout color="green" label="Zero-Conflict Strategy">
                    <Bullets
                        items={[
                            <>
                                <B>Left-Side 4-Syndicate Setup:</B> Pledge <B>Steel Meridian</B> (raises Steel Meridian + Red Veil) and <B>Cephalon Suda</B> (raises Suda + Arbiters of Hexis, slightly hurting Red Veil at -50%—balance by pledging Steel Meridian 2× as often as Suda!). Result: <B>Steel Meridian, Red Veil, Cephalon Suda, and Arbiters of Hexis</B> all at Rank 5.
                            </>,
                            <>
                                <B>Right-Side 4-Syndicate Setup:</B> Pledge <B>Red Veil</B> (raises Red Veil + Steel Meridian) and <B>New Loka</B> (raises New Loka + Perrin Sequence, slightly hurting Steel Meridian at -50%). Balance by pledging Red Veil more often.
                            </>,
                        ]}
                    />
                </Callout>
            </>
        ),
    },
    {
        id: "trading-platinum",
        trackId: "mastery-economy",
        title: "Trading, Platinum & Starter Plat",
        eyebrow: "Mastery, Relics & Economy",
        summary: "How to earn Platinum free-to-play, why starter 50 Platinum cannot be traded, MR 2 + 2FA rules, and Credit trade taxes.",
        readTimeMinutes: 4,
        lastUpdated: "2026-12",
        keywords: ["trading", "platinum", "starter platinum", "warframe.market", "2fa", "mr2", "credits tax", "riven"],
        toolLinks: [
            { label: "Open Relic Planner →", page: "relic_planner", description: "Target high-value Prime parts to sell" },
            { label: "Open Arcanes →", page: "arcanes", description: "Track rank-5 Arcane sets" },
        ],
        headings: [
            { id: "tp-rules", text: "Starter Platinum, MR 2 & 2FA Rules", level: 2 },
            { id: "tp-what-to-sell", text: "Best Items to Sell Free-to-Play", level: 2 },
            { id: "tp-how-to-trade", text: "How to Trade Safely", level: 2 },
        ],
        render: () => (
            <>
                <SectionHeading id="tp-rules">Starter Platinum, MR 2 &amp; 2FA Rules</SectionHeading>
                <Bullets
                    items={[
                        <><B>Starter 50 Platinum is untradeable:</B> use it only in the in-game Market for 1 Warframe Slot (20p) + 4 Weapon Slots (24p).</>,
                        <><B>Prerequisites:</B> Mastery Rank 2 + Two-Factor Authentication (2FA) enabled at warframe.com.</>,
                        <><B>Daily Trade Cap:</B> Equals your Mastery Rank (+1 per Legendary Rank), resetting at 00:00 UTC.</>,
                        <><B>Credit Tax:</B> Every traded item incurs a Credit tax (up to 1,000,000 Credits for Legendary/Primed mods).</>,
                    ]}
                />

                <SectionHeading id="tp-what-to-sell">Best Items to Sell Free-to-Play</SectionHeading>
                <Bullets
                    items={[
                        <><B>Prime Sets &amp; Vaulted Parts:</B> Crack relics in 4-player Radshares and sell full sets or rare golds.</>,
                        <><B>Corrupted Vault Mods:</B> Quick solo runs on Horend (Deimos) for Blind Rage, Overextended, Transient Fortitude, and Critical Delay.</>,
                        <><B>Syndicate Augments &amp; Archgun Parts:</B> Consistent 10–15p conversions from passive daily Standing.</>,
                        <><B>Arcanes &amp; Unveiled Rivens:</B> Sell Arcane Energize / Cascadia Flare / Molt Augmented or good weapon Rivens.</>,
                    ]}
                />

                <SectionHeading id="tp-how-to-trade">How to Trade Safely</SectionHeading>
                <P>
                    Use <B>warframe.market</B> to price-check and list items rather than Trade Chat spam. Set status to <B>Online in Game</B>, invite buyers to your Clan Dojo Trading Post (or Maroo&apos;s Bazaar), and double-check item ranks and Platinum counts before clicking Accept.
                </P>
            </>
        ),
    },

    // ── Track 5: Endgame Systems ─────────────────────────────────────────────
    {
        id: "adversaries-nemesis",
        trackId: "endgame-systems",
        title: "Kuva Lich, Sisters & Technocyte Coda",
        eyebrow: "Endgame Systems",
        summary: "Spawning Liches/Sisters, Requiem & Antivirus mods, Valence Fusion math (max × 1.1 up to 60%), and Elemental Vice swaps.",
        readTimeMinutes: 7,
        lastUpdated: "2026-12",
        spoilerMilestone: "Post-The War Within / Call of the Tempestarii / The Hex",
        keywords: ["kuva lich", "sister of parvos", "technocyte coda", "valence fusion", "elemental vice", "requiem", "antivirus", "oull", "progenitor"],
        toolLinks: [
            { label: "Open Mastery →", page: "mastery", description: "Track Rank-40 Kuva/Tenet/Coda Mastery" },
            { label: "Open Build Planner →", page: "build_planner", description: "Compare progenitor elements" },
        ],
        headings: [
            { id: "an-lich-sister", text: "Kuva Lich & Sister of Parvos", level: 2 },
            { id: "an-valence", text: "Valence Fusion & Elemental Vice", level: 2 },
            { id: "an-coda", text: "Technocyte Coda (Höllvania / 1999)", level: 2 },
        ],
        render: () => (
            <>
                <SectionHeading id="an-lich-sister">Kuva Lich &amp; Sister of Parvos</SectionHeading>
                <P>
                    Each Adversary holds a Kuva or Tenet weapon with a 25%–60% bonus element determined by your spawning Warframe (<B>Progenitor</B>). Check the weapon floating over the downed Larvling/Candidate before Mercy-killing—if you pass and finish the mission, that weapon is removed from your spawn pool until you pick one or exhaust the list.
                </P>
                <Steps
                    items={[
                        "Farm Murmurs in controlled territory to reveal the 3 required Requiem Mods.",
                        <>Slot <B>Oull</B> (universal wildcard Requiem) in slot 1 to test slots 2 and 3 safely without leveling your Adversary needlessly.</>,
                        "Once all 3 slots match, confront your Lich/Sister in Saturn/Neptune Proxima Railjack to Vanquish (claim weapon pre-built in Foundry, bypassing MR gates) or Convert (ally/trade).",
                    ]}
                />

                <SectionHeading id="an-valence">Valence Fusion &amp; Elemental Vice</SectionHeading>
                <Callout color="green" label="Valence Math">
                    Valence Fusion takes the <B>higher</B> bonus of the two copies and multiplies it by <B>1.1×</B> (capped at <B>60%</B>). Always initiate fusion from your <B>already-invested copy</B> to preserve every Forma, Catalyst, Exilus Adapter, and Focus Lens while choosing either element.
                </Callout>

                <SectionHeading id="an-coda">Technocyte Coda (Höllvania / 1999)</SectionHeading>
                <SpoilerVeil milestone="Post-The Hex (Warframe: 1999)">
                    <div className="space-y-4">
                        <P>
                            Unlocked after <B>The Hex</B> (MR 5, no active Lich/Sister). Carry a Techrot drop to a virus-riddled PC in Höllvania missions to run <Tag>Technocyte-Coda.exe</Tag>.
                        </P>
                        <Bullets
                            items={[
                                <><B>Antivirus Mods (8 total):</B> Only <B>1 matching Antivirus mod</B> in any Parazon slot is needed—order does not matter, and wrong stabs never level up the Coda.</>,
                                <><B>Potency Mods:</B> Speed up Malware Disinfection up to +35% per Duet encounter before the final Earth Proxima Railjack confrontation.</>,
                                <><B>Live Heartcells &amp; Elemental Vice:</B> Vanquishing rewards Live Heartcells to buy rotating Coda weapons (MR 17+) and <B>Elemental Vice</B> from Eleanor—letting any 5-Forma Kuva/Tenet/Coda weapon freely swap progenitor elements in the Arsenal.</>,
                            ]}
                        />
                    </div>
                </SpoilerVeil>
            </>
        ),
    },
    {
        id: "helminth-archon-incarnon",
        trackId: "endgame-systems",
        title: "Helminth, Archon Shards & Incarnons",
        eyebrow: "Endgame Systems",
        summary: "Warframe subsuming rules, Tauforged 1.5× & Coalescent Archon Shards, and unlocking/uninstalling Incarnon Genesis adapters.",
        readTimeMinutes: 6,
        lastUpdated: "2026-12",
        spoilerMilestone: "Post-Heart of Deimos / New War / Duviri",
        keywords: ["helminth", "subsume", "archon shard", "tauforged", "coalescent", "incarnon", "cavalero", "circuit"],
        toolLinks: [
            { label: "Open Build Planner →", page: "build_planner", description: "Check Incarnon weapon evolutions" },
            { label: "Open Syndicates →", page: "syndicates", description: "Track Entrati & Cavia segment ranks" },
        ],
        headings: [
            { id: "hai-helminth", text: "Helminth Subsuming Rules", level: 2 },
            { id: "hai-shards", text: "Archon Shards, Tauforged (1.5×) & Coalescent Fusion", level: 2 },
            { id: "hai-incarnons", text: "Incarnon Genesis Adapters", level: 2 },
        ],
        render: () => (
            <SpoilerVeil milestone="Post-Heart of Deimos, The New War & Duviri">
                <div className="space-y-5">
                    <SectionHeading id="hai-helminth">Helminth Subsuming Rules</SectionHeading>
                    <Bullets
                        items={[
                            <>Unlock the <B>Helminth Segment</B> blueprint from Son at <B>Entrati Rank 3</B> (Necralisk, Deimos).</>,
                            <>Subsuming <B>permanently destroys</B> the Warframe—never subsume a frame before leveling it to Rank 30 for Mastery XP, and remember <B>Prime Warframes cannot be subsumed</B>.</>,
                            <>Remove any socketed Archon Shards before subsuming, or they will be lost.</>,
                        ]}
                    />

                    <SectionHeading id="hai-shards">Archon Shards, Tauforged (1.5×) &amp; Coalescent Fusion</SectionHeading>
                    <P>
                        Archon Shards socket into Warframes for permanent stat upgrades without costing mod slots. <B>Tauforged Shards</B> grant <B>1.5×</B> the regular bonus (e.g., +15% Strength vs +10%). Unlock the <B>Helminth Coalescent Segment</B> from Bird 3 (Cavia Rank 2) to combine shards into <B>Topaz, Emerald, and Violet</B> shards, or Ascent-fuse 3 regular shards into 1 Tauforged shard using Stela.
                    </P>

                    <SectionHeading id="hai-incarnons">Incarnon Genesis Adapters</SectionHeading>
                    <P>
                        Earned weekly from the <B>Steel Path Duviri Circuit</B> (choose 2 per week on an 8-week rotation) and installed by <B>Cavalero</B> in the Chrysalith (Zariman) using Duviri Pathos Clamps and resources. Adapters can be <B>uninstalled at Cavalero anytime</B> and moved to a Prime/Vandal/Wraith variant (installation resources are not refunded).
                    </P>
                </div>
            </SpoilerVeil>
        ),
    },
    {
        id: "archimedea-weekly-loops",
        trackId: "endgame-systems",
        title: "Netracells, EDA/ETA & Weekly Loops",
        eyebrow: "Endgame Systems",
        summary: "Managing the 5 weekly Search Pulses across Netracells, Elite Deep Archimedea (EDA), and Elite Temporal Archimedea (ETA).",
        readTimeMinutes: 5,
        lastUpdated: "2026-12",
        spoilerMilestone: "Post-Whispers in the Walls / 1999",
        keywords: ["netracells", "eda", "eta", "deep archimedea", "temporal archimedea", "search pulses", "archon hunt", "kahl", "nightwave"],
        toolLinks: [
            { label: "Open Dashboard →", page: "dashboard", description: "Check weekly reset timers and checklist" },
            { label: "Open World State →", page: "world_state", description: "Inspect live Archon, Nightwave & events" },
        ],
        headings: [
            { id: "awl-pulses", text: "5 Shared Search Pulses: Netracells, EDA & ETA", level: 2 },
            { id: "awl-weekly", text: "Weekly Endgame Priority Checklist", level: 2 },
        ],
        render: () => (
            <SpoilerVeil milestone="Post-Whispers in the Walls & Warframe: 1999">
                <div className="space-y-5">
                    <SectionHeading id="awl-pulses">5 Shared Search Pulses: Netracells, EDA &amp; ETA</SectionHeading>
                    <Callout color="amber" label="Shared Weekly Pool">
                        Netracells, Deep Archimedea (Sanctum Anatomica), and Temporal Archimedea (1999) all spend from the <B>same pool of 5 weekly Search Pulses</B> (resetting Monday 00:00 UTC). Unlocking EDA or ETA costs <B>2 Pulses</B> each; each Netracell run costs <B>1 Pulse</B>.
                    </Callout>
                    <Bullets
                        items={[
                            <><B>Elite Unlock:</B> Complete a full-modifier run of Deep or Temporal Archimedea once to permanently unlock its Elite tier (higher enemy levels, extra Tauforged/Arcane/Pix rewards).</>,
                            <><B>Optimal Weekly Split:</B> Run <B>EDA (2 pulses) + ETA (2 pulses) + 1 Netracell (1 pulse)</B>, or skip one Archimedea if your randomized loadout roll is poor and spend those pulses on Netracells.</>,
                        ]}
                    />

                    <SectionHeading id="awl-weekly">Weekly Endgame Priority Checklist</SectionHeading>
                    <Bullets
                        items={[
                            <><B>Archon Hunt</B> — guaranteed Archon Shard with escalating Tauforged pity chance.</>,
                            <><B>Steel Path Circuit</B> — unlock 2 weekly Incarnon Genesis Adapters (Tier 5 &amp; Tier 10).</>,
                            <><B>Teshin Steel Path Honors</B> — grab rotating Umbra Forma / Kuva / Relic Packs.</>,
                            <><B>Iron Wake (Earth) — Palladino</B> — trade Riven Slivers weekly for 2 Riven Mods, 35,000 Kuva, and 150,000 Credits.</>,
                            <><B>Acrythis (Duviri) &amp; Bird 3 (Sanctum)</B> — weekly Archon Shard from Bird 3 (Cavia Rank 5) and Arcane/Potato stock from Acrythis.</>,
                        ]}
                    />
                </div>
            </SpoilerVeil>
        ),
    },
    {
        id: "farming-rotations",
        trackId: "endgame-systems",
        title: "Daily/Weekly Farming Priorities & Mission Rotations",
        eyebrow: "Endgame Systems",
        summary: "AABC rotation cycles, Disruption & Arbitration rules, top Endo/Credit/Kuva/Resource nodes, loot Warframes, Eidolons, Railjack & Companions.",
        readTimeMinutes: 9,
        lastUpdated: "2026-12",
        keywords: ["farming", "rotations", "aabc", "disruption", "arbitrations", "endo", "credits", "kuva", "eidolon", "railjack", "necramech", "nekros", "khora", "retriever"],
        toolLinks: [
            { label: "Open Farming →", page: "requirements", description: "Compute overlap routes for your active goals" },
            { label: "Open Star Chart →", page: "starchart", description: "Inspect planet nodes and drop tables" },
        ],
        headings: [
            { id: "fr-rotations", text: "Mission Rotations (AABC, Disruption & Arbitrations)", level: 2 },
            { id: "fr-loot-frames", text: "Loot Warframes & Beast Retriever Mods", level: 2 },
            { id: "fr-nodes", text: "Best Nodes for Endo, Credits, Kuva & Resources", level: 2 },
            { id: "fr-systems", text: "Kuva Siphons, Eidolons, Railjack & Necramech", level: 2 },
        ],
        render: () => (
            <>
                <SectionHeading id="fr-rotations">Mission Rotations (AABC, Disruption &amp; Arbitrations)</SectionHeading>
                <P>
                    Standard endless missions follow an <B>A → A → B → C</B> cycle, repeating every 4 intervals:
                </P>
                <DataTable
                    headers={["Mission Type", "One Interval =", "First Rotation C at"]}
                    rows={[
                        ["Defense", "Every 3 waves", "Wave 12"],
                        ["Survival", "Every 5 minutes", "20 minutes"],
                        ["Interception", "Every round", "Round 4"],
                        ["Excavation", "Every completed excavator", "4th excavator"],
                        ["Sanctuary Onslaught / ESO", "Every 2 zones", "Zone 8"],
                        ["Void Cascade", "Every 4 Exolizers", "16 Exolizers"],
                        ["Alchemy / Legacyte Harvest", "Every crucible / Legacyte", "4th completion"],
                    ]}
                />
                <SubHeading>Disruption Matrix (Faster Rotation C)</SubHeading>
                <DataTable
                    headers={["Round", "1 Conduit", "2 Conduits", "3 Conduits", "4 Conduits"]}
                    rows={[
                        ["Round 1", "A", "A", "A", "B"],
                        ["Round 2", "A", "A", "B", "B"],
                        ["Round 3", "A", "B", "B", "C"],
                        ["Round 4+", "B", "B", "C", "C"],
                    ]}
                />
                <P>
                    Defending all 4 conduits from Round 3 onward locks in <B>Rotation C every single round</B>, making Disruption (e.g., Apollo, Lua) the fastest way to target Rotation C Axi Relics and drops. <B>Arbitrations</B> use <Tag>A → A → B → B → C → C → …</Tag> indefinitely.
                </P>

                <SectionHeading id="fr-loot-frames">Loot Warframes &amp; Beast Retriever Mods</SectionHeading>
                <Bullets
                    items={[
                        <><B>Nekros</B> (<Tag>Desecrate</Tag> + <Tag>Despoil</Tag> + <Tag>Equilibrium</Tag>) — rolls extra loot from corpses; pair with Slash weapons to bisect bodies for double Desecrate checks.</>,
                        <><B>Khora</B> (<Tag>Pilfering Strangledome</Tag>) or <B>Hydroid</B> (<Tag>Pilfering Swarm</Tag>) — increases drops from grabbed enemies.</>,
                        <><B>Beast Retriever Mods:</B> Smeeta Charm&apos;s double-loot was moved to <Tag>Resourceful Retriever</Tag> (resources), <Tag>Prosperous Retriever</Tag> (Credits), and <Tag>Loyal Retriever</Tag> (both)—usable on <B>any Beast companion</B>.</>,
                    ]}
                />

                <SectionHeading id="fr-nodes">Best Nodes for Endo, Credits, Kuva &amp; Resources</SectionHeading>
                <DataTable
                    headers={["Resource", "Top Farm Locations"]}
                    rows={[
                        ["Credits", "The Index (Neptune, High Risk) or Profit-Taker Phase 4 (Orb Vallis + Chroma Effigy + Retriever)"],
                        ["Endo", "Arbitrations, Steel Path Vodyanoi (Sedna w/ Nekros+Khora+Nidus), Railjack Void Storm wreckage scrap"],
                        ["Kuva", "Taveuni (Kuva Fortress), Arbitrations / Steel Path Honors, Palladino Riven Slivers, Kuva Floods"],
                        ["Relics (Lith/Meso/Neo/Axi)", "Hepit (Void, Lith), Ukko (Void, Meso/Neo), Apollo (Lua, Axi Disruption)"],
                        ["Orokin Cells / Argon", "Gabii or Seimeni (Ceres) / Helene (Saturn); Oxomoco or Hepit (Void) for Argon (decays after ~24h)"],
                    ]}
                />

                <SectionHeading id="fr-systems">Kuva Siphons, Eidolons, Railjack &amp; Necramech</SectionHeading>
                <Bullets
                    items={[
                        <><B>Kuva Guardians &amp; Siphons:</B> Use Operator <B>Void Sling</B> to disarm Kuva Guardians, and destroy the 4 Kuva clouds with Void Sling or Amp shots before 8 clouds escape.</>,
                        <><B>Eidolon Captures:</B> Charge Eidolon Lures with ~3 Vomvalysts until their HUD icon turns <B>blue</B> (2 lures for Teralyst, 3 for Gantulyst/Hydrolyst) so captures drop Brilliant Shards and Arcanes.</>,
                        <><B>Railjack &amp; Necramech:</B> Complete <B>Rising Tide</B> in a Clan Dry Dock for your Railjack, and craft/buy Voidrig (Isolation Vaults + Father in Necralisk) before starting <B>The New War</B>.</>,
                    ]}
                />
            </>
        ),
    },
];

export function getHandbookArticleById(id: string): HandbookArticle {
    return HANDBOOK_ARTICLES.find((article) => article.id === id) ?? HANDBOOK_ARTICLES[0];
}

function scoreMatch(text: string, query: string, tokens: string[]): number {
    const lower = text.toLowerCase();
    if (lower.includes(query)) return 100;
    let hits = 0;
    for (const token of tokens) {
        if (lower.includes(token)) hits += 1;
    }
    if (hits === 0) return 0;
    return hits === tokens.length ? 65 : Math.round((hits / tokens.length) * 35);
}

function buildSnippet(text: string, query: string, maxLength = 128): string {
    const clean = text.trim();
    if (clean.length <= maxLength) return clean;
    const idx = clean.toLowerCase().indexOf(query);
    if (idx === -1 || idx < 45) return `${clean.slice(0, maxLength - 1).trimEnd()}…`;
    const start = Math.max(0, idx - 36);
    const slice = clean.slice(start, start + maxLength - 2).trim();
    return `${start > 0 ? "…" : ""}${slice}…`;
}

export function searchHandbook(rawQuery: string): HandbookSearchResult[] {
    const query = rawQuery.trim().toLowerCase();
    if (query.length < 2) return [];
    const tokens = query.split(/\s+/).filter((t) => t.length >= 2);
    const effectiveTokens = tokens.length > 0 ? tokens : [query];

    const results: HandbookSearchResult[] = [];

    for (const article of HANDBOOK_ARTICLES) {
        const titleScore = scoreMatch(article.title, query, effectiveTokens) * 1.4;
        const summaryScore = scoreMatch(article.summary, query, effectiveTokens);
        const keywordScore = scoreMatch(article.keywords.join(" "), query, effectiveTokens) * 1.1;
        const headingScore = scoreMatch(article.headings.map((h) => h.text).join(" "), query, effectiveTokens);

        let best = Math.max(titleScore, summaryScore, keywordScore, headingScore);
        let anchorId: string | undefined;
        let snippetSource = article.summary;

        if (article.id === "tips-tricks") {
            let bestTipScore = 0;
            for (const section of HANDBOOK_TIPS_SECTIONS) {
                const sectionText = `${section.title} ${section.summary}`;
                const sectionScore = scoreMatch(sectionText, query, effectiveTokens);
                if (sectionScore > bestTipScore) {
                    bestTipScore = sectionScore;
                    anchorId = section.id;
                    snippetSource = section.summary;
                }
                for (const tip of section.tips) {
                    const tipText = `${tip.label}: ${tip.detail}${tip.note ? ` ${tip.note}` : ""}`;
                    const tipScore = Math.max(
                        scoreMatch(tip.label, query, effectiveTokens) * 1.15,
                        scoreMatch(tipText, query, effectiveTokens),
                    );
                    if (tipScore > bestTipScore) {
                        bestTipScore = tipScore;
                        anchorId = section.id;
                        snippetSource = tipText;
                    }
                }
            }
            if (bestTipScore > best) {
                best = bestTipScore;
            }
            if (!article.summary.toLowerCase().includes(query) && bestTipScore >= 35) {
                // Keep snippet aligned with the specific tip matched when summary does not mention it.
                snippetSource = snippetSource || article.summary;
            } else {
                snippetSource = article.summary;
            }
        }

        if (best >= 35) {
            results.push({
                id: `article:${article.id}`,
                kind: "article",
                articleId: article.id,
                anchorId,
                title: article.title,
                snippet: buildSnippet(snippetSource, query),
                categoryLabel: article.eyebrow,
                spoilerMilestone: article.spoilerMilestone,
                score: best + 10,
            });
        }
    }

    for (const myth of HANDBOOK_MYTHS) {
        const haystack = `${myth.myth} ${myth.reality} ${myth.edgeCases ?? ""} ${myth.keywords.join(" ")}`;
        const score = Math.max(
            scoreMatch(myth.myth, query, effectiveTokens) * 1.15,
            scoreMatch(myth.reality, query, effectiveTokens) * 1.15,
            scoreMatch(haystack, query, effectiveTokens),
        );
        if (score >= 35) {
            results.push({
                id: `myth:${myth.id}`,
                kind: "myth",
                articleId: "myths-mechanics",
                anchorId: myth.id,
                title: myth.myth,
                snippet: buildSnippet(myth.reality, query),
                categoryLabel: `Myth · ${myth.domain}`,
                spoilerMilestone: myth.spoilerMilestone,
                score,
            });
        }
    }

    for (const faq of HANDBOOK_FAQS) {
        const haystack = `${faq.question} ${faq.answer} ${faq.keywords.join(" ")}`;
        const score = Math.max(
            scoreMatch(faq.question, query, effectiveTokens) * 1.2,
            scoreMatch(faq.answer, query, effectiveTokens),
            scoreMatch(haystack, query, effectiveTokens),
        );
        if (score >= 35) {
            results.push({
                id: `faq:${faq.id}`,
                kind: "faq",
                articleId: "quick-start-faq",
                anchorId: faq.id,
                title: faq.question,
                snippet: buildSnippet(faq.answer, query),
                categoryLabel: `FAQ · ${faq.category}`,
                spoilerMilestone: faq.spoilerMilestone,
                score,
            });
        }
    }

    return results.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
}

export type { HandbookFaq, HandbookMyth };
