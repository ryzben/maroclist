import { describe, expect, it } from "vitest";
import fr from "../../messages/fr.json";
import ar from "../../messages/ar.json";
import { CITIES } from "@/types/property";
import { PINNED_CITIES, sortedCities } from "./sortedCities";

const tFor = (messages: { cities: Record<string, string> }) => (key: string) =>
  messages.cities[key.replace(/^cities\./, "")] ?? key;

describe.each([
  ["fr", fr],
  ["ar", ar],
] as const)("sortedCities (%s)", (locale, messages) => {
  const t = tFor(messages);
  const list = sortedCities(t, locale);
  const collator = new Intl.Collator(locale, { sensitivity: "base" });

  it("keeps every city exactly once", () => {
    expect(list).toHaveLength(CITIES.length);
    expect(new Set(list)).toEqual(new Set(CITIES));
  });

  it("puts the pinned cities first, in order", () => {
    expect(list.slice(0, PINNED_CITIES.length)).toEqual(PINNED_CITIES);
  });

  it("sorts the middle by translated label", () => {
    const middle = list.slice(PINNED_CITIES.length, -1).map(t);
    for (let i = 1; i < middle.length; i++) expect(collator.compare(middle[i - 1], middle[i])).toBeLessThanOrEqual(0);
  });

  it('puts "other" last', () => {
    expect(list[list.length - 1]).toBe("other");
  });
});

it("ignores accents in French (Béni Mellal sits among the B's)", () => {
  const list = sortedCities(tFor(fr), "fr").map(tFor(fr));
  const b = list.filter((l) => /^b/i.test(l.normalize("NFD")));
  expect(b.length).toBeGreaterThan(0);
  const idx = b.map((l) => list.indexOf(l));
  expect(Math.max(...idx) - Math.min(...idx)).toBe(b.length - 1);
});
