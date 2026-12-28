import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NAV_ROUTES } from "../../../app/routes";
import {
    resetFarmingPlannerPreferences,
    setFarmingPlannerPreferences,
} from "../../../lib/farmingPlannerPreferences";
import Handbook from "../../Handbook";
import SpoilerVeil from "../SpoilerVeil";
import { HANDBOOK_ARTICLES, searchHandbook } from "../handbookDeepGuides";
import { HANDBOOK_FAQS } from "../handbookFaqData";
import { HANDBOOK_MYTHS } from "../handbookMythsData";
import {
    HANDBOOK_RETURN_PAGE_KEY,
    HANDBOOK_TRACKS,
    getHandbookReturnPage,
    saveHandbookReturnPage,
} from "../handbookTypes";

function installMemoryStorage(): void {
    const store = new Map<string, string>();
    const storage: Storage = {
        get length() {
            return store.size;
        },
        clear() {
            store.clear();
        },
        getItem(key: string) {
            return store.get(key) ?? null;
        },
        key(index: number) {
            return Array.from(store.keys())[index] ?? null;
        },
        removeItem(key: string) {
            store.delete(key);
        },
        setItem(key: string, value: string) {
            store.set(key, String(value));
        },
    };
    Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });
    Object.defineProperty(globalThis, "sessionStorage", { value: storage, configurable: true });
}

describe("Tenno's Handbook knowledge base", () => {
    beforeEach(() => {
        installMemoryStorage();
        resetFarmingPlannerPreferences();
    });

    afterEach(() => {
        resetFarmingPlannerPreferences();
    });

    it("validates every article ID, track mapping, and deep-link PageKey against NAV_ROUTES", () => {
        const validRouteKeys = new Set(NAV_ROUTES.map((route) => route.key));
        const validTrackIds = new Set(HANDBOOK_TRACKS.map((track) => track.id));
        const articleIds = new Set<string>();

        expect(HANDBOOK_TRACKS).toHaveLength(5);
        expect(HANDBOOK_MYTHS.length).toBeGreaterThanOrEqual(28);
        expect(HANDBOOK_FAQS.length).toBeGreaterThanOrEqual(20);

        for (const article of HANDBOOK_ARTICLES) {
            expect(articleIds.has(article.id)).toBe(false);
            articleIds.add(article.id);
            expect(validTrackIds.has(article.trackId)).toBe(true);
            for (const link of article.toolLinks) {
                expect(validRouteKeys.has(link.page), `${article.id} -> ${link.page}`).toBe(true);
            }
        }

        const mythIds = new Set<string>();
        for (const myth of HANDBOOK_MYTHS) {
            expect(mythIds.has(myth.id)).toBe(false);
            mythIds.add(myth.id);
            if (myth.toolLink) {
                expect(validRouteKeys.has(myth.toolLink.page), `${myth.id} -> ${myth.toolLink.page}`).toBe(true);
            }
        }

        const faqIds = new Set<string>();
        for (const faq of HANDBOOK_FAQS) {
            expect(faqIds.has(faq.id)).toBe(false);
            faqIds.add(faq.id);
            if (faq.toolLink) {
                expect(validRouteKeys.has(faq.toolLink.page), `${faq.id} -> ${faq.toolLink.page}`).toBe(true);
            }
        }
    });

    it("enforces reviewedDate and exact non-root Warframe source citations on every Myth and FAQ", () => {
        const primarySourcePattern = /^https:\/\/(wiki\.warframe\.com\/w\/.+|www\.warframe\.com\/.+)/;
        const datePattern = /^\d{4}-\d{2}-\d{2}$/;

        expect(HANDBOOK_MYTHS).toHaveLength(33);
        expect(HANDBOOK_FAQS).toHaveLength(22);

        for (const myth of HANDBOOK_MYTHS) {
            expect(myth.reviewedDate, `${myth.id} reviewedDate`).toMatch(datePattern);
            expect(myth.sources.length, `${myth.id} sources`).toBeGreaterThanOrEqual(1);
            const seenUrls = new Set<string>();
            for (const src of myth.sources) {
                expect(src.label.trim().length, `${myth.id} source label`).toBeGreaterThan(0);
                expect(src.url, `${myth.id} source url`).toMatch(primarySourcePattern);
                expect(seenUrls.has(src.url), `${myth.id} duplicate url ${src.url}`).toBe(false);
                seenUrls.add(src.url);
            }
        }

        for (const faq of HANDBOOK_FAQS) {
            expect(faq.reviewedDate, `${faq.id} reviewedDate`).toMatch(datePattern);
            expect(faq.sources.length, `${faq.id} sources`).toBeGreaterThanOrEqual(1);
            const seenUrls = new Set<string>();
            for (const src of faq.sources) {
                expect(src.label.trim().length, `${faq.id} source label`).toBeGreaterThan(0);
                expect(src.url, `${faq.id} source url`).toMatch(primarySourcePattern);
                expect(seenUrls.has(src.url), `${faq.id} duplicate url ${src.url}`).toBe(false);
                seenUrls.add(src.url);
            }
        }
    });

    it("renders FAQ and Myth external source links with target=_blank and rel=noopener noreferrer", () => {
        const faqArticle = HANDBOOK_ARTICLES.find((a) => a.id === "quick-start-faq");
        const mythsArticle = HANDBOOK_ARTICLES.find((a) => a.id === "myths-mechanics");
        expect(faqArticle).toBeDefined();
        expect(mythsArticle).toBeDefined();

        const ctx = { onNavigatePage: () => {}, onSelectArticle: () => {} };
        const faqHtml = renderToStaticMarkup(faqArticle!.render(ctx));
        const mythsHtml = renderToStaticMarkup(mythsArticle!.render(ctx));

        expect(faqHtml).toContain('href="https://wiki.warframe.com/w/Platinum"');
        expect(faqHtml).toContain('target="_blank"');
        expect(faqHtml).toContain('rel="noopener noreferrer"');
        expect(faqHtml).toContain("Verified 2026-12-19");

        expect(mythsHtml).toContain('href="https://wiki.warframe.com/w/Condition_Overload_(Mechanic)"');
        expect(mythsHtml).toContain('target="_blank"');
        expect(mythsHtml).toContain('rel="noopener noreferrer"');
        expect(mythsHtml).toContain("Verified 2026-12-19");
    });

    it("matches Myths, FAQs, and Articles across full-text search queries", () => {
        const armorResults = searchHandbook("2700");
        expect(armorResults.some((r) => r.kind === "myth" && r.articleId === "myths-mechanics")).toBe(true);

        const shieldGateResults = searchHandbook("shield gate");
        expect(shieldGateResults.some((r) => r.kind === "myth" && r.anchorId === "myth-shield-gate-formula")).toBe(true);
        expect(shieldGateResults.some((r) => r.kind === "article" && r.articleId === "armor-shields-gating")).toBe(true);

        const starterPlatResults = searchHandbook("starter platinum");
        expect(starterPlatResults.some((r) => r.kind === "faq" && r.anchorId === "faq-starter-plat")).toBe(true);
        expect(starterPlatResults.some((r) => r.kind === "myth" && r.anchorId === "myth-starter-plat-tradeable")).toBe(true);

        const valenceResults = searchHandbook("valence");
        expect(valenceResults.some((r) => r.kind === "myth" && r.anchorId === "myth-valence-fusion-math")).toBe(true);
        expect(valenceResults.some((r) => r.kind === "article" && r.articleId === "adversaries-nemesis")).toBe(true);
    });

    it("persists and resolves handbook return pages safely without looping", () => {
        expect(getHandbookReturnPage()).toBe("dashboard");

        saveHandbookReturnPage("build_planner");
        expect(sessionStorage.getItem(HANDBOOK_RETURN_PAGE_KEY)).toBe("build_planner");
        expect(getHandbookReturnPage()).toBe("build_planner");

        saveHandbookReturnPage("handbook");
        expect(getHandbookReturnPage()).toBe("build_planner");
    });

    it("renders Handbook shell with all 5 reading tracks and quick links", () => {
        const html = renderToStaticMarkup(createElement(Handbook));
        for (const track of HANDBOOK_TRACKS) {
            expect(html).toContain(track.label.replaceAll("&", "&amp;"));
        }
        expect(html).toContain("← Back to App");
        expect(html).toContain("On This Page");
    });

    it("hides spoiler content when spoilerProtection is enabled and reveals it on click", async () => {
        setFarmingPlannerPreferences({ spoilerProtection: true });
        const veiledHtml = renderToStaticMarkup(
            createElement(SpoilerVeil, {
                milestone: "Post-The New War (Whispers in the Walls)",
                children: createElement("p", null, "Cavia Rank 2 Helminth Coalescent Segment secret."),
            }),
        );
        expect(veiledHtml).toContain("Spoiler Protected — Post-The New War (Whispers in the Walls)");
        expect(veiledHtml).toContain("Reveal This Section");
        expect(veiledHtml).not.toContain("Cavia Rank 2 Helminth Coalescent Segment secret.");

        class MockDomClass {}
        type DomNode = {
            nodeType: number;
            tagName?: string;
            nodeValue?: string | null;
            textContent: string;
            childNodes: DomNode[];
            parentNode: DomNode | null;
            ownerDocument: unknown;
            style: Record<string, string>;
            attributes: Record<string, string>;
            listeners: Record<string, Array<(event: unknown) => void>>;
            className: string;
            appendChild: (child: DomNode) => DomNode;
            insertBefore: (child: DomNode, ref: DomNode | null) => DomNode;
            removeChild: (child: DomNode) => DomNode;
            setAttribute: (name: string, value: string) => void;
            removeAttribute: (name: string) => void;
            addEventListener: (type: string, cb: (event: unknown) => void) => void;
            removeEventListener: (type: string, cb: (event: unknown) => void) => void;
            dispatchEvent: (event: { type: string; target?: unknown }) => boolean;
            click?: () => void;
        };

        const doc: Record<string, unknown> = { nodeType: 9, defaultView: globalThis };
        function makeNode(nodeType: number, tagName?: string, text = ""): DomNode {
            const node: DomNode = {
                nodeType,
                tagName: tagName?.toUpperCase(),
                nodeValue: nodeType === 3 || nodeType === 8 ? text : null,
                textContent: text,
                childNodes: [],
                parentNode: null,
                ownerDocument: doc,
                style: {},
                attributes: {},
                listeners: {},
                className: "",
                appendChild(child) {
                    if (child.parentNode) child.parentNode.removeChild(child);
                    child.parentNode = node;
                    node.childNodes.push(child);
                    return child;
                },
                insertBefore(child, ref) {
                    if (!ref) return node.appendChild(child);
                    if (child.parentNode) child.parentNode.removeChild(child);
                    const idx = node.childNodes.indexOf(ref);
                    child.parentNode = node;
                    if (idx === -1) node.childNodes.push(child);
                    else node.childNodes.splice(idx, 0, child);
                    return child;
                },
                removeChild(child) {
                    const idx = node.childNodes.indexOf(child);
                    if (idx >= 0) node.childNodes.splice(idx, 1);
                    child.parentNode = null;
                    return child;
                },
                setAttribute(name, value) {
                    node.attributes[name] = String(value);
                    if (name === "class") node.className = String(value);
                },
                removeAttribute(name) {
                    delete node.attributes[name];
                },
                addEventListener(type, cb) {
                    (node.listeners[type] ??= []).push(cb);
                },
                removeEventListener(type, cb) {
                    node.listeners[type] = (node.listeners[type] ?? []).filter((fn) => fn !== cb);
                },
                dispatchEvent(event) {
                    const target = event.target ?? node;
                    let cur: DomNode | null = node;
                    while (cur) {
                        for (const cb of cur.listeners[event.type] ?? []) {
                            cb({ ...event, target, currentTarget: cur, preventDefault() {}, stopPropagation() {} });
                        }
                        cur = cur.parentNode;
                    }
                    return true;
                },
            };
            if (tagName?.toUpperCase() === "BUTTON") {
                node.click = () => node.dispatchEvent({ type: "click", target: node });
            }
            return node;
        }

        const htmlEl = makeNode(1, "html");
        const bodyEl = makeNode(1, "body");
        htmlEl.appendChild(bodyEl);
        doc.documentElement = htmlEl;
        doc.body = bodyEl;
        doc.activeElement = bodyEl;
        doc.createElement = (tag: string) => makeNode(1, tag);
        doc.createElementNS = (_ns: string, tag: string) => makeNode(1, tag);
        doc.createTextNode = (text: string) => makeNode(3, undefined, String(text));
        doc.createComment = (text: string) => makeNode(8, undefined, String(text));
        doc.addEventListener = bodyEl.addEventListener;
        doc.removeEventListener = bodyEl.removeEventListener;

        const readText = (n: DomNode): string =>
            n.nodeType === 3
                ? n.nodeValue ?? ""
                : n.childNodes.length > 0
                    ? n.childNodes.map(readText).join(" ")
                    : n.textContent;
        const findButtons = (n: DomNode): DomNode[] => [
            ...(n.tagName === "BUTTON" ? [n] : []),
            ...n.childNodes.flatMap(findButtons),
        ];

        const g = globalThis as Record<string, unknown>;
        const prev = {
            window: g.window,
            document: g.document,
            Node: g.Node,
            Element: g.Element,
            HTMLElement: g.HTMLElement,
            HTMLIFrameElement: g.HTMLIFrameElement,
            addEventListener: g.addEventListener,
            removeEventListener: g.removeEventListener,
            IS_REACT_ACT_ENVIRONMENT: g.IS_REACT_ACT_ENVIRONMENT,
        };

        Object.assign(g, {
            window: g,
            document: doc,
            Node: MockDomClass,
            Element: MockDomClass,
            HTMLElement: MockDomClass,
            HTMLIFrameElement: MockDomClass,
            addEventListener: () => {},
            removeEventListener: () => {},
            IS_REACT_ACT_ENVIRONMENT: true,
        });

        const container = makeNode(1, "div");
        bodyEl.appendChild(container);
        const root = createRoot(container as unknown as Element);
        try {
            await act(async () => {
                root.render(
                    createElement(SpoilerVeil, {
                        milestone: "Post-The New War (1999)",
                        children: createElement("p", null, "Technocyte Coda revealed content."),
                    }),
                );
            });
            expect(readText(container)).toContain("Reveal This Section");
            expect(readText(container)).not.toContain("Technocyte Coda revealed content.");

            const revealButton = findButtons(container)[0];
            expect(revealButton).toBeDefined();
            await act(async () => {
                revealButton.click?.();
            });
            expect(readText(container)).toContain("Technocyte Coda revealed content.");
            expect(readText(container)).not.toContain("Reveal This Section");

            setFarmingPlannerPreferences({ spoilerProtection: false });
            await act(async () => {
                root.render(
                    createElement(SpoilerVeil, {
                        milestone: "Post-The New War (Whispers)",
                        children: createElement("p", null, "Directly visible when spoilerProtection is off."),
                    }),
                );
            });
            expect(readText(container)).toContain("Directly visible when spoilerProtection is off.");
            expect(readText(container)).not.toContain("Reveal This Section");
        } finally {
            await act(async () => {
                root.unmount();
            });
            Object.assign(g, prev);
        }
    });

    it("documents sourced Intrinsics Mastery XP totals (75,000 Railjack + 60,000 Duviri = 135,000 XP)", () => {
        const masteryArticle = HANDBOOK_ARTICLES.find((article) => article.id === "mastery-forma");
        expect(masteryArticle).toBeDefined();
        const html = renderToStaticMarkup(createElement("div", null, masteryArticle!.render({ onNavigatePage: () => {}, onSelectArticle: () => {} })));
        expect(html).toContain("1,500 / rank");
        expect(html).toContain("75,000 + 60,000");
        expect(html).toContain("135,000 XP total");
        expect(html).not.toContain("150,000 MR");
        expect(html).not.toContain("75,000 / tree");
    });

    it("keeps Arbitration and Steel Path unlock guidance aligned with Update 39 across Handbook surfaces", () => {
        const starChartArticle = HANDBOOK_ARTICLES.find((article) => article.id === "star-chart-steel-path");
        expect(starChartArticle).toBeDefined();
        expect(starChartArticle!.summary).toContain("Pluto → Eris Junction");
        expect(starChartArticle!.summary).not.toContain("Star Chart completion unlocks Arbitrations");

        const html = renderToStaticMarkup(createElement("div", null, starChartArticle!.render({ onNavigatePage: () => {}, onSelectArticle: () => {} })));
        expect(html).toContain("Pluto → Eris Junction");
        expect(html).toContain("Equip a Focus Lens");

        const faq = HANDBOOK_FAQS.find((entry) => entry.id === "faq-arbitrations-vs-steel-path");
        expect(faq).toBeDefined();
        expect(faq!.answer).toContain("Pluto → Eris Junction");
        expect(faq!.answer).toContain("Equip a Focus Lens");
    });
});
