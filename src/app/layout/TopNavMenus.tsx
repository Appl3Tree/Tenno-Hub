import { startTransition, useEffect, useRef, useState } from "react";
import type { PageKey } from "../../domain/models/userState";
import { getRouteByKey, type NavRoute } from "../routes";
import { preloadPage } from "../pagePreload";

export type NavGroupKey = "live" | "progression" | "codex" | "plan" | "tools" | "system";

export interface NavGroupDef {
    key: NavGroupKey;
    label: string;
    pageKeys: PageKey[];
}

// eslint-disable-next-line react-refresh/only-export-components
export const TOP_NAV_GROUPS: NavGroupDef[] = [
    {
        key: "live",
        label: "Live",
        pageKeys: ["dashboard", "world_state"],
    },
    {
        key: "progression",
        label: "Progression",
        pageKeys: ["goals", "mastery", "prereqs", "syndicates", "intrinsics", "challenges", "account_profile"],
    },
    {
        key: "codex",
        label: "Codex",
        pageKeys: ["codex", "inventory", "mods", "arcanes", "starchart"],
    },
    {
        key: "plan",
        label: "Farm & Plan",
        pageKeys: ["requirements", "relic_planner", "build_planner"],
    },
    {
        key: "tools",
        label: "Tools",
        pageKeys: ["portau_solver", "komi_solver", "handbook"],
    },
    {
        key: "system",
        label: "System",
        pageKeys: ["imports", "settings"],
    },
];

export function NavRouteIcon({ pageKey, className = "h-4 w-4" }: { pageKey: PageKey; className?: string }) {
    const common = {
        className,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: "1.8",
        strokeLinecap: "round" as const,
        strokeLinejoin: "round" as const,
        "aria-hidden": true as const,
    };

    switch (pageKey) {
        case "dashboard":
            return (
                <svg {...common}>
                    <rect x="3" y="3" width="7" height="7" rx="1.5" />
                    <rect x="14" y="3" width="7" height="7" rx="1.5" />
                    <rect x="14" y="14" width="7" height="7" rx="1.5" />
                    <rect x="3" y="14" width="7" height="7" rx="1.5" />
                </svg>
            );
        case "world_state":
            return (
                <svg {...common}>
                    <circle cx="12" cy="12" r="9" />
                    <path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
                </svg>
            );
        case "goals":
            return (
                <svg {...common}>
                    <circle cx="12" cy="12" r="9" />
                    <circle cx="12" cy="12" r="5" />
                    <circle cx="12" cy="12" r="1.5" fill="currentColor" />
                </svg>
            );
        case "mastery":
            return (
                <svg {...common}>
                    <path d="M12 2l3 6 6.5 1-4.7 4.6 1.1 6.4L12 17l-5.9 3 1.1-6.4L2.5 9l6.5-1z" />
                </svg>
            );
        case "prereqs":
            return (
                <svg {...common}>
                    <path d="M9 11l3 3L22 4" />
                    <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
                </svg>
            );
        case "syndicates":
            return (
                <svg {...common}>
                    <path d="M12 2l7 4v6c0 5-3 8.5-7 10-4-1.5-7-5-7-10V6l7-4z" />
                </svg>
            );
        case "intrinsics":
            return (
                <svg {...common}>
                    <path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4" />
                </svg>
            );
        case "challenges":
            return (
                <svg {...common}>
                    <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22M18 2H6v7a6 6 0 0 0 12 0V2Z" />
                </svg>
            );
        case "account_profile":
            return (
                <svg {...common}>
                    <circle cx="12" cy="8" r="4" />
                    <path d="M4 20a8 8 0 0 1 16 0" />
                </svg>
            );
        case "codex":
            return (
                <svg {...common}>
                    <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H19v16H6.5A2.5 2.5 0 0 0 4 21.5V5.5z" />
                    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H19" />
                    <path d="M8.5 7.5h7M8.5 11.5h5" />
                </svg>
            );
        case "inventory":
            return (
                <svg {...common}>
                    <path d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                </svg>
            );
        case "mods":
            return (
                <svg {...common}>
                    <rect x="4" y="3" width="16" height="18" rx="2" />
                    <path d="M8 7h8M8 11h8M8 15h5" />
                </svg>
            );
        case "arcanes":
            return (
                <svg {...common}>
                    <path d="M12 2l4 7-4 13L8 9l4-7z" />
                </svg>
            );
        case "starchart":
            return (
                <svg {...common}>
                    <circle cx="12" cy="12" r="3" />
                    <circle cx="5" cy="6" r="1.5" />
                    <circle cx="19" cy="8" r="1.5" />
                    <circle cx="17" cy="18" r="1.5" />
                    <path d="M6.3 7l3.5 3M14.5 10.5l3.2-1.8M14 14.2l2 2.6" />
                </svg>
            );
        case "requirements":
            return (
                <svg {...common}>
                    <path d="M3 6h18M7 12h10M10 18h4" />
                </svg>
            );
        case "relic_planner":
            return (
                <svg {...common}>
                    <path d="M12 2L4 7v10l8 5 8-5V7l-8-5z" />
                    <circle cx="12" cy="12" r="3" />
                </svg>
            );
        case "build_planner":
            return (
                <svg {...common}>
                    <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
                </svg>
            );
        case "handbook":
            return (
                <svg {...common}>
                    <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                    <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
                </svg>
            );
        case "imports":
            return (
                <svg {...common}>
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
            );
        case "settings":
            return (
                <svg {...common}>
                    <circle cx="12" cy="12" r="3" />
                    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
            );
        default:
            return (
                <svg {...common}>
                    <rect x="4" y="4" width="16" height="16" rx="3" />
                    <path d="M9 9h6v6H9z" />
                </svg>
            );
    }
}

export default function TopNavMenus({
    activePage,
    onSelectPage,
}: {
    activePage: PageKey;
    onSelectPage: (page: PageKey) => void;
}) {
    const [openGroup, setOpenGroup] = useState<NavGroupKey | null>(null);
    const navRef = useRef<HTMLElement | null>(null);

    useEffect(() => {
        if (!openGroup) return;
        function handleMouseDown(event: MouseEvent) {
            if (navRef.current && !navRef.current.contains(event.target as Node)) {
                setOpenGroup(null);
            }
        }
        function handleKeyDown(event: KeyboardEvent) {
            if (event.key === "Escape") {
                setOpenGroup(null);
            }
        }
        document.addEventListener("mousedown", handleMouseDown);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("mousedown", handleMouseDown);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [openGroup]);

    return (
        <nav ref={navRef} aria-label="Primary navigation" className="hidden lg:flex items-center gap-1">
            {TOP_NAV_GROUPS.map((group) => {
                const routes: NavRoute[] = group.pageKeys.map((k) => getRouteByKey(k));
                const isGroupActive = group.pageKeys.includes(activePage);
                const isOpen = openGroup === group.key;

                return (
                    <div key={group.key} className="relative">
                        {group.key === "codex" ? (
                            <div
                                onMouseEnter={() => {
                                    for (const pageKey of group.pageKeys) preloadPage(pageKey);
                                }}
                                className={[
                                    "inline-flex items-center rounded-lg border transition-colors whitespace-nowrap",
                                    isGroupActive
                                        ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                        : isOpen
                                            ? "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-hover)] text-[color:var(--wf-text-strong)]"
                                            : "border-transparent text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]",
                                ].join(" ")}
                            >
                                <button
                                    type="button"
                                    aria-current={activePage === "codex" ? "page" : undefined}
                                    onFocus={() => preloadPage("codex")}
                                    onClick={() => {
                                        preloadPage("codex");
                                        setOpenGroup(null);
                                        startTransition(() => {
                                            onSelectPage("codex");
                                        });
                                    }}
                                    className="rounded-l-lg pl-2.5 pr-1.5 py-1.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    {group.label}
                                </button>
                                <button
                                    type="button"
                                    aria-label="Codex menu"
                                    aria-expanded={isOpen}
                                    aria-haspopup="menu"
                                    onClick={() => setOpenGroup((prev) => (prev === group.key ? null : group.key))}
                                    className="rounded-r-lg border-l border-[color:var(--wf-border-subtle)]/60 px-1.5 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    <svg
                                        className={["h-3.5 w-3.5 opacity-75 transition-transform", isOpen ? "rotate-180" : ""].join(" ")}
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="2"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        aria-hidden="true"
                                    >
                                        <path d="m6 9 6 6 6-6" />
                                    </svg>
                                </button>
                            </div>
                        ) : (
                            <button
                                type="button"
                                onMouseEnter={() => {
                                    for (const pageKey of group.pageKeys) preloadPage(pageKey);
                                }}
                                onClick={() => setOpenGroup((prev) => (prev === group.key ? null : group.key))}
                                aria-expanded={isOpen}
                                aria-haspopup="menu"
                                className={[
                                    "flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap",
                                    isGroupActive
                                        ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                        : isOpen
                                            ? "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-hover)] text-[color:var(--wf-text-strong)]"
                                            : "border-transparent text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]",
                                ].join(" ")}
                            >
                                <span>{group.label}</span>
                                <svg
                                    className={["h-3.5 w-3.5 opacity-70 transition-transform", isOpen ? "rotate-180" : ""].join(" ")}
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    aria-hidden="true"
                                >
                                    <path d="m6 9 6 6 6-6" />
                                </svg>
                            </button>
                        )}

                        {isOpen && (
                            <div
                                role="menu"
                                aria-label={`${group.label} pages`}
                                className="wf-popover absolute left-0 top-full z-50 mt-1.5 w-72 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-dialog)] p-1.5 shadow-xl"
                            >
                                {routes.map((route) => {
                                    const isCurrent = route.key === activePage;
                                    return (
                                        <button
                                            key={route.key}
                                            type="button"
                                            role="menuitem"
                                            aria-current={isCurrent ? "page" : undefined}
                                            onMouseEnter={() => preloadPage(route.key)}
                                            onFocus={() => preloadPage(route.key)}
                                            onClick={() => {
                                                preloadPage(route.key);
                                                setOpenGroup(null);
                                                startTransition(() => {
                                                    onSelectPage(route.key);
                                                });
                                            }}
                                            className={[
                                                "flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors",
                                                isCurrent
                                                    ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                    : "text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]",
                                            ].join(" ")}
                                        >
                                            <span className="mt-0.5 shrink-0 opacity-85">
                                                <NavRouteIcon pageKey={route.key} className="h-4 w-4" />
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                <span className="block text-xs font-semibold leading-tight">{route.label}</span>
                                                <span className="mt-0.5 block truncate text-[11px] text-[color:var(--wf-text-muted)]">
                                                    {route.desc}
                                                </span>
                                            </span>
                                        </button>
                                    );
                                })}

                                {group.key === "system" && (
                                    <div className="mt-1 border-t border-[color:var(--wf-border-subtle)] pt-1">
                                        <a
                                            href="https://ko-fi.com/appl3tree"
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            role="menuitem"
                                            onClick={() => setOpenGroup(null)}
                                            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-hover)]"
                                        >
                                            <svg
                                                className="h-4 w-4 shrink-0"
                                                viewBox="0 0 24 24"
                                                fill="none"
                                                stroke="currentColor"
                                                strokeWidth="1.8"
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                aria-hidden="true"
                                            >
                                                <path d="M18 8h1a4 4 0 0 1 0 8h-1" />
                                                <path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z" />
                                                <line x1="6" y1="1" x2="6" y2="4" />
                                                <line x1="10" y1="1" x2="10" y2="4" />
                                                <line x1="14" y1="1" x2="14" y2="4" />
                                            </svg>
                                            <span>Support Tenno Hub on Ko-fi</span>
                                        </a>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                );
            })}
        </nav>
    );
}
