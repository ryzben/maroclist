import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { Star, ArrowRight } from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import PropertyCard from "@/components/PropertyCard";
import HeroSearchForm from "@/components/HeroSearchForm";
import ListingsCounter from "@/components/ListingsCounter";
import TrustBar from "@/components/TrustBar";
import FavouriteButton from "@/components/FavouriteButton";
import AlertSignup from "@/components/AlertSignup";
import SellerHero from "@/components/SellerHero";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { sortByCompleteness } from "@/lib/listingQuality";
import { SHOW_COUNT_MIN, CITY_COUNT_MIN, LATEST_DATE_MAX_DAYS, featuredFirst } from "@/lib/inventory";
import { localeAlternates, cityPagePath } from "@/lib/seo";
import type { Metadata } from "next";
import { postHref, requireLoginToPost } from "@/lib/postAccess";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "hero" });
  return {
    title: t("title"),
    description: t("subtitle"),
    alternates: localeAlternates(locale, () => ""),
  };
}

async function getFeaturedProperties() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("properties")
    .select("*")
    .eq("is_active", true)
    .eq("is_featured", true)
    .order("created_at", { ascending: false })
    .limit(18);
  return sortByCompleteness(data ?? []).slice(0, 6);
}

async function getListingsCount(): Promise<number> {
  try {
    const supabase = await createSupabaseServerClient();
    const { count, error } = await supabase
      .from("properties")
      .select("*", { count: "exact", head: true })
      .eq("is_active", true);
    if (error) {
      console.error("getListingsCount error:", error.message);
      return 0;
    }
    return count ?? 0;
  } catch (e) {
    console.error("getListingsCount exception:", e);
    return 0;
  }
}

async function getCityCounts(): Promise<Record<string, number>> {
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("get_city_counts");
    if (!error) {
      return Object.fromEntries((data ?? []).map(({ city, count }: { city: string; count: number }) => [city, Number(count)]));
    }
    console.error("getCityCounts rpc error, falling back to direct count:", error.message);
    const { data: rows } = await supabase.from("properties").select("city").eq("is_active", true);
    const counts: Record<string, number> = {};
    for (const { city } of rows ?? []) counts[city] = (counts[city] ?? 0) + 1;
    return counts;
  } catch (e) {
    console.error("getCityCounts exception:", e);
    return {};
  }
}

async function getRecentProperties() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("properties")
    .select("*")
    .eq("is_active", true)
    .order("created_at", { ascending: false })
    .limit(30);
  // Featured first, then listings with photos + full details; newest first within the same quality
  return featuredFirst(sortByCompleteness(data ?? [])).slice(0, 8);
}

async function getNewThisWeekCount(): Promise<number> {
  const supabase = await createSupabaseServerClient();
  const { count } = await supabase
    .from("properties")
    .select("id", { count: "exact", head: true })
    .eq("is_active", true)
    .gte("created_at", new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString());
  return count ?? 0;
}

function ZelligePattern() {
  return (
    <svg
      className="absolute inset-0 h-full w-full opacity-[0.07]"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <pattern id="zellige" width="60" height="60" patternUnits="userSpaceOnUse">
          <polygon points="30,2 58,15 58,45 30,58 2,45 2,15" fill="none" stroke="white" strokeWidth="1" />
          <polygon points="30,12 48,21 48,39 30,48 12,39 12,21" fill="none" stroke="white" strokeWidth="0.5" />
          <line x1="30" y1="2" x2="30" y2="58" stroke="white" strokeWidth="0.3" />
          <line x1="2" y1="15" x2="58" y2="45" stroke="white" strokeWidth="0.3" />
          <line x1="58" y1="15" x2="2" y2="45" stroke="white" strokeWidth="0.3" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#zellige)" />
    </svg>
  );
}

function HeroSection({ listingsCount, sellerFirst }: { listingsCount: number; sellerFirst: boolean }) {
  const t = useTranslations();
  // When the seller hero leads the page it owns the <h1>
  const Heading = sellerFirst ? "h2" : "h1";

  return (
    <section className="relative pb-8 pt-12">
      {/* No overflow-hidden: the city search list drops below the hero */}
      {/* Background photo */}
      <div
        className="absolute inset-0 bg-cover bg-center"
        style={{ backgroundImage: "url('/background1.png')" }}
      />
      {/* Dark overlay */}
      <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/40 to-black/55" />

      <div className="container-page relative">
        <div className="mx-auto max-w-3xl text-center">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-sm font-medium text-white backdrop-blur-sm">
            <Star className="h-3.5 w-3.5" style={{ color: "#f97316" }} fill="currentColor" />
            {t("home.badgeLabel")}
          </div>

          <Heading className="text-4xl font-extrabold tracking-tight text-white sm:text-5xl md:text-6xl">
            {t("hero.title")}
            <span className="mt-2 block text-3xl font-bold text-white sm:text-4xl md:text-5xl">
              {t("hero.titleLine2")}
            </span>
          </Heading>
          <p className="mt-5 text-lg text-white/80 sm:text-xl">
            {t("hero.subtitle")}
          </p>
        </div>

        <HeroSearchForm />
        {listingsCount >= SHOW_COUNT_MIN && (
          <ListingsCounter count={listingsCount} label={t("home.counter", { count: listingsCount })} />
        )}

        {/* Trust line */}
        <p className="mt-5 text-center text-sm font-semibold text-white/70 tracking-wide">
          ✓ {t("home.trustInternational")}
        </p>
      </div>
    </section>
  );
}

const POPULAR_CITIES = [
  { key: "casablanca", photo: "/cities/Hassan2_mosque.jpg" },
  { key: "marrakech",  photo: "/cities/Jamaa_Lafna.jpg" },
  { key: "rabat",      photo: "/cities/Rabat_Tawer.jpg" },
  { key: "tanger",     photo: "/cities/Tangeer.jpg" },
  { key: "agadir",     photo: "/cities/Agadir.jpg" },
  { key: "fes",        photo: "/cities/Fes_Karawiyin.jpg" },
];


function PopularCitiesSection({ cityCounts, locale }: { cityCounts: Record<string, number>; locale: string }) {
  const t = useTranslations();
  // Never advertise a city that leads to an empty results page
  const cities = POPULAR_CITIES.filter(({ key }) => (cityCounts[key] ?? 0) > 0);
  if (cities.length === 0) return null;

  return (
    <section className="bg-white py-8">
      <div className="container-page">
        <div className="flex items-end justify-between mb-8">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wider text-orange-500 mb-1">
              {t("home.browseByCityLabel")}
            </p>
            <h2 className="section-title">{t("home.popularCities")}</h2>
          </div>
          <Link href="/listings" className="hidden sm:flex items-center gap-1 text-sm font-medium text-orange-500 hover:text-orange-600">
            {t("home.viewAll")}
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {cities.map(({ key, photo }) => (
            <Link
              key={key}
              href={cityPagePath(locale, "sale", key)}
              className="group relative flex h-36 flex-col justify-end overflow-hidden rounded-2xl shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
            >
              <div
                className="absolute inset-0 bg-cover bg-center transition-transform duration-500 group-hover:scale-105"
                style={{ backgroundImage: `url('${photo}')` }}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
              <div className="relative px-3 pb-3">
                <p className="text-sm font-bold text-white drop-shadow leading-tight">
                  {t(`cities.${key}`)}
                </p>
                {cityCounts[key] >= CITY_COUNT_MIN && (
                  <p className="text-[11px] text-white/65 mt-0.5">
                    {cityCounts[key]} {t("home.cityListings", { count: cityCounts[key] ?? 0 })}
                  </p>
                )}
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

function WhyUsSection() {
  const t = useTranslations();

  const features = [
    { icon: "🔍", title: t("home.feat1Title"), desc: t("home.feat1Desc") },
    { icon: "✅", title: t("home.feat2Title"), desc: t("home.feat2Desc") },
    { icon: "📱", title: t("home.feat3Title"), desc: t("home.feat3Desc") },
    { icon: "🆓", title: t("home.feat4Title"), desc: t("home.feat4Desc") },
    { icon: "🇺🇸", title: t("home.feat5Title"), desc: t("home.feat5Desc") },
  ];

  return (
    <section className="bg-slate-50 py-8">
      <div className="container-page">
        <div className="mb-10 text-center">
          <p className="text-sm font-semibold uppercase tracking-wider text-orange-500 mb-2">
            {t("home.whyLabel")}
          </p>
          <h2 className="section-title">{t("home.whyTitle")}</h2>
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-5">
          {features.map(({ icon, title, desc }) => (
            <div key={title} className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm hover:shadow-md transition-shadow">
              <div className="mb-4 text-3xl">{icon}</div>
              <h3 className="font-bold text-gray-900">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-gray-500">{desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}


function CTABanner() {
  const t = useTranslations();

  return (
    <section className="relative overflow-hidden bg-gradient-to-br from-gray-900 to-gray-800 py-16 text-white">
      <ZelligePattern />
      <div className="container-page relative text-center">
        <p className="text-sm font-semibold uppercase tracking-wider text-orange-400 mb-3">
          {t("home.sellersLabel")}
        </p>
        <h2 className="whitespace-pre-line text-3xl font-extrabold tracking-tight sm:text-4xl">
          {t("home.ctaTitle")}
        </h2>
        <p className="mt-4 text-gray-400 max-w-xl mx-auto">
          {t("home.ctaDesc")}
        </p>
        <ul className="mt-6 flex flex-col items-center gap-2 text-sm text-gray-300">
          <li>✓ {t("home.ctaBullet1")}</li>
          <li>✓ {t("home.ctaBullet2")}</li>
          <li>✓ {t("home.ctaBullet3")}</li>
        </ul>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link
            href={postHref()}
            className="inline-flex items-center gap-2 rounded-xl bg-orange-500 px-8 py-3 font-semibold text-white shadow-lg shadow-orange-900/30 transition hover:bg-orange-400 active:scale-95"
          >
            {t("home.ctaPost")}
            <ArrowRight className="h-4 w-4" />
          </Link>
          {/* With the login switch off, the main button already opens the quick form */}
          {requireLoginToPost() && (
            <Link
              href="/post/quick"
              className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-8 py-3 font-semibold text-white backdrop-blur-sm transition hover:bg-white/20"
            >
              {t("quickPost.cta")}
            </Link>
          )}
          <Link
            href="/listings"
            className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-8 py-3 font-semibold text-white backdrop-blur-sm transition hover:bg-white/20"
          >
            {t("home.ctaBrowse")}
          </Link>
        </div>
      </div>
    </section>
  );
}

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const supabase = await createSupabaseServerClient();
  const [featured, recent, cityCounts, listingsCount, newThisWeek, { data: { user } }] = await Promise.all([
    getFeaturedProperties(),
    getRecentProperties(),
    getCityCounts(),
    getListingsCount(),
    getNewThisWeekCount(),
    supabase.auth.getUser(),
  ]);

  let savedIds = new Set<string>();
  if (user) {
    const { data: favs } = await supabase
      .from("user_favorites")
      .select("property_id")
      .eq("user_id", user.id);
    savedIds = new Set((favs ?? []).map((f) => f.property_id));
  }
  const t = await getTranslations("home");
  // Moroccan-language home pages are where sellers land; English is for diaspora buyers
  const sellerFirst = locale === "fr" || locale === "ar";

  return (
    <>
      <Navbar />
      <main>
        {sellerFirst && <SellerHero />}
        <HeroSection listingsCount={listingsCount} sellerFirst={sellerFirst} />
        <TrustBar />
        <PopularCitiesSection cityCounts={cityCounts} locale={locale} />

        {featured.length > 0 && (
          <section className="py-14 bg-white">
            <div className="container-page">
              <div className="flex items-end justify-between mb-8">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-wider text-orange-500 mb-1">
                    {t("featuredLabel")}
                  </p>
                  <h2 className="section-title">{t("featuredTitle")}</h2>
                </div>
                <Link href="/listings?featured=true" className="hidden sm:flex items-center gap-1 text-sm font-medium text-orange-500 hover:text-orange-600">
                  {t("viewAll")} <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {featured.map((p) => (
                  <div key={p.id} className="relative">
                    <PropertyCard property={p} />
                    <FavouriteButton propertyId={p.id} initialSaved={savedIds.has(p.id)} className="absolute bottom-[224px] start-3 z-10" />
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        <WhyUsSection />

        {recent.length > 0 && (
          <section className="bg-white py-14">
            <div className="container-page">
              <div className="flex items-end justify-between mb-8">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-wider text-orange-500 mb-1">
                    {t("recentLabel")}
                  </p>
                  <h2 className="section-title flex flex-wrap items-center gap-3">
                    {t("recentTitle")}
                    {newThisWeek > 0 && (
                      <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                        {t("newThisWeek", { count: newThisWeek })}
                      </span>
                    )}
                  </h2>
                </div>
                <Link href="/listings" className="hidden sm:flex items-center gap-1 text-sm font-medium text-orange-500 hover:text-orange-600">
                  {t("viewAll")} <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {recent.map((p) => (
                  <div key={p.id} className="relative">
                    <PropertyCard property={p} hideDateAfterDays={LATEST_DATE_MAX_DAYS} />
                    <FavouriteButton propertyId={p.id} initialSaved={savedIds.has(p.id)} className="absolute bottom-[224px] start-3 z-10" />
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        <section className="bg-white pb-14">
          <div className="container-page">
            <AlertSignup source="home" />
          </div>
        </section>

        <CTABanner />
      </main>
      <Footer />
    </>
  );
}
