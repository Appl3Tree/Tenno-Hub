import { memo, useMemo, useState } from "react";
import {
    resolveCatalogMediaEntry,
    useCatalogMediaManifestReady,
    useSpoilerMediaContext,
    type RelicRefinementTier,
} from "../../domain/catalog/catalogMedia";
import { buildBuiltinMediaUrl, type CatalogThumbSize } from "./catalogThumbAssets";
import {
    BlueprintBackdropSvg,
    CatalogThumbView,
    SpoilerLockSvg,
} from "./CatalogThumbView";

export type { CatalogThumbSize };

export interface CatalogThumbProps {
    name: string;
    catalogId?: string | null;
    entityKind?: string | null;
    refinement?: RelicRefinementTier | null;
    customWeaponId?: string | null;
    customWeaponName?: string | null;
    batchCount?: number | null;
    spoilerRevealed?: boolean;
    alt?: string;
    /** Legacy props kept strictly for backward-compatibility with existing callers; same-origin manifest takes precedence. */
    imageName?: string | null;
    wikiaThumbnail?: string | null;
    size?: CatalogThumbSize;
    fit?: "contain" | "cover";
    eager?: boolean;
    className?: string;
}

export const CatalogThumb = memo(function CatalogThumb({
    name,
    catalogId,
    entityKind,
    refinement,
    customWeaponId,
    customWeaponName,
    batchCount,
    spoilerRevealed = false,
    alt,
    size = "sm",
    fit = "contain",
    eager = false,
    className = "",
}: CatalogThumbProps) {
    const { spoilerProtection, completedPrereqs } = useSpoilerMediaContext();
    const effectiveSpoilerProtection = spoilerRevealed ? false : spoilerProtection;

    const manifestGen = useCatalogMediaManifestReady();
    const resolved = useMemo(
        () => resolveCatalogMediaEntry({
            id: catalogId,
            name,
            kind: entityKind,
            refinement,
            customWeaponId,
            customWeaponName,
            batchCount,
            spoilerProtection: effectiveSpoilerProtection,
            completedPrereqs,
        }),
        // Re-resolve on manifest failure or recovery. Only loading uses the placeholder;
        // the view renders unavailable artwork with its static fallback.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [
            manifestGen,
            catalogId,
            name,
            entityKind,
            refinement,
            customWeaponId,
            customWeaponName,
            batchCount,
            effectiveSpoilerProtection,
            completedPrereqs,
        ],
    );

    return (
        <CatalogThumbView
            resolved={resolved}
            alt={alt}
            size={size}
            fit={fit}
            eager={eager}
            className={className}
        />
    );
});

export function CatalogHeroArt({
    name,
    catalogId,
    entityKind,
    refinement,
    customWeaponId,
    customWeaponName,
    batchCount,
    spoilerRevealed = false,
    className = "",
}: {
    name: string;
    catalogId?: string | null;
    entityKind?: string | null;
    refinement?: RelicRefinementTier | null;
    customWeaponId?: string | null;
    customWeaponName?: string | null;
    batchCount?: number | null;
    spoilerRevealed?: boolean;
    className?: string;
}) {
    const manifestGen = useCatalogMediaManifestReady(true);
    const { spoilerProtection, completedPrereqs } = useSpoilerMediaContext();
    const effectiveSpoilerProtection = spoilerRevealed ? false : spoilerProtection;

    const resolved = useMemo(
        () =>
            resolveCatalogMediaEntry({
                id: catalogId,
                name,
                kind: entityKind,
                refinement,
                customWeaponId,
                customWeaponName,
                batchCount,
                spoilerProtection: effectiveSpoilerProtection,
                completedPrereqs,
            }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [
            manifestGen,
            catalogId,
            name,
            entityKind,
            refinement,
            customWeaponId,
            customWeaponName,
            batchCount,
            effectiveSpoilerProtection,
            completedPrereqs,
        ],
    );

    const primaryUrl = resolved.treatment === "svg_builtin"
        ? buildBuiltinMediaUrl(resolved.builtinKey)
        : (resolved.detailUrl ?? resolved.thumbUrl);
    const fallbackThumbUrl =
        resolved.treatment !== "svg_builtin" && resolved.thumbUrl && resolved.thumbUrl !== primaryUrl
            ? resolved.thumbUrl
            : null;

    const renderKey = `${resolved.canonicalId ?? ""}|${resolved.assetKey ?? ""}|${resolved.treatment}|${resolved.badge ?? ""}`;
    const [useFallback, setUseFallback] = useState<{ key: string; degraded: boolean; failed: boolean }>({
        key: renderKey,
        degraded: false,
        failed: false,
    });

    const isDegraded = useFallback.key === renderKey ? useFallback.degraded : false;
    const isFailed = useFallback.key === renderKey ? useFallback.failed : false;
    const activeUrl = isDegraded ? fallbackThumbUrl : primaryUrl;
    const isBlueprint =
        resolved.treatment === "blueprint_product" || resolved.treatment === "blueprint_part";
    const isRiven = resolved.treatment === "riven_card";
    const isSpoiler = resolved.status === "spoiler_concealed";

    const heroWellStyle = isSpoiler
        ? undefined
        : isBlueprint
            ? { background: "radial-gradient(circle at 50% 42%, #133866 0%, #07162c 100%)" }
            : isRiven
                ? { background: "radial-gradient(circle at 50% 42%, #351557 0%, #100520 100%)" }
                : { background: "radial-gradient(circle at 50% 42%, #1e2e4a 0%, #090f1c 100%)" };
    const isHeroFocusSvg = Boolean(resolved.builtinKey?.startsWith("focus:"));
    const heroImgFilterStyle = isHeroFocusSvg
        ? { filter: "invert(1) drop-shadow(0 4px 10px rgba(0, 0, 0, 0.85))" }
        : isBlueprint
            ? { filter: "drop-shadow(0 4px 12px rgba(0, 0, 0, 0.85)) drop-shadow(0 0 6px rgba(125, 211, 252, 0.36))" }
            : { filter: "drop-shadow(0 4px 10px rgba(0, 0, 0, 0.72)) drop-shadow(0 0 1.5px rgba(226, 232, 240, 0.38))" };

    return (
        <div
            data-catalog-hero=""
            data-media-status={resolved.status}
            data-media-treatment={resolved.treatment}
            data-media-asset={resolved.assetKey ?? ""}
            style={heroWellStyle}
            className={[
                "relative flex min-h-[168px] w-full items-center justify-center overflow-hidden rounded-2xl border",
                isBlueprint
                    ? "border-sky-400/55"
                    : isRiven
                        ? "border-purple-400/65"
                        : "border-[color:var(--wf-border-strong)]/75",
                className,
            ].join(" ")}
        >
            {isBlueprint ? <BlueprintBackdropSvg /> : null}
            {isSpoiler ? (
                <div className="relative z-[1] flex flex-col items-center gap-2 px-4 py-6 text-center text-xs text-[color:var(--wf-text-dim)]">
                    <SpoilerLockSvg />
                    <span>Spoiler-protected artwork</span>
                </div>
            ) : activeUrl && !isFailed ? (
                <img
                    key={`${renderKey}|${isDegraded ? "fb" : "hi"}`}
                    src={activeUrl}
                    alt={isBlueprint ? `${name} (Blueprint)` : name}
                    width={240}
                    height={180}
                    decoding="async"
                    onError={() => {
                        if (!isDegraded && fallbackThumbUrl) {
                            setUseFallback({ key: renderKey, degraded: true, failed: false });
                        } else {
                            setUseFallback({ key: renderKey, degraded: isDegraded, failed: true });
                        }
                    }}
                    style={heroImgFilterStyle}
                    className={[
                        "relative z-[1] max-h-[200px] w-full object-contain",
                        isBlueprint ? "p-5" : "p-4",
                    ].join(" ")}
                />
            ) : (
                <div
                    style={{ color: "#cbd5e1" }}
                    className="relative z-[1] flex min-h-[140px] items-center justify-center px-4 text-center text-xs"
                >
                    {resolved.status === "loading" ? "Loading artwork…" : name}
                </div>
            )}

            {isBlueprint && !isSpoiler ? (
                <span
                    aria-hidden="true"
                    style={{
                        backgroundColor: "rgba(6, 14, 28, 0.9)",
                        color: "#bae6fd",
                        borderColor: "rgba(125, 211, 252, 0.5)",
                    }}
                    className="pointer-events-none absolute left-3 top-3 z-[2] rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider shadow-sm"
                >
                    {resolved.treatment === "blueprint_part" ? "Part Blueprint" : "Blueprint"}
                </span>
            ) : null}

            {resolved.badge && !isSpoiler ? (
                <span
                    aria-hidden="true"
                    style={{
                        backgroundColor: "rgba(6, 12, 24, 0.94)",
                        color: "#f8fafc",
                        borderColor: "rgba(226, 232, 240, 0.35)",
                    }}
                    className="pointer-events-none absolute bottom-3 right-3 z-[2] rounded-md border px-2 py-0.5 font-mono text-xs font-bold tracking-tight shadow"
                >
                    {resolved.badge}
                </span>
            ) : null}
        </div>
    );
}
