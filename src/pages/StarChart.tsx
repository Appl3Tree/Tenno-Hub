import { useCallback, useDeferredValue, useEffect, useEffectEvent, useMemo, useState, useSyncExternalStore } from "react";
import type { ChangeEvent } from "react";
import { parseRouteHash } from "../app/routeHash";
import { WorkspaceAction, WorkspaceSection, WorkspaceSegmented, WorkspaceSegmentedButton } from "../components/workspace/WorkspaceChrome";
import { getCanonicalCatalogId } from "../domain/catalog/catalogIdentity";
import { STAR_CHART_REALMS, getStarChartRealm, type StarChartRealm, type StarChartRealmRoute } from "../domain/catalog/starChart/starChartRealms";
import { STAR_CHART_ACTIVITIES, isStarChartActivityVisible, type StarChartActivity } from "../domain/catalog/starChart/starChartModeMetadata";
import { getRegionResourceProfile } from "../domain/catalog/starChart/regionResources";
import { buildStarChartWorldStateOverlay, filterStarChartLiveActivities, STAR_CHART_LIVE_ACTIVITY_LABELS, STAR_CHART_LIVE_FEED_LIMITS, type StarChartLiveActivity, type StarChartLiveActivityKind } from "../domain/logic/starChartWorldStateOverlay";
import { buildStarChartSearchIndex, isEndlessStarChartMission, normalizeStarChartQuery, searchStarChart, type StarChartSearchRecord } from "../domain/logic/starChartSearchIndex";
import { summarizeStarChartProgress } from "../domain/logic/starChartMastery";
import { isSteelPathUnlockedFromNodeCompletion } from "../domain/logic/starChartProgression";
import { getOwnedCountForGoal } from "../domain/goals/catalogGoals";
import { PR } from "../domain/ids/prereqIds";
import { EXPECTED_DESCENDIA_FLOOR_COUNT } from "../domain/worldState/descendiaData";
import { useFarmingPlannerPreferences } from "../lib/farmingPlannerPreferences";
import { useWorldStateNow } from "../lib/useWorldStateData";
import { getWorldStateSnapshot, subscribeWorldState } from "../lib/worldStateCache";
import { WORLD_STATE_MAX_AGE_MS } from "../lib/worldStateFreshness";
import { filterWorldStateNodeContent } from "../lib/worldStateVisibility";
import { buildStarChartHash, getPendingStarChartNodeId, parseStarChartHash, type StarChartBrowseState, type StarChartInspection, type StarChartView } from "../store/starChartNav";
import { useTrackerStore } from "../store/store";
import SpoilerVeil from "./handbook/SpoilerVeil";
import { canRevealStarChartLocation, canRevealStarChartRealm } from "./starChart/starChartAccess";
import { chartGroups, chartGroupsByKey, chartGroupsByNode, chartNodes, chartPlanets, resolveStarChartLiveLocation } from "./starChart/starChartLocations";
import { MANUAL_POS, mapScalePos, isInMainMap, buildTabSpecRaw, type ViewBox } from "./starChart/starChartMapData";
import { buildSourceToItemsIndex } from "./starChart/starChartUtils";
import { StarChartModal } from "./starChart/StarChartModal";
import StarChartMap from "./starChart/StarChartMap";
import { StarChartInspector } from "./starChart/StarChartInspector";
import { getActivityOwnableRewardIds } from "./starChart/starChartRewardLoot";
import { StarChartProximaView } from "./starChart/StarChartProximaView";
import { StarChartTauView } from "./starChart/StarChartTauView";
import { StarChartDuviriView } from "./starChart/StarChartDuviriView";
import { StarChartHollvaniaView } from "./starChart/StarChartHollvaniaView";
import { StarChartDarkRefractoryView } from "./starChart/StarChartDarkRefractoryView";
import { StarChartModesView } from "./starChart/StarChartModesView";
import { summarizeActivityDropProgress, type ActivityDropProgress } from "./starChart/starChartRewardStatus";
import {
    ACTIVITY_REALM_LABELS,
    getActivityCategoryLabel,
    getActivityDisplayRealm,
    matchLiveRowsToActivities,
} from "./starChart/starChartModeDirectory";
import { StarChartListView, type StarChartListRegion } from "./starChart/StarChartListView";
import { StarChartInspectionDetails } from "./starChart/StarChartInspectionDetails";
import { useStarChartProgress } from "./starChart/useStarChartProgress";

const INITIAL_VIEW: Record<StarChartRealm, ViewBox> = {
    origin: { x: -102, y: -104, w: 292, h: 292 },
    proxima: { x: -95, y: -60, w: 301, h: 185 },
    tau: { x: -91, y: 78, w: 264, h: 130 },
    duviri: { x: -102, y: -104, w: 292, h: 292 },
    hollvania: { x: -102, y: -104, w: 292, h: 292 },
    "dark-refractory": { x: -102, y: -104, w: 292, h: 292 },
};
const STORY_MILESTONE: Partial<Record<StarChartRealm, string>> = {
    duviri: "The Duviri Paradox", hollvania: "The Hex", "dark-refractory": "The Old Peace", tau: "Tau",
};
const SECRET_NODE_ID = "node:mr/dark-refractory-deimos/the-guilty";
const SECRET_INSPECTION: StarChartInspection = { kind: "node", id: SECRET_NODE_ID };
const ISLEWEAVER_NODE_ID = "node:duviri/isleweaver";
const EMPTY_BADGES: ReadonlyMap<string, readonly string[]> = new Map();
const EMPTY_LIVE_ROWS: readonly StarChartLiveActivity[] = [];
const EMPTY_WANTED: ReadonlySet<string> = new Set();
const STAR_CHART_OVERLAY_INTERVAL_MS = 30_000;
const REVEAL_KEY = "tnh.starChart.reveal";

function getSessionPreference(key: string): boolean {
    try { return sessionStorage.getItem(key) === "1"; } catch { return false; }
}
function setSessionPreference(key: string, enabled: boolean) {
    try { sessionStorage.setItem(key, enabled ? "1" : "0"); } catch { /* Session UI still works without storage. */ }
}

function mapRealm({ realm }: StarChartBrowseState): StarChartRealm {
    return realm && realm !== "activities" ? realm : "origin";
}

function mapFocus(id: string | null, realm: StarChartRealm): ViewBox {
    const position = id && MANUAL_POS[id];
    if (!position) return INITIAL_VIEW[realm];
    const { x, y } = mapScalePos(position);
    return { x: x - 18, y: y - 18, w: 36, h: 36 };
}

function mapInspectionPlanet({ view, realm, inspection }: StarChartBrowseState): string | null {
    if (view !== "map" || !inspection || inspection.kind === "activity") return null;
    const id = inspection.kind === "planet" ? inspection.id : chartGroupsByNode.get(inspection.id)?.planetId;
    return id && getStarChartRealm(id) === (realm ?? "origin") ? id : null;
}

function writeBrowseHash(state: StarChartBrowseState, canSeeDarkRefractory: boolean, mode: "push" | "replace") {
    const route = parseRouteHash(window.location.hash);
    if (route?.page !== "starchart") return;
    // Descendia owns its public floor handoff independently of the chart controls.
    const floor = canSeeDarkRefractory ? Number(route.params.get("floor")) : 0;
    const next = buildStarChartHash(state, Number.isInteger(floor) && floor >= 1 && floor <= EXPECTED_DESCENDIA_FLOOR_COUNT ? String(floor) : null);
    if (window.location.hash === next) return;
    if (mode === "push") window.history.pushState(window.history.state, "", next);
    else window.history.replaceState(window.history.state, "", next);
}

function* searchRecords(
    groups: readonly (typeof chartGroups)[number][],
    activities: readonly StarChartActivity[],
    nodesToItems: Map<string, readonly string[]>,
    steelPath: boolean,
): Iterable<StarChartSearchRecord> {
    const bySource = buildSourceToItemsIndex();
    for (const group of groups) {
        const node = chartNodes.get(group.baseNodeId);
        const planet = chartPlanets.get(group.planetId);
        if (!node || !planet) continue;
        const { items } = buildTabSpecRaw({ group, kind: "all", sourceToItemsIndex: bySource, steelPathMode: steelPath });
        nodesToItems.set(node.id, items.map((item) => item.catalogId));
        const resources = getRegionResourceProfile(planet.id, node.id);
        yield { id: node.id, name: group.displayName, region: planet.name, missionType: node.missionType, faction: node.faction,
            aliases: node.sourceName ? [node.sourceName] : undefined,
            items: items.map((item) => item.name), resources: [...resources.ambient, ...resources.conditional].map((resource) => resource.name),
            endless: isEndlessStarChartMission(node.missionType) };
    }
    for (const activity of activities) {
        const items = activity.sourceIds.flatMap((id) => bySource[id] ?? []);
        nodesToItems.set(activity.id, items.map((item) => item.catalogId));
        const linkedNode = activity.nodeId ? chartNodes.get(activity.nodeId) : undefined;
        yield {
            id: activity.id,
            name: activity.title,
            region: [ACTIVITY_REALM_LABELS[getActivityDisplayRealm(activity)], ...activity.hostPlanetIds.map((id) => chartPlanets.get(id)?.name)].filter(Boolean).join(" "),
            missionType: `${activity.category} ${getActivityCategoryLabel(activity.category)}`,
            aliases: [activity.gameplay, activity.rewards, linkedNode?.missionType].filter((v): v is string => Boolean(v)),
            items: items.map((item) => item.name),
            endless: isEndlessActivity(activity),
        };
    }
}

function isEndlessActivity(activity: StarChartActivity) {
    return isEndlessStarChartMission(activity.title) || isEndlessStarChartMission(activity.nodeId ? chartNodes.get(activity.nodeId)?.missionType : undefined);
}

function* metadataSearchEntries(groups: readonly (typeof chartGroups)[number][], activities: readonly StarChartActivity[]) {
    for (const { baseNodeId: id } of groups) yield { id, text: "", endless: isEndlessStarChartMission(chartNodes.get(id)?.missionType) };
    for (const activity of activities) yield { id: activity.id, text: "", endless: isEndlessActivity(activity) };
}

function buildBadges(rows: readonly StarChartLiveActivity[], key: "nodeId" | "planetId", includeLocation = false) {
    const badges = new Map<string, string[]>();
    for (const row of rows) {
        const id = row[key];
        if (!id) continue;
        const values = badges.get(id) ?? [];
        const label = includeLocation ? [row.label, STAR_CHART_LIVE_ACTIVITY_LABELS[row.kind], row.missionType, row.tier, row.details].filter(Boolean).join(" ") : STAR_CHART_LIVE_ACTIVITY_LABELS[row.kind];
        if (!values.includes(label)) values.push(label);
        badges.set(id, values);
    }
    return badges;
}

function addNodeBadgeAliases(nodeBadges: ReadonlyMap<string, readonly string[]>, planetBadges: ReadonlyMap<string, readonly string[]>) {
    const result = new Map(nodeBadges);
    for (const group of chartGroups) {
        const labels = planetBadges.get(group.planetId);
        if (labels?.length && !result.has(group.baseNodeId) && group.nodeType === "hub") result.set(group.baseNodeId, labels);
    }
    return result;
}

export default function StarChart() {
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const [reveal, setReveal] = useState(() => getSessionPreference(REVEAL_KEY));
    const protection = spoilerProtection && !reveal;
    const [defaultView] = useState<StarChartView>(() => globalThis.matchMedia?.("(max-width: 639px)").matches ? "list" : "map");
    const [browse, setBrowse] = useState(() => parseStarChartHash(globalThis.location?.hash ?? "", defaultView)
        ?? parseStarChartHash("#/star-chart", defaultView)!);
    const { view, steelPath, endlessOnly, incompleteOnly, wantedOnly, liveOnly } = browse;
    const realm = mapRealm(browse);
    const [localSecretOpen, setLocalSecretOpen] = useState(false);
    const [modal, setModal] = useState(false);
    const [pending, setPending] = useState<string | null>(null);
    const [query, setQuery] = useState("");
    const [searchIdle, setSearchIdle] = useState(false);
    const [showLive, setShowLive] = useState(true);
    const [disabledKinds, setDisabledKinds] = useState<ReadonlySet<StarChartLiveActivityKind>>(() => new Set());
    const searchQuery = useDeferredValue(query);
    const { prerequisites, normal, sp, completed, progress, inventoryCounts } = useStarChartProgress(steelPath);
    const inventory = useTrackerStore((store) => store.state.inventory);
    const mastery = useTrackerStore((store) => store.state.mastery);
    const goals = useTrackerStore((store) => store.state.goals);
    const realmVisible = canRevealStarChartRealm(realm, prerequisites, protection);
    const canSeeDarkRefractory = canRevealStarChartRealm("dark-refractory", prerequisites, protection);
    const canInspectSecretInDark = view === "map" && realm === "dark-refractory" && canSeeDarkRefractory;

    const snapshot = useSyncExternalStore(subscribeWorldState, getWorldStateSnapshot, getWorldStateSnapshot);
    // This clock is for membership/expiry of overlays, not countdown labels.
    const now = useWorldStateNow(STAR_CHART_OVERLAY_INTERVAL_MS);
    const observedAt = Date.parse(snapshot.data?.apiTimestamp ?? "");
    const isFresh = snapshot.fetchedAt !== null && Number.isFinite(observedAt)
        && now - observedAt <= WORLD_STATE_MAX_AGE_MS && now - snapshot.fetchedAt <= WORLD_STATE_MAX_AGE_MS;
    const freshData = isFresh ? snapshot.data : null;
    const data = useMemo(() => freshData ? filterWorldStateNodeContent(freshData, prerequisites, protection) : null, [freshData, prerequisites, protection]);

    const canSeePlanet = useCallback((id: string) => canRevealStarChartLocation(id, prerequisites, protection), [prerequisites, protection]);
    const visibleGroups = useMemo(() => chartGroups.filter((group) => canSeePlanet(group.planetId)
        && (!spoilerProtection || group.baseNodeId !== SECRET_NODE_ID)
        && (!protection || group.baseNodeId !== ISLEWEAVER_NODE_ID || prerequisites[PR.THE_HEX])), [canSeePlanet, prerequisites, protection, spoilerProtection]);
    const visibleById = useMemo(() => new Map(visibleGroups.map((group) => [group.baseNodeId, group] as const)), [visibleGroups]);
    const visibleActivities = useMemo(() => STAR_CHART_ACTIVITIES.filter((activity) =>
        isStarChartActivityVisible(activity, prerequisites, protection) && (!activity.nodeId || visibleById.has(activity.nodeId))
        && (activity.hostPlanetIds.length === 0 || activity.hostPlanetIds.some(canSeePlanet))), [canSeePlanet, prerequisites, protection, visibleById]);
    const activitiesById = useMemo(() => new Map<string, StarChartActivity>(visibleActivities.map((activity) => [activity.id, activity])), [visibleActivities]);

    const activeRows = useMemo(() => data ? filterStarChartLiveActivities(buildStarChartWorldStateOverlay(data, now, resolveStarChartLiveLocation), { steelPath })
        .filter((row) => (!row.planetId || canSeePlanet(row.planetId)) && (!row.nodeId || visibleById.has(row.nodeId))
            && (!protection || row.kind !== "descendia" || prerequisites[PR.THE_OLD_PEACE])) : EMPTY_LIVE_ROWS,
    [canSeePlanet, data, now, prerequisites, protection, steelPath, visibleById]);
    const filteredLive = useMemo(() => disabledKinds.size ? activeRows.filter((row) => !disabledKinds.has(row.kind)) : activeRows, [activeRows, disabledKinds]);
    const nodeBadges = useMemo(() => showLive && filteredLive.length ? buildBadges(filteredLive, "nodeId") : EMPTY_BADGES, [filteredLive, showLive]);
    const planetBadges = useMemo(() => showLive && filteredLive.length ? buildBadges(filteredLive, "planetId") : EMPTY_BADGES, [filteredLive, showLive]);
    const liveByActivityId = useMemo(() => matchLiveRowsToActivities(visibleActivities, filteredLive), [filteredLive, visibleActivities]);
    const hasQuery = Boolean(searchQuery.trim());
    const needsLiveSearch = hasQuery || liveOnly;
    const liveSearch = useMemo(() => {
        if (!needsLiveSearch || !filteredLive.length) return EMPTY_BADGES;
        const result = addNodeBadgeAliases(buildBadges(filteredLive, "nodeId", true), buildBadges(filteredLive, "planetId", true));
        for (const [activityId, rows] of liveByActivityId) {
            result.set(activityId, rows.map((row) => [row.label, STAR_CHART_LIVE_ACTIVITY_LABELS[row.kind], row.location, row.details].filter(Boolean).join(" ")));
        }
        return result;
    }, [filteredLive, liveByActivityId, needsLiveSearch]);
    const planetNames = useMemo(() => new Map([...chartPlanets.values()].map((planet) => [planet.id, planet.name] as const)), []);

    useEffect(() => {
        const ready = () => setSearchIdle(true);
        if (typeof window.requestIdleCallback === "function") {
            const id = window.requestIdleCallback(ready);
            return () => window.cancelIdleCallback(id);
        }
        const id = window.setTimeout(ready, 1_500);
        return () => window.clearTimeout(id);
    }, []);
    const detailedSearch = searchIdle || hasQuery || wantedOnly;
    const farmingIndex = useMemo(() => {
        if (!detailedSearch) return undefined;
        const itemIds = new Map<string, readonly string[]>();
        return { itemIds, entries: buildStarChartSearchIndex(searchRecords(visibleGroups, visibleActivities, itemIds, steelPath)) };
    }, [detailedSearch, visibleGroups, visibleActivities, steelPath]);
    const inActivitiesView = view === "activities";
    const activityItemIds = useMemo(() => {
        if (!inActivitiesView) return undefined;
        if (farmingIndex) return farmingIndex.itemIds;
        const bySource = buildSourceToItemsIndex();
        return new Map(visibleActivities.map((activity) => [activity.id, activity.sourceIds.flatMap((id) => (bySource[id] ?? []).map((item) => item.catalogId))]));
    }, [farmingIndex, inActivitiesView, visibleActivities]);
    const wantedItemIds = wantedOnly ? farmingIndex?.itemIds : activityItemIds;
    const wanted = useMemo(() => {
        if (!wantedItemIds || !goals?.length) return EMPTY_WANTED;
        const ids = new Set(goals.filter((goal) => goal.isActive !== false && goal.catalogId
            && (goal.qty ?? 1) > getOwnedCountForGoal(goal, inventory ?? { counts: inventoryCounts })).map((goal) => getCanonicalCatalogId(goal.catalogId)));
        if (!ids.size) return EMPTY_WANTED;
        const matches = new Set<string>();
        for (const [id, items] of wantedItemIds) if (items.some((item) => ids.has(getCanonicalCatalogId(item)))) matches.add(id);
        return matches;
    }, [goals, inventory, inventoryCounts, wantedItemIds]);
    const activityRewardIds = useMemo(() => {
        if (!inActivitiesView) return undefined;
        const map = new Map<string, readonly string[]>();
        for (const activity of visibleActivities) {
            if (!activity.sourceIds.length) continue;
            map.set(activity.id, getActivityOwnableRewardIds(activity.sourceIds, steelPath));
        }
        return map;
    }, [inActivitiesView, steelPath, visibleActivities]);
    const dropProgressByActivityId = useMemo(() => {
        if (!inventory || !activityRewardIds) return undefined;
        const map = new Map<string, ActivityDropProgress>();
        for (const activity of visibleActivities) {
            const ids = activityRewardIds.get(activity.id);
            if (ids?.length) map.set(activity.id, summarizeActivityDropProgress(ids, inventory, mastery));
        }
        return map;
    }, [activityRewardIds, inventory, mastery, visibleActivities]);
    const effectiveIncompleteOnly = view !== "activities" && incompleteOnly;
    const hasSearch = hasQuery || endlessOnly || effectiveIncompleteOnly || wantedOnly || liveOnly;
    const matches = useMemo(() => {
        if (!hasSearch) return undefined;
        const tracked = effectiveIncompleteOnly ? Object.fromEntries([...progress].filter(([, status]) => status.tracked).map(([id, status]) => [id, status.done])) : undefined;
        return searchStarChart(farmingIndex?.entries ?? metadataSearchEntries(visibleGroups, visibleActivities),
            { query: searchQuery, endlessOnly, incompleteOnly: effectiveIncompleteOnly, wantedOnly, liveOnly }, { complete: tracked, wanted, live: liveSearch });
    }, [effectiveIncompleteOnly, endlessOnly, farmingIndex, hasSearch, liveOnly, liveSearch, progress, searchQuery, visibleActivities, visibleGroups, wanted, wantedOnly]);

    const listRealm = browse.realm ?? "all";
    const listRegions = useMemo(() => {
        if (view !== "list") return [];
        const regions = new Map<string, StarChartListRegion>();
        for (const group of visibleGroups) {
            if (listRealm !== "all" && getStarChartRealm(group.planetId) !== listRealm) continue;
            const planet = chartPlanets.get(group.planetId);
            if (!planet) continue;
            const region = regions.get(planet.id) ?? { planet, groups: [] as NodeGroupArray, total: 0, done: 0 };
            const status = progress.get(group.baseNodeId);
            if (status?.tracked) { region.total++; if (status.done) region.done++; }
            if (!matches || matches.has(group.baseNodeId)) (region.groups as NodeGroupArray).push(group);
            regions.set(planet.id, region);
        }
        return [...regions.values()].filter((region) => region.groups.length > 0).sort((a, b) => a.planet.sortOrder - b.planet.sortOrder);
    }, [listRealm, matches, progress, view, visibleGroups]);
    const visibleNodes = useMemo(() => visibleGroups.flatMap(({ baseNodeId }) => {
        const node = chartNodes.get(baseNodeId);
        return node ? [node] : [];
    }), [visibleGroups]);
    const normalSummary = useMemo(() => summarizeStarChartProgress(visibleNodes, normal, false), [visibleNodes, normal]);
    const spSummary = useMemo(() => summarizeStarChartProgress(visibleNodes, sp, true), [visibleNodes, sp]);
    const mapPlanets = useCallback((planet: Parameters<typeof isInMainMap>[0]) => canSeePlanet(planet.id)
        && (realm === "origin" ? isInMainMap(planet) : getStarChartRealm(planet.id) === realm), [canSeePlanet, realm]);

    const sanitizeBrowse = useCallback((state: StarChartBrowseState): StarChartBrowseState => {
        const requestedRealm = state.realm;
        const safeRealm = requestedRealm && ((requestedRealm === "activities" && state.view !== "list")
            || (requestedRealm !== "activities" && state.view === "list" && !canRevealStarChartRealm(requestedRealm, prerequisites, protection))) ? null : requestedRealm;
        let selection = state.inspection;
        if (selection?.kind === "node") {
            const group = visibleById.get(selection.id) ?? chartGroupsByNode.get(selection.id);
            const baseId = group?.baseNodeId;
            if (!baseId || !visibleById.has(baseId)) selection = null;
            else if (baseId !== selection.id) selection = { kind: "node", id: baseId };
        } else if (selection?.kind === "planet" && !(chartPlanets.has(selection.id) && canSeePlanet(selection.id))) selection = null;
        else if (selection?.kind === "activity" && !activitiesById.has(selection.id)) selection = null;
        return selection !== state.inspection || safeRealm !== requestedRealm ? { ...state, realm: safeRealm, inspection: selection } : state;
    }, [activitiesById, canSeePlanet, prerequisites, protection, visibleById]);
    const safeBrowse = useMemo(() => sanitizeBrowse(browse), [browse, sanitizeBrowse]);
    // Revoke a concealed selection instead of holding onto a hidden destination
    // that could unexpectedly reappear when the profile or spoiler setting changes.
    if (safeBrowse !== browse) setBrowse(safeBrowse);
    const inspection = localSecretOpen && canInspectSecretInDark ? SECRET_INSPECTION : safeBrowse.inspection;
    const [selectedPlanetId, setSelectedPlanetId] = useState(() => mapInspectionPlanet(safeBrowse));
    const [vb, setVb] = useState(() => mapFocus(selectedPlanetId, realm));
    const resetCamera = useCallback((state: StarChartBrowseState) => {
        const id = mapInspectionPlanet(state);
        setSelectedPlanetId(id);
        setVb(mapFocus(id, mapRealm(state)));
    }, []);
    const updateBrowse = useCallback((patch: Partial<StarChartBrowseState>, mode: "push" | "replace" = "push") => {
        const next = sanitizeBrowse({ ...safeBrowse, ...patch });
        if (patch.inspection !== undefined) setLocalSecretOpen(false);
        if (buildStarChartHash(next) !== buildStarChartHash(safeBrowse)) setBrowse(next);
        writeBrowseHash(next, canSeeDarkRefractory, mode);
    }, [canSeeDarkRefractory, safeBrowse, sanitizeBrowse, setLocalSecretOpen]);
    const clearInspection = useCallback(() => updateBrowse({ inspection: null }), [updateBrowse]);
    const readBrowseHash = useEffectEvent(() => {
        const incoming = parseStarChartHash(window.location.hash, defaultView);
        if (!incoming) return;
        const next = sanitizeBrowse(incoming);
        if (next !== incoming || window.location.hash.includes("?")) {
            writeBrowseHash(next, canSeeDarkRefractory, "replace");
        }
        const changed = buildStarChartHash(next) !== buildStarChartHash(safeBrowse);
        if (changed || incoming.inspection) setLocalSecretOpen(false);
        if (changed) {
            setBrowse(next);
            resetCamera(next);
            setQuery("");
            setModal(false);
        }
        return next;
    });
    const redactBrowseHash = useEffectEvent(() => {
        const incoming = parseStarChartHash(window.location.hash, defaultView);
        if (!incoming) return;
        const sanitized = sanitizeBrowse(incoming);
        // Preserve bare #/star-chart when no query parameters need normalization or redaction.
        if (sanitized === incoming && !window.location.hash.includes("?")) return;
        writeBrowseHash(sanitized, canSeeDarkRefractory, "replace");
    });
    useEffect(() => { redactBrowseHash(); }, [sanitizeBrowse]);

    function resetView() {
        resetCamera({ ...safeBrowse, inspection: null });
        clearInspection();
    }
    function changeView(next: StarChartView) {
        if (view === next) return;
        const patch: Partial<StarChartBrowseState> = next === "list"
            ? { view: next, realm: null, inspection: null }
            : { view: next, inspection: null };
        resetCamera({ ...safeBrowse, ...patch });
        updateBrowse(patch);
    }
    function openRealm(next: StarChartRealm) {
        if (realm === next && view === "map") return;
        setPending(null);
        resetCamera({ ...safeBrowse, realm: next, view: "map", inspection: null });
        updateBrowse({ realm: next, view: "map", inspection: null });
    }
    const inspectNode = useCallback((id: string) => {
        if (visibleById.has(id)) {
            setPending(null);
            updateBrowse({ inspection: { kind: "node", id } });
        }
    }, [setPending, updateBrowse, visibleById]);
    function inspectDarkRefractoryNode(id: string) {
        if (id !== SECRET_NODE_ID || !spoilerProtection) {
            inspectNode(id);
        } else if (canInspectSecretInDark) {
            // The encounter's Inspect button is available only inside its own
            // veiled section. This opt-in never becomes shareable browse state.
            setPending(null);
            clearInspection();
            setLocalSecretOpen(true);
        }
    }
    const inspectPlanet = useCallback((id: string) => {
        if (chartPlanets.has(id) && canSeePlanet(id)) {
            setPending(null);
            updateBrowse({ inspection: { kind: "planet", id } });
        }
    }, [canSeePlanet, setPending, updateBrowse]);
    function inspectActivity(id: string) {
        if (!activitiesById.has(id)) return;
        setPending(null);
        updateBrowse({ inspection: { kind: "activity", id } });
    }
    function navigateNode(id: string, mode: "push" | "replace" = "push") {
        const group = visibleById.get(id);
        if (!group) return;
        const destination = getStarChartRealm(group.planetId);
        const patch = {
            realm: destination === "activities" ? null : destination,
            view: destination === "activities" ? "activities" as const : "map" as const,
            inspection: { kind: "node" as const, id },
        };
        resetCamera({ ...safeBrowse, ...patch });
        updateBrowse(patch, mode);
        setPending(null);
    }
    const applyPendingNode = useEffectEvent((id: string) => {
        const group = chartGroupsByNode.get(id);
        if (!group || (spoilerProtection && group.baseNodeId === SECRET_NODE_ID)) return;
        if (visibleById.has(group.baseNodeId)) navigateNode(group.baseNodeId, "replace");
        else setPending(group.baseNodeId);
    });
    useEffect(() => {
        const sync = () => {
            readBrowseHash();
            setPending(null);
        };
        window.addEventListener("hashchange", sync);
        window.addEventListener("popstate", sync);
        let active = true;
        // Wait for the app router to publish the page slug on an in-app handoff.
        queueMicrotask(() => {
            if (!active) return;
            const next = readBrowseHash();
            const id = getPendingStarChartNodeId();
            if (id && !next?.inspection) applyPendingNode(id);
        });
        return () => {
            active = false;
            window.removeEventListener("hashchange", sync);
            window.removeEventListener("popstate", sync);
        };
    }, []);
    const visiblePendingId = pending && visibleById.has(pending) ? pending : undefined;
    useEffect(() => {
        if (!visiblePendingId) return;
        // An internal handoff may be opened after the user explicitly reveals locations.
        let active = true;
        queueMicrotask(() => { if (active) applyPendingNode(visiblePendingId); });
        return () => { active = false; };
    }, [visiblePendingId]);

    const selectedActivity = inspection?.kind === "activity" ? activitiesById.get(inspection.id) : undefined;
    const selectedGroup = inspection?.kind === "node"
        ? visibleById.get(inspection.id) ?? (inspection.id === SECRET_NODE_ID && canInspectSecretInDark ? chartGroupsByNode.get(inspection.id) : undefined)
        : selectedActivity?.nodeId ? visibleById.get(selectedActivity.nodeId) : undefined;
    const selectedPlanet = selectedGroup ? chartPlanets.get(selectedGroup.planetId) : inspection?.kind === "planet" && canSeePlanet(inspection.id) ? chartPlanets.get(inspection.id) : undefined;
    const node = selectedGroup ? chartNodes.get(selectedGroup.baseNodeId) : undefined;
    const selectedRows = selectedActivity
        ? (liveByActivityId.get(selectedActivity.id) ?? [])
        : filteredLive.filter((row) => node ? row.nodeId === node.id || (row.planetId === node.planetId && !row.nodeId)
            : selectedPlanet ? row.planetId === selectedPlanet.id : false);
    const selectedStatus = node ? progress.get(node.id) : undefined;
    const hostActivities = selectedPlanet && !selectedActivity ? visibleActivities.filter((activity) => node
        ? activity.nodeId === node.id || activity.hostNodeIds?.includes(node.id)
        : activity.hostPlanetIds.includes(selectedPlanet.id)) : [];
    const inspector = (selectedPlanet || selectedActivity) && (
        <StarChartInspector key={inspection?.id} planet={selectedPlanet} group={selectedGroup} activity={selectedActivity}
            steelPathMode={steelPath} isInModal={modal} onClose={clearInspection} lockReason={selectedStatus?.lockReason}
            prerequisites={prerequisites} nodeProgress={progress}>
            <StarChartInspectionDetails node={node} activity={selectedActivity} related={hostActivities} live={selectedRows}
                prerequisites={prerequisites} steelPath={steelPath} now={now} onActivity={inspectActivity} onOpenNode={navigateNode} />
        </StarChartInspector>
    );
    const viewNodes = useMemo(() => {
        const nodes = visibleNodes.filter((current) => getStarChartRealm(current.planetId) === realm);
        // Supply the encounter to its own veil, but not to search, lists or links.
        const secret = canInspectSecretInDark && spoilerProtection ? chartNodes.get(SECRET_NODE_ID) : undefined;
        if (secret) nodes.push(secret);
        return nodes;
    }, [canInspectSecretInDark, realm, spoilerProtection, visibleNodes]);
    const realmProps = { nodes: viewNodes, onInspectNode: inspectNode, steelPathMode: steelPath, data, now, fetchedAt: snapshot.fetchedAt, matchingNodeIds: matches };
    const selectMapGroup = useCallback((key: string | null) => {
        const group = key ? chartGroupsByKey.get(key) : undefined;
        if (group) inspectNode(group.baseNodeId);
        else if (inspection) clearInspection();
    }, [clearInspection, inspectNode, inspection]);
    const inspectMapPlanet = useCallback((id: string) => {
        // Regions with nodes stay navigable on touch. Region details are available beside the map.
        if (visibleGroups.some((group) => group.planetId === id && group.nodeType !== "hub")) clearInspection();
        else inspectPlanet(id);
    }, [clearInspection, inspectPlanet, visibleGroups]);
    const map = realmVisible && (realm === "origin" || realm === "proxima" || realm === "tau") && (
        <StarChartMap key={realm} isInModal={modal} vb={vb} setVb={setVb} selectedPlanetId={selectedPlanetId} setSelectedPlanetId={setSelectedPlanetId}
            selectedGroupKey={inspection?.kind === "node" ? selectedGroup?.key ?? null : null}
            setSelectedGroupKey={selectMapGroup} onInspectPlanet={inspectMapPlanet} steelPathMode={steelPath} tauVisuals={realm === "tau"} planetFilter={mapPlanets}
            matchingNodeIds={matches} nodeBadges={nodeBadges} planetBadges={planetBadges} nodeProgress={progress} />
    );
    const displayedActivities = matches ? visibleActivities.filter((activity) => matches.has(activity.id)) : visibleActivities;
    const queryWords = normalizeStarChartQuery(searchQuery);
    const displayedLive = queryWords ? filteredLive.filter((row) => (row.nodeId && matches?.has(row.nodeId)) ||
        normalizeStarChartQuery([row.label, row.location, row.details].filter(Boolean).join(" ")).includes(queryWords)) : filteredLive;
    const changeKind = (event: ChangeEvent<HTMLInputElement>, kind: StarChartLiveActivityKind) => {
        const checked = event.currentTarget.checked;
        setDisabledKinds((previous) => {
            const next = new Set(previous);
            if (checked) next.delete(kind); else next.add(kind);
            return next;
        });
    };
    const activeFilterCount = Number(endlessOnly) + Number(effectiveIncompleteOnly) + Number(wantedOnly) + Number(liveOnly);
    const filterCheckboxes = ([
        ["Endless only", "endlessOnly", endlessOnly, true],
        ["Incomplete only", "incompleteOnly", incompleteOnly, view !== "activities"],
        ["Has wanted goals", "wantedOnly", wantedOnly, true],
        ["Live now", "liveOnly", liveOnly, true],
    ] as const).filter(([, , , visible]) => visible);

    const controls = (
        <div className="space-y-2.5" data-star-chart-controls="true">
            <div className="flex flex-wrap items-center gap-2">
                <WorkspaceSegmented className="max-w-full flex-wrap">
                    {([ ["map", "Map"], ["list", "List"], ["activities", "Activities & Modes"] ] as const).map(([id, label]) => (
                        <WorkspaceSegmentedButton key={id} active={view === id} className="min-h-11" onClick={() => changeView(id)}>{label}</WorkspaceSegmentedButton>
                    ))}
                </WorkspaceSegmented>
                <WorkspaceSegmented>
                    <WorkspaceSegmentedButton className="min-h-11" active={!steelPath} onClick={() => updateBrowse({ steelPath: false })}>Normal</WorkspaceSegmentedButton>
                    <WorkspaceSegmentedButton className="min-h-11" active={steelPath} onClick={() => updateBrowse({ steelPath: true })}>Steel Path</WorkspaceSegmentedButton>
                </WorkspaceSegmented>
                {view === "map" && <WorkspaceAction className="min-h-11" onClick={resetView}>Reset View</WorkspaceAction>}
                {view === "map" && !modal && <WorkspaceAction className="min-h-11" onClick={() => setModal(true)}>Open Map</WorkspaceAction>}
                <div className="flex flex-wrap items-start gap-1.5 sm:ml-auto">
                    <details className="relative"><summary className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 text-xs font-semibold text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)]">Live overlays ({filteredLive.length})</summary>
                        <div className="mt-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-2.5 text-xs sm:max-w-2xl">
                            <fieldset className="flex flex-wrap gap-x-3 gap-y-1">
                                <legend className="mb-1 font-semibold text-[color:var(--wf-text-strong)]">Show on maps and in the activities list</legend>
                                <label className="flex min-h-11 items-center gap-2 font-semibold"><input type="checkbox" checked={showLive} onChange={(event) => setShowLive(event.currentTarget.checked)} /> Map and list badges</label>
                                {(Object.entries(STAR_CHART_LIVE_ACTIVITY_LABELS) as [StarChartLiveActivityKind, string][]).map(([kind, label]) => <label key={kind} className="inline-flex min-h-11 items-center gap-2"><input type="checkbox" checked={!disabledKinds.has(kind)} onChange={(event) => changeKind(event, kind)} />{label}</label>)}
                            </fieldset>
                            <p className="mt-2 text-xs text-[color:var(--wf-text-muted)]">{STAR_CHART_LIVE_FEED_LIMITS.incursion} {STAR_CHART_LIVE_FEED_LIMITS.nightmare}</p>
                        </div>
                    </details>
                    <details className="relative"><summary className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 text-xs font-semibold text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)]">Mastery &amp; progress</summary>
                        <div className="mt-2 max-w-full rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3 text-xs">
                            <p className="mb-2">Origin Steel Path node requirement: {isSteelPathUnlockedFromNodeCompletion(normal) ? "met; speak to Teshin if you haven't unlocked it" : "not met in this profile"}.</p>
                            <dl className="space-y-1.5">{STAR_CHART_REALMS.filter(({ id }) => canRevealStarChartRealm(id, prerequisites, protection)).map(({ id, label }) => {
                                const n = normalSummary.get(id), h = spSummary.get(id);
                                return <div key={id}><dt className="font-semibold">{label}</dt><dd className="break-words text-[color:var(--wf-text-muted)]">Normal {n?.completed ?? 0}/{n?.total ?? 0}{n?.totalXp ? ` · ${n.earnedXp.toLocaleString()}/${n.totalXp.toLocaleString()} XP` : ""} · Steel Path {h?.completed ?? 0}/{h?.total ?? 0}{h?.totalXp ? ` · ${h.earnedXp.toLocaleString()}/${h.totalXp.toLocaleString()} XP` : ""}</dd></div>;
                            })}</dl>
                        </div>
                    </details>
                    {spoilerProtection && <details className="relative"><summary className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 text-xs font-semibold text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)]">{reveal ? "Spoilers revealed" : "Spoiler protection"}</summary>
                        <div className="mt-2 max-w-sm rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3">
                            <p className="text-xs text-[color:var(--wf-text-muted)]">Late story locations, bosses and rewards may spoil quests. Revealing them does not unlock or complete content.</p>
                            <WorkspaceAction className="mt-2 min-h-11" onClick={() => {
                                setReveal(!reveal);
                                setSessionPreference(REVEAL_KEY, !reveal);
                                updateBrowse({ inspection: null }, "replace");
                            }}>{reveal ? "Conceal spoiler realms" : "Reveal spoiler realms"}</WorkspaceAction>
                        </div>
                    </details>}
                </div>
            </div>
            {view === "map" ? <nav aria-label="Star Chart realms" className="flex flex-wrap gap-1.5">
                {STAR_CHART_REALMS.map(({ id, label }) => <WorkspaceSegmentedButton key={id} active={realm === id} className="min-h-11"
                    title={id === "proxima" ? "Open Railjack / Proxima map" : id === "duviri" ? "Open Duviri map" : id === "tau" ? "Open the Tau System map" : undefined}
                    onClick={() => openRealm(id)}>{label}</WorkspaceSegmentedButton>)}
            </nav> : view === "list" && <label className="flex flex-wrap items-center gap-2 text-sm">Region
                <select className="min-h-11 max-w-full rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2" value={listRealm} onChange={(event) => {
                    const value = event.currentTarget.value as StarChartRealmRoute | "all";
                    updateBrowse({ realm: value === "all" ? null : value, inspection: null });
                }}>
                    <option value="all">All visible realms</option>{STAR_CHART_REALMS.filter(({ id }) => canRevealStarChartRealm(id, prerequisites, protection)).map(({ id, label }) => <option value={id} key={id}>{label}</option>)}<option value="activities">Other locations</option>
                </select>
            </label>}
            <div className="flex flex-wrap items-center gap-2">
                <input type="search" aria-label="Search Star Chart" placeholder={view === "activities" ? "Search modes, rewards, or realms…" : "Search missions, drops, relics, resources or events…"} value={query} onChange={(event) => setQuery(event.target.value)}
                    className="min-h-11 min-w-0 flex-[1_1_14rem] rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-3 py-1.5 text-base focus-visible:outline-offset-2 sm:text-sm" />
                <details className="sm:hidden">
                    <summary className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold ${
                        activeFilterCount > 0
                            ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-strong)]"
                    }`}>
                        Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
                    </summary>
                    <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                        {filterCheckboxes.map(([label, key, value]) => (
                            <label
                                key={label}
                                className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 font-medium ${
                                    value
                                        ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]"
                                }`}
                            >
                                <input type="checkbox" className="accent-[color:var(--wf-accent-primary)]" checked={value} onChange={(event) => updateBrowse({ [key]: event.currentTarget.checked })} />
                                {label}
                            </label>
                        ))}
                    </div>
                </details>
                <div className="hidden flex-wrap items-center gap-1.5 text-xs sm:flex">
                    {filterCheckboxes.map(([label, key, value]) => (
                        <label
                            key={label}
                            className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 font-medium transition-colors ${
                                value
                                    ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)]"
                            }`}
                        >
                            <input type="checkbox" className="accent-[color:var(--wf-accent-primary)]" checked={value} onChange={(event) => updateBrowse({ [key]: event.currentTarget.checked })} />
                            {label}
                        </label>
                    ))}
                </div>
            </div>
            {!data && <p className="text-xs text-[color:var(--wf-text-muted)]" role="status">{snapshot.isLoading ? "Loading World State…" : "Current World State is unavailable. Permanent mission details remain browsable."}</p>}
            {pending && !selectedGroup && <p className="text-xs text-[color:var(--wf-text-muted)]" role="status">Linked location is spoiler-protected. Use Spoiler protection to reveal it.</p>}
            <p className="sr-only" aria-live="polite">{view === "map" ? STAR_CHART_REALMS.find(({ id }) => id === realm)?.label : view === "list" ? "List" : "Activities and Modes"}, {steelPath ? "Steel Path" : "Normal"}{matches ? `, ${matches.size} search results` : ""}</p>
        </div>
    );
    const body = (
        <div className={inspector ? "grid min-w-0 items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,33%)]" : "min-w-0"}>
            <div className="min-w-0 space-y-2">
                {view === "map" && matches && <details className="rounded-xl border border-[color:var(--wf-border-subtle)] p-2">
                    <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">{matches.size} results across visible realms</summary>
                    {matches.size ? <ul className="max-h-56 overflow-auto text-sm">{[...matches].map((id) => {
                        const group = visibleById.get(id), activity = activitiesById.get(id);
                        return <li key={id}><button type="button" className="min-h-11 text-left underline" onClick={() => group ? navigateNode(id) : inspectActivity(id)}>{group ? `${group.displayName} · ${chartPlanets.get(group.planetId)?.name}` : activity?.title}</button></li>;
                    })}</ul> : <p className="text-sm">No matching locations.</p>}
                </details>}
                {view === "list" ? <StarChartListView regions={listRegions} nodesById={chartNodes} progress={progress}
                    nodeBadges={nodeBadges} planetBadges={planetBadges} onInspectNode={inspectNode} onInspectPlanet={inspectPlanet}
                    onToggle={(id, done) => {
                        const state = useTrackerStore.getState();
                        (steelPath ? state.setSteelPathNodeCompleted : state.setNodeCompleted)(id, done);
                    }} onBulk={(ids, done) => {
                        const state = useTrackerStore.getState();
                        (steelPath ? state.setBulkSteelPathNodesCompleted : state.setBulkNodesCompleted)(ids, done);
                    }} /> : view === "activities" ? (
                    <StarChartModesView
                        activities={displayedActivities}
                        planetNames={planetNames}
                        selectedActivityId={selectedActivity?.id}
                        wantedIds={wanted}
                        dropProgressByActivityId={dropProgressByActivityId}
                        liveRows={displayedLive}
                        liveByActivityId={liveByActivityId}
                        hasWorldState={Boolean(data)}
                        worldStateLoading={snapshot.isLoading}
                        searchQuery={searchQuery}
                        onInspectActivity={inspectActivity}
                        onClearInspection={clearInspection}
                        onInspectNode={navigateNode}
                    />
                ) : !realmVisible ? <div className="space-y-3">
                    <SpoilerVeil milestone={STORY_MILESTONE[realm] ?? "Story progression"}>
                        <WorkspaceAction className="min-h-11" onClick={() => { setReveal(true); setSessionPreference(REVEAL_KEY, true); }}>Reveal spoiler realms</WorkspaceAction>
                    </SpoilerVeil>
                    <a href="#/prereqs" className="inline-flex min-h-11 items-center underline">View Prerequisites</a>
                </div> : <>
                    {realm !== "origin" && <WorkspaceAction className="min-h-11" onClick={() => openRealm("origin")}>Back to Star Chart</WorkspaceAction>}
                    {selectedPlanetId && map && <WorkspaceAction className="min-h-11" onClick={() => inspectPlanet(selectedPlanetId)}>Region details: {chartPlanets.get(selectedPlanetId)?.name}</WorkspaceAction>}
                    {realm === "duviri" ? <StarChartDuviriView {...realmProps} completed={completed} />
                        : realm === "hollvania" ? <StarChartHollvaniaView {...realmProps} />
                        : realm === "dark-refractory" ? <StarChartDarkRefractoryView {...realmProps} onInspectNode={inspectDarkRefractoryNode} hasOldPeace={!protection || Boolean(prerequisites[PR.THE_OLD_PEACE])} spoilersRevealed={!protection} />
                        : realm === "proxima" ? <StarChartProximaView {...realmProps} selectedPlanetId={selectedPlanetId}>{map}</StarChartProximaView>
                        : realm === "tau" ? <StarChartTauView {...realmProps} selectedPlanetId={selectedPlanetId}>{map}</StarChartTauView> : map}
                </>}
            </div>
            {inspector}
        </div>
    );

    return (
        <div className="min-w-0 space-y-3 [&_.wf-star-modal-header]:shrink-0 [&_.wf-star-modal-header_button]:min-h-11">
            <WorkspaceSection title="Star Chart" subtitle="Find missions, check access, and plan your drops.">
                {modal ? <WorkspaceAction className="min-h-11" onClick={() => setModal(true)}>Open Map</WorkspaceAction> : <div className="min-w-0 space-y-3">{controls}{body}</div>}
            </WorkspaceSection>
            <StarChartModal isOpen={modal} title="Star Chart" subtitle="Expanded chart" onClose={() => setModal(false)}>
                {modal && <div className="min-w-0 space-y-3">{controls}{body}</div>}
            </StarChartModal>
        </div>
    );
}

type NodeGroupArray = (typeof chartGroups)[number][];
