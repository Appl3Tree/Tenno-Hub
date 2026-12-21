import { useEffect } from "react";
import { useDashboardData, type DashboardData } from "./useDashboardData";

export function DashboardDataHydrator({ onData }: { onData: (data: DashboardData) => void }) {
    const data = useDashboardData();

    useEffect(() => {
        onData(data);
    }, [data, onData]);

    return null;
}

export default DashboardDataHydrator;
