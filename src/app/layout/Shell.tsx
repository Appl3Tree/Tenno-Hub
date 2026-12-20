// ===== FILE: src/app/layout/Shell.tsx =====
import { useState } from "react";
import { useTrackerStore } from "../../store/store";
import Sidebar from "./Sidebar";
import Topbar from "./Topbar";
import { getRouteByKey } from "../routes";

// ── Shell ─────────────────────────────────────────────────────────────────────

export default function Shell(props: { children: React.ReactNode }) {
    const [mobileNavOpen, setMobileNavOpen] = useState(false);
    const activePage = useTrackerStore((s) => s.state.ui.activePage);
    const activeRoute = getRouteByKey(activePage);
    const isHandbookMode = activeRoute.key === "handbook";
    const wideWorkspace = activeRoute.mode === "planning" || activeRoute.mode === "collection" || activeRoute.mode === "mini_games";
    const singleScrollCatalogRoute = ["inventory", "mods", "arcanes", "relics", "relic_planner", "goals", "syndicates"].includes(activeRoute.key);

    return (
        <div className="wf-app-shell h-dvh flex flex-col overflow-hidden text-[color:var(--wf-text)]">

            <Topbar onMenuToggle={() => setMobileNavOpen((v) => !v)} mobileNavOpen={mobileNavOpen} />

            <div className="flex flex-1 min-h-0 overflow-hidden relative">

                {!isHandbookMode && mobileNavOpen && (
                    <div
                        className="wf-modal-backdrop fixed inset-0 z-30 lg:hidden"
                        aria-hidden="true"
                        onClick={() => setMobileNavOpen(false)}
                    />
                )}

                {!isHandbookMode && (
                    <Sidebar mobileOpen={mobileNavOpen} onClose={() => setMobileNavOpen(false)} />
                )}

                <main
                    data-active-route={activeRoute.key}
                    className={[
                        "wf-workspace min-w-0 flex-1",
                        isHandbookMode || mobileNavOpen
                            ? "h-full min-h-0 overflow-hidden"
                            : singleScrollCatalogRoute
                                ? "overflow-y-auto lg:overflow-hidden"
                                : "overflow-y-auto",
                    ].join(" ")}
                    style={isHandbookMode ? { paddingBottom: 0 } : undefined}
                >
                    <div
                        className={
                            isHandbookMode
                                ? "h-full min-h-0"
                                : [
                                    singleScrollCatalogRoute ? "min-h-full py-2 lg:h-full lg:min-h-0 lg:py-3" : "min-h-full py-4 lg:h-full",
                                    wideWorkspace
                                        ? "px-3 md:px-5 xl:px-7"
                                        : "mx-auto max-w-[1600px] px-4 md:px-5 xl:px-6",
                                ].join(" ")
                        }
                    >
                        {props.children}
                    </div>
                </main>
            </div>

        </div>
    );
}
