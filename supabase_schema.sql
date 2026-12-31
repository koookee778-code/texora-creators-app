-- ============================================================================
-- Texora Content Creators Portal & Wallet Schema (Supabase PostgreSQL)
-- Run this script once inside Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1) Content Creators table (strict per-token identity & balances)
CREATE TABLE IF NOT EXISTS public.content_creators (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  app_token TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT UNIQUE NOT NULL,
  promo_code TEXT UNIQUE NOT NULL,
  visitors_count INTEGER NOT NULL DEFAULT 0 CHECK (visitors_count >= 0),
  orders_count INTEGER NOT NULL DEFAULT 0 CHECK (orders_count >= 0),
  frozen_balance NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (frozen_balance >= 0),
  available_balance NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (available_balance >= 0),
  total_withdrawn NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (total_withdrawn >= 0),
  active BOOLEAN NOT NULL DEFAULT true,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2) Per-project commissions (300 to 1000 EGP enforced at DB level)
CREATE TABLE IF NOT EXISTS public.creator_commissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id UUID NOT NULL REFERENCES public.content_creators(id) ON DELETE CASCADE,
  creator_name TEXT NOT NULL,
  project_name TEXT NOT NULL,
  order_code TEXT,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 300 AND amount <= 1000),
  status TEXT NOT NULL DEFAULT 'frozen' CHECK (status IN ('frozen', 'released', 'cancelled')),
  notes TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  released_at TIMESTAMPTZ
);

-- 3) Withdrawal requests (InstaPay / Vodafone Cash / Etisalat Cash / Orange Cash)
CREATE TABLE IF NOT EXISTS public.creator_withdrawals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_code TEXT UNIQUE NOT NULL DEFAULT ('WD-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))),
  creator_id UUID NOT NULL REFERENCES public.content_creators(id) ON DELETE CASCADE,
  creator_name TEXT NOT NULL,
  creator_phone TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  method TEXT NOT NULL CHECK (method IN ('instapay', 'vodafone_cash', 'etisalat_cash', 'orange_cash')),
  payout_number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'rejected')),
  admin_notified BOOLEAN NOT NULL DEFAULT false,
  admin_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ
);

-- Helpful indexes
CREATE INDEX IF NOT EXISTS idx_content_creators_token ON public.content_creators(app_token);
CREATE INDEX IF NOT EXISTS idx_content_creators_promo ON public.content_creators(promo_code);
CREATE INDEX IF NOT EXISTS idx_creator_commissions_creator ON public.creator_commissions(creator_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_creator_withdrawals_creator ON public.creator_withdrawals(creator_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_creator_withdrawals_unnotified ON public.creator_withdrawals(admin_notified) WHERE admin_notified = false;

-- Auto-update updated_at
CREATE OR REPLACE FUNCTION public.touch_content_creators_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_content_creators_updated_at ON public.content_creators;
CREATE TRIGGER trg_content_creators_updated_at
  BEFORE UPDATE ON public.content_creators
  FOR EACH ROW EXECUTE FUNCTION public.touch_content_creators_updated_at();

-- ============================================================================
-- Atomic RPC: Login creator strictly by personal app_token
-- Returns ONLY that creator's own profile, commissions, and withdrawals.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.login_creator_by_token(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_creator public.content_creators%ROWTYPE;
  v_commissions JSONB;
  v_withdrawals JSONB;
BEGIN
  IF p_token IS NULL OR length(trim(p_token)) < 12 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_TOKEN', 'message', 'التوكن غير صحيح أو قصير جداً.');
  END IF;

  SELECT * INTO v_creator
  FROM public.content_creators
  WHERE app_token = trim(p_token)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND', 'message', 'التوكن غير مسجل. تواصل مع الوكيل سارة للحصول على توكن التطبيق الخاص بك.');
  END IF;

  IF NOT v_creator.active THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INACTIVE', 'message', 'هذا الحساب موقوف حالياً. تواصل مع إدارة تكسورا.');
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(c) ORDER BY c.created_at DESC), '[]'::jsonb)
    INTO v_commissions
  FROM (
    SELECT id, project_name, order_code, amount, status, notes, created_at, released_at
    FROM public.creator_commissions
    WHERE creator_id = v_creator.id
    ORDER BY created_at DESC
    LIMIT 30
  ) c;

  SELECT COALESCE(jsonb_agg(to_jsonb(w) ORDER BY w.created_at DESC), '[]'::jsonb)
    INTO v_withdrawals
  FROM (
    SELECT id, request_code, amount, method, payout_number, status, admin_note, created_at, processed_at
    FROM public.creator_withdrawals
    WHERE creator_id = v_creator.id
    ORDER BY created_at DESC
    LIMIT 30
  ) w;

  RETURN jsonb_build_object(
    'ok', true,
    'creator', jsonb_build_object(
      'id', v_creator.id,
      'full_name', v_creator.full_name,
      'phone', v_creator.phone,
      'promo_code', v_creator.promo_code,
      'visitors_count', v_creator.visitors_count,
      'orders_count', v_creator.orders_count,
      'frozen_balance', v_creator.frozen_balance,
      'available_balance', v_creator.available_balance,
      'total_withdrawn', v_creator.total_withdrawn,
      'created_at', v_creator.created_at
    ),
    'commissions', v_commissions,
    'withdrawals', v_withdrawals
  );
END;
$$;

-- ============================================================================
-- Atomic RPC: Request withdrawal (locks creator row, checks sufficient balance)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.request_creator_withdrawal(
  p_token TEXT,
  p_amount NUMERIC,
  p_method TEXT,
  p_payout_number TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_creator public.content_creators%ROWTYPE;
  v_withdrawal public.creator_withdrawals%ROWTYPE;
  v_clean_number TEXT := trim(COALESCE(p_payout_number, ''));
BEGIN
  IF p_method NOT IN ('instapay', 'vodafone_cash', 'etisalat_cash', 'orange_cash') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_METHOD', 'message', 'وسيلة السحب غير مدعومة.');
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_AMOUNT', 'message', 'من فضلك أدخل مبلغاً صحيحاً أكبر من صفر.');
  END IF;

  IF length(v_clean_number) < 5 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_PAYOUT_NUMBER', 'message', 'من فضلك أدخل رقم المحفظة أو عنوان إنستا باي بشكل صحيح.');
  END IF;

  -- Lock row so concurrent requests cannot overdraw
  SELECT * INTO v_creator
  FROM public.content_creators
  WHERE app_token = trim(COALESCE(p_token, ''))
    AND active = true
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'UNAUTHORIZED', 'message', 'التوكن غير صالح أو الحساب موقوف.');
  END IF;

  IF v_creator.available_balance < p_amount THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'INSUFFICIENT_BALANCE',
      'available_balance', v_creator.available_balance,
      'message', format('رصيدك المتاح حالياً (%s ج.م) غير كافٍ لسحب %s ج.م.', v_creator.available_balance, p_amount)
    );
  END IF;

  UPDATE public.content_creators
  SET available_balance = available_balance - p_amount
  WHERE id = v_creator.id;

  INSERT INTO public.creator_withdrawals (
    creator_id, creator_name, creator_phone, amount, method, payout_number, status, admin_notified
  )
  VALUES (
    v_creator.id, v_creator.full_name, v_creator.phone, p_amount, p_method, v_clean_number, 'pending', false
  )
  RETURNING * INTO v_withdrawal;

  RETURN jsonb_build_object(
    'ok', true,
    'message', 'تم إرسال طلب السحب بنجاح إلى إدارة تكسورا.',
    'withdrawal', to_jsonb(v_withdrawal),
    'new_available_balance', (v_creator.available_balance - p_amount)
  );
END;
$$;

-- ============================================================================
-- Helper RPC: Track referral link visit from website (?ref=PROMO_CODE)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.track_creator_visit(p_promo_code TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.content_creators
  SET visitors_count = visitors_count + 1
  WHERE upper(promo_code) = upper(trim(COALESCE(p_promo_code, '')))
    AND active = true;
END;
$$;

-- Grant RPC execution to anon & authenticated clients (App uses anon key + strict token RPCs)
GRANT EXECUTE ON FUNCTION public.login_creator_by_token(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_creator_withdrawal(TEXT, NUMERIC, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.track_creator_visit(TEXT) TO anon, authenticated;

-- Enable RLS (keep direct table reads open to service/bot role only if needed;
-- NOTE: Because the current bot uses SUPABASE_ANON_KEY in .env, permissive policies
-- are kept for bot operations. Once you switch bot/.env to SUPABASE_SERVICE_ROLE_KEY,
-- you can tighten these policies to `USING (false)` for anon!)
ALTER TABLE public.content_creators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_commissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_withdrawals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bot_access_content_creators" ON public.content_creators;
CREATE POLICY "bot_access_content_creators" ON public.content_creators FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "bot_access_creator_commissions" ON public.creator_commissions;
CREATE POLICY "bot_access_creator_commissions" ON public.creator_commissions FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "bot_access_creator_withdrawals" ON public.creator_withdrawals;
CREATE POLICY "bot_access_creator_withdrawals" ON public.creator_withdrawals FOR ALL USING (true) WITH CHECK (true);
