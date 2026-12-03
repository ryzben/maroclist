"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Search } from "lucide-react";
import StepWrapper from "./StepWrapper";
import { CITIES, type City } from "@/types/property";
import { rankBySearch, sortedCities } from "@/lib/sortedCities";
import { CITY_DATA, type CityKey } from "@/lib/cityData";
import { neighborhoodError } from "@/lib/listingTitle";

interface Step2Props {
  city: City | null;
  neighborhood: string | null;
  onChange: (city: City) => void;
  onNeighborhoodChange: (neighborhood: string | null) => void;
  onNext: () => void;
  onBack: () => void;
}

function hasNeighborhoods(city: City): city is CityKey {
  return Object.prototype.hasOwnProperty.call(CITY_DATA, city);
}

export default function Step2City({
  city,
  neighborhood,
  onChange,
  onNeighborhoodChange,
  onNext,
  onBack,
}: Step2Props) {
  const t = useTranslations();
  const locale = useLocale();
  const [query, setQuery] = useState("");
  const [phase, setPhase] = useState<"city" | "neighborhood">("city");
  const [showOtherInput, setShowOtherInput] = useState(false);
  const [otherText, setOtherText] = useState("");
  const [otherError, setOtherError] = useState<string | null>(null);

  function handleSelectCity(c: City) {
    onChange(c);
    setQuery("");
    if (c === "other") {
      // "Autre": go straight to a box for the town or village name (saved as the neighbourhood)
      setShowOtherInput(true);
      setOtherText("");
      setOtherError(null);
      setPhase("neighborhood");
    } else if (hasNeighborhoods(c)) {
      setShowOtherInput(false);
      setOtherText("");
      setPhase("neighborhood");
    } else {
      onNext();
    }
  }

  function handleSelectNeighborhood(n: string) {
    onNeighborhoodChange(n);
    onNext();
  }

  function handleSkip() {
    onNeighborhoodChange(null);
    onNext();
  }

  function handleOtherSubmit() {
    const trimmed = otherText.trim();
    if (!trimmed || !city) return;
    // "Rabat" typed as a Casablanca neighbourhood would produce a two-city title
    const err = neighborhoodError(city, trimmed);
    if (err) {
      const known = (CITIES as string[]).includes(err.city);
      const label = known ? t(`cities.${err.city}`) : err.city;
      // "Autre" asks for a town or village, so it gets its own wording ("pick it from the list")
      const isOther = city === "other";
      setOtherError(
        err.kind === "isCity"
          ? t(isOther ? "wizard.otherPlaceIsCity" : "wizard.neighborhoodIsCity", { name: label })
          : t(isOther ? "wizard.otherPlaceOtherCity" : "wizard.neighborhoodOtherCity", { city: label })
      );
      return;
    }
    onNeighborhoodChange(trimmed);
    onNext();
  }

  if (phase === "neighborhood" && city && (hasNeighborhoods(city) || city === "other")) {
    const isOther = city === "other";
    const neighborhoods = hasNeighborhoods(city)
      ? rankBySearch(CITY_DATA[city].neighborhoods, (n) => n, query) // "gueliz" finds Guéliz; starts-with first
      : [];

    return (
      <StepWrapper
        step={2}
        totalSteps={6}
        title={isOther ? t("wizard.otherPlaceTitle") : t("wizard.neighborhoodTitle")}
        subtitle={isOther ? undefined : t("wizard.neighborhoodSubtitle")}
        onBack={() => setPhase("city")}
      >
        {!isOther && (
        <div className="relative mb-4">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("wizard.neighborhoodSearch")}
            className="input pl-9"
          />
        </div>
        )}

        <div className="flex-1 overflow-y-auto rounded-xl border border-gray-200 bg-white divide-y divide-gray-100">
          {neighborhoods.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => handleSelectNeighborhood(n)}
              className={`flex w-full items-center justify-between px-4 py-3.5 text-left transition hover:bg-gray-50 ${
                neighborhood === n ? "bg-orange-50" : ""
              }`}
            >
              <span className={`text-sm font-medium ${neighborhood === n ? "text-orange-600" : "text-gray-800"}`}>
                {n}
              </span>
              {neighborhood === n && <span className="h-2 w-2 rounded-full bg-orange-500" />}
            </button>
          ))}

          {showOtherInput ? (
            <div className="px-4 py-3">
            <div className="flex items-center gap-2">
              <input
                autoFocus
                value={otherText}
                onChange={(e) => { setOtherText(e.target.value); setOtherError(null); }}
                aria-invalid={!!otherError}
                placeholder={isOther ? t("quickPost.otherPlacePlaceholder") : t("wizard.neighborhoodOtherPlaceholder")}
                className="input flex-1"
                onKeyDown={(e) => e.key === "Enter" && handleOtherSubmit()}
              />
              <button
                type="button"
                onClick={handleOtherSubmit}
                disabled={!otherText.trim()}
                className="btn-primary px-4 py-2.5 text-sm disabled:opacity-40"
              >
                {t("wizard.continue")}
              </button>
            </div>
            {otherError && <p role="alert" className="mt-2 text-sm text-red-600">{otherError}</p>}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowOtherInput(true)}
              className="flex w-full items-center px-4 py-3.5 text-left text-sm font-medium text-gray-500 transition hover:bg-gray-50"
            >
              {t("wizard.neighborhoodOther")}
            </button>
          )}
        </div>

        {/* The town or village is required for "Autre", as in the quick form */}
        {!isOther && (
          <button
            type="button"
            onClick={handleSkip}
            className="mt-4 self-center text-sm font-medium text-gray-400 transition hover:text-gray-600 hover:underline"
          >
            {t("wizard.skipStep")}
          </button>
        )}
      </StepWrapper>
    );
  }

  // Pinned big cities first, the rest A→Z in the current language, "Autre" last. Search (accents ignored)
  // puts names with a word starting with the query first, then names that only contain it, each in that order
  const filtered = rankBySearch(sortedCities(t, locale), (c) => t(`cities.${c}`), query);

  return (
    <StepWrapper
      step={2}
      totalSteps={6}
      title={t("wizard.step2Title")}
      subtitle={t("wizard.step2Subtitle")}
      onBack={onBack}
    >
      {/* Search */}
      <div className="relative mb-4">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("wizard.citySearch")}
          className="input pl-9"
        />
      </div>

      {/* City list */}
      <div className="flex-1 overflow-y-auto rounded-xl border border-gray-200 bg-white divide-y divide-gray-100">
        {filtered.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => handleSelectCity(c)}
            className={`flex w-full items-center justify-between px-4 py-3.5 text-left transition hover:bg-gray-50 ${
              city === c ? "bg-orange-50" : ""
            }`}
          >
            <span className={`text-sm font-medium ${city === c ? "text-orange-600" : "text-gray-800"}`}>
              {t(`cities.${c}`)}
            </span>
            {city === c && (
              <span className="h-2 w-2 rounded-full bg-orange-500" />
            )}
          </button>
        ))}
      </div>
      <p className="mt-3 text-center text-xs text-gray-500">{t("quickPost.cityNotListed")}</p>
    </StepWrapper>
  );
}
