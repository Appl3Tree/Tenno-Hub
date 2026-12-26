import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { loadHtml as load } from "../../../test/htmlQuery";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const mockTrackerState = {
    state: {
        prereqs: { completed: {} as Record<string, boolean> },
        syndicates: [] as Array<{ id: string; rank: number }>,
        player: { masteryRank: null as number | null },
        missions: { nodeCompleted: {}, steelPathNodeCompleted: {} },
        intrinsics: { railjack: {}, duviri: {} },
        inventory: { counts: {} },
        accountObservations: {},
        mastery: { mastered: {} },
    },
};

vi.mock("../../../store/store", () => {
    const useTrackerStore = <T,>(selector?: (store: typeof mockTrackerState) => T) =>
        selector ? selector(mockTrackerState) : mockTrackerState;
    useTrackerStore.getState = () => mockTrackerState;
    return { useTrackerStore };
});

vi.mock("../../../store/storeBridge", () => ({
    useTrackerUserState: <T,>(selector: (state: typeof mockTrackerState.state) => T) =>
        selector(mockTrackerState.state),
    getTrackerUserState: () => mockTrackerState.state,
    dispatchTrackerAction: (fn: (store: typeof mockTrackerState) => void) => fn(mockTrackerState),
    ensureTrackerStoreLoaded: async () => ({ getState: () => mockTrackerState, subscribe: () => () => {} }),
    registerTrackerStore: () => {},
}));

import {
    clearCatalogMediaManifestCache,
    resolveCatalogMediaEntry,
    seedCatalogMediaManifest,
} from "../../../domain/catalog/catalogMedia";
import { PR } from "../../../domain/ids/prereqIds";
import { CatalogThumb } from "../CatalogThumb";
import {
    buildProjectedCatalogMedia,
    isProjectedSpoilerConcealed,
} from "../catalogThumbProjection";
import { ProjectedCatalogThumb } from "../ProjectedCatalogThumb";

const MANIFEST_PATH = path.resolve(process.cwd(), "public/data/catalog-media.v1.auto.json.gz");
const MANIFEST_DOC = JSON.parse(zlib.gunzipSync(fs.readFileSync(MANIFEST_PATH)).toString("utf8"));

function projectFromManifest(options: Parameters<typeof resolveCatalogMediaEntry>[0]) {
    seedCatalogMediaManifest(MANIFEST_DOC);
    const resolved = resolveCatalogMediaEntry(options);
    return { resolved, projected: buildProjectedCatalogMedia(resolved) };
}

describe("ProjectedCatalogThumb dossier media projection contract", () => {
    afterEach(() => {
        mockTrackerState.state.prereqs.completed = {};
        clearCatalogMediaManifestCache();
        vi.restoreAllMocks();
    });

    it("renders projected blueprint_product with backdrop and 100× badge without requesting global manifest", () => {
        const { resolved, projected } = projectFromManifest({
            id: "items:/Lotus/Types/StoreItems/Consumables/HundredCipherBlueprint",
            name: "100x Cipher Blueprint",
            kind: "item",
            spoilerProtection: true,
            completedPrereqs: {},
        });

        expect(projected).toMatchObject({
            status: "resolved",
            treatment: "blueprint_product",
            badge: "100×",
        });

        clearCatalogMediaManifestCache();
        const fetchSpy = vi.spyOn(globalThis, "fetch");

        const projectedHtml = renderToStaticMarkup(
            createElement(ProjectedCatalogThumb, {
                catalogId: "items:/Lotus/Types/StoreItems/Consumables/HundredCipherBlueprint",
                entityKind: "item",
                name: "100x Cipher Blueprint",
                projectedMedia: projected,
                alt: "100x Cipher Blueprint",
                size: "md",
                eager: true,
            }),
        );
        expect(fetchSpy).not.toHaveBeenCalled();

        seedCatalogMediaManifest(MANIFEST_DOC);
        const directCatalogThumbHtml = renderToStaticMarkup(
            createElement(CatalogThumb, {
                catalogId: "items:/Lotus/Types/StoreItems/Consumables/HundredCipherBlueprint",
                entityKind: "item",
                name: "100x Cipher Blueprint",
                alt: "100x Cipher Blueprint",
                size: "md",
                eager: true,
            }),
        );

        expect(projectedHtml).toBe(directCatalogThumbHtml);

        const $ = load(projectedHtml, undefined, false);
        const root = $("[data-catalog-thumb]");
        expect(root.attr("data-media-status")).toBe("resolved");
        expect(root.attr("data-media-treatment")).toBe("blueprint_product");
        expect(root.attr("data-media-asset")).toBe(resolved.assetKey);
        expect(root.find('svg rect[fill="#0b2444"]').length).toBe(1);
        expect(root.find("img").attr("src")).toBe(resolved.thumbUrl);
        expect(root.find("img").attr("alt")).toBe("100x Cipher Blueprint (Blueprint)");
        expect(root.find("img").attr("loading")).toBe("eager");
        expect(root.text()).toContain("100×");
    });

    it("preserves blueprint_part BP badge, beast_claws icon, relic ring, svg_builtin, and 2x detail srcSet without manifest fetch", () => {
        const partBp = projectFromManifest({ name: "Ash Prime Chassis Blueprint", kind: "item" });
        const claws = projectFromManifest({ name: "Smeeta Claws", kind: "item" });
        const relic = projectFromManifest({ id: "data:relic/lith/a1", name: "Lith A1 Relic", kind: "item" });
        const focus = projectFromManifest({ id: "focus:AP_TACTIC", name: "Naramon" });

        clearCatalogMediaManifestCache();
        const fetchSpy = vi.spyOn(globalThis, "fetch");

        const $part = load(
            renderToStaticMarkup(
                createElement(ProjectedCatalogThumb, {
                    name: "Ash Prime Chassis Blueprint",
                    projectedMedia: partBp.projected,
                    size: "lg",
                }),
            ),
            undefined,
            false,
        );
        expect($part("[data-catalog-thumb]").attr("data-media-treatment")).toBe("blueprint_part");
        expect($part("[data-catalog-thumb]").text()).toContain("BP");
        if (partBp.resolved.detailUrl && partBp.resolved.detailUrl !== partBp.resolved.thumbUrl) {
            expect($part("img").attr("srcset")).toBe(`${partBp.resolved.thumbUrl} 1x, ${partBp.resolved.detailUrl} 2x`);
        }

        const $claws = load(
            renderToStaticMarkup(
                createElement(ProjectedCatalogThumb, {
                    name: "Smeeta Claws",
                    projectedMedia: claws.projected,
                    size: "md",
                }),
            ),
            undefined,
            false,
        );
        expect($claws("[data-catalog-thumb]").attr("data-media-treatment")).toBe("beast_claws");
        expect($claws('svg path[d="M3 13 8 3M7 13 12 3M11 13 14 7"]').length).toBe(1);

        const $relic = load(
            renderToStaticMarkup(
                createElement(ProjectedCatalogThumb, {
                    catalogId: "data:relic/lith/a1",
                    name: "Lith A1 Relic",
                    projectedMedia: relic.projected,
                    size: "md",
                }),
            ),
            undefined,
            false,
        );
        expect($relic("[data-catalog-thumb]").attr("data-media-treatment")).toBe("relic_intact");
        expect($relic("img").attr("src")).toBe(relic.resolved.thumbUrl);

        const $focus = load(
            renderToStaticMarkup(
                createElement(ProjectedCatalogThumb, {
                    catalogId: "focus:AP_TACTIC",
                    name: "Naramon",
                    projectedMedia: focus.projected,
                    size: "md",
                }),
            ),
            undefined,
            false,
        );
        expect($focus("[data-catalog-thumb]").attr("data-media-treatment")).toBe("svg_builtin");
        expect($focus("img").attr("src")).toBeTruthy();
        expect($focus("img").attr("style")).toContain("invert(1)");

        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("keeps spoiler-protected entries fail-closed with no protected URL in projection or markup and no manifest fetch", () => {
        seedCatalogMediaManifest(MANIFEST_DOC);
        const revealedAtBuild = resolveCatalogMediaEntry({
            id: "items:/Lotus/Powersuits/DemonFrame/DemonFrame",
            name: "Uriel",
            kind: "item",
            spoilerProtection: false,
            completedPrereqs: {},
        });
        expect(revealedAtBuild.status).toBe("resolved");
        expect(revealedAtBuild.assetKey).toBeTruthy();

        const concealedAtBuild = resolveCatalogMediaEntry({
            id: "items:/Lotus/Powersuits/DemonFrame/DemonFrame",
            name: "Uriel",
            kind: "item",
            spoilerProtection: true,
            completedPrereqs: {},
        });
        const projected = buildProjectedCatalogMedia(concealedAtBuild);
        const projectedFromRevealed = buildProjectedCatalogMedia(revealedAtBuild);

        expect(projected).toEqual({
            status: "spoiler_concealed",
            spoilerPrereq: concealedAtBuild.spoilerPrereq,
        });
        expect(projectedFromRevealed).toEqual(projected);
        expect(JSON.stringify(projected)).not.toContain(revealedAtBuild.assetKey!);
        expect(JSON.stringify(projected)).not.toContain("media/v1/");

        clearCatalogMediaManifestCache();
        const fetchSpy = vi.spyOn(globalThis, "fetch");

        const html = renderToStaticMarkup(
            createElement(ProjectedCatalogThumb, {
                catalogId: "items:/Lotus/Powersuits/DemonFrame/DemonFrame",
                entityKind: "item",
                name: "Uriel",
                projectedMedia: projected,
                alt: "Uriel",
                size: "md",
            }),
        );

        expect(fetchSpy).not.toHaveBeenCalled();
        expect(html).not.toContain(revealedAtBuild.assetKey!);
        expect(html).not.toContain("media/v1/");

        const $ = load(html, undefined, false);
        const root = $("[data-catalog-thumb]");
        expect(root.attr("data-media-status")).toBe("spoiler_concealed");
        expect(root.attr("data-media-treatment")).toBe("spoiler_concealed");
        expect(root.attr("data-media-asset")).toBe("");
        expect(root.attr("role")).toBe("img");
        expect(root.attr("aria-label")).toBe("Spoiler-protected catalog entry");
        expect(root.find("img").length).toBe(0);
        expect(root.find('svg rect[x="5"][y="11"]').length).toBe(1);

        // Fail-closed and reactive spoiler gate checks
        expect(isProjectedSpoilerConcealed(undefined, true, {})).toBe(true);
        expect(isProjectedSpoilerConcealed(concealedAtBuild.spoilerPrereq, true, {})).toBe(true);
        expect(isProjectedSpoilerConcealed(concealedAtBuild.spoilerPrereq, false, {})).toBe(false);
        expect(
            isProjectedSpoilerConcealed(concealedAtBuild.spoilerPrereq, true, {
                [concealedAtBuild.spoilerPrereq!]: true,
            }),
        ).toBe(false);
        expect(isProjectedSpoilerConcealed(PR.DUVIRI_PARADOX, true, { [PR.DUVIRI_PARADOX]: true })).toBe(true);
        expect(
            isProjectedSpoilerConcealed(PR.DUVIRI_PARADOX, true, {
                [PR.DUVIRI_PARADOX]: true,
                [PR.JUNCTION_SATURN_URANUS]: true,
            }),
        ).toBe(false);
    });

    it("renders verified unmapped state without manifest fetch and omits projection when loading", () => {
        clearCatalogMediaManifestCache();
        const loadingResolved = resolveCatalogMediaEntry({ name: "Ash Prime" });
        expect(buildProjectedCatalogMedia(loadingResolved)).toBeUndefined();

        const unmapped = buildProjectedCatalogMedia({
            status: "unmapped",
            canonicalId: null,
            assetKey: null,
            thumbUrl: null,
            detailUrl: null,
            treatment: "unmapped",
        });
        expect(unmapped).toEqual({ status: "unmapped" });

        const fetchSpy = vi.spyOn(globalThis, "fetch");
        const html = renderToStaticMarkup(
            createElement(ProjectedCatalogThumb, {
                name: "Unknown Prototype",
                projectedMedia: unmapped,
                size: "md",
            }),
        );
        expect(fetchSpy).not.toHaveBeenCalled();

        const $ = load(html, undefined, false);
        const root = $("[data-catalog-thumb]");
        expect(root.attr("data-media-status")).toBe("unmapped");
        expect(root.attr("data-media-treatment")).toBe("unmapped");
        expect(root.find("img").length).toBe(0);
        expect(root.find("svg path").length).toBeGreaterThan(0);
    });
});
