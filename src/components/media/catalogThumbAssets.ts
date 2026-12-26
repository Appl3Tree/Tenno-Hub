import maduraiPol from "../../assets/polarities/Madurai_Pol.svg?no-inline";
import vazarinPol from "../../assets/polarities/Vazarin_Pol.svg?no-inline";
import naramonPol from "../../assets/polarities/Naramon_Pol.svg?no-inline";
import zenurikPol from "../../assets/polarities/Zenurik_Pol.svg?no-inline";
import unairuPol from "../../assets/polarities/Unairu_Pol.svg?no-inline";
import { getThumbMediaBaseUrl } from "./catalogThumbProjection";

export type CatalogThumbSize = "xs" | "sm" | "md" | "lg" | "xl";

export const SIZE_CLASSES: Record<CatalogThumbSize, string> = {
    xs: "h-6 w-6 rounded-md",
    sm: "h-7 w-7 rounded-lg",
    md: "h-9 w-9 rounded-lg",
    lg: "h-12 w-12 rounded-xl",
    xl: "h-16 w-16 rounded-xl",
};

export const SIZE_PX: Record<CatalogThumbSize, number> = {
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

export function buildBuiltinMediaUrl(builtinKey: string | undefined): string | null {
    if (!builtinKey) return null;
    if (FOCUS_POLARITY_SVG[builtinKey]) return FOCUS_POLARITY_SVG[builtinKey];
    const planetFile = BUILTIN_PLANET_FILES[builtinKey];
    if (planetFile) return `${getThumbMediaBaseUrl()}planets/${planetFile}`;
    return null;
}
