-- Manual maintenance: check production schema, grants, policies and update callers first.
-- Not under migrations because historical duplicate version numbers must be reconciled.
-- Run as database owner after a backup; this does not change any row values.
BEGIN;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.profiles FROM anon, authenticated, PUBLIC;
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT UPDATE (full_name) ON TABLE public.profiles TO authenticated;
-- Strip any pre-existing per-column grants on protected profile columns.
DO $$
DECLARE col record;
BEGIN
  FOR col IN SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name <> 'full_name'
  LOOP
    EXECUTE format('REVOKE INSERT (%I), UPDATE (%I) ON public.profiles FROM anon, authenticated, PUBLIC', col.column_name, col.column_name);
  END LOOP;
END $$;
COMMIT;
