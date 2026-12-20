// ===== FILE: src/pages/Intrinsics.tsx =====
import { useTrackerStore } from "../store/store";
import { WorkspacePanel } from "../components/workspace/WorkspaceChrome";
import { IntrinsicDisciplineBoard } from "../components/intrinsics/IntrinsicsDetails";
import { getIntrinsicModeData, getCumulativeCost, getTotalCost } from "../components/intrinsics/intrinsicsHelpers";

// ── Page ──────────────────────────────────────────────────────────────────────

const EMPTY_INTRINSICS: Record<string, number> = {};

function IntrinsicsSection(props: {
    title: string;
    eyebrow: string;
    accentClassName: string;
    accentGlowClassName: string;
    total: number;
    max: number;
    costTotal: number;
    costMax: number;
    description: string;
    mode: "proxima" | "duviri";
}) {
    const { title, eyebrow, accentClassName, accentGlowClassName, total, max, costTotal, costMax, description, mode } = props;
    const rankPct = max > 0 ? (total / max) * 100 : 0;
    const costPct = costMax > 0 ? (costTotal / costMax) * 100 : 0;

    return (
        <WorkspacePanel className="relative border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-0">
            <div className={["absolute inset-x-0 top-0 h-px opacity-80", accentGlowClassName].join(" ")} />
            <div className="relative p-5 sm:p-6">
                <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                    <div className="max-w-2xl">
                        <div className="text-[10px] font-semibold uppercase tracking-[0.24em] text-[color:var(--wf-text-dim)]">
                            {eyebrow}
                        </div>
                        <h2 className="mt-2 text-xl font-semibold text-[color:var(--wf-text-strong)]">
                            {title}
                        </h2>
                        <p className="mt-2 max-w-xl text-sm leading-6 text-[color:var(--wf-text-muted)]">
                            {description}
                        </p>
                    </div>
                    <div className="min-w-[220px] lg:text-right">
                        <div className="text-[11px] uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">Overall Progress</div>
                        <div className="mt-3 space-y-2">
                            <div>
                                <div className="mb-1 flex items-center justify-between text-[10px] uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)] lg:justify-end lg:gap-4">
                                    <span>Rank</span>
                                    <span>{total} / {max}</span>
                                </div>
                                <div className="h-2 w-full overflow-hidden rounded-full bg-[color:var(--wf-surface-1)]">
                                    <div className={["h-full rounded-full", accentClassName].join(" ")} style={{ width: `${rankPct}%` }} />
                                </div>
                            </div>
                            <div>
                                <div className="mb-1 flex items-center justify-between text-[10px] uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)] lg:justify-end lg:gap-4">
                                    <span>Points spent</span>
                                    <span>{costTotal.toLocaleString()} / {costMax.toLocaleString()}</span>
                                </div>
                                <div className="h-2 w-full overflow-hidden rounded-full bg-[color:var(--wf-surface-1)]">
                                    <div className={["h-full rounded-full", accentClassName].join(" ")} style={{ width: `${costPct}%` }} />
                                </div>
                            </div>
                        </div>
                        <div className="mt-2 text-xs text-[color:var(--wf-text-dim)]">
                            {rankPct.toFixed(0)}% ranks · {costPct.toFixed(0)}% points spent
                        </div>
                    </div>
                </div>

                <div className="mt-6 border-t border-[color:var(--wf-border-subtle)] pt-5">
                    <div className="mb-3 text-xs text-[color:var(--wf-text-dim)]">Select a discipline pane to review every rank reward and update its tracked rank.</div>
                    <IntrinsicDisciplineBoard mode={mode} />
                </div>
            </div>
        </WorkspacePanel>
    );
}

export default function Intrinsics() {
    const railjack = useTrackerStore(s => s.state.intrinsics?.railjack ?? EMPTY_INTRINSICS);
    const duviri   = useTrackerStore(s => s.state.intrinsics?.duviri   ?? EMPTY_INTRINSICS);

    const hasData = Object.keys(railjack).length > 0 || Object.keys(duviri).length > 0;

    const railjackMeta = getIntrinsicModeData("proxima");
    const duviriMeta = getIntrinsicModeData("duviri");
    const railjackTotal = railjackMeta.skills.reduce((sum, sk) => sum + (railjack[sk.key] ?? 0), 0);
    const railjackMax = railjackMeta.skills.length * 10;
    const duviriTotal = duviriMeta.skills.reduce((sum, sk) => sum + (duviri[sk.key] ?? 0), 0);
    const duviriMax = duviriMeta.skills.length * 10;
    const railjackCostPerSkillMax = getTotalCost(railjackMeta.costPerRank);
    const duviriCostPerSkillMax = getTotalCost(duviriMeta.costPerRank);
    const railjackCostTotal = railjackMeta.skills.reduce(
        (sum, sk) => sum + getCumulativeCost(railjackMeta.costPerRank, Math.min(railjack[sk.key] ?? 0, 10)),
        0,
    );
    const duviriCostTotal = duviriMeta.skills.reduce(
        (sum, sk) => sum + getCumulativeCost(duviriMeta.costPerRank, Math.min(duviri[sk.key] ?? 0, 10)),
        0,
    );
    const railjackCostMax = railjackMeta.skills.length * railjackCostPerSkillMax;
    const duviriCostMax = duviriMeta.skills.length * duviriCostPerSkillMax;

    return (
        <div className="space-y-6">
            <WorkspacePanel className="overflow-hidden border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-5 sm:p-6" aria-labelledby="intrinsics-page-title">
                <div className="flex items-start justify-between gap-6 flex-wrap">
                    <div>
                        <div className="text-[10px] font-semibold uppercase tracking-[0.28em] text-[color:var(--wf-text-dim)]">
                            Profile Systems
                        </div>
                        <h1 id="intrinsics-page-title" className="mt-2 text-2xl font-semibold text-[color:var(--wf-text-strong)]">Intrinsics</h1>
                        <p className="mt-2 max-w-2xl text-sm leading-6 text-[color:var(--wf-text-muted)]">
                            Review Railjack and Duviri progression at a glance. Open any discipline pane to see each rank reward and adjust the rank saved in your tracker.
                        </p>
                    </div>
                    {hasData && (
                        <div className="flex gap-6 text-right">
                            <div>
                                <div className="text-2xl font-semibold text-[color:var(--wf-text-strong)] font-mono">{railjackTotal}<span className="text-sm text-[color:var(--wf-text-dim)]">/{railjackMax}</span></div>
                                <div className="text-[11px] uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">Railjack</div>
                                <div className="text-[11px] text-[color:var(--wf-text-dim)]">{railjackCostTotal.toLocaleString()} / {railjackCostMax.toLocaleString()} pts</div>
                            </div>
                            <div>
                                <div className="text-2xl font-semibold text-[color:var(--wf-text-strong)] font-mono">{duviriTotal}<span className="text-sm text-[color:var(--wf-text-dim)]">/{duviriMax}</span></div>
                                <div className="text-[11px] uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">Duviri</div>
                                <div className="text-[11px] text-[color:var(--wf-text-dim)]">{duviriCostTotal.toLocaleString()} / {duviriCostMax.toLocaleString()} pts</div>
                            </div>
                        </div>
                    )}
                </div>

                {!hasData && (
                    <div className="mt-4 rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-4 py-3 text-sm text-[color:var(--wf-text-muted)]">
                        Import your profile on the <span className="text-[color:var(--wf-text-strong)] font-medium">Import / Export</span> page to fill in your ranks, or update them manually below.
                    </div>
                )}

            </WorkspacePanel>

            <IntrinsicsSection
                title="Railjack Intrinsics"
                eyebrow="Empyrean"
                accentClassName="bg-gradient-to-r from-blue-400 via-cyan-300 to-blue-500"
                accentGlowClassName="bg-gradient-to-r from-transparent via-blue-400/80 to-transparent"
                total={railjackTotal}
                max={railjackMax}
                costTotal={railjackCostTotal}
                costMax={railjackCostMax}
                description="Earned through Railjack missions. The five discipline panes show current rank and point investment; open one to review all ten upgrades, including the Gunnery Reflex Aim tradeoff."
                mode="proxima"
            />

            <IntrinsicsSection
                title="Duviri Intrinsics"
                eyebrow="Paradox"
                accentClassName="bg-gradient-to-r from-violet-400 via-fuchsia-300 to-amber-300"
                accentGlowClassName="bg-gradient-to-r from-transparent via-fuchsia-400/80 to-transparent"
                total={duviriTotal}
                max={duviriMax}
                costTotal={duviriCostTotal}
                costMax={duviriCostMax}
                description="Earned through Duviri Paradox progression. Open any discipline pane to inspect its ten rank rewards and update the rank saved in your tracker."
                mode="duviri"
            />
        </div>
    );
}
