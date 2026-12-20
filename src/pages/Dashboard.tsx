import { useDashboardData } from "./dashboard/useDashboardData";
import DashboardPanels from "./dashboard/DashboardPanels";

/** Orbital Command dashboard: live telemetry rail plus a focused command deck. */
export default function Dashboard() {
    const data = useDashboardData();
    return <DashboardPanels data={data} />;
}
