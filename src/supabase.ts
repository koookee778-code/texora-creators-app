import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://yuxdhhzjbuccypwcvtyd.supabase.co';

export const SUPABASE_ANON_KEY =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inl1eGRoaHpqYnVjY3lwd2N2dHlkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQyMzEzNzQsImV4cCI6MjEwOTgwNzM3NH0.2PJ6t6bzB0-eOwru7RHwv6gan7ghiYcfY3SdEjNRrqw';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export const SARAH_WHATSAPP_NUMBER = '201153079541';

export type WithdrawalMethod =
  | 'instapay'
  | 'vodafone_cash'
  | 'etisalat_cash'
  | 'orange_cash';

export interface CreatorProfile {
  id: string;
  full_name: string;
  phone: string;
  promo_code: string;
  visitors_count: number;
  orders_count: number;
  frozen_balance: number;
  available_balance: number;
  total_withdrawn: number;
  created_at: string;
}

export interface CreatorCommission {
  id: string;
  project_name: string;
  order_code?: string | null;
  amount: number;
  status: 'frozen' | 'released' | 'cancelled';
  notes?: string | null;
  created_at: string;
  released_at?: string | null;
}

export interface CreatorWithdrawal {
  id: string;
  request_code: string;
  amount: number;
  method: WithdrawalMethod;
  payout_number: string;
  status: 'pending' | 'paid' | 'rejected';
  admin_note?: string | null;
  created_at: string;
  processed_at?: string | null;
}

export interface CreatorDashboardPayload {
  ok: boolean;
  error?: string;
  message?: string;
  creator?: CreatorProfile;
  commissions?: CreatorCommission[];
  withdrawals?: CreatorWithdrawal[];
}

export interface WithdrawalResponse {
  ok: boolean;
  error?: string;
  message?: string;
  withdrawal?: CreatorWithdrawal;
  new_available_balance?: number;
}

function mapRpcError(err: unknown): string {
  const msg = String((err as { message?: string })?.message || err || '');
  if (msg.includes('Could not find the function') || msg.includes('PGRST202') || msg.includes('does not exist')) {
    return 'جداول التطبيق غير مفعّلة بعد في قاعدة البيانات (Supabase). اطلب من الإدارة تشغيل ملف supabase_schema.sql.';
  }
  return 'تعذر الاتصال بالسيرفر الآن. تأكد من الإنترنت وحاول مرة أخرى.';
}

export async function loginCreatorByToken(token: string): Promise<CreatorDashboardPayload> {
  // Strip accidental WhatsApp backticks, quotes, whitespace, or zero-width chars
  const clean = token.replace(/[`'"\u200B-\u200F\uFEFF\s]+/g, '').trim();
  if (!clean) {
    return { ok: false, message: 'من فضلك أدخل توكن التطبيق الخاص بك.' };
  }
  try {
    const { data, error } = await supabase.rpc('login_creator_by_token', {
      p_token: clean,
    });
    if (error) {
      return { ok: false, message: mapRpcError(error) };
    }
    const payload = data as CreatorDashboardPayload;
    if (payload?.ok && payload.creator?.promo_code) {
      // Non-blocking event so Sarah bot knows the creator successfully logged in
      void supabase.from('analytics').insert({
        event_type: 'creator_app_login',
        page_path: `/creator/${String(payload.creator.promo_code).toUpperCase()}`,
        user_agent: 'TexoraCreatorsAPK',
        referrer: '',
      });
    }
    return payload;
  } catch (err) {
    return { ok: false, message: mapRpcError(err) };
  }
}

export async function requestCreatorWithdrawal(params: {
  token: string;
  amount: number;
  method: WithdrawalMethod;
  payoutNumber: string;
}): Promise<WithdrawalResponse> {
  try {
    const { data, error } = await supabase.rpc('request_creator_withdrawal', {
      p_token: params.token.trim(),
      p_amount: params.amount,
      p_method: params.method,
      p_payout_number: params.payoutNumber.trim(),
    });
    if (error) {
      return { ok: false, message: mapRpcError(error) };
    }
    return data as WithdrawalResponse;
  } catch (err) {
    return { ok: false, message: mapRpcError(err) };
  }
}
