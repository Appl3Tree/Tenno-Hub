import { canAccessDuviriStarChart, canAccessTauStarChart } from "../pages/starChart/starChartAccess";
import type { WorldStateAlert, WorldStateData } from "./worldStateCache";
import { getWorldStateNodeRegion } from "./worldStateNodeNames";

export function getVisibleWorldStateAlerts(alerts: WorldStateAlert[], completed: Record<string, boolean | undefined>) {
    const canViewTau = canAccessTauStarChart(completed);
    const canViewDuviri = canAccessDuviriStarChart(completed);
    return alerts.filter((alert) =>
        alert.nodeRegion === "tau" ? canViewTau : alert.nodeRegion === "duviri" ? canViewDuviri : true,
    );
}

/** Hide node-bearing activities until the corresponding chart is unlocked. */
export function filterWorldStateNodeContent(data: WorldStateData, completed: Record<string, boolean | undefined>): WorldStateData {
    const tau = canAccessTauStarChart(completed);
    const duviri = canAccessDuviriStarChart(completed);
    if (tau && duviri) return data;
    const allowed = (node: unknown, key?: unknown) => {
        const region = getWorldStateNodeRegion(node, key);
        return region === "tau" ? tau : region === "duviri" ? duviri : true;
    };
    return {
        ...data,
        alerts: getVisibleWorldStateAlerts(data.alerts, completed),
        fissures: data.fissures.filter((entry) => allowed(entry.node, entry.nodeKey)),
        invasions: data.invasions.filter((entry) => allowed(entry.node, entry.nodeKey)),
        events: data.events.filter((entry) => allowed(entry.node) && allowed(entry.victimNode)),
        sortie: data.sortie?.variants.every((entry) => allowed(entry.node)) ? data.sortie : null,
        archonHunt: data.archonHunt?.missions?.every((entry) => allowed(entry.node)) ? data.archonHunt : null,
        archimedeas: data.archimedeas.filter((entry) => entry.variants.every((mission) => allowed(mission.node))),
        syndicateMissions: data.syndicateMissions.filter((entry) => entry.nodes.every((node) => allowed(node))),
        sentientOutposts: data.sentientOutposts?.mission && !allowed(data.sentientOutposts.mission.node) ? null : data.sentientOutposts,
        arbitration: data.arbitration && !allowed(data.arbitration.node) ? null : data.arbitration,
        kuva: data.kuva.filter((entry) => allowed(entry.node)),
        voidTrader: data.voidTrader && !allowed(data.voidTrader.location) ? null : data.voidTrader,
        voidTraders: data.voidTraders.filter((entry) => allowed(entry.location)),
        vaultTrader: data.vaultTrader && !allowed(data.vaultTrader.location) ? null : data.vaultTrader,
        duviriCycle: duviri ? data.duviriCycle : null,
    };
}
