-- Pre-launch listing cleanup (see docs/listing-cleanup.md).
-- Run by hand in the Supabase SQL editor, one numbered block at a time. Not a migration.
-- Each UPDATE is a single statement (no BEGIN/COMMIT: the SQL editor rolls back
-- uncommitted transactions) and guards on the current value, so re-running is a no-op.
-- Nothing here deletes data.

-- 0. Check: expect 6 rows, all is_active = true.
SELECT id, title, title_ar, city, neighborhood, bedrooms,
       (contact_email IS NOT NULL AND contact_email <> '') AS has_email,
       cardinality(images) AS n_images
FROM public.properties
WHERE id IN (
  '6c38306d-8c6a-486e-aed9-f6ddca92ccf4',  -- #1 Dar Bouaza 3BR
  '1ee089c8-f5fe-4925-bfe7-f63ec021b748',  -- #2 "2 Bedroom Rabat"
  'b0723c82-b27b-4fa4-9996-0146c2133802',  -- #3 Maarif
  '29274912-fe33-4a0f-95ed-2ab427f41169',  -- #6 Dar Bouaza (generic title)
  '23f5a05e-7ca9-4620-98fe-c6d78ce76112',  -- #8 Mohammedia rent
  '4539ad49-38f2-4ca1-acda-aaa495b0099b'   -- #9 Zenata
)
ORDER BY created_at;

-- 1. #1: strip the leading space in the neighbourhood (" Dar Bouaza"). Expect 1 row.
UPDATE public.properties
SET neighborhood = btrim(neighborhood)
WHERE id = '6c38306d-8c6a-486e-aed9-f6ddca92ccf4'
  AND neighborhood <> btrim(neighborhood)
RETURNING id, neighborhood;

-- 2. #2: title says Rabat, city is Casablanca, neighbourhood is "Rabat".
--    Run ONLY ONE of 2A / 2B. Expect 1 row.

-- 2A. The flat really is in Rabat:
UPDATE public.properties
SET city = 'rabat',
    neighborhood = NULL,
    title = 'Appartement 2 chambres à vendre à Rabat',
    title_ar = 'شقة من غرفتين للبيع في الرباط'
WHERE id = '1ee089c8-f5fe-4925-bfe7-f63ec021b748'
  AND city = 'casablanca'
RETURNING id, title, title_ar, city, neighborhood;

-- 2B. The flat really is in Casablanca (put the real neighbourhood in place of NULL if known):
UPDATE public.properties
SET neighborhood = NULL,
    title = 'Appartement 2 chambres à vendre à Casablanca',
    title_ar = 'شقة من غرفتين للبيع في الدار البيضاء'
WHERE id = '1ee089c8-f5fe-4925-bfe7-f63ec021b748'
  AND title = '2 Bedroom Rabat'
RETURNING id, title, title_ar, city, neighborhood;

-- 3. #6: clearer title. Bedrooms and area are empty on this listing, so the title
--    uses the neighbourhood only. Add bedrooms in the edit page if you know them. Expect 1 row.
UPDATE public.properties
SET title = 'Appartement à vendre à Dar Bouaza, Casablanca',
    title_ar = 'شقة للبيع في دار بوعزة، الدار البيضاء'
WHERE id = '29274912-fe33-4a0f-95ed-2ab427f41169'
  AND title = 'Apartment for sale à Casablanca'
RETURNING id, title, title_ar;

-- 4. Contact email for #6, #8 and #9 (none set: the contact form stores the message
--    but sends no email notification). Copies the owner's account email, which is
--    the same address the other 3 listings already use. Expect 3 rows.
UPDATE public.properties p
SET contact_email = u.email
FROM auth.users u
WHERE u.id = p.user_id
  AND p.id IN (
    '29274912-fe33-4a0f-95ed-2ab427f41169',
    '23f5a05e-7ca9-4620-98fe-c6d78ce76112',
    '4539ad49-38f2-4ca1-acda-aaa495b0099b'
  )
  AND (p.contact_email IS NULL OR p.contact_email = '')
RETURNING p.id, p.title, (p.contact_email IS NOT NULL) AS has_email;

-- 5. Optional: #8 has the same mixed-language title pattern ("Apartment for rent à Mohammedia").
UPDATE public.properties
SET title = 'Appartement 2 chambres à louer à Mohammedia',
    title_ar = 'شقة من غرفتين للكراء في المحمدية'
WHERE id = '23f5a05e-7ca9-4620-98fe-c6d78ce76112'
  AND title = 'Apartment for rent à Mohammedia'
RETURNING id, title, title_ar;

-- Photos (#1, #3, #9) are not SQL: replace them from the listing's edit page
-- (/fr/my-listings/<id>/edit) so the files go to storage under the owner's folder.
-- If you can't get real photos of #3 or rights to #9's render before launch, hide them:
--   UPDATE public.properties SET is_active = false
--   WHERE id IN ('b0723c82-b27b-4fa4-9996-0146c2133802', '4539ad49-38f2-4ca1-acda-aaa495b0099b')
--     AND is_active = true
--   RETURNING id, title, is_active;
