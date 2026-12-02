-- Example (placeholder) listings — run by hand in the Supabase SQL editor, one block at a time.
-- Needs supabase/migrations/20261202_example_listings.sql first. Nothing here deletes data.

-- 1. Mark the launch placeholders as examples (the 9 listings created before real sellers arrived).
--    Already run in production on 2 Dec 2026. Running it again changes nothing (0 rows).
UPDATE public.properties
SET is_example = true
WHERE id IN (
  '6c38306d-8c6a-486e-aed9-f6ddca92ccf4',  -- 3 Bedroom Dar Bouaza
  '1ee089c8-f5fe-4925-bfe7-f63ec021b748',  -- 2 chambres Casablanca
  'b0723c82-b27b-4fa4-9996-0146c2133802',  -- Maarif
  'e0627deb-efec-422f-888f-be8bdc19e3f3',  -- Fès, Saiss (inactive)
  '7a768985-b063-4f1a-807d-15b952df94d7',  -- Sidi Bernoussi (inactive)
  'efce5564-8704-4384-aff4-ac2e67f95a18',  -- Agadir (inactive)
  '29274912-fe33-4a0f-95ed-2ab427f41169',  -- Dar Bouaza
  '23f5a05e-7ca9-4620-98fe-c6d78ce76112',  -- Mohammedia rent
  '4539ad49-38f2-4ca1-acda-aaa495b0099b'   -- Zenata
)
  AND is_example = false
RETURNING id, title, is_active, is_example;

-- 2. Check: every example listing.
SELECT id, title, is_active, created_at::date FROM public.properties WHERE is_example ORDER BY created_at;

-- 3. When real listings have arrived (5–10 is enough): hide all examples. They stay in the
--    database and can be shown again by setting is_active = true.
-- UPDATE public.properties SET is_active = false
-- WHERE is_example AND is_active
-- RETURNING id, title;
