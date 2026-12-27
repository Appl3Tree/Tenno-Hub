import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { deriveCompletedMap as DeriveCompletedMapFn } from "../../domain/logic/syndicatePrereqs";
import { useTrackerUserState } from "../../store/storeBridge";
import type { RoutePlayerProgress } from "./acquisitionPresentation";

const NO_PROGRESS: RoutePlayerProgress = { hasAccountData: false, completedPrereqs: {}, masteryRank: null };
let cachedDeriveCompletedMap: typeof DeriveCompletedMapFn | null = null;
let pendingDeriveImport: Promise<typeof DeriveCompletedMapFn | null> | null = null;
const deriveListeners = new Set<() => void>();

export type AccountProgressPresence = {
    accountId: string;
    observations: unknown;
    masteryRank: number | null;
    prereqs: Record<string, boolean>;
    syndicates: readonly unknown[];
    nodes?: Record<string, boolean>;
    steelPathNodes?: Record<string, boolean>;
    railjackIntrinsics?: Record<string, number>;
    counts: Record<string, number>;
    hasInventorySnapshot?: boolean;
    quantitySources?: Readonly<Record<string, unknown>>;
};

export function hasRecordedAccountProgress(profile: AccountProgressPresence | null | undefined): boolean {
    if (!profile) return false;
    return Boolean(
        profile.accountId ||
        profile.observations ||
        profile.masteryRank !== null ||
        profile.syndicates.length ||
        Object.keys(profile.prereqs).length ||
        (profile.nodes && Object.keys(profile.nodes).length) ||
        (profile.steelPathNodes && Object.keys(profile.steelPathNodes).length) ||
        (profile.railjackIntrinsics && Object.keys(profile.railjackIntrinsics).length) ||
        profile.hasInventorySnapshot ||
        Object.keys(profile.counts).length ||
        (profile.quantitySources && Object.keys(profile.quantitySources).length),
    );
}

function subscribeDeriveReady(listener: () => void): () => void {
    deriveListeners.add(listener);
    return () => {
        deriveListeners.delete(listener);
    };
}

function getDeriveReadySnapshot(): boolean {
    return cachedDeriveCompletedMap !== null;
}

export function ensureDeriveCompletedMapLoaded(
    loader: () => Promise<{ deriveCompletedMap: typeof DeriveCompletedMapFn }> = () =>
        import("../../domain/logic/syndicatePrereqs"),
): Promise<typeof DeriveCompletedMapFn | null> {
    if (cachedDeriveCompletedMap !== null) return Promise.resolve(cachedDeriveCompletedMap);
    if (!pendingDeriveImport) {
        // Lazy chunk boundary: Star Chart node + syndicate prerequisite graph is unnecessary for cold blank profiles.
        pendingDeriveImport = loader()
            .then((mod) => {
                cachedDeriveCompletedMap = mod.deriveCompletedMap;
                pendingDeriveImport = null;
                for (const listener of deriveListeners) listener();
                return cachedDeriveCompletedMap;
            })
            .catch(() => {
                pendingDeriveImport = null;
                return null;
            });
    }
    return pendingDeriveImport;
}

export function resetDeriveCompletedMapCacheForTesting(): void {
    cachedDeriveCompletedMap = null;
    pendingDeriveImport = null;
    deriveListeners.clear();
}

export function subscribeDeriveReadyForTesting(listener: () => void): () => void {
    return subscribeDeriveReady(listener);
}

export function useAcquisitionPlayerProgress(override?: RoutePlayerProgress): RoutePlayerProgress {
    const profile = useTrackerUserState((state) => override ? null : ({
        accountId: state.player.accountId,
        observations: state.accountObservations,
        masteryRank: state.player.masteryRank,
        prereqs: state.prereqs.completed,
        syndicates: state.syndicates,
        nodes: state.missions.nodeCompleted,
        steelPathNodes: state.missions.steelPathNodeCompleted,
        railjackIntrinsics: state.intrinsics?.railjack,
        counts: state.inventory.counts,
        hasInventorySnapshot: "hasInventorySnapshot" in state.inventory && state.inventory.hasInventorySnapshot === true,
        quantitySources: state.inventory.quantitySources,
    }), true);
    const deriveReady = useSyncExternalStore(subscribeDeriveReady, getDeriveReadySnapshot, getDeriveReadySnapshot);
    const progress = useMemo((): RoutePlayerProgress => {
        if (override) return override;
        if (!profile || !hasRecordedAccountProgress(profile)) return NO_PROGRESS;
        const {
            masteryRank, prereqs, syndicates, nodes, steelPathNodes, railjackIntrinsics,
            counts, observations, hasInventorySnapshot, quantitySources,
        } = profile;
        const completedPrereqs = deriveReady && cachedDeriveCompletedMap
            ? cachedDeriveCompletedMap(prereqs, syndicates, masteryRank, nodes, railjackIntrinsics, counts, observations, steelPathNodes)
            : prereqs;
        return {
            hasAccountData: true,
            masteryRank,
            completedPrereqs,
            inventoryCounts: counts,
            ...(hasInventorySnapshot ? { hasInventorySnapshot: true } : {}),
            ...(quantitySources ? { quantitySources } : {}),
        };
    }, [override, profile, deriveReady]);

    const needsDerivation = !override && progress.hasAccountData && !deriveReady;
    useEffect(() => {
        if (needsDerivation) void ensureDeriveCompletedMapLoaded();
    }, [needsDerivation]);
    return progress;
}
