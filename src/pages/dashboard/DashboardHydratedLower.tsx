import { useEffect } from "react";
import DashboardOnboardingCard from "../../components/DashboardOnboardingCard";
import CommandDeck from "./CommandDeck";
import LiveActivitiesCard from "./LiveActivitiesCard";
import { useDashboardData, type DashboardData } from "./useDashboardData";

export function DashboardDataHydrator({ onData }: { onData: (data: DashboardData) => void }) {
    const data = useDashboardData();

    useEffect(() => {
        onData(data);
    }, [data, onData]);

    return null;
}

export function DashboardLowerSections({ data }: { data: DashboardData }) {
    return (
        <div data-dashboard-hydrated="true" className="contents">
            <CommandDeck data={data} />
            {data.isNewPlayer ? <DashboardOnboardingCard /> : null}
        </div>
    );
}

export { LiveActivitiesCard };
export default DashboardDataHydrator;
