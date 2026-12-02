-- Example (placeholder) listings, 2026-12-02. Already applied in production on 2 Dec; this file matches it.
--
-- properties.is_example marks launch placeholders: they stay visible but are labelled "Example", can't be
-- contacted, are noindex and are left out of the sitemap, buyer alerts and city-page stats.
-- Only admins or dashboard SQL can set or clear it: guard_partner_fields() resets it for everyone else.
-- Marking the listings themselves is data, not schema: see docs/sql/example-listings.sql.
-- Idempotent: safe to run more than once.

ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS is_example BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.properties.is_example IS
  'Placeholder listing (not for sale): labelled on the site, contact disabled, noindex, excluded from sitemap, alerts and city stats.';

-- Same as 20261008_growth.sql, plus is_example
CREATE OR REPLACE FUNCTION public.guard_partner_fields()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.role() IN ('anon', 'authenticated') AND NOT public.is_admin() THEN
    IF TG_OP = 'INSERT' THEN
      NEW.is_verified_partner := false;
      NEW.partner_name := NULL;
      NEW.import_batch_id := NULL;
      NEW.is_example := false;
      IF NEW.source = 'import' THEN NEW.source := 'wizard'; END IF;
    ELSE
      NEW.is_verified_partner := OLD.is_verified_partner;
      NEW.partner_name := OLD.partner_name;
      NEW.import_batch_id := OLD.import_batch_id;
      NEW.is_example := OLD.is_example;
      NEW.source := OLD.source;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS properties_guard_partner ON public.properties;
CREATE TRIGGER properties_guard_partner
  BEFORE INSERT OR UPDATE ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.guard_partner_fields();
