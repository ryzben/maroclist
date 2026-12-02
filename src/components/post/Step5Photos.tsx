"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import StepWrapper from "./StepWrapper";
import PhotoPicker from "./PhotoPicker";
import type { usePhotoUploads } from "@/hooks/usePhotoUploads";

interface Step5Props {
  uploads: ReturnType<typeof usePhotoUploads>;
  /** No session yet: photos wait for the security check before uploading. */
  waitingForCheck: boolean;
  /** Captcha widget, shown when there's no session yet. */
  captchaSlot?: ReactNode;
  onNext: () => void;
  onBack: () => void;
}

export default function Step5Photos({ uploads, waitingForCheck, captchaSlot, onNext, onBack }: Step5Props) {
  const t = useTranslations();
  const count = uploads.items.length;

  return (
    <StepWrapper
      step={5}
      totalSteps={6}
      title={t("wizard.step5Title")}
      subtitle={t("wizard.step5Subtitle")}
      onBack={onBack}
    >
      <div className="mb-6 space-y-4">
        <PhotoPicker
          items={uploads.items}
          onAdd={uploads.add}
          onRemove={uploads.remove}
          onRetry={uploads.retryFailed}
          overallProgress={uploads.overallProgress}
          doneCount={uploads.doneCount}
          waitingForCheck={waitingForCheck}
          columns={3}
        />
        {captchaSlot}
      </div>

      {/* Uploads keep running in the background while the seller fills in the last step */}
      <button
        type="button"
        onClick={onNext}
        disabled={count === 0}
        className="btn-primary w-full py-3.5 text-base disabled:opacity-40"
      >
        {count > 0 ? t("wizard.continueWithPhotos", { count }) : t("wizard.addAtLeastOne")}
      </button>
    </StepWrapper>
  );
}
