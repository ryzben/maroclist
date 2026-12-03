"use client";

import { Suspense, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Link, useRouter } from "@/i18n/navigation";
import { Loader2, MessageCircle } from "lucide-react";
import PhoneInput from "react-phone-number-input";
import "react-phone-number-input/style.css";
import SuccessScreen from "@/components/post/SuccessScreen";
import CaptchaWidget, { useCaptcha } from "@/components/Captcha";
import CityCombobox from "@/components/CityCombobox";
import PhotoPicker, { MAX_PHOTOS } from "@/components/post/PhotoPicker";
import { usePostSession } from "@/hooks/usePostSession";
import { usePhotoUploads } from "@/hooks/usePhotoUploads";
import { publishListing } from "@/lib/post";
import { track } from "@/lib/analytics";
import { findCity, neighborhoodError } from "@/lib/listingTitle";
import { madToUsd, normalizePhone } from "@/lib/utils";
import { CITIES, type City, type PropertyType, type TransactionType } from "@/types/property";

const WHATSAPP_NUMBER = process.env.NEXT_PUBLIC_WHATSAPP_NUMBER?.replace(/\D/g, "");
const QUICK_TYPES: PropertyType[] = ["apartment", "house", "villa", "land"];

export default function QuickPostPage() {
  return (
    <Suspense>
      <QuickPostForm />
    </Suspense>
  );
}

/**
 * One-screen listing form for sellers arriving from WhatsApp. Only phone, city, price and one photo are
 * required; type/transaction default to the most common choice. Supports prefill links such as
 * /fr/post/quick?city=casablanca&phone=0612345678&price=900000&type=apartment&tx=rent
 */
function QuickPostForm() {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const params = useSearchParams();

  const initialType = params.get("type") as PropertyType | null;
  const initialTx = params.get("tx") as TransactionType | null;
  const [phone, setPhone] = useState(() => (params.get("phone") ? normalizePhone(params.get("phone")!) : ""));
  const [city, setCity] = useState<City | "">(() => (findCity(params.get("city") ?? "") as City | null) ?? "");
  // Town or village typed when the city is "Autre" (saved as the neighbourhood)
  const [otherPlace, setOtherPlace] = useState("");
  const [otherPlaceError, setOtherPlaceError] = useState<string | null>(null);
  const [price, setPrice] = useState(() => params.get("price")?.replace(/\D/g, "") ?? "");
  const [propertyType, setPropertyType] = useState<PropertyType>(initialType && QUICK_TYPES.includes(initialType) ? initialType : "apartment");
  const [transactionType, setTransactionType] = useState<TransactionType>(initialTx === "rent" ? "rent" : "sale");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [publishedId, setPublishedId] = useState<string | null>(null);
  // No account wall: without a session, an anonymous one (captcha-protected) satisfies RLS + storage.
  // The seller can attach an email after publishing to keep managing the listing from other devices.
  const captcha = useCaptcha();
  const { hasSession, ensure } = usePostSession(captcha);
  const needsCheck = hasSession === false;

  // Photos upload while the seller fills in the rest of the form
  const uploads = usePhotoUploads({
    max: MAX_PHOTOS,
    getSession: async () => {
      const r = await ensure();
      if (r.ok) return r.session;
      if (r.reason === "anonymous_disabled") router.push("/login?next=/post/quick");
      return null;
    },
  });
  const { pump } = uploads;
  useEffect(() => {
    if (captcha.ready) void pump();
  }, [captcha.ready, pump]);

  useEffect(() => {
    track("post_start", { flow: "quick", prefilled: params.size > 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const photoCount = uploads.items.length;
  const missing = !phone || !city || (city === "other" && !otherPlace.trim()) || !Number(price) || photoCount === 0;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (missing) { setError(t("quickPost.missing")); return; }
    // Same check as the wizard: the town typed under "Autre" must not be a listed city or a known neighbourhood
    if (city === "other") {
      const err = neighborhoodError(city, otherPlace);
      if (err) {
        const label = (CITIES as string[]).includes(err.city) ? t(`cities.${err.city}`) : err.city;
        setOtherPlaceError(err.kind === "isCity"
          ? t("wizard.otherPlaceIsCity", { name: label })
          : t("wizard.otherPlaceOtherCity", { city: label }));
        return;
      }
    }
    setSubmitting(true);
    setError("");
    track("post_submit", { flow: "quick", photos: photoCount });
    try {
      const session = await ensure();
      if (!session.ok) {
        // Anonymous sign-ins disabled in Supabase → fall back to the normal login
        if (session.reason === "anonymous_disabled") router.push("/login?next=/post/quick");
        else setError(session.message);
        return;
      }
      let imageUrls: string[];
      try {
        imageUrls = await uploads.finish();
      } catch (err) {
        setError(err instanceof Error && err.message === "NO_SESSION" ? captcha.requiredMessage : t("upload.failed"));
        return;
      }
      const { id } = await publishListing(
        {
          propertyType,
          transactionType,
          city: city as City,
          neighborhood: city === "other" ? otherPlace.trim().slice(0, 80) || null : null,
          price,
          bedrooms: "",
          area: "",
          floor: "",
          description: "",
          highlight: "",
          contactPhone: phone,
        },
        imageUrls,
        { source: "quick" }
      );
      track("listing_posted", { flow: "quick", listing_id: id, city, property_type: propertyType, transaction_type: transactionType, photos: imageUrls.length });
      setPublishedId(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.error"));
    } finally {
      setSubmitting(false);
    }
  }

  if (publishedId) return <SuccessScreen listingId={publishedId} />;

  const chip = (active: boolean) =>
    `rounded-full border px-4 py-2 text-sm font-semibold transition ${
      active ? "border-orange-500 bg-orange-50 text-orange-700" : "border-gray-200 text-gray-600 hover:bg-gray-50"
    }`;

  return (
    <div className="min-h-[100dvh] bg-white">
      <form onSubmit={handleSubmit} className="mx-auto flex max-w-md flex-col gap-6 px-4 pb-28 pt-8">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900">{t("quickPost.title")}</h1>
          <p className="mt-1 text-sm text-gray-500">{t("quickPost.subtitle")}</p>
        </div>

        {/* 1. WhatsApp number */}
        <div>
          <label className="label">{t("quickPost.phone")} *</label>
          <PhoneInput
            defaultCountry="MA"
            international
            value={phone}
            onChange={(v) => { setPhone(v ?? ""); setError(""); }}
            placeholder={t("wizard.phonePlaceholder")}
            numberInputProps={{ className: "text-lg", autoComplete: "tel" }}
          />
        </div>

        {/* 2. City */}
        <div>
          <label htmlFor="quick-city" className="label">{t("post.city")} *</label>
          <CityCombobox
            id="quick-city"
            mode="post"
            locale={locale}
            value={city}
            onChange={(c, typed) => {
              setCity(c);
              setOtherPlaceError(null);
              // "Autre : Imlil" carries the typed town into the town field
              if (c === "other" && typed) setOtherPlace(typed.slice(0, 80));
            }}
            inputClassName="text-base"
          />
          {city !== "other" && <p className="mt-1 text-xs text-gray-500">{t("quickPost.cityNotListed")}</p>}
          {city === "other" && (
            <input
              autoFocus
              value={otherPlace}
              onChange={(e) => { setOtherPlace(e.target.value); setOtherPlaceError(null); setError(""); }}
              maxLength={80}
              aria-label={t("quickPost.otherPlace")}
              aria-invalid={!!otherPlaceError}
              placeholder={t("quickPost.otherPlacePlaceholder")}
              className="input mt-2 text-base"
            />
          )}
          {city === "other" && otherPlaceError && <p role="alert" className="mt-1 text-sm text-red-600">{otherPlaceError}</p>}
        </div>

        {/* 3. Price */}
        <div>
          <label className="label">{t("quickPost.price")} *</label>
          <div className="relative">
            <input
              type="number"
              inputMode="numeric"
              min="0"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="0"
              className="input pe-16 text-xl font-bold"
            />
            <span className="absolute end-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-gray-400">MAD</span>
          </div>
          {Number(price) > 0 && <p className="mt-1 text-xs text-gray-400">≈ {madToUsd(Number(price))}</p>}
        </div>

        {/* 4. Photos */}
        <div>
          <label className="label">{t("quickPost.photos")} *</label>
          {/* Security check first, so photos can start uploading as soon as they're picked */}
          {needsCheck && <CaptchaWidget captcha={captcha} className="mb-3" />}
          <PhotoPicker
            items={uploads.items}
            onAdd={uploads.add}
            onRemove={uploads.remove}
            onRetry={uploads.retryFailed}
            overallProgress={uploads.overallProgress}
            doneCount={uploads.doneCount}
            waitingForCheck={needsCheck}
          />
          {WHATSAPP_NUMBER && (
            <a
              href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(t("sellerHero.whatsappMessage"))}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => track("whatsapp_seller_click", { placement: "quick_post" })}
              className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#128C7E] hover:underline"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              {t("quickPost.whatsappAlt")}
            </a>
          )}
        </div>

        {/* Optional, pre-selected */}
        <div className="space-y-3 rounded-2xl bg-gray-50 p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">{t("quickPost.optional")}</p>
          <div className="flex flex-wrap gap-2">
            {(["sale", "rent"] as const).map((tx) => (
              <button key={tx} type="button" onClick={() => setTransactionType(tx)} className={chip(transactionType === tx)}>
                {tx === "sale" ? t("hero.forSale") : t("hero.forRent")}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {QUICK_TYPES.map((p) => (
              <button key={p} type="button" onClick={() => setPropertyType(p)} className={chip(propertyType === p)}>
                {t(`property.types.${p}`)}
              </button>
            ))}
          </div>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <p className="text-center text-xs text-gray-400">
          {t("quickPost.fullFormHint")}{" "}
          <Link href="/post" className="font-semibold text-orange-500 hover:underline">{t("quickPost.fullFormLink")}</Link>
        </p>

        {/* Sticky submit — thumb-reachable on phones */}
        <div className="fixed inset-x-0 bottom-0 border-t border-gray-100 bg-white/95 p-4 backdrop-blur">
          <div className="mx-auto max-w-md">
            <button
              type="submit"
              disabled={submitting || missing}
              className="btn-primary flex w-full items-center justify-center gap-2 py-3.5 text-base disabled:opacity-40"
            >
              {submitting ? <><Loader2 className="h-4 w-4 animate-spin" />{t("wizard.publishing")}</> : t("quickPost.submit")}
            </button>
            {submitting && uploads.busy && (
              <p className="mt-1 text-center text-xs text-gray-500" aria-live="polite">
                {t("upload.progress", { done: uploads.doneCount, total: photoCount })}
              </p>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
