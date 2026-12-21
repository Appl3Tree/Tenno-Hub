import { useSyncExternalStore } from "react";

const MOBILE_MEDIA_QUERY = "(max-width: 767px)";
const BELOW_LG_MEDIA_QUERY = "(max-width: 1023px)";
const BELOW_XL_MEDIA_QUERY = "(max-width: 1279px)";

function subscribeMobileViewport(onStoreChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mql = window.matchMedia(MOBILE_MEDIA_QUERY);
  mql.addEventListener("change", onStoreChange);
  return () => mql.removeEventListener("change", onStoreChange);
}

function getMobileViewportSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(MOBILE_MEDIA_QUERY).matches;
}

function subscribeBelowLgViewport(onStoreChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mql = window.matchMedia(BELOW_LG_MEDIA_QUERY);
  mql.addEventListener("change", onStoreChange);
  return () => mql.removeEventListener("change", onStoreChange);
}

function getBelowLgViewportSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(BELOW_LG_MEDIA_QUERY).matches;
}

/** Matches Tailwind's `< md` (`< 768px`) breakpoint so hidden mobile/desktop trees never double-mount. */
export function useIsMobileViewport(): boolean {
  return useSyncExternalStore(
    subscribeMobileViewport,
    getMobileViewportSnapshot,
    () => false,
  );
}

function subscribeBelowXlViewport(onStoreChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mql = window.matchMedia(BELOW_XL_MEDIA_QUERY);
  mql.addEventListener("change", onStoreChange);
  return () => mql.removeEventListener("change", onStoreChange);
}

function getBelowXlViewportSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(BELOW_XL_MEDIA_QUERY).matches;
}

/** Matches Tailwind's `< lg` (`< 1024px`) breakpoint so split-rail pages never double-mount mobile and desktop trees. */
export function useBelowLgViewport(): boolean {
  return useSyncExternalStore(
    subscribeBelowLgViewport,
    getBelowLgViewportSnapshot,
    () => false,
  );
}

/** Matches Tailwind's `< xl` (`< 1280px`) breakpoint so Topbar mounts a single unobstructed CatalogSearchPalette. */
export function useBelowXlViewport(): boolean {
  return useSyncExternalStore(
    subscribeBelowXlViewport,
    getBelowXlViewportSnapshot,
    () => false,
  );
}
