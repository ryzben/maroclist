import { describe, expect, it } from "vitest";
import fr from "../../messages/fr.json";
import ar from "../../messages/ar.json";
import { CITIES } from "@/types/property";
import { CITY_DATA } from "@/lib/cityData";
import { PINNED_CITIES, cityMatchesQuery, foldForSearch, sortedCities } from "./sortedCities";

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

describe("city search ignores accents and case", () => {
  const t = tFor(fr);
  const search = (q: string) => sortedCities(t, "fr").map(t).filter((label) => cityMatchesQuery(label, q));

  it('"beni" finds Béni Mellal and Béni Ansar', () => {
    expect(search("beni")).toEqual(expect.arrayContaining(["Béni Mellal", "Béni Ansar"]));
  });
  it('"fes" finds Fès', () => {
    expect(search("fes")).toContain("Fès");
  });
  it('"KENITRA" finds Kénitra', () => {
    expect(search("KENITRA")).toContain("Kénitra");
  });
  it("leaves Arabic as typed (hamza is not stripped)", () => {
    expect(foldForSearch("أكادير")).toBe("أكادير".normalize("NFD"));
    expect(cityMatchesQuery("أكادير", "أكا")).toBe(true);
    expect(cityMatchesQuery("بني ملال", "بني")).toBe(true);
  });
});

describe("neighbourhood search ignores accents and case", () => {
  const marrakech = CITY_DATA.marrakech.neighborhoods;
  const search = (q: string) => marrakech.filter((n) => cityMatchesQuery(n, q));

  it('"gueliz" finds Guéliz', () => {
    expect(search("gueliz")).toContain("Guéliz");
  });
  it('"MEDINA" finds Médina', () => {
    expect(search("MEDINA")).toContain("Médina");
  });
  it("an exact accented query still matches", () => {
    expect(search("Guéliz")).toContain("Guéliz");
  });
});
