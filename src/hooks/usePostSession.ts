"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isCaptchaError } from "@/lib/captcha";
import type { Captcha } from "@/components/Captcha";

export interface PostSession {
  userId: string;
  accessToken: string;
}

export type EnsureResult =
  | { ok: true; session: PostSession }
  /** No session yet and the captcha isn't solved: show the widget and wait. */
  | { ok: false; reason: "captcha_needed" | "captcha_failed"; message: string }
  /** Anonymous sign-ins are turned off in Supabase: fall back to the normal login. */
  | { ok: false; reason: "anonymous_disabled"; message: string };

/**
 * The Supabase session a listing is posted with. Logged-in sellers use their account; anyone else gets an
 * anonymous session (captcha-protected), which satisfies RLS and the storage policies. The seller can
 * attach an email afterwards (see SaveListingCard) to keep managing the listing.
 */
export function usePostSession(captcha: Captcha) {
  // null = still checking
  const [hasSession, setHasSession] = useState<boolean | null>(null);
  const inFlight = useRef<Promise<EnsureResult> | null>(null);
  // useCaptcha() returns a new object each render; read the latest through a ref so ensure() stays stable
  const captchaRef = useRef(captcha);
  useEffect(() => {
    captchaRef.current = captcha;
  });

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setHasSession(Boolean(data.session)));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => setHasSession(Boolean(session)));
    return () => sub.subscription.unsubscribe();
  }, []);

  const ensure = useCallback((): Promise<EnsureResult> => {
    // One sign-in at a time: photo uploads and Publish can ask concurrently
    inFlight.current ??= (async (): Promise<EnsureResult> => {
      const captcha = captchaRef.current;
      const { data } = await supabase.auth.getSession();
      if (data.session) {
        return { ok: true, session: { userId: data.session.user.id, accessToken: data.session.access_token } };
      }
      if (!captcha.ready) {
        setHasSession(false);
        return { ok: false, reason: "captcha_needed", message: captcha.requiredMessage };
      }
      const { data: anon, error } = await supabase.auth.signInAnonymously({ options: captcha.options });
      if (error && isCaptchaError(error)) {
        return { ok: false, reason: "captcha_failed", message: captcha.errorMessage(error) };
      }
      if (error || !anon.session) {
        return { ok: false, reason: "anonymous_disabled", message: error?.message ?? "" };
      }
      setHasSession(true);
      return { ok: true, session: { userId: anon.session.user.id, accessToken: anon.session.access_token } };
    })().finally(() => {
      inFlight.current = null;
    });
    return inFlight.current;
  }, []);

  return { hasSession, ensure };
}
