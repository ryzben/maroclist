/**
 * On/off switch for the login wall in front of posting.
 *
 * NEXT_PUBLIC_REQUIRE_LOGIN_TO_POST
 *   unset / anything but "true" (default) → sellers post without an account. "Post an ad" buttons open the
 *     one-screen quick form, the full wizard works logged out too, and an anonymous Supabase session is
 *     created behind the scenes (captcha-protected) so RLS + storage policies are satisfied. Sellers are
 *     offered to save the listing to an email after publishing.
 *   "true" → previous behaviour: "Post an ad" opens the full wizard, which sends logged-out visitors to
 *     /login first. Nothing about login itself is removed either way.
 *
 * NEXT_PUBLIC_* values are baked in at build time: redeploy on Vercel after changing it.
 */

// Spelled out in full so Next.js inlines it into the client bundle.
export function requireLoginToPost(): boolean {
  return (process.env.NEXT_PUBLIC_REQUIRE_LOGIN_TO_POST ?? "").trim().toLowerCase() === "true";
}

/** Where every generic "Post an ad" button points (locale-less, for next-intl's Link). */
export function postHref(): "/post" | "/post/quick" {
  return requireLoginToPost() ? "/post" : "/post/quick";
}
