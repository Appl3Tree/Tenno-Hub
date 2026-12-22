import { useMemo, useState } from "react";
import { InfoHint } from "../../ui/components/InfoHint";
import { SYNTHESIS_TARGETS, SYNTHESIS_TIPS, type SynthesisTarget } from "../../../external/steam-guide/synthesisTargets";
import { CatalogThumb } from "../media/CatalogThumb";

type FactionFilter = "All" | "Grineer" | "Corpus" | "Infested" | "Orokin";
const FACTIONS: FactionFilter[] = ["All", "Grineer", "Corpus", "Infested", "Orokin"];

function normalize(value: string): string {
    return value.toLowerCase().replace(/[^a-z0-9\s]/g, "");
}

function badgeClass(faction: string): string {
    if (faction === "Grineer") return "rounded-full border border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] px-2 py-0.5 text-[10px] font-semibold text-[color:var(--wf-danger)]";
    if (faction === "Corpus") return "rounded-full border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] px-2 py-0.5 text-[10px] font-semibold text-[color:var(--wf-info)]";
    if (faction === "Infested") return "rounded-full border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] px-2 py-0.5 text-[10px] font-semibold text-[color:var(--wf-success)]";
    if (faction === "Orokin") return "rounded-full border border-[color:var(--wf-accent-gold)]/40 bg-[color:var(--wf-warning-soft)] px-2 py-0.5 text-[10px] font-semibold text-[color:var(--wf-accent-gold)]";
    return "rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[color:var(--wf-accent-text)]";
}

function TargetCard({ target, expanded, onToggle }: { target: SynthesisTarget; expanded: boolean; onToggle: () => void }) {
    return <article className={`overflow-hidden rounded-2xl border ${expanded ? "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-strong)]" : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]"}`}>
        <button type="button" onClick={onToggle} className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left"><CatalogThumb entityKind="enemy" name={target.name} size="sm" /><span className="min-w-0 flex-1 truncate text-sm font-semibold text-[color:var(--wf-text-strong)]">{target.name}</span><span className={badgeClass(target.faction)}>{target.faction}</span>{target.isResearch ? <span className="rounded-full border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] px-2 py-0.5 text-[10px] text-[color:var(--wf-warning)]">Research</span> : null}<span className="text-xs text-[color:var(--wf-text-dim)]">{target.locations.length} nodes</span></button>
        {expanded ? <div className="space-y-3 border-t border-[color:var(--wf-border-subtle)] p-3">{target.tips ? <p className="rounded-xl border border-[color:var(--wf-warning)]/30 bg-[color:var(--wf-warning-soft)] px-3 py-2 text-xs text-[color:var(--wf-warning)]">{target.tips}</p> : null}<div className="overflow-x-auto"><table className="w-full min-w-[430px] text-xs"><thead><tr className="border-b border-[color:var(--wf-border-subtle)] text-left text-[color:var(--wf-text-dim)]"><th className="px-2 py-1.5">Planet</th><th className="px-2 py-1.5">Node</th><th className="px-2 py-1.5">Type</th><th className="px-2 py-1.5">Level</th></tr></thead><tbody>{target.locations.map((location, index) => <tr key={`${location.mission}-${index}`} className="border-b border-[color:var(--wf-border-subtle)]/50"><td className="px-2 py-1.5 font-semibold text-[color:var(--wf-text)]">{location.planet}</td><td className="px-2 py-1.5 text-[color:var(--wf-text)]">{location.mission}</td><td className="px-2 py-1.5 text-[color:var(--wf-text-muted)]">{location.missionType}</td><td className="px-2 py-1.5 font-mono text-[color:var(--wf-text-muted)]">{location.level}</td></tr>)}</tbody></table></div></div> : null}
    </article>;
}

export function SynthesisTargetsPanel() {
    const [search, setSearch] = useState("");
    const [faction, setFaction] = useState<FactionFilter>("All");
    const [researchOnly, setResearchOnly] = useState(false);
    const [expanded, setExpanded] = useState<string | null>(null);
    const [tab, setTab] = useState<"targets" | "tips" | "howto">("targets");
    const filtered = useMemo(() => {
        const query = normalize(search);
        return SYNTHESIS_TARGETS.filter((target) => (faction === "All" || target.faction === faction) && (!researchOnly || target.isResearch) && (!query || normalize(`${target.name} ${target.faction} ${target.locations.map((location) => `${location.planet} ${location.mission}`).join(" ")}`).includes(query)));
    }, [faction, researchOnly, search]);
    return <div className="space-y-3"><div className="flex flex-wrap gap-1">{(["targets", "tips", "howto"] as const).map((value) => <button key={value} type="button" className={value === tab ? "rounded-xl bg-[color:var(--wf-selection)] px-3 py-2 text-xs font-semibold text-[color:var(--wf-selection-text)]" : "rounded-xl px-3 py-2 text-xs text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)]"} onClick={() => setTab(value)}>{value === "targets" ? `Targets (${SYNTHESIS_TARGETS.length})` : value === "tips" ? "Warframe Tips" : "Before you queue"}</button>)}</div>{tab === "targets" ? <><div className="space-y-2 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3"><input className="min-h-10 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 text-sm text-[color:var(--wf-text-strong)]" value={search} onChange={(event) => { setSearch(event.target.value); setExpanded(null); }} placeholder="Search targets, planets, or nodes…" aria-label="Search synthesis targets" /><div className="flex flex-wrap gap-1">{FACTIONS.map((value) => <button key={value} type="button" className={value === faction ? "rounded-lg bg-[color:var(--wf-selection)] px-2 py-1 text-xs text-[color:var(--wf-selection-text)]" : "rounded-lg px-2 py-1 text-xs text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)]"} onClick={() => setFaction(value)}>{value}</button>)}<button type="button" className={researchOnly ? "rounded-lg bg-[color:var(--wf-warning-soft)] px-2 py-1 text-xs text-[color:var(--wf-warning)]" : "rounded-lg px-2 py-1 text-xs text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)]"} onClick={() => setResearchOnly((value) => !value)}>Research only</button></div><span className="text-xs text-[color:var(--wf-text-dim)]">{filtered.length} shown</span></div><div className="space-y-2">{filtered.map((target) => <TargetCard key={target.name} target={target} expanded={expanded === target.name} onToggle={() => setExpanded(expanded === target.name ? null : target.name)} />)}</div></> : tab === "tips" ? <div className="space-y-3"><div className="text-xs text-[color:var(--wf-text-muted)]">Abilities that slow or suspend synthesis targets for easier scanning. <InfoHint label="About Kinetic Siphon Traps">Kinetic Siphon Traps can suspend a target briefly while you scan.</InfoHint></div>{SYNTHESIS_TIPS.map((tip) => <div key={`${tip.warframe}-${tip.ability}`} className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3 text-xs"><strong className="text-[color:var(--wf-text)]">{tip.warframe} · {tip.ability}</strong><p className="mt-1 text-[color:var(--wf-text-muted)]">{tip.effect}</p></div>)}</div> : <div className="space-y-3 text-sm text-[color:var(--wf-text-muted)]">{["Pick up a task from Simaris in a Relay.", "Equip Synthesis Scanners in your Gear Wheel.", "Run a listed node and follow the target trail.", "Scan every glowing point without killing the target."].map((step, index) => <div key={step} className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[color:var(--wf-info-soft)] text-xs font-bold text-[color:var(--wf-info)]">{index + 1}</span><span>{step}</span></div>)}</div>}</div>;
}

export default function SimarisSynthesisModal({ open, onClose }: { open: boolean; onClose: () => void }) {
    if (!open) return null;
    return <div className="fixed inset-0 z-50 flex items-end justify-center bg-[color:var(--wf-backdrop)] p-3 lg:items-center"><div className="wf-dialog max-h-[92dvh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[color:var(--wf-border-strong)] p-4"><div className="mb-3 flex items-center justify-between"><h2 className="text-base font-semibold text-[color:var(--wf-text-strong)]">Cephalon Simaris</h2><button type="button" className="min-h-11 min-w-11 rounded-xl border border-[color:var(--wf-border-subtle)]" onClick={onClose} aria-label="Close synthesis targets">×</button></div><SynthesisTargetsPanel /></div></div>;
}
