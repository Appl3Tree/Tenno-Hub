import { describe, expect, it } from "vitest";
import { NAV_ROUTES } from "../routes";
import { buildRouteHash, buildRouteHref, parseRouteHash } from "../routeHash";

describe("routeHash", () => {
    it("round-trips every NAV_ROUTES entry cleanly", () => {
        for (const route of NAV_ROUTES) {
            const hash = buildRouteHash(route.key);
            const parsed = parseRouteHash(hash);
            expect(parsed).not.toBeNull();
            expect(parsed?.page).toBe(route.key);
        }
    });

    it("preserves query parameters for deep links like shared Build Planner URLs", () => {
        const hash = buildRouteHash("build_planner", { b: "eJzTestPayload_123" });
        expect(hash).toBe("#/build-planner?b=eJzTestPayload_123");
        const parsed = parseRouteHash(hash);
        expect(parsed?.page).toBe("build_planner");
        expect(parsed?.params.get("b")).toBe("eJzTestPayload_123");
    });

    it("ignores #search-detail hashes so the catalog inspector owns them", () => {
        expect(parseRouteHash("#search-detail?kind=item&id=items:/Lotus/Foo")).toBeNull();
        expect(parseRouteHash("")).toBeNull();
        expect(parseRouteHash("#/does-not-exist")).toBeNull();
    });

    it("supports legacy alias slugs and builds full hrefs against GitHub Pages base paths", () => {
        expect(parseRouteHash("#/relics")?.page).toBe("relic_planner");
        expect(parseRouteHash("#/requirements")?.page).toBe("requirements");
        expect(parseRouteHash("#/farming")?.page).toBe("requirements");
        expect(parseRouteHash("#/codex")?.page).toBe("codex");
        expect(parseRouteHash("#/codex?update=42&cat=warframes")?.page).toBe("codex");
        expect(parseRouteHash("#/codex?update=42&cat=warframes")?.params.get("update")).toBe("42");
        expect(parseRouteHash("#/star-chart")?.page).toBe("starchart");
        expect(parseRouteHash("#/mastery")?.page).toBe("mastery");

        const href = buildRouteHref(
            "build_planner",
            { b: "abc" },
            { origin: "https://appl3tree.github.io", pathname: "/Tenno-Hub/", search: "" },
        );
        expect(href).toBe("https://appl3tree.github.io/Tenno-Hub/#/build-planner?b=abc");
    });
});
