import CommandDeck from "./CommandDeck";
import MissionFocus from "./MissionFocus";
import TelemetryRail from "./TelemetryRail";
import type { DashboardData } from "./useDashboardData";

export default function DashboardPanels({ data }: { data: DashboardData }) {
    return (
        <div className="mx-auto grid max-w-[1480px] items-start gap-5 pb-6 xl:grid-cols-[310px_minmax(0,1fr)]">
            <TelemetryRail data={data} />
            <div className="min-w-0 space-y-5">
                <MissionFocus data={data} />
                <CommandDeck data={data} />
            </div>
        </div>
    );
}
