import { useEffect, useMemo, useState } from "react";
import { getAllRelics, getRelicByKey, type RelicEntry } from "../../domain/catalog/relicCatalog";
import { RelicRewardName } from "./RelicRewardName";
import { getRelicAvailabilityStatus, type RelicAvailabilityStatus } from "../../domain/catalog/relicAvailability";
import { useWorldStateData } from "../../lib/useWorldStateData";
import { isWorldStateEntryActive } from "../../lib/worldStateCache";
import missionRewardsRaw from "../../../external/warframe-drop-data/raw/missionRewards.json";
import { WorkspaceAction, WorkspaceEmptyState, WorkspacePillButton, WorkspaceSection } from "../../components/workspace/WorkspaceChrome";

type FarmingMode = "coverage" | "total-chance";
interface RelicFarmingProps {
    selectedKeys: Set<string>;
    setSelectedKeys: React.Dispatch<React.SetStateAction<Set<string>>>;
}
interface MissionRow { planet: string; node: string; rotation: string; relic: RelicEntry; chance: number; }

const missionTypes = new Map<string, string>();
const missionDocument = missionRewardsRaw as unknown as { missionRewards?: Record<string, Record<string, { gameMode?: string }>> };
for (const [planet, nodes] of Object.entries(missionDocument.missionRewards ?? {})) {
    for (const [node, data] of Object.entries(nodes)) if (data.gameMode) missionTypes.set(`${planet} / ${node}`, data.gameMode);
}

function parseMission(pathLabel: string) {
    const parts = pathLabel.replace(/^missionRewards\s*\/\s*/, "").split(/\s*\/\s*/);
    return { planet: parts[0] ?? "", node: parts[1] ?? "", rotation: parts[2] ?? "" };
}
function tierClass(tier: string) {
    const colors: Record<string, string> = {
        Lith: "border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]",
        Meso: "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]",
        Neo: "border-[color:var(--wf-accent-primary)]/40 bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]",
        Axi: "border-[color:var(--wf-accent-gold)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-accent-gold)]",
        Requiem: "border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]",
        Omnia: "border-[color:var(--wf-accent-teal)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-accent-teal)]",
    };
    return colors[tier] ?? "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]";
}
function availabilityLabel(status: RelicAvailabilityStatus) {
    return status === "available" ? "Current" : status === "prime_resurgence" ? "Resurgence" : status === "baro" ? "Baro" : status === "vaulted" ? "Vaulted" : status === "retired" ? "Retired" : "Unconfirmed";
}

function RelicPicker({ relics, selectedKeys, setSelectedKeys, availabilityByKey }: {
    relics: RelicEntry[]; selectedKeys: Set<string>; setSelectedKeys: React.Dispatch<React.SetStateAction<Set<string>>>; availabilityByKey: Map<string, RelicAvailabilityStatus>;
}) {
    const [query, setQuery] = useState("");
    const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase();
        return relics.filter((relic) => !needle || relic.displayName.toLowerCase().includes(needle) || relic.rewards.some((reward) => reward.itemName.toLowerCase().includes(needle))).slice(0, 80);
    }, [query, relics]);
    return <div className="space-y-3">
        <div className="flex items-center justify-between gap-2"><div className="text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)]">Top farm nodes</div><span className="text-xs tabular-nums text-[color:var(--wf-text-muted)]">{selectedKeys.size} selected</span></div>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search relics" aria-label="Search relics" className="w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] outline-none focus:border-[color:var(--wf-accent-border)]" />
        <div className="max-h-[28rem] space-y-1 overflow-y-auto pr-1">
            {filtered.map((relic) => {
                const selected = selectedKeys.has(relic.key);
                return <button key={relic.key} type="button" onClick={() => setSelectedKeys((current) => { const next = new Set(current); if (selected) next.delete(relic.key); else next.add(relic.key); return next; })} className={`flex w-full min-w-0 items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-colors ${selected ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-text-strong)]" : "border-transparent text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-subtle)] hover:bg-[color:var(--wf-hover)]"}`}>
                    <span className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[9px] font-bold ${tierClass(relic.tier)}`}>{relic.tier}</span><RelicRewardName relic={relic} className="min-w-0 flex-1 truncate cursor-help" /><span className="shrink-0 text-[10px] text-[color:var(--wf-text-dim)]">{availabilityLabel(availabilityByKey.get(relic.key) ?? "unknown")}</span>
                </button>;
            })}
            {filtered.length === 0 && <WorkspaceEmptyState title="No relics match" description="Try a different relic or reward name." className="py-6" />}
        </div>
    </div>;
}

export default function RelicFarming({ selectedKeys, setSelectedKeys }: RelicFarmingProps) {
    const worldState = useWorldStateData();
    const vaultTrader = worldState?.vaultTrader ?? null;
    const [mode, setMode] = useState<FarmingMode>("coverage");
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 30_000);
        return () => window.clearInterval(timer);
    }, []);
    const relics = useMemo(() => getAllRelics().slice().sort((a, b) => a.displayName.localeCompare(b.displayName)), []);
    const availabilityByKey = useMemo(() => new Map(relics.map((relic) => [relic.key, getRelicAvailabilityStatus(relic.key, relic.isActive, vaultTrader, relic.availabilityUnknown)] as const)), [relics, vaultTrader]);
    const activeFissures = useMemo(
        () => (worldState?.fissures ?? []).filter((entry) => isWorldStateEntryActive(entry, now)).sort((a, b) => a.tierNum - b.tierNum).slice(0, 8),
        [now, worldState],
    );
    const rows = useMemo(() => {
        const byNode = new Map<string, MissionRow[]>();
        for (const key of selectedKeys) {
            const relic = getRelicByKey(key);
            if (!relic) continue;
            for (const mission of relic.missions) {
                const parsed = parseMission(mission.pathLabel);
                const nodeKey = `${parsed.planet} / ${parsed.node}`;
                const current = byNode.get(nodeKey) ?? [];
                current.push({ ...parsed, relic, chance: mission.chance });
                byNode.set(nodeKey, current);
            }
        }
        return [...byNode.entries()].map(([node, missions]) => ({ node, missions, unique: new Set(missions.map((entry) => entry.relic.key)).size, chance: missions.reduce((sum, entry) => sum + entry.chance, 0) })).sort((a, b) => mode === "coverage" ? b.unique - a.unique || b.chance - a.chance : b.chance - a.chance || b.unique - a.unique).slice(0, 20);
    }, [mode, selectedKeys]);
    return <div className="grid min-w-0 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <section className="min-w-0 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3"><RelicPicker relics={relics} selectedKeys={selectedKeys} setSelectedKeys={setSelectedKeys} availabilityByKey={availabilityByKey} /></section>
        <div className="min-w-0 space-y-4">
            {activeFissures.length > 0 && <WorkspaceSection title="Live matching fissures" subtitle="Current World State missions accepting the selected era." bodyClassName="mt-3"><div className="grid min-w-0 gap-2 sm:grid-cols-2 xl:grid-cols-3">{activeFissures.map((fissure) => <div key={fissure.id} className="min-w-0 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3"><div className="flex items-center justify-between gap-2 text-xs font-semibold text-[color:var(--wf-text-strong)]"><span>{fissure.tier}{fissure.isStorm ? " Storm" : ""}</span><span className="font-mono text-[color:var(--wf-text-dim)]">{fissure.eta ?? "active"}</span></div><div className="mt-1 truncate text-[11px] text-[color:var(--wf-text-muted)]">{fissure.node} · {fissure.missionType}</div></div>)}</div></WorkspaceSection>}
            <WorkspaceSection title="Best farm nodes" subtitle={selectedKeys.size ? "Nodes ranked by unique selected relic coverage and combined published chance." : "Select relics to rank nodes that can supply them."} actions={<div className="flex gap-1"><WorkspacePillButton label="Coverage" active={mode === "coverage"} onClick={() => setMode("coverage")} /><WorkspacePillButton label="Total chance" active={mode === "total-chance"} onClick={() => setMode("total-chance")} /></div>}>
                {rows.length === 0 ? <WorkspaceEmptyState title="Top Farm Nodes" description="Choose one or more relics to see mission rotations and drop chances." /> : <div className="space-y-2">{rows.map((row) => <div key={row.node} className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3"><div className="flex min-w-0 items-center justify-between gap-2"><div className="min-w-0 truncate text-sm font-semibold text-[color:var(--wf-text-strong)]">{row.node}</div><span className="shrink-0 rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[10px] font-mono text-[color:var(--wf-accent-text)]">{mode === "coverage" ? `${row.unique} relics` : `${row.chance.toFixed(1)}%`}</span></div><div className="mt-2 space-y-1">{row.missions.slice(0, 8).map((entry, index) => <div key={`${entry.relic.key}-${entry.rotation}-${index}`} className="flex min-w-0 items-center gap-2 text-[11px]"><span className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[9px] font-bold ${tierClass(entry.relic.tier)}`}>{entry.relic.tier}</span><RelicRewardName relic={entry.relic} className="min-w-0 flex-1 truncate cursor-help text-[color:var(--wf-text)]" /><span className="shrink-0 text-[color:var(--wf-text-dim)]">Rot {entry.rotation || "drop"}</span><span className="shrink-0 font-mono text-[color:var(--wf-text-muted)]">{entry.chance.toFixed(1)}%</span></div>)}</div><div className="mt-2 text-[10px] text-[color:var(--wf-text-dim)]">{missionTypes.get(row.node) ?? "Mission reward table"}</div></div>)}</div>}
            </WorkspaceSection>
            {selectedKeys.size > 0 && <WorkspaceAction onClick={() => setSelectedKeys(new Set())}>Clear selected relics</WorkspaceAction>}
        </div>
    </div>;
}
