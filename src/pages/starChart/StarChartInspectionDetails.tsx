import { useTrackerStore } from "../../store/store";
import { setPendingModBuilderTarget } from "../../store/starChartNav";
import { ENEMY_PROFILES } from "../../domain/catalog/enemyProfiles";
import type { StarChartActivity } from "../../domain/catalog/starChart/starChartModeMetadata";
import { getTilesetMechanics, getDarkSectorBonuses } from "../../domain/catalog/starChart/tilesetMechanics";
import { getStarChartNodeFactionGuidance } from "../../domain/catalog/starChart/factionGuidance";
import { getFornaxRotation, getFornaxRouteByNodeId } from "../../domain/catalog/starChart/fornaxRotation";
import { getSteelPathEnemyLevels, getSteelPathModifierSummary, STEEL_PATH_CURRENCY_BOOSTS_BY_NODE_ID } from "../../domain/logic/steelPathScaling";
import { PREREQ_REGISTRY, describePrereqCondition } from "../../catalog/prereqs/prereqRegistry";
import type { StarChartLiveActivity } from "../../domain/logic/starChartWorldStateOverlay";
import type { StarChartNode } from "../../domain/models/starChart";
import { StarChartLiveRows } from "./StarChartLiveRows";

const CARD = "space-y-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3";
const MUTED = "text-sm text-[color:var(--wf-text-muted)]";
const LINK = "inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-2";
const PREREQ_LABELS = new Map<string, string>(PREREQ_REGISTRY.map(({ id, label }) => [id, label]));

function formatTilesetLabel(raw: string): string {
    if (!/Tileset$/i.test(raw) && !/[a-z][A-Z]/.test(raw)) return raw;
    return raw
        .replace(/Tileset$/i, "")
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/\bGrineer Ocean\b/i, "Grineer Sealab")
        .replace(/\bOrokin Moon\b/i, "Orokin Moon (Lua)")
        .trim() || raw;
}

function formatSourceLinkLabel(url: string): string {
    try {
        const parsed = new URL(url);
        const host = parsed.hostname.replace(/^www\./, "");
        const slug = decodeURIComponent(parsed.pathname.replace(/\/+$/, "").split("/").at(-1) ?? "").replace(/_/g, " ");
        if (host === "wiki.warframe.com" && slug) return `Warframe Wiki · ${slug}`;
        if (host === "warframe.com" && parsed.pathname.includes("/droptables")) return "Warframe Drop Tables";
        if (host === "warframe.com" && parsed.pathname.includes("/patch-notes") && slug) return `Warframe Patch Notes · ${slug}`;
        return slug ? `${host} · ${slug}` : host;
    } catch {
        return url;
    }
}

function Sources({ evidence }: { evidence: readonly { url: string; verifiedOn?: string }[] }) {
    return <ul className="flex flex-wrap gap-x-3">{evidence.map(({ url, verifiedOn }, index) => <li key={`${url}:${index}`}><a className={LINK} href={url} target="_blank" rel="noreferrer">{formatSourceLinkLabel(url)}{verifiedOn ? ` · ${verifiedOn}` : ""}</a></li>)}</ul>;
}

function ActivityDetails({ activity, prerequisites }: { activity: StarChartActivity; prerequisites: Readonly<Record<string, boolean>> }) {
    return (
        <section className={CARD}>
            <h3 className="font-semibold">How to play</h3>
            {[activity.gameplay].flat().map((line) => <p key={line} className={MUTED}>{line}</p>)}
            <h3 className="font-semibold">Access &amp; launch locations</h3>
            <ul className="space-y-2">{activity.access.map((route) => (
                <li key={route.label} className={MUTED}>
                    <strong className="text-[color:var(--wf-text-strong)]">{route.label}</strong>
                    {route.note && <p>{route.note}</p>}
                    {route.prereqIds?.map((id) => <p key={id}>{PREREQ_LABELS.get(id) ?? id} · {prerequisites[id] ? "Recorded" : "Not recorded in this profile"}</p>)}
                    {route.conditions?.map((condition, index) => <p key={index}>{describePrereqCondition(condition, (id) => PREREQ_LABELS.get(id) ?? id)}</p>)}
                </li>
            ))}</ul>
            <h3 className="font-semibold">Rewards &amp; rotations</h3>
            {[activity.rewards].flat().map((line) => <p key={line} className={MUTED}>{line}</p>)}
            {activity.checkInGame && <p className={MUTED}>{activity.checkInGame}</p>}
            <Sources evidence={activity.evidence} />
        </section>
    );
}

export function StarChartInspectionDetails({ node, activity, related, live, prerequisites, steelPath, now, onActivity }: {
    node?: StarChartNode;
    activity?: StarChartActivity;
    related: readonly StarChartActivity[];
    live: readonly StarChartLiveActivity[];
    prerequisites: Readonly<Record<string, boolean>>;
    steelPath: boolean;
    now: number;
    onActivity: (id: string) => void;
}) {
    const scope = node ? getSteelPathModifierSummary(node) : undefined;
    const levels = node ? getSteelPathEnemyLevels(node, steelPath) : null;
    const profile = node?.faction && ENEMY_PROFILES.find((enemy) => enemy.faction.toLowerCase() === node.faction?.toLowerCase());
    const guide = node && getStarChartNodeFactionGuidance(node);
    const mechanics = node ? getTilesetMechanics(node) : [];
    const dark = node && getDarkSectorBonuses(node.id);
    const route = node ? getFornaxRouteByNodeId(node.id) : undefined;
    const routeActive = route && getFornaxRotation(now).activeSet === route.set;
    const currencyBoost = node && STEEL_PATH_CURRENCY_BOOSTS_BY_NODE_ID[node.id];
    const canConfigure = Boolean(levels && profile && (!steelPath || levels.levelDelta === 100 || levels.levelDelta === 0));
    return <>
        {activity && <ActivityDetails activity={activity} prerequisites={prerequisites} />}
        {route && <section className={CARD}>
            <h3 className="font-semibold">Hub-to-hub route</h3>
            <p className={MUTED}>{route.fromHubName} → {route.toHubName}</p>
            <p className={MUTED}>{routeActive ? "On the Orbiter chart now." : "Not in the current Orbiter set."} Available from Laika at the departure hub.</p>
            <p className={MUTED}>{node?.masteryExp ? `${node.masteryExp} first-clear Mastery XP on this difficulty.` : "No first-clear Mastery XP for this route."}</p>
        </section>}
        {node && node.nodeType !== "hub" && !activity && <section className={CARD}>
            <h3 className="font-semibold">Mission modifiers</h3>
            {node.tileset && <p className={MUTED}>Tileset: {formatTilesetLabel(node.tileset)}</p>}
            {node.masteryExp ? <p className={MUTED}>{node.masteryExp.toLocaleString()} first-clear Mastery XP</p> : null}
            {guide && <>
                {Object.entries(guide.modifiers).length > 0 && <ul className="flex flex-wrap gap-x-3 text-sm" aria-label={`${guide.faction} damage affinities`}>
                    {Object.entries(guide.modifiers).map(([type, value]) => <li key={type} className="capitalize">{type}: {value > 0 ? "+" : ""}{Math.round(value * 100)}%</li>)}
                </ul>}
                {guide.note && <p className={MUTED}>{guide.note}</p>}
            </>}
            {dark && <p className={MUTED}>Dark Sector: {dark.baseCredits.toLocaleString()} base Credits + {dark.bonusCredits.toLocaleString()} bonus · +{dark.resourceDropChancePercent}% resource drop chance · +{dark.killAffinityPercent}% kill Affinity · +{dark.weaponAffinity.percent}% {dark.weaponAffinity.kind} Affinity.</p>}
            {steelPath && scope && (scope.scope === "not_applicable" ? <p className={MUTED}>No Steel Path variant.</p> : <div className={MUTED}>
                <p>+{scope.levelDelta} enemy levels · {scope.healthMultiplier}× Health · {scope.shieldMultiplier}× Shields.</p>
                <p>+{scope.resourceDropChanceBonusPct}% resource drop chance{scope.modDropChanceBonusPct ? ` · +${scope.modDropChanceBonusPct}% mod drop chance` : " · No added mod drop chance"}.</p>
                <p>{scope.steelEssenceRule}</p>
                {scope.notes.map((note) => <p key={note}>{note}</p>)}
                {currencyBoost && <p>{currencyBoost}</p>}
            </div>)}
            {levels && <div>
                <button type="button" className={LINK} onClick={() => {
                    if (canConfigure && profile && node.minEnemyLevel) setPendingModBuilderTarget({ profileId: profile.id, enemyLevel: node.minEnemyLevel, steelPath: steelPath && levels.levelDelta === 100 });
                    useTrackerStore.getState().setActivePage("build_planner");
                }}>{canConfigure ? "Test in Build Planner" : "Open Build Planner"}</button>
                <p className="text-xs text-[color:var(--wf-text-muted)]">{canConfigure && profile ? `Loads ${profile.name} at the low end of this mission’s level band. It is a reference enemy, not a boss or full tileset simulation.` : "No exact reference profile and difficulty preset for this mission. Configure the target manually."}</p>
            </div>}
        </section>}
        {related.length > 0 && <section className={CARD}>
            <h3 className="font-semibold">Activities from this location</h3>
            <ul>{related.map((entry) => <li key={entry.id}><button type="button" className={`${LINK} text-left`} onClick={() => onActivity(entry.id)}>{entry.title}</button></li>)}</ul>
        </section>}
        {mechanics.length > 0 && <details className={CARD}>
            <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Mechanics &amp; farming tips</summary>
            {mechanics.map((entry) => <div key={entry.id} className={MUTED}><strong>{entry.title}</strong><p>{entry.summary}</p><Sources evidence={[entry.evidence]} /></div>)}
        </details>}
        {live.length > 0 && <section className={CARD}><h3 className="font-semibold">Current activities</h3><StarChartLiveRows rows={live} /></section>}
    </>;
}
