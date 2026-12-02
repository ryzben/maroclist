"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import PhoneInput from "react-phone-number-input";
import "react-phone-number-input/style.css";
import StepWrapper from "./StepWrapper";

interface Step6Props {
  contactPhone: string;
  onChange: (phone: string) => void;
  onSubmit: () => Promise<void>;
  onBack: () => void;
  isSubmitting: boolean;
  /** Captcha widget, shown when there's no session yet. */
  captchaSlot?: ReactNode;
  /** Shown under the button while publishing, e.g. "Uploading photos 3/5". */
  submittingNote?: string | null;
}

export default function Step6Contact({ contactPhone, onChange, onSubmit, onBack, isSubmitting, captchaSlot, submittingNote }: Step6Props) {
  const t = useTranslations();
  const [error, setError] = useState("");

  async function handleSubmit() {
    if (!contactPhone.trim()) {
      setError(t("wizard.phoneRequired"));
      return;
    }
    setError("");
    try {
      await onSubmit();
    } catch (err: unknown) {
      const msg = err instanceof Error
        ? err.message
        : typeof err === "object" && err !== null && "message" in err
        ? String((err as { message: unknown }).message)
        : t("common.error");
      setError(msg);
    }
  }

  return (
    <StepWrapper
      step={6}
      totalSteps={6}
      title={t("wizard.step6Title")}
      subtitle={t("wizard.step6Subtitle")}
      onBack={onBack}
    >
      <div className="mb-8 space-y-4">
        <PhoneInput
          autoFocus
          defaultCountry="MA"
          international
          value={contactPhone}
          onChange={(value) => { onChange(value ?? ""); setError(""); }}
          placeholder={t("wizard.phonePlaceholder")}
          numberInputProps={{ className: "text-lg" }}
        />
        {error && <p className="text-sm text-red-600">{error}</p>}
        <p className="text-xs text-gray-400">{t("wizard.phoneNote")}</p>
        {captchaSlot}
      </div>

      <button
        onClick={handleSubmit}
        disabled={isSubmitting || !contactPhone.trim()}
        className="btn-primary flex w-full items-center justify-center gap-2 py-3.5 text-base disabled:opacity-40"
      >
        {isSubmitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("wizard.publishing")}
          </>
        ) : (
          t("wizard.publish")
        )}
      </button>
      {submittingNote && (
        <p className="mt-2 text-center text-xs text-gray-500" aria-live="polite">{submittingNote}</p>
      )}
    </StepWrapper>
  );
}
