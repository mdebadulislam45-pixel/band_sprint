-- BandSprint PostgreSQL / Supabase Production Schema
-- Migrates .data/sprint_store.json collections into durable relational tables.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT,
  password_salt TEXT,
  avatar_url TEXT,
  google_id TEXT UNIQUE,
  firebase_uid TEXT UNIQUE,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  phone TEXT,
  is_phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
  phone_verified_at TIMESTAMPTZ,
  target_band NUMERIC(2,1) CHECK (target_band >= 0 AND target_band <= 9.0),
  intended_format TEXT CHECK (intended_format IN ('Academic', 'General Training')),
  target_country TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  user_agent TEXT,
  ip TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON public.sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON public.sessions(expires_at);

CREATE TABLE IF NOT EXISTS public.subscriptions (
  user_id TEXT PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL CHECK (plan_id IN ('free', 'pro', 'master')),
  status TEXT NOT NULL CHECK (status IN ('active', 'trialing', 'canceled', 'past_due', 'expired')),
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  payment_method TEXT CHECK (payment_method IN ('stripe', 'bkash', 'promo', 'manual')),
  promo_code TEXT,
  trial_start TIMESTAMPTZ,
  trial_end TIMESTAMPTZ,
  trial_used BOOLEAN NOT NULL DEFAULT FALSE,
  current_period_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  current_period_end TIMESTAMPTZ NOT NULL,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.daily_usage (
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  usage_date DATE NOT NULL,
  speaking_evaluations INTEGER NOT NULL DEFAULT 0,
  writing_evaluations INTEGER NOT NULL DEFAULT 0,
  mock_exams_generated INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, usage_date)
);

CREATE TABLE IF NOT EXISTS public.promo_codes (
  code TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  plan_id TEXT NOT NULL CHECK (plan_id IN ('pro', 'master')),
  duration_days INTEGER NOT NULL CHECK (duration_days > 0),
  max_redemptions INTEGER NOT NULL,
  current_redemptions INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS public.promo_redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL REFERENCES public.promo_codes(code),
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL CHECK (plan_id IN ('pro', 'master')),
  duration_days INTEGER NOT NULL,
  redeemed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  UNIQUE (code, user_id)
);

CREATE TABLE IF NOT EXISTS public.payment_orders (
  order_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL CHECK (plan_id IN ('pro', 'master')),
  billing_interval TEXT NOT NULL CHECK (billing_interval IN ('monthly', 'yearly')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL DEFAULT 'BDT',
  provider TEXT NOT NULL CHECK (provider IN ('bkash', 'stripe', 'manual')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'initiated', 'completed', 'failed', 'cancelled', 'expired')),
  provider_payment_id TEXT,
  trx_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_payment_orders_user_id ON public.payment_orders(user_id);

CREATE TABLE IF NOT EXISTS public.processed_webhook_events (
  event_id TEXT PRIMARY KEY,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.ai_draft_exams (
  id TEXT PRIMARY KEY,
  exam_type TEXT NOT NULL,
  status TEXT NOT NULL,
  payload JSONB NOT NULL,
  created_by TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_draft_exams_status ON public.ai_draft_exams(status, exam_type);

CREATE TABLE IF NOT EXISTS public.analytics_events (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  idempotency_key TEXT UNIQUE,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_analytics_events_user_id ON public.analytics_events(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.question_problem_reports (
  id TEXT PRIMARY KEY,
  question_id TEXT NOT NULL,
  module_id TEXT NOT NULL,
  exam_id TEXT,
  exam_title TEXT,
  issue_type TEXT NOT NULL,
  comment TEXT,
  student_user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  student_email TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  reported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.sprint_kv_store (
  id TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ===========================================================================
-- Row Level Security: deny-by-default for every table (Wave 3B)
--
-- These tables hold password hashes (public.users.password_hash /
-- password_salt) and live session tokens (public.sessions.token). Without
-- RLS, anyone holding the public anon key could read/write them through
-- PostgREST. The BandSprint server only ever connects with the
-- service_role key (src/server/supabaseSync.ts), which bypasses RLS, and no
-- browser client queries these tables directly — so anon/authenticated get
-- no access at all.
--
-- OWNER / CONSOLE STEP: this file is code-side only. Nothing here touches a
-- live database until the owner applies it in the Supabase SQL editor (or a
-- migration) against the real project, then re-checks that the server's
-- service_role sync still works and that an anon-key SELECT on
-- public.users / public.sessions is denied. If a future browser feature
-- needs direct table access, add narrow per-user policies for that table
-- instead of removing these.
-- ===========================================================================

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.processed_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_draft_exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_problem_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sprint_kv_store ENABLE ROW LEVEL SECURITY;

-- Explicit restrictive deny policies (RLS with no permissive policy already
-- denies; a RESTRICTIVE false policy also ANDs against any permissive policy
-- added later by accident). To grant a future browser feature access to a
-- table, drop that table's deny policy and add narrow per-user policies.
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'users', 'sessions', 'subscriptions', 'daily_usage', 'promo_codes',
    'promo_redemptions', 'payment_orders', 'processed_webhook_events',
    'ai_draft_exams', 'analytics_events', 'question_problem_reports',
    'sprint_kv_store'
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
       AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('DROP POLICY IF EXISTS deny_anon_authenticated ON public.%I', t);
      EXECUTE format(
        'CREATE POLICY deny_anon_authenticated ON public.%I '
        'AS RESTRICTIVE FOR ALL TO anon, authenticated '
        'USING (false) WITH CHECK (false)',
        t
      );
    END IF;
    -- Belt and braces: strip table privileges from the public API roles
    -- when they exist (they do on Supabase; plain Postgres may not have them).
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', t);
    END IF;
  END LOOP;
END $$;

-- ===========================================================================
-- Supabase Auth migration (2026-12-25, project "band sprint")
-- auth.users is the identity source; public.profiles / public.progress_sync
-- are per-user rows the browser may access directly under RLS (auth.uid()).
-- public.users stays server-only (service_role) as the app account record,
-- linked by supabase_uid. Local device data is never deleted by migration;
-- the client dual-runs Firebase fallback until Supabase session is proven.
-- ===========================================================================
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS supabase_uid UUID UNIQUE;

CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT,
  display_name TEXT,
  target_band NUMERIC(2,1) CHECK (target_band >= 0 AND target_band <= 9.0),
  exam_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.progress_sync (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sync_key TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, sync_key)
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.progress_sync ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS profiles_own_row ON public.profiles;
CREATE POLICY profiles_own_row ON public.profiles
  FOR ALL TO authenticated
  USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS progress_sync_own_rows ON public.progress_sync;
CREATE POLICY progress_sync_own_rows ON public.progress_sync
  FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

REVOKE ALL ON public.profiles FROM anon;
REVOKE ALL ON public.progress_sync FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.progress_sync TO authenticated;

-- Auto-create a profile row when a Supabase Auth user signs up.
CREATE OR REPLACE FUNCTION public.handle_new_supabase_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, email, display_name)
  VALUES (NEW.id, NEW.email, COALESCE(NEW.raw_user_meta_data->>'name', NEW.raw_user_meta_data->>'full_name'))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_supabase_user();
