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
