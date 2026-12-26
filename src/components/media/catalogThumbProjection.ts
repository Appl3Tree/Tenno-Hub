import type { CatalogMediaTreatment, ResolvedCatalogMedia } from "../../domain/catalog/catalogMedia";
import { isSpoilerPrereqConcealed } from "../../domain/logic/spoilerRegionAccess";

export type ProjectedCatalogMedia =
    | {
          status: "resolved";
          treatment: Exclude<CatalogMediaTreatment, "spoiler_concealed" | "unmapped">;
          assetToken?: string;
          badge?: string;
          builtinKey?: string;
      }
    | {
          status: "spoiler_concealed";
          spoilerPrereq?: string;
      }
    | {
          status: "unmapped";
      };

export function getThumbMediaBaseUrl(): string {
    const raw = typeof import.meta !== "undefined" && import.meta.env?.BASE_URL ? import.meta.env.BASE_URL : "/";
    return raw.endsWith("/") ? raw : `${raw}/`;
}

function buildProjectedMediaUrls(assetToken: string): { assetKey: string; thumbUrl: string; detailUrl: string } {
    const hasDetail = assetToken.endsWith("+");
    const assetKey = hasDetail ? assetToken.slice(0, -1) : assetToken;
    const base = getThumbMediaBaseUrl();
    const thumbUrl = `${base}media/v1/${assetKey}.webp`;
    const detailUrl = hasDetail ? `${base}media/v1/${assetKey}@2x.webp` : thumbUrl;
    return { assetKey, thumbUrl, detailUrl };
}

export function isProjectedSpoilerConcealed(
    prereqId: string | undefined,
    spoilerProtection: boolean,
    completedPrereqs: Readonly<Record<string, boolean>>,
): boolean {
    return spoilerProtection && (!prereqId || isSpoilerPrereqConcealed(prereqId, true, completedPrereqs));
}

export function buildProjectedCatalogMedia(resolved: ResolvedCatalogMedia): ProjectedCatalogMedia | undefined {
    if (resolved.status === "loading") return undefined;
    if (resolved.status === "spoiler_concealed" || resolved.spoilerPrereq) {
        return {
            status: "spoiler_concealed",
            ...(resolved.spoilerPrereq ? { spoilerPrereq: resolved.spoilerPrereq } : {}),
        };
    }
    if (resolved.status === "unmapped") {
        return { status: "unmapped" };
    }
    if (resolved.treatment === "svg_builtin") {
        return {
            status: "resolved",
            treatment: "svg_builtin",
            ...(resolved.builtinKey ? { builtinKey: resolved.builtinKey } : {}),
        };
    }
    if (!resolved.assetKey) {
        return { status: "unmapped" };
    }
    const assetToken =
        resolved.detailUrl && resolved.detailUrl !== resolved.thumbUrl
            ? `${resolved.assetKey}+`
            : resolved.assetKey;
    return {
        status: "resolved",
        treatment:
            resolved.treatment === "spoiler_concealed" || resolved.treatment === "unmapped"
                ? "direct"
                : resolved.treatment,
        assetToken,
        ...(resolved.badge ? { badge: resolved.badge } : {}),
    };
}

export function resolveProjectedCatalogMedia(
    projected: ProjectedCatalogMedia,
    canonicalId: string | null = null,
): ResolvedCatalogMedia {
    if (projected.status === "spoiler_concealed") {
        return {
            status: "spoiler_concealed",
            canonicalId,
            assetKey: null,
            thumbUrl: null,
            detailUrl: null,
            treatment: "spoiler_concealed",
            spoilerPrereq: projected.spoilerPrereq,
        };
    }
    if (projected.status === "unmapped") {
        return {
            status: "unmapped",
            canonicalId,
            assetKey: null,
            thumbUrl: null,
            detailUrl: null,
            treatment: "unmapped",
        };
    }
    if (projected.treatment === "svg_builtin") {
        return {
            status: "resolved",
            canonicalId,
            assetKey: null,
            thumbUrl: null,
            detailUrl: null,
            treatment: "svg_builtin",
            builtinKey: projected.builtinKey,
        };
    }
    if (!projected.assetToken) {
        return {
            status: "unmapped",
            canonicalId,
            assetKey: null,
            thumbUrl: null,
            detailUrl: null,
            treatment: "unmapped",
        };
    }
    const { assetKey, thumbUrl, detailUrl } = buildProjectedMediaUrls(projected.assetToken);
    return {
        status: "resolved",
        canonicalId,
        assetKey,
        thumbUrl,
        detailUrl,
        treatment: projected.treatment,
        badge: projected.badge,
    };
}
