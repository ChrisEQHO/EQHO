CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.profiles (id,email,full_name,plan,subscription_status,created_at)
  VALUES (NEW.id, NEW.email, COALESCE(NEW.raw_user_meta_data->>'full_name',''), 'free', 'free', now())
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
INSERT INTO public.profiles (id,email,full_name,plan,subscription_status,created_at)
SELECT u.id,u.email,COALESCE(u.raw_user_meta_data->>'full_name',''),'free','free',COALESCE(u.created_at,now())
FROM auth.users u LEFT JOIN public.profiles p ON p.id=u.id WHERE p.id IS NULL ON CONFLICT (id) DO NOTHING;
-- Idempotency store for the notify-new-signup Edge Function.
-- The Supabase user id is the PRIMARY KEY, so a second webhook delivery for the
-- same new account fails the unique constraint and the function skips it —
-- guaranteeing exactly one owner notification per new user.
--
-- Safe to run multiple times (idempotent).

CREATE TABLE IF NOT EXISTS public.signup_notifications (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Lock the table down. Only the service role (used by the Edge Function) may
-- touch it; no anon/authenticated access. RLS with no permissive policies for
-- those roles denies them by default.
ALTER TABLE public.signup_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role manages signup notifications" ON public.signup_notifications;
CREATE POLICY "Service role manages signup notifications" ON public.signup_notifications
  FOR ALL USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

-- The Edge Function connects with the service role key, which bypasses RLS, but
-- grant explicitly so the table is usable and anon/authenticated remain excluded.
GRANT ALL ON public.signup_notifications TO service_role;
REVOKE ALL ON public.signup_notifications FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.music_creator_interest (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL, email text NOT NULL, links text, message text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.music_creator_interest ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.music_creator_interest FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.music_creator_interest TO service_role;
NOTIFY pgrst,'reload schema';
