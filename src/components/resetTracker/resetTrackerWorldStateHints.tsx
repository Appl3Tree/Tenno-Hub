import type { WorldStateData } from "../../lib/worldStateCache";
import { getSyndicateMissionBoard } from "./resetTrackerTime";
import { CalendarHint, WsChip } from "./resetTrackerCalendarModal";

// ─── World State inline hints ───────────────────────────────────────────────────

const FACTION_COLOR: Record<string, string> = {
    Grineer: "text-red-400", Corpus: "text-blue-400",
    Infested: "text-green-400", Infestation: "text-green-400",
    Corrupted: "text-violet-400", Orokin: "text-violet-400",
};

export type HintMaps = { inline: Record<string, React.ReactNode>; expandable: Record<string, React.ReactNode> };

/** Build per-task world state hint maps from live data.
 *  `inline`     — always visible (e.g. calendar button)
 *  `expandable` — revealed by chevron (missions, acts, choices, etc.)
 */
export function buildWorldStateHints(data: WorldStateData | null): HintMaps {
    if (!data) return { inline: {}, expandable: {} };
    const inline: Record<string, React.ReactNode> = {};
    const expandable: Record<string, React.ReactNode> = {};
    const hints = expandable; // all non-calendar hints go into expandable

    // ── Sortie ──────────────────────────────────────────────────────────────────
    if (data.sortie && !data.sortie.expired) {
        const s = data.sortie;
        hints["sortie_set"] = (
            <div className="mt-1.5 space-y-1">
                <div className="flex flex-wrap items-center gap-1 text-[10px]">
                    <span className={FACTION_COLOR[s.faction] ?? "text-[color:var(--wf-text-muted)]"}>{s.faction}</span>
                    <span className="text-[color:var(--wf-text-dim)]">·</span>
                    <span className="text-[color:var(--wf-text-dim)]">{s.boss}</span>
                    {s.rewardPool && <WsChip color="text-amber-300" bg="bg-amber-950/30" border="border-amber-700/40">{s.rewardPool}</WsChip>}
                </div>
                {s.variants.map((v, i) => (
                    <div key={i} className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1">
                        <div className="flex items-center justify-between gap-1.5">
                            <span className="text-[10px] font-medium text-[color:var(--wf-text)]">{v.missionType}</span>
                            {v.modifier && <WsChip color="text-orange-300" bg="bg-orange-950/20" border="border-orange-700/40">{v.modifier}</WsChip>}
                        </div>
                        <div className="text-[9px] text-[color:var(--wf-text-dim)]">{v.node}</div>
                        {v.modifierDescription && (
                            <div className="text-[9px] text-[color:var(--wf-text-dim)] mt-0.5 leading-relaxed">{v.modifierDescription}</div>
                        )}
                    </div>
                ))}
            </div>
        );
    }

    // ── Archon Hunt ─────────────────────────────────────────────────────────────
    if (data.archonHunt?.active) {
        const ah = data.archonHunt;
        hints["archon_hunt"] = (
            <div className="mt-1.5 space-y-1">
                <div className="flex flex-wrap items-center gap-1 text-[10px]">
                    <span className={FACTION_COLOR[ah.faction] ?? "text-[color:var(--wf-text-muted)]"}>{ah.faction}</span>
                    <span className="text-[color:var(--wf-text-dim)]">·</span>
                    <span className="text-[color:var(--wf-text-dim)]">{ah.boss}</span>
                </div>
                {ah.missions.map((m, i) => (
                    <div key={i} className="flex items-center gap-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1">
                        <span className="text-[9px] font-bold text-[color:var(--wf-text-dim)]">{i + 1}</span>
                        <span className="text-[10px] font-medium text-[color:var(--wf-text)]">{m.type}</span>
                        <span className="text-[9px] text-[color:var(--wf-text-dim)] truncate">{m.node}</span>
                    </div>
                ))}
            </div>
        );
    }

    // ── Nightwave acts ───────────────────────────────────────────────────────────
    if (data.nightwave) {
        const nw = data.nightwave;
        const daily  = nw.activeChallenges.filter((a) => a.isDaily);
        const weekly = nw.activeChallenges.filter((a) => !a.isDaily && !a.isElite);
        const elite  = nw.activeChallenges.filter((a) => a.isElite);

        const renderActs = (acts: typeof daily) => acts.length === 0 ? null : (
            <div className="mt-1.5 space-y-1">
                {acts.map((act) => (
                    <div key={act.id} className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1">
                        <div className="flex items-center justify-between gap-1">
                            <span className="text-[10px] font-medium text-[color:var(--wf-text)] leading-tight">{act.title}</span>
                            <span className="shrink-0 text-[9px] font-bold text-blue-300">{act.reputation.toLocaleString()}</span>
                        </div>
                        <div className="text-[9px] text-[color:var(--wf-text-dim)] mt-0.5 leading-relaxed">{act.desc}</div>
                    </div>
                ))}
            </div>
        );

        if (daily.length > 0)  hints["nightwave_daily"]  = renderActs(daily);
        if (weekly.length > 0) hints["nightwave_weekly"] = renderActs(weekly);
        if (elite.length > 0)  hints["nightwave_elite"]  = renderActs(elite);
    }

    // ── Circuit choices ──────────────────────────────────────────────────────────
    if (data.duviriCycle?.choices?.length) {
        const normalGroup = data.duviriCycle.choices.find((g) => g.category === "normal" || g.categoryKey?.includes("NORMAL"));
        const hardGroup   = data.duviriCycle.choices.find((g) => g.category === "hard"   || g.categoryKey?.includes("HARD"));

        if (normalGroup) {
            hints["circuit_reward_track"] = (
                <div className="mt-1.5">
                    <div className="text-[9px] text-[color:var(--wf-text-dim)] mb-1">This week's Warframe picks</div>
                    <div className="flex flex-wrap gap-1">
                        {normalGroup.choices.map((name, i) => (
                            <WsChip key={i} color="text-blue-300" bg="bg-blue-950/30" border="border-blue-700/40">{name}</WsChip>
                        ))}
                    </div>
                </div>
            );
        }
        if (hardGroup) {
            hints["circuit_incarnon"] = (
                <div className="mt-1.5">
                    <div className="text-[9px] text-[color:var(--wf-text-dim)] mb-1">This week's Incarnon picks (Steel Path)</div>
                    <div className="flex flex-wrap gap-1">
                        {hardGroup.choices.map((name, i) => (
                            <WsChip key={i} color="text-red-300" bg="bg-red-950/20" border="border-red-700/40">{name}</WsChip>
                        ))}
                    </div>
                </div>
            );
        }
    }

    // ── Archimedeas (deep + temporal) ────────────────────────────────────────────
    for (const arch of (data.archimedeas ?? [])) {
        if (arch.expired || arch.variants.length === 0) continue;

        const isHex = arch.tag?.includes("H") || arch.tag?.includes("HEX");
        const taskId = isHex ? "deep_archimedea" : "temporal_archimedea";

        const allMods = [...(arch.personalModifiers ?? []), ...(arch.deviations ?? []), ...(arch.risks ?? [])];

        hints[taskId] = (
            <div className="mt-1.5 space-y-1">
                {arch.variants.map((v, i) => (
                    <div key={i} className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1">
                        <div className="flex items-center justify-between gap-1.5">
                            <span className="text-[10px] font-medium text-[color:var(--wf-text)]">{v.type}</span>
                            {v.modifier && <WsChip color="text-orange-300" bg="bg-orange-950/20" border="border-orange-700/40">{v.modifier}</WsChip>}
                        </div>
                        <div className="text-[9px] text-[color:var(--wf-text-dim)]">{v.node}</div>
                    </div>
                ))}
                {allMods.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                        {allMods.map((m, i) => (
                            <WsChip key={i} color="text-cyan-300" bg="bg-cyan-950/20" border="border-cyan-700/40">{m.tag}</WsChip>
                        ))}
                    </div>
                )}
            </div>
        );
    }

    // ── 1999 Calendar — inline CalendarHint with modal ──────────────────────────
    if (data.calendar?.days?.length) {
        inline["calendar_1999"] = <CalendarHint calendar={data.calendar} />;
    }

    // ── Steel Path Honor ─────────────────────────────────────────────────────────
    if (data.steelPath?.currentReward) {
        const sp = data.steelPath.currentReward;
        hints["steel_path_honors"] = (
            <div className="mt-1.5 flex items-center gap-1.5 text-[10px]">
                <span className="text-[color:var(--wf-text)] font-medium">{sp.name}</span>
                <WsChip color="text-[color:var(--wf-text-muted)]">{sp.cost} Steel Essence</WsChip>
            </div>
        );
    }

    hints["chipper_weekly"] = (
        <div className="mt-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1.5">
            <div className="text-[10px] font-medium text-[color:var(--wf-text)]">Kahl's Garrison</div>
            <div className="text-[9px] text-[color:var(--wf-text-dim)] mt-0.5">
                Check Chipper's weekly stock after the Monday reset and before spending Stock elsewhere.
            </div>
        </div>
    );
    hints["nightwave_cred_offerings"] = (
        <div className="mt-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1.5">
            <div className="text-[10px] font-medium text-[color:var(--wf-text)]">Nightwave Store</div>
            <div className="text-[9px] text-[color:var(--wf-text-dim)] mt-0.5">
                Review Nora's current Cred offerings after the weekly reset.
            </div>
        </div>
    );
    hints["cavalero_incarnon_market"] = (
        <div className="mt-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1.5">
            <div className="text-[10px] font-medium text-[color:var(--wf-text)]">Cavalero</div>
            <div className="text-[9px] text-[color:var(--wf-text-dim)] mt-0.5">
                Review this week's Incarnon market stock in the Chrysalith.
            </div>
        </div>
    );
    hints["k_drive_races"] = (
        <div className="mt-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1.5">
            <div className="text-[10px] font-medium text-[color:var(--wf-text)]">Orb Vallis</div>
            <div className="text-[9px] text-[color:var(--wf-text-dim)] mt-0.5">
                Five active K-Drive races rotate with the daily reset.
            </div>
        </div>
    );
    hints["ergo_glast_tenet_rotation"] = (
        <div className="mt-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1.5">
            <div className="text-[10px] font-medium text-[color:var(--wf-text)]">Ergo Glast</div>
            <div className="text-[9px] text-[color:var(--wf-text-dim)] mt-0.5">
                Tenet melee and weapon bonus stock rotates every four days.
            </div>
        </div>
    );
    hints["eleanor_coda_rotation"] = (
        <div className="mt-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1.5">
            <div className="text-[10px] font-medium text-[color:var(--wf-text)]">Eleanor</div>
            <div className="text-[9px] text-[color:var(--wf-text-dim)] mt-0.5">
                Coda weapon availability rotates every four days.
            </div>
        </div>
    );

    // ── Simaris target ───────────────────────────────────────────────────────────
    if (data.simaris?.target) {
        hints["standing_cephalon_simaris"] = (
            <div className="mt-1 text-[10px] text-[color:var(--wf-text-muted)]">
                Synthesis target: <span className="text-[color:var(--wf-text)] font-medium">{data.simaris.target}</span>
                {data.simaris.isTargetActive && <span className="ml-1 text-green-400">(active)</span>}
            </div>
        );

        hints["simaris_daily_synthesis"] = (
            <div className="mt-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1.5">
                <div className="text-[10px] font-medium text-[color:var(--wf-text)]">{data.simaris.target}</div>
                <div className="text-[9px] text-[color:var(--wf-text-dim)] mt-0.5">
                    {data.simaris.isTargetActive ? "Active in current mission" : "Pick up and finish today's synthesis target."}
                </div>
            </div>
        );
    }

    if (data.dailyDeals.length > 0) {
        const deal = data.dailyDeals[0];
        hints["darvo_daily_deal"] = (
            <div className="mt-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1.5">
                <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[10px] font-medium text-[color:var(--wf-text)] truncate">{deal.item}</span>
                    <WsChip color="text-green-300" bg="bg-green-950/20" border="border-green-700/40">{deal.discount}% off</WsChip>
                </div>
                <div className="text-[9px] text-[color:var(--wf-text-dim)] mt-0.5">
                    {deal.salePrice.toLocaleString()} plat · {deal.sold}/{deal.total} sold
                </div>
            </div>
        );
    }

    const bountyHintMap: Record<string, string> = {
        ostrons_bounties: "Ostrons",
        solaris_bounties: "Solaris United",
        entrati_bounties: "Entrati",
        holdfasts_bounties: "The Holdfasts",
        cavia_bounties: "Cavia",
        hex_bounties: "The Hex",
    };
    for (const [taskId, syndicateKey] of Object.entries(bountyHintMap)) {
        const board = getSyndicateMissionBoard(data, syndicateKey);
        if (!board || board.jobs.length === 0) continue;
        hints[taskId] = (
            <div className="mt-1.5 space-y-1">
                {board.jobs.slice(0, 4).map((job) => (
                    <div key={job.id} className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1">
                        <div className="flex items-center justify-between gap-1.5">
                            <span className="text-[10px] font-medium text-[color:var(--wf-text)]">{job.type}</span>
                            {job.enemyLevels.length >= 2 && (
                                <WsChip color="text-[color:var(--wf-text-muted)]">{job.enemyLevels[0]}-{job.enemyLevels[job.enemyLevels.length - 1]}</WsChip>
                            )}
                        </div>
                        <div className="text-[9px] text-[color:var(--wf-text-dim)] mt-0.5">
                            {job.rewardPool.slice(0, 2).join(" · ") || "Reward data unavailable"}
                        </div>
                    </div>
                ))}
                {board.jobs.length > 4 && (
                    <div className="text-[9px] text-[color:var(--wf-text-dim)]">+{board.jobs.length - 4} more bounty tiers</div>
                )}
            </div>
        );
    }

    if (data.arbitration) {
        hints["arbitration"] = (
            <div className="mt-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1.5">
                <div className="text-[10px] font-medium text-[color:var(--wf-text)]">{data.arbitration.type}</div>
                <div className="text-[9px] text-[color:var(--wf-text-dim)] mt-0.5">{data.arbitration.node}</div>
                <div className="text-[9px] text-[color:var(--wf-text-dim)]">{data.arbitration.enemy}</div>
            </div>
        );
    }

    const kuvaFlood = data.kuva.find((k) => k.isFlood);
    if (kuvaFlood) {
        hints["kuva_flood"] = (
            <div className="mt-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1.5">
                <div className="text-[10px] font-medium text-[color:var(--wf-text)]">{kuvaFlood.type}</div>
                <div className="text-[9px] text-[color:var(--wf-text-dim)] mt-0.5">{kuvaFlood.node}</div>
            </div>
        );
    }

    const kuvaSiphons = data.kuva.filter((k) => !k.isFlood);
    if (kuvaSiphons.length > 0) {
        hints["kuva_siphons"] = (
            <div className="mt-1.5 space-y-1">
                {kuvaSiphons.slice(0, 4).map((mission, i) => (
                    <div key={i} className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1">
                        <div className="text-[10px] font-medium text-[color:var(--wf-text)]">{mission.type}</div>
                        <div className="text-[9px] text-[color:var(--wf-text-dim)]">{mission.node}</div>
                    </div>
                ))}
                {kuvaSiphons.length > 4 && (
                    <div className="text-[9px] text-[color:var(--wf-text-dim)]">+{kuvaSiphons.length - 4} more siphons</div>
                )}
            </div>
        );
    }

    if (data.voidTrader) {
        const trader = data.voidTrader;
        hints["baro_visit"] = (
            <div className="mt-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1.5">
                <div className="flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-full ${trader.active ? "bg-amber-400" : "bg-[color:var(--wf-text-dim)]"}`} />
                    <span className="text-[10px] font-medium text-[color:var(--wf-text)]">{trader.active ? "Here now" : "Next visit"}</span>
                </div>
                <div className="text-[9px] text-[color:var(--wf-text-dim)] mt-0.5">{trader.location || "Relay"}</div>
                {trader.inventory.length > 0 && (
                    <div className="text-[9px] text-[color:var(--wf-text-dim)]">{trader.inventory.length} items in inventory</div>
                )}
            </div>
        );
    }

    if (data.vaultTrader) {
        const trader = data.vaultTrader;
        hints["varzia_rotation"] = (
            <div className="mt-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1.5">
                <div className="flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-full ${trader.active ? "bg-violet-400" : "bg-[color:var(--wf-text-dim)]"}`} />
                    <span className="text-[10px] font-medium text-[color:var(--wf-text)]">{trader.active ? "Active" : "Inactive"}</span>
                </div>
                <div className="text-[9px] text-[color:var(--wf-text-dim)] mt-0.5">{trader.location || "Maroo's Bazaar"}</div>
                {trader.inventory.length > 0 && (
                    <div className="text-[9px] text-[color:var(--wf-text-dim)]">{trader.inventory.length} items in rotation</div>
                )}
            </div>
        );
    }

    if (data.sentientOutposts?.active && data.sentientOutposts.mission) {
        const outpost = data.sentientOutposts;
        const mission = outpost.mission!;
        hints["sentient_outpost"] = (
            <div className="mt-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1.5">
                <div className="text-[10px] font-medium text-[color:var(--wf-text)]">{mission.type}</div>
                <div className="text-[9px] text-[color:var(--wf-text-dim)] mt-0.5">{mission.node}</div>
                <div className="text-[9px] text-[color:var(--wf-text-dim)]">{mission.faction}</div>
            </div>
        );
    }

    return { inline, expandable };
}
