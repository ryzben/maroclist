"use client";

import { useState, useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { Upload, X } from "lucide-react";
import PhoneInput from "react-phone-number-input";
import "react-phone-number-input/style.css";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import HighlightInput from "@/components/HighlightInput";
import { supabase } from "@/lib/supabase";
import { CITIES, PROPERTY_TYPES, type PropertyType, type TransactionType } from "@/types/property";
import { listingTitle } from "@/lib/listingTitle";
import { normalizePhone } from "@/lib/utils";
import { sanitizeHighlight } from "@/lib/highlight";
import { PHOTO_ALLOWED_TYPES, PHOTO_MAX_SOURCE_SIZE } from "@/components/post/PhotoPicker";
import { PHOTO_BUCKET, UPLOAD_CONCURRENCY, compressImage, extensionFor, mapWithConcurrency, photoPath } from "@/lib/photoUpload";

interface FormState {
  title: string;
  title_ar: string;
  description: string;
  highlight: string;
  price: string;
  currency: string;
  property_type: string;
  transaction_type: string;
  city: string;
  neighborhood: string;
  area_sqm: string;
  bedrooms: string;
  bathrooms: string;
  floor: string;
  contact_phone: string;
  contact_email: string;
  video_url: string;
}

export default function EditListingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const t = useTranslations();
  const router = useRouter();

  const [id, setId] = useState("");
  const [form, setForm] = useState<FormState | null>(null);
  const [existingImages, setExistingImages] = useState<string[]>([]);
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const [newPreviews, setNewPreviews] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // Photos uploaded so far while saving (null = not uploading)
  const [uploadedCount, setUploadedCount] = useState<number | null>(null);
  // Owner edits their own listing; admins may edit anyone's (RLS enforces the same rule server-side)
  const [isOwner, setIsOwner] = useState(true);
  const initialHighlight = useRef<string | null>(null);
  const backHref = isOwner ? "/my-listings" : `/listings/${id}`;

  // Latest previews, for revoking their object URLs on unmount
  const newPreviewsRef = useRef<string[]>([]);
  useEffect(() => {
    newPreviewsRef.current = newPreviews;
  }, [newPreviews]);

  useEffect(() => {
    return () => {
      newPreviewsRef.current.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  useEffect(() => {
    params.then(({ id: listingId }) => {
      setId(listingId);
      // `load` is a hoisted function declaration below; it runs after render, once it exists
      // eslint-disable-next-line react-hooks/immutability
      load(listingId);
    });
  }, [params]);

  async function load(listingId: string) {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { router.push("/login"); return; }

    const { data } = await supabase
      .from("properties")
      .select("*")
      .eq("id", listingId)
      .maybeSingle();

    const owner = data?.user_id === user.id;
    const admin = !!data && !owner && (await supabase.rpc("is_admin")).data === true;
    if (!data || (!owner && !admin)) { router.push("/my-listings"); return; }
    setIsOwner(owner);
    initialHighlight.current = sanitizeHighlight(data.highlight);

    setForm({
      title:            data.title ?? "",
      title_ar:         data.title_ar ?? "",
      description:      data.description ?? "",
      highlight:        data.highlight ?? "",
      price:            data.price?.toString() ?? "",
      currency:         data.currency ?? "MAD",
      property_type:    data.property_type ?? "apartment",
      transaction_type: data.transaction_type ?? "sale",
      city:             data.city ?? "casablanca",
      neighborhood:     data.neighborhood ?? "",
      area_sqm:         data.area_sqm?.toString() ?? "",
      bedrooms:         data.bedrooms?.toString() ?? "",
      bathrooms:        data.bathrooms?.toString() ?? "",
      floor:            data.floor?.toString() ?? "",
      contact_phone:    data.contact_phone ?? "",
      contact_email:    data.contact_email ?? "",
      video_url:        data.video_url ?? "",
    });
    setExistingImages(data.images ?? []);
    setLoading(false);
  }

  function set(key: keyof FormState, value: string) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  function removeExisting(idx: number) {
    setExistingImages((prev) => prev.filter((_, i) => i !== idx));
  }

  function handleNewImages(e: React.ChangeEvent<HTMLInputElement>) {
    const remaining = 10 - existingImages.length - newFiles.length;
    const picked = Array.from(e.target.files ?? []);
    const valid = picked.filter((f) => PHOTO_ALLOWED_TYPES.includes(f.type) && f.size <= PHOTO_MAX_SOURCE_SIZE);
    if (valid.length < picked.length) {
      setError(picked.some((f) => !PHOTO_ALLOWED_TYPES.includes(f.type)) ? t("wizard.photoTypeError") : t("wizard.photoSizeError"));
    }
    e.target.value = ""; // allow re-picking the same photo after removing it
    const files = valid.slice(0, remaining);
    setNewFiles((prev) => [...prev, ...files]);
    setNewPreviews((prev) => [...prev, ...files.map((f) => URL.createObjectURL(f))]);
  }

  function removeNew(idx: number) {
    const url = newPreviews[idx];
    if (url) URL.revokeObjectURL(url);
    setNewFiles((prev) => prev.filter((_, i) => i !== idx));
    setNewPreviews((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    setError("");

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.push("/login"); return; }

      // Same fast path as the post forms: shrink in the browser, then upload 3 at a time (order kept).
      // Compression runs one photo at a time — decoding several 12 MP photos at once can crash low-end phones.
      let compressQueue = Promise.resolve();
      let done = 0;
      setUploadedCount(newFiles.length ? 0 : null);
      const uploadedUrls = await mapWithConcurrency(newFiles, UPLOAD_CONCURRENCY, async (file) => {
        const compressed = compressQueue.then(() => compressImage(file));
        compressQueue = compressed.then(() => undefined, () => undefined);
        const body = await compressed;
        const path = photoPath(user.id, extensionFor(body, file.name));
        const { error: uploadError } = await supabase.storage
          .from(PHOTO_BUCKET)
          .upload(path, body, { contentType: body.type || file.type });
        if (uploadError) throw uploadError;
        setUploadedCount(++done);
        return supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
      });

      // Titles are always regenerated from structured fields so they never mix languages
      const titleFields = {
        property_type:    form.property_type as PropertyType,
        transaction_type: form.transaction_type as TransactionType,
        city:             form.city,
        neighborhood:     form.neighborhood || null,
        bedrooms:         form.bedrooms ? Number(form.bedrooms) : null,
      };

      // Cleared → NULL. Only sent when changed, so edits keep working before the 20261016 migration
      const highlight = sanitizeHighlight(form.highlight);
      const highlightPatch = highlight !== initialHighlight.current ? { highlight } : {};

      let query = supabase
        .from("properties")
        .update({
          ...highlightPatch,
          title:            listingTitle(titleFields, "fr"),
          title_ar:         listingTitle(titleFields, "ar"),
          description:      form.description || null,
          price:            Number(form.price),
          currency:         form.currency,
          property_type:    form.property_type,
          transaction_type: form.transaction_type,
          city:             form.city,
          neighborhood:     form.neighborhood || null,
          area_sqm:         form.area_sqm ? Number(form.area_sqm) : null,
          bedrooms:         form.bedrooms ? Number(form.bedrooms) : null,
          bathrooms:        form.bathrooms ? Number(form.bathrooms) : null,
          floor:            form.floor ? Number(form.floor) : null,
          images:           [...existingImages, ...uploadedUrls],
          video_url:        form.video_url || null,
          contact_phone:    form.contact_phone ? normalizePhone(form.contact_phone) : null,
          contact_email:    form.contact_email || null,
        })
        .eq("id", id);
      if (isOwner) query = query.eq("user_id", user.id);

      // RLS turns an unauthorised update into "0 rows", not an error — surface it instead of pretending it saved
      const { data: updated, error: updateError } = await query.select("id");
      if (updateError) throw updateError;
      if (!updated?.length) throw new Error(t("common.error"));
      router.push(backHref);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "";
      if (/jwt|session expired|not authenticated|auth session missing/i.test(msg)) {
        router.push("/login");
        return;
      }
      setError(msg || t("common.error"));
    } finally {
      setUploadedCount(null);
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <>
        <Navbar />
        <div className="flex items-center justify-center py-32 text-gray-400">{t("common.loading")}</div>
        <Footer />
      </>
    );
  }

  if (!form) return null;

  const totalImages = existingImages.length + newFiles.length;

  return (
    <>
      <Navbar />
      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <div className="mb-8">
          <h1 className="text-2xl font-bold text-gray-900">{t("post.editTitle")}</h1>
          <p className="mt-1 text-sm text-gray-500">{t("post.editSubtitle")}</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Basic info */}
          <div className="rounded-xl border border-gray-200 bg-white p-6 space-y-4">
            <h2 className="font-semibold text-gray-900">{t("post.basicInfo")}</h2>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="label">{t("filter.transactionType")} *</label>
                <select required value={form.transaction_type} onChange={(e) => set("transaction_type", e.target.value)} className="input">
                  <option value="sale">{t("hero.forSale")}</option>
                  <option value="rent">{t("hero.forRent")}</option>
                  <option value="holiday_rental">{t("hero.forHoliday")}</option>
                </select>
              </div>
              <div>
                <label className="label">{t("filter.propertyType")} *</label>
                <select required value={form.property_type} onChange={(e) => set("property_type", e.target.value)} className="input">
                  {PROPERTY_TYPES.map((type) => (
                    <option key={type} value={type}>{t(`property.types.${type}`)}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="label">{t("post.description")}</label>
              <textarea
                rows={4}
                value={form.description}
                onChange={(e) => set("description", e.target.value)}
                placeholder={t("post.descriptionPlaceholder")}
                className="input resize-none"
              />
            </div>

            <HighlightInput value={form.highlight} onChange={(v) => set("highlight", v)} />
          </div>

          {/* Location */}
          <div className="rounded-xl border border-gray-200 bg-white p-6 space-y-4">
            <h2 className="font-semibold text-gray-900">{t("property.location")}</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="label">{t("post.city")} *</label>
                <select required value={form.city} onChange={(e) => { set("city", e.target.value); set("neighborhood", ""); }} className="input">
                  {CITIES.map((city) => (
                    <option key={city} value={city}>{t(`cities.${city}`)}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label">{t("post.neighborhood")}</label>
                <input
                  value={form.neighborhood}
                  onChange={(e) => set("neighborhood", e.target.value)}
                  placeholder={t("post.neighborhoodPlaceholder")}
                  className="input"
                />
              </div>
            </div>
          </div>

          {/* Property details */}
          <div className="rounded-xl border border-gray-200 bg-white p-6 space-y-4">
            <h2 className="font-semibold text-gray-900">{t("property.details")}</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="label">{t("post.price")} *</label>
                <input required type="number" min="0" value={form.price} onChange={(e) => set("price", e.target.value)} className="input" />
              </div>
              <div>
                <label className="label">{t("post.area")}</label>
                <input type="number" min="0" value={form.area_sqm} onChange={(e) => set("area_sqm", e.target.value)} className="input" />
              </div>
              <div>
                <label className="label">{t("post.bedrooms")}</label>
                <input type="number" min="0" max="20" value={form.bedrooms} onChange={(e) => set("bedrooms", e.target.value)} className="input" />
              </div>
              <div>
                <label className="label">{t("post.bathrooms")}</label>
                <input type="number" min="0" max="10" value={form.bathrooms} onChange={(e) => set("bathrooms", e.target.value)} className="input" />
              </div>
              <div>
                <label className="label">{t("post.floor")}</label>
                <input type="number" min="0" max="50" value={form.floor} onChange={(e) => set("floor", e.target.value)} className="input" />
              </div>
            </div>
          </div>

          {/* Photos */}
          <div className="rounded-xl border border-gray-200 bg-white p-6 space-y-4">
            <h2 className="font-semibold text-gray-900">{t("post.photos")}</h2>

            {/* Existing images */}
            {existingImages.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-medium text-gray-500">{t("post.currentPhotos")}</p>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {existingImages.map((url, i) => (
                    <div key={url} className="relative h-20 overflow-hidden rounded-lg">
                      <img src={url} alt="" className="h-full w-full object-cover" />
                      <button
                        type="button"
                        onClick={() => removeExisting(i)}
                        className="absolute end-1 top-1 rounded-full bg-black/50 p-0.5 text-white hover:bg-red-600 transition"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Add new images */}
            {totalImages < 10 && (
              <>
                <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-gray-300 py-8 hover:border-orange-400 hover:bg-orange-50 transition">
                  <Upload className="h-8 w-8 text-gray-400" />
                  <span className="text-sm font-medium text-gray-600">{t("post.addPhotos")}</span>
                  <input type="file" accept="image/*" multiple className="hidden" onChange={handleNewImages} />
                </label>

                {newPreviews.length > 0 && (
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                    {newPreviews.map((url, i) => (
                      <div key={i} className="relative h-20 overflow-hidden rounded-lg">
                        <img src={url} alt="" className="h-full w-full object-cover" />
                        <button
                          type="button"
                          onClick={() => removeNew(i)}
                          className="absolute end-1 top-1 rounded-full bg-black/50 p-0.5 text-white hover:bg-red-600 transition"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            <p className="text-xs text-gray-400">{totalImages}/10 {t("post.photos").toLowerCase()}</p>
          </div>

          {/* Video */}
          <div className="rounded-xl border border-gray-200 bg-white p-6 space-y-4">
            <h2 className="font-semibold text-gray-900">{t("post.video")}</h2>
            <p className="text-sm text-gray-500">{t("post.videoDesc")}</p>
            <input
              type="url"
              value={form.video_url}
              onChange={(e) => set("video_url", e.target.value)}
              placeholder="https://www.youtube.com/watch?v=..."
              className="input"
            />
          </div>

          {/* Contact */}
          <div className="rounded-xl border border-gray-200 bg-white p-6 space-y-4">
            <h2 className="font-semibold text-gray-900">{t("post.contactSection")}</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="label">{t("post.phone")}</label>
                <PhoneInput
                  defaultCountry="MA"
                  international
                  value={form.contact_phone}
                  onChange={(value) => set("contact_phone", value ?? "")}
                  placeholder={t("wizard.phonePlaceholder")}
                />
              </div>
              <div>
                <label className="label">{t("auth.email")}</label>
                <input type="email" value={form.contact_email} onChange={(e) => set("contact_email", e.target.value)} className="input" />
              </div>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              {error}
            </div>
          )}

          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => router.push(backHref)}
              className="flex-1 rounded-xl border border-gray-300 py-3 text-sm font-semibold text-gray-600 transition hover:bg-gray-50"
            >
              {t("filter.reset") /* "Cancel" equivalent */}
            </button>
            <button type="submit" disabled={saving} className="btn-primary flex-1 py-3 text-base">
              {saving
                ? uploadedCount !== null && newFiles.length > 0
                  ? t("upload.progress", { done: uploadedCount, total: newFiles.length })
                  : t("common.loading")
                : t("post.saveChanges")}
            </button>
          </div>
        </form>
      </main>
      <Footer />
    </>
  );
}
