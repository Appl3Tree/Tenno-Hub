import DashboardOnboardingCard from "../../components/DashboardOnboardingCard";
import CommandDeck from "./CommandDeck";
import LiveActivitiesCard from "./LiveActivitiesCard";
import LiveOriginStrip from "./LiveOriginStrip";
import MissionFocus from "./MissionFocus";
import type { DashboardData } from "./useDashboardData";

export default function DashboardPanels({ data }: { data: DashboardData }) {
    return (
        <div className="mx-auto max-w-[1440px] space-y-4 pb-6">
            <LiveOriginStrip data={data} />
            <div className="grid items-stretch gap-4 xl:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
                <MissionFocus data={data} />
                <LiveActivitiesCard data={data} />
            </div>
            <CommandDeck data={data} />
            {data.isNewPlayer ? <DashboardOnboardingCard /> : null}
        </div>
    );
}
