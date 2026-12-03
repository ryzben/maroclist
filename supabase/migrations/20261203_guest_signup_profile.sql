-- Guest sign-up hotfix, 2026-12-03. Already applied in production (schema_migrations version 20261203122214);
-- the SQL below is that migration's text exactly, as stored in supabase_migrations.schema_migrations.
--
-- Problem: anonymous (guest) sign-ins failed with "Database error saving new user". The on_auth_user_created
-- trigger runs handle_new_user(), which inserted into public.user_profiles, whose email column was NOT NULL;
-- guests have no email, so the insert failed and Supabase Auth rolled back the whole sign-up.
--
-- Fix:
--   * user_profiles.email is nullable
--   * handle_new_user() stores NULL for a missing/empty email and never blocks a sign-up (errors become warnings)
--   * new trigger on_auth_user_email_changed: when a guest later saves an email (SaveListingCard → updateUser),
--     sync_user_profile_email() copies it into user_profiles (also never blocks)
--
-- Note: production's handle_new_user() writes to public.user_profiles, not public.profiles as in schema.sql.
-- user_profiles exists only in production (it isn't in schema.sql), so this file can't run on a fresh database
-- built from schema.sql alone. Idempotent on production: safe to run more than once.

ALTER TABLE public.user_profiles ALTER COLUMN email DROP NOT NULL;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  BEGIN
    INSERT INTO public.user_profiles (id, email, full_name)
    VALUES (new.id, NULLIF(new.email, ''), new.raw_user_meta_data->>'full_name')
    ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'handle_new_user: profile not created for %: %', new.id, SQLERRM;
  END;
  RETURN new;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_user_profile_email()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  BEGIN
    INSERT INTO public.user_profiles (id, email) VALUES (new.id, new.email)
    ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, updated_at = now();
  EXCEPTION WHEN others THEN
    RAISE WARNING 'sync_user_profile_email: % not synced: %', new.id, SQLERRM;
  END;
  RETURN new;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_email_changed ON auth.users;
CREATE TRIGGER on_auth_user_email_changed
  AFTER UPDATE OF email ON auth.users
  FOR EACH ROW WHEN (new.email IS NOT NULL AND new.email IS DISTINCT FROM old.email)
  EXECUTE FUNCTION public.sync_user_profile_email();
