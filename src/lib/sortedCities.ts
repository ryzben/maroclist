import { CITIES, type City } from "@/types/property";

/** Biggest markets, shown first in this order. */
export const PINNED_CITIES: City[] = ["casablanca", "rabat", "marrakech", "tanger", "fes", "agadir", "meknes", "kenitra"];

/**
 * City list for pickers (display order only): pinned cities first, then the rest A→Z by their
 * label in the current locale (accents and case ignored), and "other" (Autre) always last.
 */
export function sortedCities(t: (key: string) => string, locale: string): City[] {
  const collator = new Intl.Collator(locale, { sensitivity: "base" });
  const pinned = new Set<City>(PINNED_CITIES);
  const rest = CITIES.filter((c) => !pinned.has(c) && c !== "other")
    .map((c) => ({ c, label: t(`cities.${c}`) }))
    .sort((a, b) => collator.compare(a.label, b.label))
    .map(({ c }) => c);
  return [...PINNED_CITIES.filter((c) => CITIES.includes(c)), ...rest, ...(CITIES.includes("other") ? (["other"] as City[]) : [])];
}

/**
 * Accent- and case-insensitive text for city search ("beni" finds "Béni Mellal", "fes" finds "Fès").
 * Only Latin combining accents (U+0300–U+036F) are removed, so Arabic letters such as أ/إ stay as typed.
 */
export function foldForSearch(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** True when a city or neighbourhood label contains the search query, ignoring accents and case. */
export function cityMatchesQuery(label: string, query: string): boolean {
  return foldForSearch(label).includes(foldForSearch(query.trim()));
}
