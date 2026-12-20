import { PR } from "../domain/ids/prereqIds";
import { canAccessDuviriStarChart, canAccessTauStarChart } from "../pages/starChart/starChartAccess";
import type { WorldStateAlert, WorldStateData } from "./worldStateCache";
import { getWorldStateNodeRegion } from "./worldStateNodeNames";

export function getVisibleWorldStateAlerts(
    alerts: WorldStateAlert[],
    completed: Record<string, boolean | undefined>,
    spoilerProtection = true,
) {
    if (!spoilerProtection) return alerts;
    const canViewTau = canAccessTauStarChart(completed, spoilerProtection);
    const canViewDuviri = canAccessDuviriStarChart(completed, spoilerProtection);
    return alerts.filter((alert) =>
        alert.nodeRegion === "tau" ? canViewTau : alert.nodeRegion === "duviri" ? canViewDuviri : true,
    );
}

/** Hide node-bearing and story-gated activities until unlocked when spoiler protection is enabled. */
export function filterWorldStateNodeContent(
    data: WorldStateData,
    completed: Record<string, boolean | undefined>,
    spoilerProtection = true,
): WorldStateData {
    if (!spoilerProtection) return data;
    const tau = canAccessTauStarChart(completed, spoilerProtection);
    const duviri = canAccessDuviriStarChart(completed, spoilerProtection);
    const zariman = !!completed[PR.ANGELS_ZARIMAN];
    const whispers = !!completed[PR.WHISPERS_WALL];
    const hex = !!completed[PR.THE_HEX];
    const needsZarimanGate = !zariman && Boolean(data.zarimanCycle);
    const needsWhispersGate = !whispers && data.archimedeas.some((entry) => entry.tag === "CT_LAB");
    const needsHexGate = !hex && (
        Boolean(data.calendar) ||
        Boolean(data.faceoffBonus) ||
        data.archimedeas.some((entry) => entry.tag === "CT_HEX")
    );
    if (tau && duviri && !needsZarimanGate && !needsWhispersGate && !needsHexGate) return data;
    const allowed = (node: unknown, key?: unknown) => {
        const region = getWorldStateNodeRegion(node, key);
        return region === "tau" ? tau : region === "duviri" ? duviri : true;
    };
    return {
        ...data,
        alerts: getVisibleWorldStateAlerts(data.alerts, completed, spoilerProtection),
        fissures: data.fissures.filter((entry) => allowed(entry.node, entry.nodeKey)),
        invasions: data.invasions.filter((entry) => allowed(entry.node, entry.nodeKey)),
        events: data.events.filter((entry) => allowed(entry.node) && allowed(entry.victimNode)),
        sortie: data.sortie?.variants.every((entry) => allowed(entry.node)) ? data.sortie : null,
        archonHunt: data.archonHunt?.missions?.every((entry) => allowed(entry.node)) ? data.archonHunt : null,
        archimedeas: data.archimedeas.filter((entry) => {
            if (entry.tag === "CT_LAB" && !whispers) return false;
            if (entry.tag === "CT_HEX" && !hex) return false;
            return entry.variants.every((mission) => allowed(mission.node));
        }),
        syndicateMissions: data.syndicateMissions.filter((entry) => entry.nodes.every((node) => allowed(node))),
        sentientOutposts: data.sentientOutposts?.mission && !allowed(data.sentientOutposts.mission.node) ? null : data.sentientOutposts,
        arbitration: data.arbitration && !allowed(data.arbitration.node) ? null : data.arbitration,
        kuva: data.kuva.filter((entry) => allowed(entry.node)),
        voidTrader: data.voidTrader && !allowed(data.voidTrader.location) ? null : data.voidTrader,
        voidTraders: data.voidTraders.filter((entry) => allowed(entry.location)),
        vaultTrader: data.vaultTrader && !allowed(data.vaultTrader.location) ? null : data.vaultTrader,
        duviriCycle: duviri ? data.duviriCycle : null,
        zarimanCycle: zariman ? data.zarimanCycle : null,
        calendar: hex ? data.calendar : null,
        faceoffBonus: hex ? data.faceoffBonus : null,
    };
}
