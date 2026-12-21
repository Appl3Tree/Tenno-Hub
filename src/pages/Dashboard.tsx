import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { shouldSuppressIdlePreload } from "../app/pagePreload";
import DashboardOnboardingCard from "../components/DashboardOnboardingCard";
import CommandDeck from "./dashboard/CommandDeck";
import LiveActivitiesCard from "./dashboard/LiveActivitiesCard";
import LiveOriginStrip from "./dashboard/LiveOriginStrip";
import MissionFocus from "./dashboard/MissionFocus";
import type { DashboardData } from "./dashboard/useDashboardData";
import { useDashboardShellData } from "./dashboard/useDashboardShellData";

const LazyDashboardDataHydrator = lazy(() => import("./dashboard/DashboardHydratedLower"));

/** Orbital Command dashboard: renders all interactive panels synchronously on frame 0 without loading FULL_CATALOG, enriching deep catalog recommendations lazily on demand or quiet desktop idle. */
export default function Dashboard() {
    const shellData = useDashboardShellData();
    const [hydratedData, setHydratedData] = useState<DashboardData | null>(null);
    const [shouldHydrateCatalog, setShouldHydrateCatalog] = useState(false);

    const requestCatalogEnrichment = useCallback(() => {
        setShouldHydrateCatalog(true);
    }, []);

    useEffect(() => {
        if (shouldHydrateCatalog) return;
        if (!shellData.activeGoalCount && !shellData.hasImportedProfile) return;
        if (shouldSuppressIdlePreload()) return;

        let idleId: number | null = null;
        const timerId = window.setTimeout(() => {
            if (typeof window.requestIdleCallback === "function") {
                idleId = window.requestIdleCallback(
                    () => {
                        setShouldHydrateCatalog(true);
                    },
                    { timeout: 2500 },
                );
            } else {
                setShouldHydrateCatalog(true);
            }
        }, 5500);

        return () => {
            window.clearTimeout(timerId);
            if (idleId !== null && typeof window.cancelIdleCallback === "function") {
                window.cancelIdleCallback(idleId);
            }
        };
    }, [shellData.activeGoalCount, shellData.hasImportedProfile, shouldHydrateCatalog]);

    const activeData = hydratedData ?? shellData;

    return (
        <div className="mx-auto max-w-[1720px] space-y-4 pb-6">
            {shouldHydrateCatalog ? (
                <Suspense fallback={null}>
                    <LazyDashboardDataHydrator onData={setHydratedData} />
                </Suspense>
            ) : null}
            <LiveOriginStrip data={activeData} />
            <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
                <MissionFocus data={activeData} />
                <LiveActivitiesCard data={activeData} />
            </div>
            <div data-dashboard-hydrated="true" className="contents">
                <CommandDeck
                    data={activeData}
                    onRequestCatalogEnrichment={requestCatalogEnrichment}
                />
                {activeData.isNewPlayer ? <DashboardOnboardingCard /> : null}
            </div>
        </div>
    );
}
