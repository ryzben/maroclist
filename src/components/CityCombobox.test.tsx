// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fr from "../../messages/fr.json";
import en from "../../messages/en.json";
import ar from "../../messages/ar.json";
import type { City } from "@/types/property";
import CityCombobox from "./CityCombobox";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MESSAGES = { fr, en, ar } as const;
type Locale = keyof typeof MESSAGES;

let container: HTMLDivElement;
let root: Root;
let last: { city: City | ""; typed?: string } | null;

function Harness({ locale, mode, initial }: { locale: Locale; mode: "post" | "filter"; initial: City | "" }) {
  const [value, setValue] = useState<City | "">(initial);
  return (
    <CityCombobox
      locale={locale}
      mode={mode}
      value={value}
      onChange={(city, typed) => { last = { city, typed }; setValue(city); }}
    />
  );
}

function render(locale: Locale, mode: "post" | "filter", initial: City | "" = "") {
  act(() => {
    root.render(
      <NextIntlClientProvider locale={locale} messages={MESSAGES[locale]}>
        <Harness locale={locale} mode={mode} initial={initial} />
      </NextIntlClientProvider>
    );
  });
}

const input = () => container.querySelector<HTMLInputElement>('input[role="combobox"]')!;
const options = () => [...container.querySelectorAll<HTMLLIElement>('[role="option"]')].map((o) => o.textContent);
const listbox = () => container.querySelector<HTMLUListElement>('[role="listbox"]')!;

function focus() {
  act(() => input().focus());
}
function type(text: string) {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input(), text);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function key(k: string) {
  act(() => {
    input().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
  });
}

beforeEach(() => {
  last = null;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("CityCombobox", () => {
  it("is closed until focused, then lists big cities first", () => {
    render("fr", "post");
    expect(listbox().hidden).toBe(true);
    expect(input().getAttribute("aria-expanded")).toBe("false");
    focus();
    expect(listbox().hidden).toBe(false);
    expect(input().getAttribute("aria-expanded")).toBe("true");
    expect(options().slice(0, 3)).toEqual(["Casablanca", "Rabat", "Marrakech"]);
    expect(options().at(-1)).toBe("Autre");
  });

  it.each([
    ["fr", "ka", ["Kasba Tadla", "Sidi Kacem"]],
    ["fr", "fes", ["Fès"]],
    ["fr", "beni", ["Béni Ansar", "Béni Mellal"]],
    ["en", "fes", ["Fes"]],
    ["ar", "رب", ["الرباط"]],
    ["ar", "بيض", ["الدار البيضاء"]],
  ] as const)("%s: %s ranks the right cities first", (locale, q, first) => {
    render(locale, "post");
    focus();
    type(q);
    expect(options().slice(0, first.length)).toEqual(first);
  });

  it("keyboard: arrows move, Enter picks, Escape closes and restores the label", () => {
    render("fr", "post");
    focus();
    type("ka");
    key("ArrowDown");
    expect(input().getAttribute("aria-activedescendant")).toBe(container.querySelectorAll('[role="option"]')[1].id);
    key("Enter");
    expect(last).toEqual({ city: "sidikacem", typed: undefined });
    expect(listbox().hidden).toBe(true);
    expect(input().value).toBe("Sidi Kacem");

    key("ArrowDown"); // reopens on the current choice
    expect(listbox().hidden).toBe(false);
    type("zzz");
    key("Escape");
    expect(listbox().hidden).toBe(true);
    expect(input().value).toBe("Sidi Kacem");
  });

  it('post: "Imlil" offers "Autre : Imlil" and passes the typed text', () => {
    render("fr", "post");
    focus();
    type("Imlil");
    expect(options()).toEqual(["Autre : Imlil"]);
    key("Enter");
    expect(last).toEqual({ city: "other", typed: "Imlil" });
  });

  it("post: Autre stays last even when it matches the query", () => {
    render("fr", "post");
    focus();
    type("re"); // matches real cities and "Autre"
    expect(options().length).toBeGreaterThan(1);
    expect(options().at(-1)).toBe("Autre");
    expect(options().filter((o) => o?.startsWith("Autre"))).toHaveLength(1);
  });

  it('post: typing "autre" shows plain Autre, not "Autre : autre"', () => {
    render("fr", "post");
    focus();
    type("autre");
    expect(options()).toEqual(["Autre"]);
  });

  it('filter: "Toutes les villes" first, no Autre, and it clears the filter', () => {
    render("fr", "filter", "rabat");
    expect(input().value).toBe("Rabat");
    focus();
    expect(options()[0]).toBe("Toutes les villes");
    expect(options()).not.toContain("Autre");
    type("Imlil");
    expect(options()).toEqual(["Toutes les villes"]);
    const first = container.querySelector<HTMLLIElement>('[role="option"]')!;
    act(() => { first.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })); });
    expect(last).toEqual({ city: "", typed: undefined });
    expect(input().value).toBe("");
  });

  it("filter: typing then Enter picks the best city, not 'All cities'", () => {
    render("fr", "filter");
    focus();
    type("rab");
    key("Enter");
    expect(last).toEqual({ city: "rabat", typed: undefined });
  });

  it("filter in Arabic: first row is the Arabic 'all cities'", () => {
    render("ar", "filter");
    focus();
    expect(options()[0]).toBe(ar.filter.allCities);
    type("رب");
    expect(options().slice(0, 2)).toEqual([ar.filter.allCities, "الرباط"]);
  });
});
