"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { supabase } from "@/lib/supabase";
import Navbar from "@/components/Navbar";
import Step1Type from "@/components/post/Step1Type";
import Step2City from "@/components/post/Step2City";
import Step3Price from "@/components/post/Step3Price";
import Step4Details from "@/components/post/Step4Details";
import Step5Photos from "@/components/post/Step5Photos";
import Step6Contact from "@/components/post/Step6Contact";
import SuccessScreen from "@/components/post/SuccessScreen";
import CaptchaWidget, { useCaptcha } from "@/components/Captcha";
import { MAX_PHOTOS } from "@/components/post/PhotoPicker";
import { usePostSession } from "@/hooks/usePostSession";
import { usePhotoUploads } from "@/hooks/usePhotoUploads";
import { publishListing, type PostWizardState } from "@/lib/post";
import { requireLoginToPost } from "@/lib/postAccess";
import { track, type PostStep } from "@/lib/analytics";
import { listingTitle } from "@/lib/listingTitle";
import type { PropertyType, TransactionType, City } from "@/types/property";

const INITIAL: PostWizardState = {
  propertyType: null,
  transactionType: null,
  city: null,
  neighborhood: null,
  price: "",
  bedrooms: "",
  area: "",
  floor: "",
  description: "",
  highlight: "",
  contactPhone: "",
};

export default function PostPage() {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [state, setState] = useState<PostWizardState>(INITIAL);
  const [publishedId, setPublishedId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // With the login switch off (default) anyone may start right away; see src/lib/postAccess.ts
  const loginRequired = requireLoginToPost();
  const [authChecked, setAuthChecked] = useState(!loginRequired);
  const captcha = useCaptcha();
  const { hasSession, ensure } = usePostSession(captcha);

  useEffect(() => {
    if (!loginRequired) return;
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) {
        router.push("/login?next=/post");
        return;
      }
      setAuthChecked(true);
    });
  }, [router, loginRequired]);

  // Photos upload as soon as they're picked, using the seller's session (or an anonymous one)
  const uploads = usePhotoUploads({
    max: MAX_PHOTOS,
    getSession: async () => {
      const r = await ensure();
      if (r.ok) return r.session;
      if (r.reason === "anonymous_disabled") router.push("/login?next=/post");
      return null;
    },
  });
  const { pump } = uploads;
  // Captcha just solved → start the photos that were waiting for it
  useEffect(() => {
    if (captcha.ready) void pump();
  }, [captcha.ready, pump]);
  const needsCheck = hasSession === false;

  // Funnel: post_start once when step 1 first shows, then post_step_N each time a step is shown
  const started = useRef(false);
  useEffect(() => {
    if (!authChecked || publishedId) return;
    if (step === 1 && !started.current) {
      started.current = true;
      track("post_start", { flow: "wizard" });
    }
    track(`post_step_${step as PostStep}`, { flow: "wizard", step });
  }, [authChecked, step, publishedId]);

  const next = useCallback(() => setStep((s) => s + 1), []);
  const back = useCallback(() => setStep((s) => s - 1), []);

  function setTypes(p: PropertyType, tt: TransactionType) {
    setState((prev) => ({ ...prev, propertyType: p, transactionType: tt }));
  }
  function setCity(city: City) {
    setState((prev) => ({
      ...prev,
      city,
      neighborhood: prev.city === city ? prev.neighborhood : null,
    }));
  }
  function setNeighborhood(neighborhood: string | null) {
    setState((prev) => ({ ...prev, neighborhood }));
  }
  function setPrice(price: string) {
    setState((prev) => ({ ...prev, price }));
  }
  function setDetail(field: "bedrooms" | "area" | "floor" | "description" | "highlight", value: string) {
    setState((prev) => ({ ...prev, [field]: value }));
  }
  function setPhone(contactPhone: string) {
    setState((prev) => ({ ...prev, contactPhone }));
  }

  async function handlePublish() {
    setIsSubmitting(true);
    track("post_submit", { flow: "wizard", photos: uploads.items.length });
    try {
      const session = await ensure();
      if (!session.ok) {
        if (session.reason === "anonymous_disabled") {
          router.push("/login?next=/post");
          return;
        }
        throw new Error(session.message);
      }
      let imageUrls: string[];
      try {
        imageUrls = await uploads.finish();
      } catch (err) {
        throw err instanceof Error && err.message === "NO_SESSION" ? new Error(captcha.requiredMessage) : err;
      }
      const { id } = await publishListing(state, imageUrls);
      track("listing_posted", {
        flow: "wizard",
        listing_id: id,
        city: state.city,
        property_type: state.propertyType,
        transaction_type: state.transactionType,
        photos: imageUrls.length,
      });
      setPublishedId(id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (loginRequired && /session expired|jwt|not authenticated|auth session missing/i.test(msg)) {
        router.push("/login?next=/post");
        return;
      }
      throw err;
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!authChecked) {
    return (
      <div className="flex min-h-dvh items-center justify-center text-gray-400">
        {t("common.loading")}
      </div>
    );
  }

  if (publishedId) {
    return <SuccessScreen listingId={publishedId} />;
  }

  // Steps 1–6 fill the screen without Navbar to maximize mobile space
  if (step >= 1 && step <= 6) {
    return (
      <>
        {step === 1 && (
          <Step1Type
            propertyType={state.propertyType}
            transactionType={state.transactionType}
            onChange={setTypes}
            onNext={next}
          />
        )}
        {step === 2 && (
          <Step2City
            city={state.city}
            neighborhood={state.neighborhood}
            onChange={setCity}
            onNeighborhoodChange={setNeighborhood}
            onNext={next}
            onBack={back}
          />
        )}
        {step === 3 && (
          <Step3Price
            price={state.price}
            onChange={setPrice}
            onNext={next}
            onBack={back}
          />
        )}
        {step === 4 && (
          <Step4Details
            bedrooms={state.bedrooms}
            area={state.area}
            floor={state.floor}
            description={state.description}
            highlight={state.highlight}
            suggestedTitle={
              state.propertyType && state.transactionType && state.city
                ? listingTitle({
                    property_type: state.propertyType,
                    transaction_type: state.transactionType,
                    city: state.city,
                    neighborhood: state.neighborhood,
                    bedrooms: state.bedrooms ? Number(state.bedrooms) : null,
                  }, locale)
                : null
            }
            onChange={setDetail}
            onNext={next}
            onBack={back}
          />
        )}
        {step === 5 && (
          <Step5Photos
            uploads={uploads}
            waitingForCheck={needsCheck}
            captchaSlot={needsCheck ? <CaptchaWidget captcha={captcha} /> : null}
            onNext={next}
            onBack={back}
          />
        )}
        {step === 6 && (
          <Step6Contact
            contactPhone={state.contactPhone}
            onChange={setPhone}
            onSubmit={handlePublish}
            onBack={back}
            isSubmitting={isSubmitting}
            captchaSlot={needsCheck ? <CaptchaWidget captcha={captcha} /> : null}
            submittingNote={
              isSubmitting && uploads.busy
                ? t("upload.progress", { done: uploads.doneCount, total: uploads.items.length })
                : null
            }
          />
        )}
      </>
    );
  }

  return <Navbar />;
}
