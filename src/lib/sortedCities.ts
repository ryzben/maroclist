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
