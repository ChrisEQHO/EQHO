ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS cancel_at_period_end boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS has_used_trial boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_stripe_event_id text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz;
UPDATE public.profiles SET has_used_trial=true WHERE has_used_trial IS DISTINCT FROM true
AND (trial_end IS NOT NULL OR trial_start IS NOT NULL OR subscription_status IN ('trialing','active','past_due','canceled'));
REVOKE INSERT, UPDATE, DELETE ON TABLE public.profiles FROM anon, authenticated, PUBLIC;
DO $$
DECLARE col record;
BEGIN
  FOR col IN SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='profiles'
  LOOP
    EXECUTE format('REVOKE INSERT (%I), UPDATE (%I) ON public.profiles FROM anon, authenticated, PUBLIC',col.column_name,col.column_name);
  END LOOP;
END $$;
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT UPDATE(full_name) ON TABLE public.profiles TO authenticated;
ALTER POLICY "Users can view own profile" ON public.profiles TO authenticated USING ((select auth.uid())=id);
ALTER POLICY "Users can update own profile" ON public.profiles TO authenticated USING ((select auth.uid())=id) WITH CHECK ((select auth.uid())=id);
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM anon, authenticated, PUBLIC;
