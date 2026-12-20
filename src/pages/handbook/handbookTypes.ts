import type { ReactNode } from "react";
import type { PageKey } from "../../domain/models/userState";
import { NAV_ROUTES } from "../../app/routes";

export const HANDBOOK_RETURN_PAGE_KEY = "tennohub_handbook_return_page";

const VALID_RETURN_PAGES = new Set<PageKey>(
    NAV_ROUTES
        .filter((route) => route.key !== "handbook" && route.key !== "search_detail")
        .map((route) => route.key),
);

export function isValidHandbookReturnPage(page: unknown): page is PageKey {
    return typeof page === "string" && VALID_RETURN_PAGES.has(page as PageKey);
}

export function saveHandbookReturnPage(page: PageKey): void {
    if (!isValidHandbookReturnPage(page)) return;
    try {
        if (typeof sessionStorage !== "undefined") {
            sessionStorage.setItem(HANDBOOK_RETURN_PAGE_KEY, page);
        }
    } catch {
        // Ignore storage errors in restricted contexts.
    }
}

export function getHandbookReturnPage(fallback: PageKey = "dashboard"): PageKey {
    try {
        if (typeof sessionStorage !== "undefined") {
            const raw = sessionStorage.getItem(HANDBOOK_RETURN_PAGE_KEY);
            if (isValidHandbookReturnPage(raw)) return raw;
        }
    } catch {
        // Ignore storage errors in restricted contexts.
    }
    return fallback;
}

export type HandbookTrackId =
    | "start-here"
    | "story-unlocks"
    | "damage-combat"
    | "mastery-economy"
    | "endgame-systems";

export type HandbookTrack = {
    id: HandbookTrackId;
    label: string;
    description: string;
};

export const HANDBOOK_TRACKS: readonly HandbookTrack[] = [
    {
        id: "start-here",
        label: "Start Here & FAQs",
        description: "Fast answers, starter priorities, and commonly misunderstood mechanics.",
    },
    {
        id: "story-unlocks",
        label: "Story & Unlocks",
        description: "Quest prerequisites, Star Chart completion, Steel Path, and Hex relationships.",
    },
    {
        id: "damage-combat",
        label: "Damage, Modding & Combat",
        description: "Multiplicative buckets, status reworks, shield gating, armor cap, and Focus.",
    },
    {
        id: "mastery-economy",
        label: "Mastery, Relics & Economy",
        description: "Mastery XP math, Forma Rank-40 rules, Radshares, Syndicates, and Platinum.",
    },
    {
        id: "endgame-systems",
        label: "Endgame Systems",
        description: "Adversaries, Helminth, Archon Shards, Incarnons, Archimedea, and farming loops.",
    },
];

export type HandbookHeading = {
    id: string;
    text: string;
    level: 2 | 3;
};

export type HandbookToolLink = {
    label: string;
    page: PageKey;
    description?: string;
};

export type HandbookRenderContext = {
    onNavigatePage: (page: PageKey) => void;
    onSelectArticle: (articleId: string, anchorId?: string) => void;
};

export type HandbookArticle = {
    id: string;
    trackId: HandbookTrackId;
    title: string;
    eyebrow: string;
    summary: string;
    readTimeMinutes: number;
    lastUpdated: string;
    keywords: string[];
    spoilerMilestone?: string;
    toolLinks: HandbookToolLink[];
    headings: HandbookHeading[];
    render: (ctx: HandbookRenderContext) => ReactNode;
};

export type MythDomain =
    | "Damage & Modding"
    | "Mastery & Affinity"
    | "Relics & Trading"
    | "Syndicates & Standing"
    | "Endgame & Adversaries"
    | "Defense & Survival";

export const MYTH_DOMAINS: readonly MythDomain[] = [
    "Damage & Modding",
    "Defense & Survival",
    "Mastery & Affinity",
    "Relics & Trading",
    "Syndicates & Standing",
    "Endgame & Adversaries",
];

export type HandbookSourceRef = {
    label: string;
    url: string;
};

export type HandbookMyth = {
    id: string;
    domain: MythDomain;
    myth: string;
    reality: string;
    edgeCases?: string;
    keywords: string[];
    spoilerMilestone?: string;
    toolLink?: HandbookToolLink;
    reviewedDate: string;
    sources: readonly HandbookSourceRef[];
};

export type FaqCategory =
    | "Getting Started"
    | "Builds & Damage"
    | "Progression & Unlocks"
    | "Farming & Economy"
    | "Endgame";

export const FAQ_CATEGORIES: readonly FaqCategory[] = [
    "Getting Started",
    "Builds & Damage",
    "Progression & Unlocks",
    "Farming & Economy",
    "Endgame",
];

export type HandbookFaq = {
    id: string;
    category: FaqCategory;
    question: string;
    answer: string;
    keywords: string[];
    spoilerMilestone?: string;
    toolLink?: HandbookToolLink;
    reviewedDate: string;
    sources: readonly HandbookSourceRef[];
};

export type HandbookSearchResult = {
    id: string;
    kind: "article" | "myth" | "faq";
    articleId: string;
    anchorId?: string;
    title: string;
    snippet: string;
    categoryLabel: string;
    spoilerMilestone?: string;
    score: number;
};
