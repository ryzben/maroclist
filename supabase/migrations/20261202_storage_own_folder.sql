-- Photo uploads: each user may only upload into their own folder of property-images.
--
-- Before: two INSERT policies ("Auth users can upload images", "Authenticated users can upload images")
-- let ANY signed-in user — including captcha-protected anonymous guests from no-login posting — write to
-- any path in the bucket, and the bucket had no size or type limit (so HTML/SVG could be hosted on it).
--
-- After:
--   * one INSERT policy: first folder of the path = auth.uid() (admins may write anywhere, for imports)
--   * bucket: 20 MB per file (matches PHOTO_MAX_SOURCE_SIZE, the uncompressed fallback) and image types only
--
-- Every app upload path already starts with the uploader's uid (photoUpload.ts, edit page, admin import),
-- and all 46 existing objects in production are in their owner's folder, so nothing in use breaks.
-- Read and delete policies are left as they are. Idempotent: safe to run more than once.

DROP POLICY IF EXISTS "Auth users can upload images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can upload images" ON storage.objects;
DROP POLICY IF EXISTS "Users upload to own folder" ON storage.objects;

CREATE POLICY "Users upload to own folder"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'property-images'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
    )
  );

UPDATE storage.buckets
SET file_size_limit    = 20971520,  -- 20 MB
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif',
                               'image/heic', 'image/heif']
WHERE id = 'property-images';
