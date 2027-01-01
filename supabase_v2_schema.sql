-- ============================================================================
-- Texora Unified Ecosystem App v2.0 (4 Roles in One APK)
-- Roles: content_creator | programmer | customer_service | admin
-- Run once inside Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1) Unified Staff App Tokens (Admin, Programmer, Customer Service)
--    (Content creators remain in public.content_creators with tx_cr_... tokens)
CREATE TABLE IF NOT EXISTS public.app_staff_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  app_token TEXT UNIQUE NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'programmer', 'customer_service')),
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_app_staff_tokens_token ON public.app_staff_tokens(app_token);
CREATE INDEX IF NOT EXISTS idx_app_staff_tokens_phone ON public.app_staff_tokens(phone);

-- 2) Shared Sarah Reply Filter state (synced between Admin App & Sarah Bot)
CREATE TABLE IF NOT EXISTS public.sarah_reply_filter (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  mode TEXT NOT NULL DEFAULT 'all_except_blocked' CHECK (mode IN ('all_except_blocked', 'only_allowed')),
  blocked_numbers JSONB NOT NULL DEFAULT '[]'::jsonb,
  allowed_numbers JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.sarah_reply_filter (id, mode, blocked_numbers, allowed_numbers)
VALUES (1, 'all_except_blocked', '[]'::jsonb, '[]'::jsonb)
ON CONFLICT (id) DO NOTHING;

-- Enable RLS (permissive policy matching existing bot anon-key setup; tighten when moving bot to service_role)
ALTER TABLE public.app_staff_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sarah_reply_filter ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bot_access_app_staff_tokens" ON public.app_staff_tokens;
CREATE POLICY "bot_access_app_staff_tokens" ON public.app_staff_tokens FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "bot_access_sarah_reply_filter" ON public.sarah_reply_filter;
CREATE POLICY "bot_access_sarah_reply_filter" ON public.sarah_reply_filter FOR ALL USING (true) WITH CHECK (true);

-- ============================================================================
-- Helper: validate admin token inside RPCs
-- ============================================================================
CREATE OR REPLACE FUNCTION public._assert_admin_token(p_token TEXT)
RETURNS public.app_staff_tokens
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff public.app_staff_tokens%ROWTYPE;
BEGIN
  SELECT * INTO v_staff
  FROM public.app_staff_tokens
  WHERE app_token = trim(COALESCE(p_token, ''))
    AND role = 'admin'
    AND active = true
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'UNAUTHORIZED_ADMIN';
  END IF;
  RETURN v_staff;
END;
$$;

-- ============================================================================
-- Unified Login RPC: auto-detects role by token and returns ONLY scoped data
-- ============================================================================
CREATE OR REPLACE FUNCTION public.login_texora_app(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean TEXT := trim(COALESCE(p_token, ''));
  v_staff public.app_staff_tokens%ROWTYPE;
  v_creator_payload JSONB;
  v_filter public.sarah_reply_filter%ROWTYPE;
BEGIN
  IF length(v_clean) < 12 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_TOKEN', 'message', 'التوكن غير صحيح أو قصير جداً.');
  END IF;

  -- A) Check Content Creator token first
  IF v_clean LIKE 'tx_cr_%' THEN
    v_creator_payload := public.login_creator_by_token(v_clean);
    IF (v_creator_payload->>'ok')::boolean THEN
      RETURN jsonb_build_object(
        'ok', true,
        'role', 'content_creator',
        'profile', jsonb_build_object(
          'full_name', v_creator_payload->'creator'->>'full_name',
          'phone', v_creator_payload->'creator'->>'phone',
          'promo_code', v_creator_payload->'creator'->>'promo_code'
        ),
        'creator_data', v_creator_payload
      );
    END IF;
    RETURN v_creator_payload;
  END IF;

  -- B) Check Staff Token (admin / programmer / customer_service)
  SELECT * INTO v_staff
  FROM public.app_staff_tokens
  WHERE app_token = v_clean
  LIMIT 1;

  IF NOT FOUND THEN
    -- Fallback check against content_creators in case of non-standard token prefix
    v_creator_payload := public.login_creator_by_token(v_clean);
    IF (v_creator_payload->>'ok')::boolean THEN
      RETURN jsonb_build_object(
        'ok', true,
        'role', 'content_creator',
        'profile', jsonb_build_object(
          'full_name', v_creator_payload->'creator'->>'full_name',
          'phone', v_creator_payload->'creator'->>'phone',
          'promo_code', v_creator_payload->'creator'->>'promo_code'
        ),
        'creator_data', v_creator_payload
      );
    END IF;
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND', 'message', 'التوكن غير مسجل. تواصل مع الوكيل سارة أو المدير.');
  END IF;

  IF NOT v_staff.active THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INACTIVE', 'message', 'هذا الحساب موقوف حالياً.');
  END IF;

  -- 1) ADMIN payload (Full Command Center)
  IF v_staff.role = 'admin' THEN
    SELECT * INTO v_filter FROM public.sarah_reply_filter WHERE id = 1;
    RETURN jsonb_build_object(
      'ok', true,
      'role', 'admin',
      'profile', jsonb_build_object(
        'id', v_staff.id,
        'full_name', v_staff.full_name,
        'phone', v_staff.phone
      ),
      'admin_data', jsonb_build_object(
        'creators', COALESCE((
          SELECT jsonb_agg(to_jsonb(c) ORDER BY c.created_at DESC)
          FROM (
            SELECT id, full_name, phone, promo_code, visitors_count, orders_count, frozen_balance, available_balance, total_withdrawn, active, created_at
            FROM public.content_creators
            ORDER BY created_at DESC
            LIMIT 100
          ) c
        ), '[]'::jsonb),
        'withdrawals', COALESCE((
          SELECT jsonb_agg(to_jsonb(w) ORDER BY w.created_at DESC)
          FROM (
            SELECT id, request_code, creator_id, creator_name, creator_phone, amount, method, payout_number, status, admin_note, created_at, processed_at
            FROM public.creator_withdrawals
            ORDER BY created_at DESC
            LIMIT 50
          ) w
        ), '[]'::jsonb),
        'applications', COALESCE((
          SELECT jsonb_agg(to_jsonb(a) ORDER BY a.created_at DESC)
          FROM (
            SELECT id, application_code, full_name, phone, status, top_specialty, created_at
            FROM public.employee_applications
            ORDER BY created_at DESC
            LIMIT 50
          ) a
        ), '[]'::jsonb),
        'orders', COALESCE((
          SELECT jsonb_agg(to_jsonb(o) ORDER BY o.created_at DESC)
          FROM (
            SELECT id, order_code, client_name, phone, service_title, details, budget, status, assigned_to, assigned_to_name, created_at, assigned_at, completed_at
            FROM public.orders
            ORDER BY created_at DESC
            LIMIT 60
          ) o
        ), '[]'::jsonb),
        'reply_filter', jsonb_build_object(
          'mode', COALESCE(v_filter.mode, 'all_except_blocked'),
          'blocked_numbers', COALESCE(v_filter.blocked_numbers, '[]'::jsonb),
          'allowed_numbers', COALESCE(v_filter.allowed_numbers, '[]'::jsonb)
        )
      )
    );
  END IF;

  -- 2) PROGRAMMER payload
  IF v_staff.role = 'programmer' THEN
    RETURN jsonb_build_object(
      'ok', true,
      'role', 'programmer',
      'profile', jsonb_build_object(
        'id', v_staff.id,
        'full_name', v_staff.full_name,
        'phone', v_staff.phone
      ),
      'programmer_data', jsonb_build_object(
        'available_orders', COALESCE((
          SELECT jsonb_agg(to_jsonb(o) ORDER BY o.created_at DESC)
          FROM (
            SELECT id, order_code, client_name, service_title, details, budget, expected_duration, status, created_at
            FROM public.orders
            WHERE (assigned_to IS NULL OR assigned_to = '')
              AND COALESCE(status, 'pending') = 'pending'
            ORDER BY created_at DESC
            LIMIT 40
          ) o
        ), '[]'::jsonb),
        'my_orders', COALESCE((
          SELECT jsonb_agg(to_jsonb(o) ORDER BY o.created_at DESC)
          FROM (
            SELECT id, order_code, client_name, phone, service_title, details, budget, expected_duration, status, assigned_at, completed_at, created_at
            FROM public.orders
            WHERE assigned_to = v_staff.phone
            ORDER BY created_at DESC
            LIMIT 40
          ) o
        ), '[]'::jsonb)
      )
    );
  END IF;

  -- 3) CUSTOMER SERVICE payload
  RETURN jsonb_build_object(
    'ok', true,
    'role', 'customer_service',
    'profile', jsonb_build_object(
      'id', v_staff.id,
      'full_name', v_staff.full_name,
      'phone', v_staff.phone
    ),
    'cs_data', jsonb_build_object(
      'orders', COALESCE((
        SELECT jsonb_agg(to_jsonb(o) ORDER BY o.created_at DESC)
        FROM (
          SELECT id, order_code, client_name, phone, company_or_brand, service_title, details, budget, status, assigned_to_name, created_at
          FROM public.orders
          ORDER BY created_at DESC
          LIMIT 60
        ) o
      ), '[]'::jsonb),
      'clients', COALESCE((
        SELECT jsonb_agg(to_jsonb(cl) ORDER BY cl.last_contact DESC NULLS LAST)
        FROM (
          SELECT id, phone, name, company, orders_count, status, last_contact
          FROM public.clients
          ORDER BY last_contact DESC NULLS LAST
          LIMIT 50
        ) cl
      ), '[]'::jsonb)
    )
  );
END;
$$;

-- ============================================================================
-- Admin Action RPCs
-- ============================================================================
CREATE OR REPLACE FUNCTION public.admin_process_withdrawal(
  p_token TEXT,
  p_request_code TEXT,
  p_action TEXT,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wd public.creator_withdrawals%ROWTYPE;
BEGIN
  PERFORM public._assert_admin_token(p_token);

  IF p_action NOT IN ('paid', 'rejected') THEN
    RETURN jsonb_build_object('ok', false, 'message', 'إجراء غير صالح.');
  END IF;

  SELECT * INTO v_wd
  FROM public.creator_withdrawals
  WHERE upper(request_code) = upper(trim(p_request_code))
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'طلب السحب غير موجود.');
  END IF;

  IF v_wd.status <> 'pending' THEN
    RETURN jsonb_build_object('ok', false, 'message', 'تمت معالجة هذا الطلب مسبقاً.');
  END IF;

  UPDATE public.creator_withdrawals
  SET status = p_action,
      admin_note = p_note,
      processed_at = now()
  WHERE id = v_wd.id;

  IF p_action = 'paid' THEN
    UPDATE public.content_creators
    SET total_withdrawn = total_withdrawn + v_wd.amount
    WHERE id = v_wd.creator_id;
  ELSE
    UPDATE public.content_creators
    SET available_balance = available_balance + v_wd.amount
    WHERE id = v_wd.creator_id;
  END IF;

  RETURN jsonb_build_object('ok', true, 'message', CASE WHEN p_action = 'paid' THEN 'تم تأكيد التحويل بنجاح.' ELSE 'تم رفض الطلب واسترجاع الرصيد.' END);
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('ok', false, 'message', SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_add_frozen_commission(
  p_token TEXT,
  p_creator_id UUID,
  p_project_name TEXT,
  p_amount NUMERIC
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_creator public.content_creators%ROWTYPE;
BEGIN
  PERFORM public._assert_admin_token(p_token);

  IF p_amount < 300 OR p_amount > 1000 THEN
    RETURN jsonb_build_object('ok', false, 'message', 'العمولة يجب أن تكون بين 300 و 1000 جنيه فقط.');
  END IF;

  SELECT * INTO v_creator FROM public.content_creators WHERE id = p_creator_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'صانع المحتوى غير موجود.');
  END IF;

  INSERT INTO public.creator_commissions (creator_id, creator_name, project_name, amount, status, created_by)
  VALUES (v_creator.id, v_creator.full_name, trim(p_project_name), p_amount, 'frozen', 'admin_app');

  UPDATE public.content_creators
  SET frozen_balance = frozen_balance + p_amount,
      orders_count = orders_count + 1
  WHERE id = v_creator.id;

  RETURN jsonb_build_object('ok', true, 'message', 'تمت إضافة العمولة للرصيد المجمد بنجاح.');
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('ok', false, 'message', SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_release_frozen_commission(
  p_token TEXT,
  p_creator_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_comm public.creator_commissions%ROWTYPE;
  v_rem NUMERIC;
BEGIN
  PERFORM public._assert_admin_token(p_token);

  SELECT * INTO v_comm
  FROM public.creator_commissions
  WHERE creator_id = p_creator_id
    AND status = 'frozen'
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'لا توجد عمولة مجمدة لهذا الحساب.');
  END IF;

  UPDATE public.creator_commissions
  SET status = 'released', released_at = now()
  WHERE id = v_comm.id;

  SELECT COALESCE(SUM(amount), 0) INTO v_rem
  FROM public.creator_commissions
  WHERE creator_id = p_creator_id AND status = 'frozen';

  UPDATE public.content_creators
  SET frozen_balance = v_rem,
      available_balance = available_balance + v_comm.amount
  WHERE id = p_creator_id;

  RETURN jsonb_build_object('ok', true, 'message', format('تم تحرير %s ج.م إلى الرصيد المتاح!', v_comm.amount));
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('ok', false, 'message', SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_review_application(
  p_token TEXT,
  p_application_code TEXT,
  p_decision TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public._assert_admin_token(p_token);
  IF p_decision NOT IN ('approved', 'rejected') THEN
    RETURN jsonb_build_object('ok', false, 'message', 'قرار غير صالح.');
  END IF;

  UPDATE public.employee_applications
  SET status = p_decision, updated_at = now()
  WHERE upper(application_code) = upper(trim(p_application_code));

  RETURN jsonb_build_object('ok', true, 'message', CASE WHEN p_decision = 'approved' THEN 'تم قبول الطلب بنجاح.' ELSE 'تم رفض الطلب.' END);
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('ok', false, 'message', SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_reply_filter(
  p_token TEXT,
  p_mode TEXT,
  p_blocked JSONB,
  p_allowed JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public._assert_admin_token(p_token);
  IF p_mode NOT IN ('all_except_blocked', 'only_allowed') THEN
    RETURN jsonb_build_object('ok', false, 'message', 'وضع غير صالح.');
  END IF;

  UPDATE public.sarah_reply_filter
  SET mode = p_mode,
      blocked_numbers = COALESCE(p_blocked, '[]'::jsonb),
      allowed_numbers = COALESCE(p_allowed, '[]'::jsonb),
      updated_at = now()
  WHERE id = 1;

  RETURN jsonb_build_object('ok', true, 'message', 'تم حفظ إعدادات ردود سارة بنجاح.');
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('ok', false, 'message', SQLERRM);
END;
$$;

-- ============================================================================
-- Programmer Action RPCs
-- ============================================================================
CREATE OR REPLACE FUNCTION public.dev_claim_order(
  p_token TEXT,
  p_order_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff public.app_staff_tokens%ROWTYPE;
BEGIN
  SELECT * INTO v_staff
  FROM public.app_staff_tokens
  WHERE app_token = trim(COALESCE(p_token, ''))
    AND role = 'programmer'
    AND active = true
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'غير مصرح.');
  END IF;

  UPDATE public.orders
  SET assigned_to = v_staff.phone,
      assigned_to_name = v_staff.full_name,
      assigned_at = now(),
      status = 'in_progress'
  WHERE id = p_order_id
    AND (assigned_to IS NULL OR assigned_to = '');

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'المشروع تم استلامه بالفعل من مبرمج آخر.');
  END IF;

  RETURN jsonb_build_object('ok', true, 'message', 'تم استلام المشروع بنجاح! مدة التنفيذ أسبوعين.');
END;
$$;

CREATE OR REPLACE FUNCTION public.dev_complete_order(
  p_token TEXT,
  p_order_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff public.app_staff_tokens%ROWTYPE;
BEGIN
  SELECT * INTO v_staff
  FROM public.app_staff_tokens
  WHERE app_token = trim(COALESCE(p_token, ''))
    AND role = 'programmer'
    AND active = true
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'غير مصرح.');
  END IF;

  UPDATE public.orders
  SET status = 'completed',
      completed_at = now()
  WHERE id = p_order_id
    AND assigned_to = v_staff.phone;

  RETURN jsonb_build_object('ok', true, 'message', 'تم تسجيل تسليم المشروع بنجاح! 🎉');
END;
$$;

GRANT EXECUTE ON FUNCTION public.login_texora_app(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_process_withdrawal(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_add_frozen_commission(TEXT, UUID, TEXT, NUMERIC) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_release_frozen_commission(TEXT, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_review_application(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_reply_filter(TEXT, TEXT, JSONB, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dev_claim_order(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dev_complete_order(TEXT, TEXT) TO anon, authenticated;
