import { useDashboardData } from "./dashboard/useDashboardData";
import DashboardPanels from "./dashboard/DashboardPanels";

/** Orbital Command dashboard: live origin strip, briefing band, and command deck. */
export default function Dashboard() {
    const data = useDashboardData();
    return <DashboardPanels data={data} />;
}
