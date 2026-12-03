"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown } from "lucide-react";
import type { City } from "@/types/property";
import { cityMatchesQuery, rankBySearch, sortedCities } from "@/lib/sortedCities";
import { cn } from "@/lib/utils";

type Option =
  | { kind: "all" }
  | { kind: "city"; city: City }
  | { kind: "otherTyped"; typed: string };

interface CityComboboxProps {
  value: City | "";
  /** `typed` is set when the seller picks "Autre : <typed text>" (post mode) */
  onChange: (city: City | "", typed?: string) => void;
  locale: string;
  /** "post": "Autre" last, "Autre : <text>" when nothing matches. "filter": "All cities" first, no "Autre". */
  mode: "post" | "filter";
  /** id of the input, for <label htmlFor> */
  id?: string;
  className?: string;
  inputClassName?: string;
  "aria-label"?: string;
}

/**
 * Type-to-search city field (ARIA 1.2 combobox + listbox). Empty query shows every city
 * (big cities first, then A→Z in the page language); typing filters with the same
 * accent-insensitive, starts-with-first ranking as the post wizard.
 */
export default function CityCombobox({
  value,
  onChange,
  locale,
  mode,
  id,
  className,
  inputClassName,
  "aria-label": ariaLabel,
}: CityComboboxProps) {
  const t = useTranslations();
  const autoId = useId();
  const inputId = id ?? `${autoId}-input`;
  const listId = `${autoId}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const [open, setOpen] = useState(false);
  // While `editing`, the input shows what the visitor types; otherwise it shows the chosen city
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const cityLabel = (c: City) => t(`cities.${c}`);
  const selectedLabel = value ? cityLabel(value) : "";

  const cities = useMemo(() => {
    const all = sortedCities(t, locale);
    return mode === "filter" ? all.filter((c) => c !== "other") : all;
  }, [t, locale, mode]);

  const options = useMemo<Option[]>(() => {
    const q = editing ? query.trim() : "";
    if (mode === "filter") {
      const matches = rankBySearch(cities, (c) => t(`cities.${c}`), q);
      return [{ kind: "all" }, ...matches.map((city) => ({ kind: "city" as const, city }))];
    }
    // Post: "Autre" always last; when nothing else matches, offer "Autre : <typed text>"
    const matches = rankBySearch(cities.filter((c) => c !== "other"), (c) => t(`cities.${c}`), q);
    const rows: Option[] = matches.map((city) => ({ kind: "city", city }));
    // (typing "autre" itself just shows "Autre", not "Autre : autre")
    const offerTyped = q && matches.length === 0 && !cityMatchesQuery(t("cities.other"), q);
    rows.push(offerTyped ? { kind: "otherTyped", typed: q } : { kind: "city", city: "other" });
    return rows;
  }, [cities, editing, query, mode, t]);

  const optionId = (i: number) => `${autoId}-opt-${i}`;
  const optionLabel = (o: Option) =>
    o.kind === "all" ? t("filter.allCities") : o.kind === "otherTyped" ? t("quickPost.otherTyped", { name: o.typed }) : cityLabel(o.city);
  const isSelected = (o: Option) =>
    o.kind === "all" ? value === "" : o.kind === "city" ? o.city === value : false;

  // Keep the highlighted row visible while moving with the arrow keys
  useEffect(() => {
    if (!open) return;
    document.getElementById(optionId(active))?.scrollIntoView?.({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, open]);

  function openList() {
    if (open) return;
    setOpen(true);
    setEditing(false);
    setQuery("");
    // Start on the current choice so Enter keeps it
    const i = options.findIndex(isSelected);
    setActive(i >= 0 ? i : 0);
  }

  function close() {
    setOpen(false);
    setEditing(false);
    setQuery("");
  }

  function choose(o: Option) {
    if (o.kind === "all") onChange("");
    else if (o.kind === "otherTyped") onChange("other", o.typed);
    else onChange(o.city);
    close();
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        if (!open) openList();
        else setActive((i) => Math.min(i + 1, options.length - 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        if (!open) openList();
        else setActive((i) => Math.max(i - 1, 0));
        break;
      case "Home":
      case "End":
        if (open) {
          e.preventDefault();
          setActive(e.key === "Home" ? 0 : options.length - 1);
        }
        break;
      case "Enter":
        // Never submit the surrounding form while the list is open
        if (open && options[active]) {
          e.preventDefault();
          choose(options[active]);
        }
        break;
      case "Escape":
        if (open) {
          e.preventDefault();
          close();
        }
        break;
      case "Tab":
        close();
        break;
    }
  }

  return (
    <div className={cn("relative", className)}>
      <input
        ref={inputRef}
        id={inputId}
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && options[active] ? optionId(active) : undefined}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        value={editing ? query : selectedLabel}
        placeholder={open ? t("wizard.citySearch") : mode === "filter" ? t("filter.allCities") : t("quickPost.chooseCity")}
        onFocus={(e) => { openList(); e.currentTarget.select(); }}
        onClick={openList}
        onChange={(e) => {
          const q = e.target.value;
          setQuery(q);
          setEditing(true);
          setOpen(true);
          // Filter mode: highlight the best city match (row 1), not "All cities", so Enter picks it
          const hasMatch = mode === "filter" && q.trim() !== "" && cities.some((c) => cityMatchesQuery(cityLabel(c), q));
          setActive(hasMatch ? 1 : 0);
        }}
        onKeyDown={onKeyDown}
        onBlur={close}
        className={cn("input pe-9", inputClassName)}
      />
      <ChevronDown
        aria-hidden
        className={cn("pointer-events-none absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 transition", open && "rotate-180")}
      />
      <ul
        ref={listRef}
        id={listId}
        role="listbox"
        aria-label={ariaLabel ?? t("filter.city")}
        hidden={!open}
        className="absolute inset-x-0 z-40 mt-1 max-h-72 overflow-y-auto overscroll-contain rounded-xl border border-gray-200 bg-white py-1 text-start shadow-lg"
      >
        {options.map((o, i) => (
          <li
            key={o.kind === "city" ? o.city : o.kind}
            id={optionId(i)}
            role="option"
            aria-selected={isSelected(o)}
            // mousedown, not click: keeps focus in the input so blur doesn't close the list first
            onMouseDown={(e) => { e.preventDefault(); choose(o); }}
            onMouseMove={() => active !== i && setActive(i)}
            className={cn(
              "flex min-h-[44px] cursor-pointer items-center px-4 py-2 text-sm",
              o.kind === "city" ? "text-gray-800" : "text-gray-600",
              isSelected(o) && "font-semibold",
              i === active && "bg-orange-50 text-orange-700"
            )}
          >
            {optionLabel(o)}
          </li>
        ))}
      </ul>
    </div>
  );
}
