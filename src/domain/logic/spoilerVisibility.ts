import { PR } from "../ids/prereqIds";
import { isSpoilerPrereqConcealed } from "./spoilerRegionAccess";

export type SpoilerSafeLabel = {
    concealed: boolean;
    label: string;
    subtitle: string;
    prereqId?: string;
};

/**
 * Single shared visibility decision for spoiler-gated entities across Catalog Search,
 * Dossier headers/breadcrumbs/titles, Handbook summaries, Star Chart, and related links (DEV-006).
 */
/**
 * Fallback spoiler prereq for progression-gated items (such as Mote Amp under
 * `/OperatorAmplifiers/`) that lack an exact media manifest tuple (DEV-006).
 */
export function resolveFallbackSpoilerPrereq(catalogId?: string): string | undefined {
    if (!catalogId) return undefined;
    if (catalogId.includes("/Lotus/Weapons/Sentients/OperatorAmplifiers/")) {
        return PR.SECOND_DREAM;
    }
    return undefined;
}

export function isEntitySpoilerConcealed(params: {
    spoilerPrereq?: string;
    catalogId?: string;
    spoilerProtection: boolean;
    completedPrereqs: Readonly<Record<string, boolean>> | null | undefined;
    explicitlyRevealed?: boolean;
}): boolean {
    if (params.explicitlyRevealed) return false;
    const effectivePrereq = params.spoilerPrereq ?? resolveFallbackSpoilerPrereq(params.catalogId);
    return isSpoilerPrereqConcealed(
        effectivePrereq,
        params.spoilerProtection,
        params.completedPrereqs,
    );
}

export function getSpoilerSafeEntityCopy(params: {
    displayName: string;
    subtitle?: string;
    kindLabel?: string;
    spoilerPrereq?: string;
    catalogId?: string;
    spoilerProtection: boolean;
    completedPrereqs: Readonly<Record<string, boolean>> | null | undefined;
    explicitlyRevealed?: boolean;
}): SpoilerSafeLabel {
    const effectivePrereq = params.spoilerPrereq ?? resolveFallbackSpoilerPrereq(params.catalogId);
    const concealed = isEntitySpoilerConcealed({ ...params, spoilerPrereq: effectivePrereq });
    if (!concealed) {
        return {
            concealed: false,
            label: params.displayName,
            subtitle: params.subtitle ?? "",
            prereqId: effectivePrereq,
        };
    }
    const kind = params.kindLabel ?? "Entry";
    return {
        concealed: true,
        label: `Protected ${kind}`,
        subtitle: "Spoiler-protected progression entry",
        prereqId: effectivePrereq,
    };
}
