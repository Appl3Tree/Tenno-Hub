import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useTrackerStore } from "../../store/store";
import { useAccessibleDialog } from "../../ui/hooks/useAccessibleDialog";
import {
    COLOR_MAP,
    MAX_RANK,
    getCumulativeCost,
    getIntrinsicModeData,
    getTotalCost,
    type IntrinsicSkill,
    type IntrinsicsMode,
} from "./intrinsicsHelpers";

function ReportedIntrinsicPoolReadout({
    mode,
    ranksEarned,
    ranksMax,
    pointsSpent,
    pointsMax,
}: {
    mode: IntrinsicsMode;
    ranksEarned: number;
    ranksMax: number;
    pointsSpent: number;
    pointsMax: number;
}) {
    const poolKey = mode === "proxima" ? "LPP_SPACE" : "LPP_DRIFTER";
    const reportedPool = useTrackerStore((s) => s.state.accountObservations?.intrinsicPools?.[poolKey]);
    if (typeof reportedPool !== "number" || !Number.isFinite(reportedPool)) {
        return null;
    }

    return (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-[color:var(--wf-text)]">Reported profile intrinsic pool</span>
                <span className="rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-1.5 py-0.5 font-mono text-[11px] text-[color:var(--wf-text-muted)]">
                    {poolKey}
                </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
                <span className="font-semibold text-[color:var(--wf-text-strong)]">{reportedPool.toLocaleString()}</span>
                <span className="text-[color:var(--wf-text-muted)]">
                    Tracked: {ranksEarned}/{ranksMax} ranks · {pointsSpent.toLocaleString()}/{pointsMax.toLocaleString()} pts spent
                </span>
            </div>
        </div>
    );
}


function IntrinsicProgressRing({ rank, color }: { rank: number; color: string }) {
    const segments = Array.from({ length: MAX_RANK }, (_, index) => {
        const start = (-90 + index * 36 + 3) * (Math.PI / 180);
        const end = (-90 + (index + 1) * 36 - 3) * (Math.PI / 180);
        const x1 = 60 + 48 * Math.cos(start);
        const y1 = 60 + 48 * Math.sin(start);
        const x2 = 60 + 48 * Math.cos(end);
        const y2 = 60 + 48 * Math.sin(end);
        return { d: `M ${x1} ${y1} A 48 48 0 0 1 ${x2} ${y2}`, active: index < rank };
    });

    return (
        <svg className="h-36 w-36 drop-shadow-[0_0_16px_rgba(148,163,184,0.08)]" viewBox="0 0 120 120" aria-hidden="true">
            <circle cx="60" cy="60" r="39" fill="rgba(15,23,42,0.55)" stroke="rgba(148,163,184,0.14)" strokeWidth="1" />
            <circle cx="60" cy="60" r="33" fill="none" stroke="rgba(148,163,184,0.12)" strokeWidth="1" />
            {segments.map((segment, index) => (
                <path
                    key={index}
                    d={segment.d}
                    fill="none"
                    stroke={segment.active ? color : "rgba(148,163,184,0.25)"}
                    strokeWidth={segment.active ? 4 : 2.5}
                    strokeLinecap="round"
                />
            ))}
            <path d="M60 36 84 60 60 84 36 60Z" fill="none" stroke={color} strokeOpacity="0.72" strokeWidth="1.5" />
            <path d="M60 46 74 60 60 74 46 60Z" fill={color} fillOpacity="0.22" stroke={color} strokeWidth="1.5" />
            <path d="M60 51 69 60 60 69 51 60Z" fill={color} fillOpacity="0.76" />
            <path d="M28 60h8m48 0h8M60 28v8m0 48v8" stroke={color} strokeOpacity="0.5" strokeWidth="1.5" />
        </svg>
    );
}

function IntrinsicFlipCard({
    mode,
    skill,
    rank,
    costPerRank,
}: {
    mode: IntrinsicsMode;
    skill: IntrinsicSkill;
    rank: number;
    costPerRank: number[];
}) {
    const setIntrinsicRank = useTrackerStore(s => s.setIntrinsicRank);
    const [flipped, setFlipped] = useState(false);
    const [helpOpen, setHelpOpen] = useState(false);
    const frontActionRef = useRef<HTMLButtonElement>(null);
    const backActionRef = useRef<HTMLButtonElement>(null);
    const hasFlippedRef = useRef(false);
    const clr = COLOR_MAP[skill.color] ?? COLOR_MAP.blue;
    const currentCost = getCumulativeCost(costPerRank, rank);
    const nextRank = rank < MAX_RANK ? rank + 1 : null;
    const nextCost = nextRank === null ? null : costPerRank[rank];
    const nextReward = nextRank === null ? null : skill.ranks[rank];
    const totalCost = getTotalCost(costPerRank);

    useEffect(() => {
        if (!hasFlippedRef.current) return;
        if (flipped) backActionRef.current?.focus();
        else frontActionRef.current?.focus();
    }, [flipped]);

    const flip = () => {
        hasFlippedRef.current = true;
        setHelpOpen(false);
        setFlipped(value => !value);
    };
    const handleEscape = (event: ReactKeyboardEvent<HTMLElement>) => {
        if (event.key === "Escape" && helpOpen) {
            event.stopPropagation();
            setHelpOpen(false);
        } else if (event.key === "Escape" && flipped) {
            event.stopPropagation();
            flip();
        }
    };

    return (
        <article className={["relative [perspective:1400px] hover:z-20 focus-within:z-20", helpOpen ? "z-30" : ""].join(" ")}>
            <div
                className="relative h-[29rem] w-full transition-transform duration-500 motion-reduce:transition-none sm:h-[31rem] [transform-style:preserve-3d]"
                style={{ transform: flipped ? "rotateY(180deg)" : "rotateY(0deg)" }}
            >
                <section
                    aria-hidden={flipped}
                    inert={flipped}
                    onKeyDown={handleEscape}
                    className={["absolute inset-0 flex flex-col items-center rounded-xl border px-3 pb-4 pt-4 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] [backface-visibility:hidden]", clr.border, clr.bg].join(" ")}
                    style={{ backfaceVisibility: "hidden" }}
                >
                    <div className={["absolute inset-x-0 top-0 h-px opacity-70", clr.bar].join(" ")} />
                    <div className="group/help absolute right-3 top-3 z-10">
                        <button
                            type="button"
                            aria-label={`Quick rank preview for ${skill.label}`}
                            aria-expanded={helpOpen}
                            onClick={() => setHelpOpen(value => !value)}
                            className={["flex h-7 w-7 items-center justify-center rounded-full border text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]", clr.border, clr.bg, clr.text].join(" ")}
                        >
                            ?
                        </button>
                        <div className={["absolute right-0 top-full mt-2 w-64 max-w-[calc(100vw-2.5rem)] rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] p-4 text-left shadow-2xl transition-opacity", helpOpen ? "visible pointer-events-auto opacity-100" : "invisible pointer-events-none opacity-0 group-hover/help:visible group-hover/help:pointer-events-auto group-hover/help:opacity-100"].join(" ")}>
                            <div className="flex items-center justify-between gap-3 text-xs font-semibold uppercase text-[color:var(--wf-text)]">
                                <span>{nextRank === null ? "Max rank" : `Rank up · R${nextRank}`}</span>
                                {nextCost !== null && <span className="text-[color:var(--wf-text-muted)]">◉ {nextCost.toLocaleString()}</span>}
                            </div>
                            <p className="mt-2 text-xs leading-5 text-[color:var(--wf-text-muted)]">{skill.description}</p>
                            {nextReward && (
                                <div className="mt-3 border-t border-[color:var(--wf-border-subtle)] pt-3">
                                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[color:var(--wf-text-dim)]">Next rank · {nextReward.split(" — ")[0]}</div>
                                    <p className="mt-1 text-xs leading-5 text-[color:var(--wf-text)]">{nextReward.includes(" — ") ? nextReward.slice(nextReward.indexOf(" — ") + 3) : nextReward}</p>
                                </div>
                            )}
                            <div className="mt-3 border-t border-[color:var(--wf-border-subtle)] pt-3">
                                <div className="text-[11px] font-semibold uppercase tracking-wider text-[color:var(--wf-text-dim)]">Acquired</div>
                                {rank === 0 ? (
                                    <p className="mt-1 text-xs text-[color:var(--wf-text-dim)]">No rank rewards acquired yet.</p>
                                ) : (
                                    <ul className="mt-1 max-h-24 space-y-1 overflow-y-auto text-xs text-[color:var(--wf-text)]">
                                        {skill.ranks.slice(0, rank).map((reward, index) => <li key={index}>{reward.split(" — ")[0]}</li>)}
                                    </ul>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={flip}
                                className="mt-3 w-full rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 py-2 text-[11px] font-semibold uppercase tracking-widest text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                Details <span aria-hidden="true">→</span>
                            </button>
                        </div>
                    </div>

                    <div className={["mt-1 text-xs font-semibold uppercase tracking-[0.2em]", clr.text].join(" ")}>{skill.label}</div>
                    <div className="mt-1 h-8 min-h-8 w-full max-w-full overflow-hidden px-1 text-[11px] leading-4 text-[color:var(--wf-text-dim)] line-clamp-2">{skill.description}</div>
                    <div className="relative mt-2 flex h-36 w-36 items-center justify-center">
                        <IntrinsicProgressRing rank={rank} color={clr.hex} />
                        <span className="absolute text-[11px] font-semibold uppercase tracking-[0.25em] text-[color:var(--wf-text-muted)]">{skill.label.slice(0, 3)}</span>
                    </div>
                    <div className="mt-1 flex items-baseline gap-1.5">
                        <span className="font-mono text-4xl font-semibold leading-none text-[color:var(--wf-text-strong)]">{rank}</span>
                        <span className="font-mono text-xs text-[color:var(--wf-text-dim)]">/ {MAX_RANK}</span>
                    </div>
                    <div className="mt-2 h-[5.75rem] w-full shrink-0 overflow-hidden rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2 text-left">
                        <div className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                            <span>{nextRank === null ? "Max rank" : `Next rank · R${nextRank}`}</span>
                            {nextCost !== null && <span>{nextCost.toLocaleString()} pts</span>}
                        </div>
                        <div className="mt-1 h-4 truncate text-[11px] font-semibold text-[color:var(--wf-text)]">{nextReward ? nextReward.split(" — ")[0] : "All ranks acquired"}</div>
                        <p className="mt-0.5 h-8 line-clamp-2 text-[11px] leading-4 text-[color:var(--wf-text-dim)]">{nextReward && nextReward.includes(" — ") ? nextReward.slice(nextReward.indexOf(" — ") + 3) : nextReward ?? "This discipline is fully ranked."}</p>
                    </div>
                    <div className="mt-1 text-[11px] text-[color:var(--wf-text-dim)]">{currentCost.toLocaleString()} / {totalCost.toLocaleString()} pts spent</div>
                    <button
                        ref={frontActionRef}
                        type="button"
                        onClick={flip}
                        aria-label={`View all ${skill.label} rank details`}
                        className={["mt-auto rounded-lg px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.16em] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]", clr.text].join(" ")}
                    >
                        View all ranks <span aria-hidden="true">→</span>
                    </button>
                </section>

                <section
                    aria-hidden={!flipped}
                    inert={!flipped}
                    onKeyDown={handleEscape}
                    className={["absolute inset-0 flex flex-col overflow-hidden rounded-xl border bg-[color:var(--wf-surface-dialog)] px-3 pb-3 pt-3 text-left shadow-xl [backface-visibility:hidden]", clr.border].join(" ")}
                    style={{ transform: "rotateY(180deg)", backfaceVisibility: "hidden" }}
                >
                    <header className="flex items-center justify-between gap-2 border-b border-[color:var(--wf-border-subtle)] pb-2">
                        <div className="min-w-0">
                            <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">{mode === "proxima" ? "Railjack" : "Duviri"} · Rank Details</div>
                            <h3 className={["truncate text-sm font-semibold", clr.text].join(" ")}>{skill.label}</h3>
                        </div>
                        <button
                            ref={backActionRef}
                            type="button"
                            onClick={flip}
                            aria-label={`Flip ${skill.label} panel back`}
                            className="shrink-0 rounded-md border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            ← Front
                        </button>
                    </header>
                    <div className="mt-2 flex items-center justify-between text-[11px] text-[color:var(--wf-text-muted)]">
                        <span>Tracked rank <span className="font-mono text-[color:var(--wf-text-strong)]">{rank}/{MAX_RANK}</span></span>
                        <span>{currentCost.toLocaleString()} pts spent</span>
                    </div>
                    <div className="mt-2 min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
                        {skill.ranks.map((description, index) => {
                            const acquired = index < rank;
                            return (
                                <div key={index} className={["rounded-lg border px-2.5 py-2", acquired ? "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)]" : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]"].join(" ")}>
                                    <div className="flex items-center justify-between gap-2">
                                        <span className={["text-[11px] font-semibold uppercase tracking-wider", acquired ? clr.text : "text-[color:var(--wf-text-dim)]"].join(" ")}>Rank {index + 1}{acquired ? " · Acquired" : ""}</span>
                                        <span className="shrink-0 text-[11px] font-mono text-[color:var(--wf-text-dim)]">{costPerRank[index].toLocaleString()} · {getCumulativeCost(costPerRank, index + 1).toLocaleString()}</span>
                                    </div>
                                    <p className={["mt-1 text-[11px] leading-4", acquired ? "text-[color:var(--wf-text)]" : "text-[color:var(--wf-text-muted)]"].join(" ")}>{description}</p>
                                </div>
                            );
                        })}
                    </div>
                    <footer className="mt-2 border-t border-[color:var(--wf-border-subtle)] pt-2">
                        <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[color:var(--wf-text-dim)]">
                            <span>Set rank</span>
                            <span>Rank cost / Total spent</span>
                        </div>
                        <div className="grid grid-cols-6 gap-1" role="group" aria-label={`${skill.label} rank selector`}>
                            {Array.from({ length: MAX_RANK + 1 }, (_, value) => (
                                <button
                                    key={value}
                                    type="button"
                                    aria-label={`Set tracked ${skill.label} rank to ${value}`}
                                    aria-pressed={value === rank}
                                    className={["rounded-md border py-1 text-[11px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]", value === rank ? `${clr.border} ${clr.bg} ${clr.text}` : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-accent)] hover:text-[color:var(--wf-text)]"].join(" ")}
                                    onClick={() => setIntrinsicRank(mode, skill.key, value)}
                                >
                                    R{value}
                                </button>
                            ))}
                        </div>
                    </footer>
                </section>
            </div>
        </article>
    );
}

export function IntrinsicDisciplineBoard({ mode, className }: { mode: IntrinsicsMode; className?: string }) {
    const intrinsics = useTrackerStore(s => s.state.intrinsics);
    const railjack = intrinsics?.railjack ?? {};
    const duviri = intrinsics?.duviri ?? {};
    const { skills, costPerRank } = getIntrinsicModeData(mode);
    const values = mode === "proxima" ? railjack : duviri;
    const columnClass = mode === "proxima" ? "xl:grid-cols-5" : "xl:grid-cols-4";
    const ranksEarned = skills.reduce((sum, skill) => sum + Math.min(values[skill.key] ?? 0, MAX_RANK), 0);
    const ranksMax = skills.length * MAX_RANK;
    const pointsSpent = skills.reduce(
        (sum, skill) => sum + getCumulativeCost(costPerRank, Math.min(values[skill.key] ?? 0, MAX_RANK)),
        0,
    );
    const pointsMax = skills.length * getTotalCost(costPerRank);

    return (
        <div className={["space-y-3", className].filter(Boolean).join(" ")}>
            <ReportedIntrinsicPoolReadout
                mode={mode}
                ranksEarned={ranksEarned}
                ranksMax={ranksMax}
                pointsSpent={pointsSpent}
                pointsMax={pointsMax}
            />
            <div className={["grid grid-cols-1 gap-3 sm:grid-cols-2", columnClass].join(" ")}>
                {skills.map((skill) => (
                    <IntrinsicFlipCard
                        key={skill.key}
                        mode={mode}
                        skill={skill}
                        rank={Math.min(values[skill.key] ?? 0, MAX_RANK)}
                        costPerRank={costPerRank}
                    />
                ))}
            </div>
        </div>
    );
}
export function IntrinsicsDetails(props: { mode: IntrinsicsMode; className?: string }) {
    const { mode, className } = props;
    const intrinsics = useTrackerStore(s => s.state.intrinsics);
    const setIntrinsicRank = useTrackerStore(s => s.setIntrinsicRank);
    const railjack = intrinsics?.railjack ?? {};
    const duviri = intrinsics?.duviri ?? {};
    const { skills, costPerRank } = getIntrinsicModeData(mode);
    const values = mode === "proxima" ? railjack : duviri;
    const [expanded, setExpanded] = useState<string | null>(skills[0]?.key ?? null);
    const totalCost = getTotalCost(costPerRank);
    const ranksEarned = skills.reduce((sum, sk) => sum + Math.min(values[sk.key] ?? 0, MAX_RANK), 0);
    const ranksMax = skills.length * MAX_RANK;
    const pointsSpent = skills.reduce(
        (sum, sk) => sum + getCumulativeCost(costPerRank, Math.min(values[sk.key] ?? 0, MAX_RANK)),
        0,
    );
    const pointsMax = skills.length * totalCost;

    return (
        <div className={["space-y-3", className].filter(Boolean).join(" ")}>
            <ReportedIntrinsicPoolReadout
                mode={mode}
                ranksEarned={ranksEarned}
                ranksMax={ranksMax}
                pointsSpent={pointsSpent}
                pointsMax={pointsMax}
            />
            {skills.map((sk) => {
                const rank = Math.min(values[sk.key] ?? 0, MAX_RANK);
                const isExpanded = expanded === sk.key;
                const clr = COLOR_MAP[sk.color] ?? COLOR_MAP.blue;
                const nextCost = rank < MAX_RANK ? costPerRank[rank] : null;
                const nextRank = rank < MAX_RANK ? rank + 1 : null;
                const nextCumulative = nextRank ? getCumulativeCost(costPerRank, nextRank) : null;
                const currentCumulative = getCumulativeCost(costPerRank, rank);
                const costPct = totalCost > 0 ? (currentCumulative / totalCost) * 100 : 0;

                return (
                    <div key={sk.key} className={["rounded-xl border overflow-hidden", clr.border, clr.bg].join(" ")}>
                        <button
                            type="button"
                            aria-expanded={isExpanded}
                            className="w-full flex items-center gap-3 px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--wf-focus-ring)]"
                            onClick={() => setExpanded(isExpanded ? null : sk.key)}
                        >
                            <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className={["text-sm font-semibold", clr.text].join(" ")}>{sk.label}</span>
                                    <span className="text-xs text-[color:var(--wf-text-muted)] font-mono">R{rank} / {MAX_RANK}</span>
                                    {nextCost && nextRank && nextCumulative && (
                                        <span className="text-[11px] text-[color:var(--wf-text-dim)] sm:ml-auto">
                                            R{nextRank}: {nextCost.toLocaleString()} pts · {nextCumulative.toLocaleString()} total
                                        </span>
                                    )}
                                </div>
                                <p className="mt-1 pr-2 text-[11px] leading-relaxed text-[color:var(--wf-text-muted)]">
                                    {sk.description}
                                </p>
                                <div className="mt-2 space-y-2">
                                    <div>
                                        <div className="mb-1 flex items-center justify-between text-[11px] uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                                            <span>Rank Progress</span>
                                            <span>{rank}/{MAX_RANK}</span>
                                        </div>
                                        <div className="flex gap-0.5">
                                            {Array.from({ length: MAX_RANK }, (_, i) => (
                                                <div
                                                    key={i}
                                                    className={["h-1.5 flex-1 rounded-sm", i < rank ? clr.bar : "bg-[color:var(--wf-surface-strong)]"].join(" ")}
                                                />
                                            ))}
                                        </div>
                                    </div>
                                    <div>
                                        <div className="mb-1 flex items-center justify-between text-[11px] uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                                            <span>Points spent</span>
                                            <span>{currentCumulative.toLocaleString()} / {totalCost.toLocaleString()}</span>
                                        </div>
                                        <div className="h-1.5 overflow-hidden rounded-full bg-[color:var(--wf-surface-2)]">
                                            <div
                                                className={["h-full rounded-full", clr.bar].join(" ")}
                                                style={{ width: `${costPct}%` }}
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <svg
                                className={["w-4 h-4 text-[color:var(--wf-text-dim)] transition-transform shrink-0", isExpanded ? "rotate-180" : ""].join(" ")}
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                            >
                                <polyline points="6 9 12 15 18 9" />
                            </svg>
                        </button>

                        {isExpanded && (
                            <div className="border-t border-[color:var(--wf-border-strong)] px-4 py-3 space-y-1.5">
                                <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label={`${sk.label} rank selector`}>
                                    {Array.from({ length: MAX_RANK + 1 }, (_, value) => (
                                        <button
                                            key={value}
                                            type="button"
                                            aria-pressed={value === rank}
                                            className={[
                                                "min-h-9 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                                value === rank
                                                    ? `${clr.border} ${clr.bg} ${clr.text}`
                                                    : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-accent)] hover:text-[color:var(--wf-text)]",
                                            ].join(" ")}
                                            onClick={() => setIntrinsicRank(mode, sk.key, value)}
                                        >
                                            R{value}
                                        </button>
                                    ))}
                                </div>
                                {sk.ranks.map((desc, r) => (
                                    <div
                                        key={r}
                                        className={[
                                            "flex items-start gap-2.5 rounded-lg px-3 py-2 text-xs",
                                            r < rank ? "bg-[color:var(--wf-surface-2)]" : "bg-[color:var(--wf-surface-soft)] opacity-50",
                                        ].join(" ")}
                                    >
                                        <div className={["shrink-0 w-5 text-center font-mono", r < rank ? clr.text : "text-[color:var(--wf-text-dim)]"].join(" ")}>
                                            R{r + 1}
                                        </div>
                                        <div className={r < rank ? "text-[color:var(--wf-text)]" : "text-[color:var(--wf-text-dim)]"}>{desc}</div>
                                        <div className="ml-auto shrink-0 text-right text-[11px] text-[color:var(--wf-text-dim)] font-mono">
                                            <div>Rank cost: {costPerRank[r].toLocaleString()}</div>
                                            <div>Total spent: {getCumulativeCost(costPerRank, r + 1).toLocaleString()}</div>
                                        </div>
                                    </div>
                                ))}
                                <div className="text-[11px] text-[color:var(--wf-text-dim)] pt-1 text-right">
                                    Total spent: {currentCumulative.toLocaleString()} · Max: {costPerRank.reduce((a, b) => a + b, 0).toLocaleString()} pts
                                </div>
                            </div>
                        )}
                    </div>
                );
            })}
        </div>
    );
}

export function IntrinsicsPanel({ mode, onClose }: { mode: IntrinsicsMode; onClose: () => void }) {
    const titleId = useId();
    const dialogRef = useRef<HTMLDivElement | null>(null);
    const closeButtonRef = useRef<HTMLButtonElement | null>(null);
    const intrinsics = useTrackerStore(s => s.state.intrinsics);
    const railjack = intrinsics?.railjack ?? {};
    const duviri = intrinsics?.duviri ?? {};
    const { title, warning, skills } = getIntrinsicModeData(mode);
    const values = mode === "proxima" ? railjack : duviri;
    const totalPoints = skills.reduce((sum, sk) => sum + (values[sk.key] ?? 0), 0);
    const totalMax = skills.length * MAX_RANK;

    useAccessibleDialog({
        isOpen: true,
        onClose,
        dialogRef,
        initialFocusRef: closeButtonRef,
    });

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="wf-modal-backdrop absolute inset-0 backdrop-blur-sm" aria-hidden="true" onClick={onClose} />
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                tabIndex={-1}
                className="wf-dialog relative flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] shadow-[var(--wf-shadow-overlay)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
            >
                <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[color:var(--wf-border-subtle)] px-5 py-4">
                    <div>
                        <h2 id={titleId} className="text-base font-semibold text-[color:var(--wf-text-strong)]">{title}</h2>
                        <div className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">
                            {totalPoints} / {totalMax} ranks invested
                            {!Object.keys(values).length && " — import your profile or enter ranks manually"}
                        </div>
                        <div className="mt-1 flex items-center gap-1 text-[11px] text-[color:var(--wf-warning)]">
                            <svg className="h-3 w-3 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                                <line x1="12" y1="9" x2="12" y2="13" />
                                <line x1="12" y1="17" x2="12.01" y2="17" />
                            </svg>
                            {warning}
                        </div>
                    </div>
                    <button
                        ref={closeButtonRef}
                        type="button"
                        onClick={onClose}
                        className="min-h-11 sm:min-h-9 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 py-1.5 text-xs font-medium text-[color:var(--wf-text)] transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    >
                        Close
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto p-4">
                    <IntrinsicsDetails mode={mode} />
                </div>
            </div>
        </div>
    );
}
