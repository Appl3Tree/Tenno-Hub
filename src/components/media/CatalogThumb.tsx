import { memo, useEffect, useMemo, useState } from "react";
import {
    getMediaBaseUrl,
    resolveCatalogMediaEntry,
    useCatalogMediaManifestReady,
    useSpoilerMediaContext,
    type CatalogMediaTreatment,
    type RelicRefinementTier,
} from "../../domain/catalog/catalogMedia";
import maduraiPol from "../../assets/polarities/Madurai_Pol.svg";
import vazarinPol from "../../assets/polarities/Vazarin_Pol.svg";
import naramonPol from "../../assets/polarities/Naramon_Pol.svg";
import zenurikPol from "../../assets/polarities/Zenurik_Pol.svg";
import unairuPol from "../../assets/polarities/Unairu_Pol.svg";

export type CatalogThumbSize = "xs" | "sm" | "md" | "lg" | "xl";

const SIZE_CLASSES: Record<CatalogThumbSize, string> = {
    xs: "h-6 w-6 rounded-md",
    sm: "h-7 w-7 rounded-lg",
    md: "h-9 w-9 rounded-lg",
    lg: "h-12 w-12 rounded-xl",
    xl: "h-16 w-16 rounded-xl",
};

const SIZE_PX: Record<CatalogThumbSize, number> = {
    xs: 24,
    sm: 28,
    md: 36,
    lg: 48,
    xl: 64,
};

const FOCUS_POLARITY_SVG: Readonly<Record<string, string>> = {
    "focus:AP_ATTACK": maduraiPol,
    "focus:AP_DEFENSE": vazarinPol,
    "focus:AP_TACTIC": naramonPol,
    "focus:AP_POWER": zenurikPol,
    "focus:AP_WARD": unairuPol,
};

const warmLoadedUrls = new Set<string>();

const REFINEMENT_RING_CLASS: Partial<Record<CatalogMediaTreatment, string>> = {
    relic_intact: "border-[color:var(--wf-border-subtle)]",
    relic_exceptional: "border-emerald-400/55 ring-1 ring-emerald-400/20",
    relic_flawless: "border-sky-400/60 ring-1 ring-sky-400/25",
    relic_radiant: "border-amber-400/75 ring-1 ring-amber-400/35",
};

function BlueprintBackdropSvg() {
    return (
        <svg
            aria-hidden="true"
            viewBox="0 0 64 64"
            className="pointer-events-none absolute inset-0 h-full w-full"
            preserveAspectRatio="xMidYMid slice"
        >
            <rect width="64" height="64" fill="#0b2444" />
            <path
                d="M0 16H64M0 32H64M0 48H64M16 0V64M32 0V64M48 0V64"
                fill="none"
                stroke="rgba(125,211,252,0.17)"
                strokeWidth="0.7"
            />
            <circle cx="32" cy="32" r="22" fill="none" stroke="rgba(125,211,252,0.24)" strokeWidth="0.9" strokeDasharray="3 2" />
            <path
                d="M 4 12 L 4 4 L 12 4 M 52 4 L 60 4 L 60 12 M 60 52 L 60 60 L 52 60 M 12 60 L 4 60 L 4 52"
                fill="none"
                stroke="rgba(125,211,252,0.6)"
                strokeWidth="1.3"
            />
        </svg>
    );
}

function SpoilerLockSvg() {
    return (
        <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            className="h-1/2 w-1/2 text-[color:var(--wf-text-dim)]"
        >
            <rect x="5" y="11" width="14" height="9" rx="2" />
            <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
    );
}

const BUILTIN_PLANET_FILES: Readonly<Record<string, string>> = {
    "planet:mercury": "Mercury.webp",
    "planet:venus": "Venus.webp",
    "planet:earth": "Earth.webp",
    "planet:mars": "Mars.webp",
    "planet:phobos": "Phobos.webp",
    "planet:deimos": "Deimos.webp",
    "planet:ceres": "Ceres.webp",
    "planet:jupiter": "Jupiter.webp",
    "planet:europa": "Europa.webp",
    "planet:saturn": "Saturn.webp",
    "planet:uranus": "Uranus.webp",
    "planet:neptune": "Neptune.webp",
    "planet:pluto": "Pluto.webp",
    "planet:sedna": "Sedna.webp",
    "planet:eris": "Eris.webp",
    "region:void": "Void.webp",
    "region:lua": "Lua.webp",
    "region:kuva_fortress": "Kuva_Fortress.webp",
    "region:zariman": "New_Zariman.webp",
    "region:earth_proxima": "Earth.webp",
    "region:venus_proxima": "Venus.webp",
    "region:saturn_proxima": "Saturn.webp",
    "region:neptune_proxima": "Neptune.webp",
    "region:pluto_proxima": "Pluto.webp",
    "region:veil_proxima": "Kuva_Fortress.webp",
    "region:uranus_proxima": "Uranus.webp",
    "region:tau_natahgasa": "Natahgasa.svg",
    "region:tau_fornax": "Fornax.svg",
    "region:tau_perita": "Perita.svg",
    "region:duviri": "Void.webp",
    "region:hollvania": "Earth.webp",
    "region:sanctuary": "Void.webp",
    "region:dark_refractory_deimos": "Deimos.webp",
    "auto:eris-mortem": "Eris.webp",
    "hub:cetus": "Earth.webp",
    "hub:fortuna": "Venus.webp",
    "hub:necralisk": "Deimos.webp",
    "hub:chrysalith": "New_Zariman.webp",
    "hub:sanctum_anatomica": "Deimos.webp",
    "hub:relay_larunda": "Mercury.webp",
    "hub:relay_strata": "Earth.webp",
    "hub:relay_vesper": "Venus.webp",
    "hub:relay_kronia": "Saturn.webp",
    "hub:relay_leonov": "Europa.webp",
    "hub:relay_kuiper": "Eris.webp",
    "hub:relay_orcus": "Pluto.webp",
};

function buildBuiltinMediaUrl(builtinKey: string | undefined): string | null {
    if (!builtinKey) return null;
    if (FOCUS_POLARITY_SVG[builtinKey]) return FOCUS_POLARITY_SVG[builtinKey];
    const planetFile = BUILTIN_PLANET_FILES[builtinKey];
    if (planetFile) return `${getMediaBaseUrl()}planets/${planetFile}`;
    return null;
}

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

function FailedThumbOnlineRecovery({ onRecover }: { onRecover: () => void }) {
    useEffect(() => {
        window.addEventListener("online", onRecover);
        return () => window.removeEventListener("online", onRecover);
    }, [onRecover]);
    return null;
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
        // manifestGen triggers synchronous recomputation the instant the compact manifest loads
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

    const imgUrl = resolved.treatment === "svg_builtin"
        ? buildBuiltinMediaUrl(resolved.builtinKey)
        : size === "xl"
            ? (resolved.detailUrl ?? resolved.thumbUrl)
            : resolved.thumbUrl;

    const srcSet =
        resolved.treatment !== "svg_builtin" &&
        resolved.thumbUrl &&
        resolved.detailUrl &&
        resolved.detailUrl !== resolved.thumbUrl &&
        (size === "lg" || size === "xl")
            ? `${resolved.thumbUrl} 1x, ${resolved.detailUrl} 2x`
            : undefined;

    const renderKey = `${resolved.canonicalId ?? ""}|${resolved.assetKey ?? ""}|${resolved.treatment}|${resolved.badge ?? ""}`;
    const [loadState, setLoadState] = useState<{
        key: string;
        loaded: boolean;
        retryCount: number;
        failed: boolean;
    }>({
        key: renderKey,
        loaded: false,
        retryCount: 0,
        failed: false,
    });

    const effectiveRetry = loadState.key === renderKey ? loadState.retryCount : 0;
    const srcWithRetry =
        imgUrl && effectiveRetry > 0
            ? `${imgUrl}${imgUrl.includes("?") ? "&" : "?"}r=${effectiveRetry}`
            : imgUrl;
    const isWarmCached = Boolean(srcWithRetry && warmLoadedUrls.has(srcWithRetry));
    const effectiveLoaded = isWarmCached || (loadState.key === renderKey ? loadState.loaded : false);
    const effectiveFailed = loadState.key === renderKey ? loadState.failed : false;

    const isBlueprint =
        resolved.treatment === "blueprint_product" || resolved.treatment === "blueprint_part";
    const isRiven = resolved.treatment === "riven_card";
    const isSpoiler = resolved.status === "spoiler_concealed";
    const dimensionPx = SIZE_PX[size];
    const normalizedAlt = typeof alt === "string" ? alt.trim() : "";
    const isDecorative = normalizedAlt.length === 0;
    const accessibleLabel = isSpoiler
        ? isDecorative
            ? ""
            : "Spoiler-protected catalog entry"
        : isDecorative
            ? ""
            : isBlueprint
                ? `${normalizedAlt} (Blueprint)`
                : normalizedAlt;

    const showBadge = Boolean(resolved.badge && size !== "xs" && !isSpoiler);
    const frameTreatmentClasses = isSpoiler
        ? "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-2)]"
        : isBlueprint
            ? "border-sky-400/60"
            : isRiven
                ? "border-purple-400/70 ring-1 ring-purple-400/25"
                : REFINEMENT_RING_CLASS[resolved.treatment] ?? "border-[color:var(--wf-border-strong)]/70";
    const specimenWellStyle = isSpoiler
        ? undefined
        : isBlueprint
            ? { background: "radial-gradient(circle at 50% 38%, #12345e 0%, #081a34 100%)" }
            : isRiven
                ? { background: "radial-gradient(circle at 50% 38%, #341456 0%, #120624 100%)" }
                : { background: "radial-gradient(circle at 50% 38%, #1d2c46 0%, #0a101d 100%)" };
    const isFocusSvg = Boolean(resolved.builtinKey?.startsWith("focus:"));
    const imgFilterStyle = isFocusSvg
        ? { filter: "invert(1) drop-shadow(0 1px 2px rgba(0, 0, 0, 0.85))" }
        : isBlueprint
            ? { filter: "drop-shadow(0 1px 2px rgba(0, 0, 0, 0.9)) drop-shadow(0 0 2.5px rgba(125, 211, 252, 0.42))" }
            : { filter: "drop-shadow(0 1px 1.5px rgba(0, 0, 0, 0.72)) drop-shadow(0 0 1px rgba(226, 232, 240, 0.42))" };

    return (
        <span
            data-catalog-thumb=""
            data-media-status={resolved.status}
            data-media-treatment={resolved.treatment}
            data-media-asset={resolved.assetKey ?? ""}
            aria-hidden={isDecorative ? "true" : undefined}
            role={!isDecorative && (!srcWithRetry || effectiveFailed || isSpoiler) ? "img" : undefined}
            aria-label={!isDecorative && (!srcWithRetry || effectiveFailed || isSpoiler) ? accessibleLabel : undefined}
            style={specimenWellStyle}
            className={[
                "relative inline-flex aspect-square shrink-0 items-center justify-center overflow-hidden border select-none",
                SIZE_CLASSES[size],
                frameTreatmentClasses,
                className,
            ].join(" ")}
        >
            {isBlueprint ? <BlueprintBackdropSvg /> : null}
            {isSpoiler ? (
                <SpoilerLockSvg />
            ) : srcWithRetry && !effectiveFailed ? (
                <img
                    key={renderKey}
                    src={srcWithRetry}
                    srcSet={effectiveRetry === 0 ? srcSet : undefined}
                    alt={accessibleLabel}
                    width={dimensionPx}
                    height={dimensionPx}
                    loading={eager ? "eager" : "lazy"}
                    decoding="async"
                    onLoad={() => {
                        if (srcWithRetry) warmLoadedUrls.add(srcWithRetry);
                        if (!isWarmCached) {
                            setLoadState({
                                key: renderKey,
                                loaded: true,
                                retryCount: effectiveRetry,
                                failed: false,
                            });
                        }
                    }}
                    onError={() => {
                        if (effectiveRetry < 1 && typeof window !== "undefined") {
                            window.setTimeout(() => {
                                setLoadState({
                                    key: renderKey,
                                    loaded: false,
                                    retryCount: effectiveRetry + 1,
                                    failed: false,
                                });
                            }, 900);
                        } else {
                            setLoadState({
                                key: renderKey,
                                loaded: false,
                                retryCount: effectiveRetry,
                                failed: true,
                            });
                        }
                    }}
                    style={imgFilterStyle}
                    className={[
                        "relative z-[1] h-full w-full",
                        isWarmCached ? "" : "transition-opacity duration-75",
                        fit === "cover" ? "object-cover" : "object-contain",
                        isBlueprint ? "p-[10%]" : "p-[5%]",
                        effectiveLoaded ? "opacity-100" : "opacity-0",
                    ].join(" ")}
                />
            ) : resolved.status === "loading" ? (
                <span style={{ backgroundColor: "rgba(203, 213, 225, 0.55)" }} className="h-2.5 w-2.5 rounded-full" />
            ) : (
                <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    style={{ color: "#cbd5e1" }}
                    className="relative z-[1] h-1/2 w-1/2"
                >
                    <path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z" />
                    <path d="M12 12 4 7.5M12 12l8-4.5M12 12v9" />
                </svg>
            )}

            {showBadge ? (
                <span
                    aria-hidden="true"
                    style={{
                        backgroundColor: "rgba(6, 12, 24, 0.92)",
                        color: "#f8fafc",
                        borderTop: "1px solid rgba(148, 163, 184, 0.38)",
                        borderLeft: "1px solid rgba(148, 163, 184, 0.38)",
                    }}
                    className={[
                        "pointer-events-none absolute bottom-0 right-0 z-[2] rounded-tl px-1 py-px font-mono font-bold leading-none tracking-tight shadow-sm",
                        size === "sm" ? "text-[7px]" : size === "md" ? "text-[8px]" : "text-[9px]",
                    ].join(" ")}
                >
                    {resolved.badge}
                </span>
            ) : null}

            {resolved.treatment === "blueprint_part" && size !== "xs" && !isSpoiler ? (
                <span
                    aria-hidden="true"
                    style={{
                        backgroundColor: "rgba(56, 189, 248, 0.92)",
                        color: "#06101f",
                    }}
                    className="pointer-events-none absolute left-0.5 top-0.5 z-[2] rounded px-0.5 text-[7px] font-bold uppercase leading-tight"
                >
                    BP
                </span>
            ) : null}
            {resolved.treatment === "beast_claws" && size !== "xs" && !isSpoiler ? (
                <svg
                    aria-hidden="true"
                    viewBox="0 0 16 16"
                    style={{
                        backgroundColor: "rgba(41, 18, 5, 0.9)",
                        color: "#fcd34d",
                    }}
                    className="pointer-events-none absolute left-0.5 top-0.5 z-[2] h-3 w-3 rounded p-0.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                >
                    <path d="M3 13 8 3M7 13 12 3M11 13 14 7" />
                </svg>
            ) : null}
            {effectiveFailed ? (
                <FailedThumbOnlineRecovery
                    onRecover={() => setLoadState({ key: renderKey, loaded: false, retryCount: 0, failed: false })}
                />
            ) : null}
        </span>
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
