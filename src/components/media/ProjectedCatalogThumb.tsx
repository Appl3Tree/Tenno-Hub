import { lazy, Suspense } from "react";
import { useFarmingPlannerPreferences } from "../../lib/farmingPlannerPreferences";
import { useTrackerUserState } from "../../store/storeBridge";
import {
    isProjectedSpoilerConcealed,
    resolveProjectedCatalogMedia,
    type ProjectedCatalogMedia,
} from "./catalogThumbProjection";
import { SIZE_CLASSES, type CatalogThumbSize } from "./catalogThumbAssets";
import { CatalogThumbView } from "./CatalogThumbView";

const LazyCatalogThumb = lazy(() =>
    import("./CatalogThumb").then((mod) => ({ default: mod.CatalogThumb })),
);

const EMPTY_COMPLETED_PREREQS: Readonly<Record<string, boolean>> = {};

export interface ProjectedCatalogThumbProps {
    name: string;
    catalogId?: string | null;
    entityKind?: string | null;
    projectedMedia?: ProjectedCatalogMedia | null;
    spoilerRevealed?: boolean;
    alt?: string;
    size?: CatalogThumbSize;
    fit?: "contain" | "cover";
    eager?: boolean;
    className?: string;
}

export function ProjectedCatalogThumb({
    name,
    catalogId,
    entityKind,
    projectedMedia,
    spoilerRevealed = false,
    alt,
    size = "sm",
    fit = "contain",
    eager = false,
    className = "",
}: ProjectedCatalogThumbProps) {
    const isProjectedSpoiler = projectedMedia?.status === "spoiler_concealed";
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const effectiveSpoilerProtection = spoilerRevealed ? false : spoilerProtection;
    const completedPrereqs = useTrackerUserState((state) =>
        isProjectedSpoiler && effectiveSpoilerProtection
            ? state.prereqs.completed
            : EMPTY_COMPLETED_PREREQS,
    );

    if (projectedMedia) {
        if (projectedMedia.status === "resolved" || projectedMedia.status === "unmapped") {
            return (
                <CatalogThumbView
                    resolved={resolveProjectedCatalogMedia(projectedMedia, catalogId ?? null)}
                    alt={alt}
                    size={size}
                    fit={fit}
                    eager={eager}
                    className={className}
                />
            );
        }

        if (isProjectedSpoilerConcealed(projectedMedia.spoilerPrereq, effectiveSpoilerProtection, completedPrereqs)) {
            return (
                <CatalogThumbView
                    resolved={resolveProjectedCatalogMedia(projectedMedia, catalogId ?? null)}
                    alt={alt}
                    size={size}
                    fit={fit}
                    eager={eager}
                    className={className}
                />
            );
        }
    }

    const placeholder = (
        <span
            aria-hidden="true"
            className={`inline-block shrink-0 border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] ${SIZE_CLASSES[size]} ${className}`}
        />
    );
    if (typeof window === "undefined") return placeholder;
    return (
        <Suspense fallback={placeholder}>
            <LazyCatalogThumb
                name={name}
                catalogId={catalogId}
                entityKind={entityKind}
                spoilerRevealed={spoilerRevealed}
                alt={alt}
                size={size}
                fit={fit}
                eager={eager}
                className={className}
            />
        </Suspense>
    );
}
