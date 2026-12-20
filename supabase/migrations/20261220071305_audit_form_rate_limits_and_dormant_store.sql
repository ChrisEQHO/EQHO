-- Additive only. No existing customer rows or billing fields are modified.
-- Shared quota state: no plaintext contact identity is retained.
CREATE TABLE IF NOT EXISTS public.eqho_form_quotas (
  scope text NOT NULL CHECK (scope IN ('contact','creator_ip','creator_email')),
  bucket text NOT NULL CHECK (bucket ~ '^[0-9a-f]{64}$'),
  attempts integer NOT NULL CHECK (attempts > 0),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (scope,bucket)
);
CREATE INDEX IF NOT EXISTS eqho_form_quotas_expiry ON public.eqho_form_quotas(expires_at);
ALTER TABLE public.eqho_form_quotas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.eqho_form_quotas FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.eqho_form_quotas TO service_role;

CREATE OR REPLACE FUNCTION public.consume_eqho_form_quota(
  p_scope text, p_bucket text, p_max integer, p_window_seconds integer
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_allowed boolean := false;
BEGIN
  IF p_scope IS NULL OR p_scope NOT IN ('contact','creator_ip','creator_email')
     OR p_bucket IS NULL OR p_bucket !~ '^[0-9a-f]{64}$'
     OR p_max IS NULL OR p_max NOT BETWEEN 1 AND 100
     OR p_window_seconds IS NULL OR p_window_seconds NOT BETWEEN 60 AND 86400 THEN
    RETURN false;
  END IF;
  -- Opportunistic cleanup of expired buckets without retaining old identifiers.
  IF pg_catalog.random() < 0.02 THEN
    DELETE FROM public.eqho_form_quotas WHERE expires_at < v_now - interval '1 day';
  END IF;

  INSERT INTO public.eqho_form_quotas AS q(scope,bucket,attempts,expires_at)
  VALUES (p_scope,p_bucket,1,v_now + pg_catalog.make_interval(secs => p_window_seconds))
  ON CONFLICT (scope,bucket) DO UPDATE
    SET attempts = CASE WHEN q.expires_at <= v_now THEN 1 ELSE q.attempts + 1 END,
        expires_at = CASE WHEN q.expires_at <= v_now THEN EXCLUDED.expires_at ELSE q.expires_at END
    WHERE q.expires_at <= v_now OR q.attempts < p_max
  RETURNING true INTO v_allowed;
  RETURN COALESCE(v_allowed,false);
END;
$$;
REVOKE ALL ON FUNCTION public.consume_eqho_form_quota(text,text,integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_eqho_form_quota(text,text,integer,integer) TO service_role;

-- Prepare the dormant EQHO Music schema. All reads/writes are through validated
-- server routes. The store flag remains disabled and NO catalogue is seeded.
CREATE TABLE IF NOT EXISTS public.store_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE, name text NOT NULL, description text DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0, is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.store_tracks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug text NOT NULL UNIQUE, title text NOT NULL,
  artist text DEFAULT '', category_id uuid REFERENCES public.store_categories(id) ON DELETE SET NULL,
  description text DEFAULT '', duration_seconds integer NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
  bpm integer CHECK (bpm > 0), price_cents integer CHECK (price_cents >= 0),
  customer_price_cents integer CHECK (customer_price_cents >= 0), currency text NOT NULL DEFAULT 'gbp',
  preview_key text, master_key text, included_in_subscription boolean NOT NULL DEFAULT true,
  stripe_price_id text, stripe_customer_price_id text, is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.store_purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  track_id uuid NOT NULL REFERENCES public.store_tracks(id) ON DELETE CASCADE,
  stripe_payment_intent_id text, stripe_checkout_session_id text,
  amount_cents integer NOT NULL DEFAULT 0 CHECK (amount_cents >= 0),
  currency text NOT NULL DEFAULT 'gbp',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed','refunded','failed')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_store_categories_sort ON public.store_categories(sort_order);
CREATE INDEX IF NOT EXISTS idx_store_tracks_category ON public.store_tracks(category_id);
CREATE INDEX IF NOT EXISTS idx_store_tracks_published ON public.store_tracks(is_published);
CREATE INDEX IF NOT EXISTS idx_store_purchases_user ON public.store_purchases(user_id);
CREATE INDEX IF NOT EXISTS idx_store_purchases_track ON public.store_purchases(track_id);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_store_purchase_completed ON public.store_purchases(user_id,track_id) WHERE status='completed';
ALTER TABLE public.store_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_purchases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.store_categories,public.store_tracks,public.store_purchases FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.store_categories,public.store_tracks,public.store_purchases TO service_role;
