"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Loader2, Mail, MessageCircle } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { authErrorKey } from "@/lib/authErrors";

const WHATSAPP_NUMBER = process.env.NEXT_PUBLIC_WHATSAPP_NUMBER?.replace(/\D/g, "");

/**
 * Shown on the success screen to sellers who posted without an account (anonymous session).
 * Optional: the listing is already live. Adding an email turns the anonymous user into a normal account
 * (Supabase sends a confirmation link, which lands on /reset-password to choose a password), so the
 * seller can manage the listing from any device. WhatsApp is the fallback for sellers without email.
 */
export default function SaveListingCard({ listingId }: { listingId: string }) {
  const t = useTranslations("saveListing");
  const tErr = useTranslations("authErrors");
  const locale = useLocale();
  const [anonymous, setAnonymous] = useState(false);
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "dismissed">("idle");
  const [error, setError] = useState("");

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => setAnonymous(Boolean(user?.is_anonymous)));
  }, []);

  if (!anonymous || state === "dismissed") return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    setError("");
    const { error: err } = await supabase.auth.updateUser(
      { email: email.trim() },
      { emailRedirectTo: `${window.location.origin}/${locale}/reset-password` }
    );
    if (err) {
      setError(tErr(authErrorKey(err)));
      setState("idle");
      return;
    }
    setState("sent");
  }

  const whatsappHref = WHATSAPP_NUMBER
    ? `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(t("whatsappMessage", { id: listingId }))}`
    : null;

  return (
    <div className="mt-8 w-full max-w-sm rounded-2xl border border-gray-200 bg-white p-5 text-start shadow-sm">
      <p className="text-sm font-semibold text-gray-900">{t("title")}</p>
      <p className="mt-1 text-xs text-gray-500">{t("desc")}</p>

      {state === "sent" ? (
        <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700" role="status">
          {t("sent")}
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="mt-3 flex gap-2">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t("emailPlaceholder")}
            autoComplete="email"
            className="input min-w-0 flex-1 text-sm"
            aria-label={t("emailPlaceholder")}
          />
          <button type="submit" disabled={state === "sending"} className="btn-primary shrink-0 px-4 text-sm disabled:opacity-50">
            {state === "sending" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
            {t("submit")}
          </button>
        </form>
      )}
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}

      <div className="mt-3 flex items-center justify-between gap-3">
        {whatsappHref ? (
          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#128C7E] hover:underline"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            {t("whatsapp")}
          </a>
        ) : (
          <span />
        )}
        <button type="button" onClick={() => setState("dismissed")} className="text-xs font-semibold text-gray-400 hover:text-gray-600">
          {t("skip")}
        </button>
      </div>
    </div>
  );
}
