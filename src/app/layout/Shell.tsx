import { useTrackerStore } from "../../store/store";
import Topbar from "./Topbar";
import MobileBottomNav from "./MobileBottomNav";
import { getRouteByKey } from "../routes";

// ── Shell ─────────────────────────────────────────────────────────────────────

export default function Shell(props: { children: React.ReactNode }) {
    const activePage = useTrackerStore((s) => s.state.ui.activePage);
    const setActivePage = useTrackerStore((s) => s.setActivePage);
    const activeRoute = getRouteByKey(activePage);
    const isHandbookMode = activeRoute.key === "handbook";
    const isViewportLedgerMode =
        activeRoute.key === "codex" ||
        activeRoute.key === "inventory" ||
        activeRoute.key === "mods" ||
        activeRoute.key === "arcanes";

    return (
        <div className="wf-app-shell h-dvh flex flex-col overflow-hidden text-[color:var(--wf-text)]">
            <Topbar />

            <div className="flex flex-1 min-h-0 overflow-hidden relative">
                <main
                    data-active-route={activeRoute.key}
                    className={[
                        "wf-workspace min-w-0 flex-1",
                        isHandbookMode
                            ? "h-full min-h-0 overflow-hidden"
                            : isViewportLedgerMode
                                ? "overflow-y-auto lg:h-full lg:min-h-0 lg:overflow-hidden"
                                : "overflow-y-auto",
                    ].join(" ")}
                    style={isHandbookMode ? { paddingBottom: 0 } : undefined}
                >
                    <div
                        className={
                            isHandbookMode
                                ? "h-full min-h-0"
                                : isViewportLedgerMode
                                    ? "min-h-full py-3 pb-20 lg:flex lg:h-full lg:min-h-0 lg:flex-col lg:py-4 lg:pb-4 px-3 sm:px-5 lg:px-7 xl:px-10 max-w-[1840px] mx-auto"
                                    : "min-h-full py-4 pb-20 lg:pb-6 px-3 sm:px-5 lg:px-7 xl:px-10 max-w-[1840px] mx-auto"
                        }
                    >
                        {props.children}
                    </div>
                </main>
            </div>

            {!isHandbookMode && (
                <MobileBottomNav activePage={activePage} onSelectPage={setActivePage} />
            )}
        </div>
    );
}
