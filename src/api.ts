import {
  supabase,
  CreatorCommission,
  CreatorDashboardPayload,
  CreatorProfile,
  CreatorWithdrawal,
  loginCreatorByToken,
} from './supabase';

export type AppRole = 'content_creator' | 'admin' | 'programmer' | 'customer_service';

export interface RoleMeta {
  role: AppRole;
  labelAr: string;
  subtitleAr: string;
  badgeCls: string;
  accentGradient: string;
}

export const ROLE_META: Record<AppRole, RoleMeta> = {
  content_creator: {
    role: 'content_creator',
    labelAr: 'صانع محتوى',
    subtitleAr: 'متابعة الزيارات والأرباح والمحفظة',
    badgeCls: 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300',
    accentGradient: 'from-emerald-500 to-teal-500',
  },
  admin: {
    role: 'admin',
    labelAr: 'المدير التنفيذي',
    subtitleAr: 'غرفة القيادة والتحكم الكامل في تكسورا',
    badgeCls: 'bg-amber-500/15 border-amber-400/35 text-amber-300',
    accentGradient: 'from-amber-400 to-orange-500',
  },
  programmer: {
    role: 'programmer',
    labelAr: 'مبرمج / مطور',
    subtitleAr: 'استلام المشاريع ومتابعة التسليم',
    badgeCls: 'bg-cyan-500/15 border-cyan-400/35 text-cyan-300',
    accentGradient: 'from-cyan-400 to-blue-500',
  },
  customer_service: {
    role: 'customer_service',
    labelAr: 'خدمة عملاء',
    subtitleAr: 'متابعة العملاء والطلبات اليومية',
    badgeCls: 'bg-indigo-500/15 border-indigo-400/35 text-indigo-300',
    accentGradient: 'from-sky-400 to-indigo-500',
  },
};

export interface OrderItem {
  id: string;
  order_code?: string | null;
  client_name?: string | null;
  phone?: string | null;
  company_or_brand?: string | null;
  service_title?: string | null;
  details?: string | null;
  budget?: string | null;
  expected_duration?: string | null;
  status?: string | null;
  assigned_to?: string | null;
  assigned_to_name?: string | null;
  created_at?: string | null;
  assigned_at?: string | null;
  completed_at?: string | null;
}

export interface JobApplicationItem {
  id: string;
  application_code: string;
  full_name?: string | null;
  phone?: string | null;
  status: string;
  top_specialty?: string | null;
  created_at?: string | null;
}

export interface ClientItem {
  id: string;
  phone: string;
  name?: string | null;
  company?: string | null;
  orders_count?: number | null;
  status?: string | null;
  last_contact?: string | null;
}

export interface ReplyFilterEntry {
  phone: string;
  note?: string;
  addedAt?: string;
}

export interface ReplyFilterState {
  mode: 'all_except_blocked' | 'only_allowed';
  blocked_numbers: ReplyFilterEntry[];
  allowed_numbers: ReplyFilterEntry[];
}

export interface AdminDashboardData {
  creators: CreatorProfile[];
  withdrawals: Array<CreatorWithdrawal & { creator_id?: string; creator_name?: string; creator_phone?: string }>;
  applications: JobApplicationItem[];
  orders: OrderItem[];
  reply_filter: ReplyFilterState;
}

export interface ProgrammerDashboardData {
  available_orders: OrderItem[];
  my_orders: OrderItem[];
}

export interface CustomerServiceDashboardData {
  orders: OrderItem[];
  clients: ClientItem[];
}

export interface UnifiedLoginResult {
  ok: boolean;
  role?: AppRole;
  message?: string;
  profile?: {
    id?: string;
    full_name: string;
    phone: string;
    promo_code?: string;
  };
  creator_data?: {
    creator: CreatorProfile;
    commissions: CreatorCommission[];
    withdrawals: CreatorWithdrawal[];
  };
  admin_data?: AdminDashboardData;
  programmer_data?: ProgrammerDashboardData;
  cs_data?: CustomerServiceDashboardData;
}

export function cleanTokenInput(raw: string): string {
  return raw.replace(/[`'"\u200B-\u200F\uFEFF\s]+/g, '').trim();
}

export function formatEgp(value: number | string | undefined | null): string {
  const num = Number(value || 0);
  return num.toLocaleString('en-EG', { maximumFractionDigits: 2 });
}

export function formatDateAr(iso?: string | null): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('ar-EG', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

export async function loginTexoraUnified(rawToken: string): Promise<UnifiedLoginResult> {
  const clean = cleanTokenInput(rawToken);
  if (!clean || clean.length < 12) {
    return { ok: false, message: 'من فضلك أدخل توكن صحيح (12 حرف على الأقل).' };
  }

  try {
    const { data, error } = await supabase.rpc('login_texora_app', { p_token: clean });
    if (error) {
      // Seamless backward-compat fallback if supabase_v2_schema.sql hasn't been executed yet
      if (clean.startsWith('tx_cr_') || String(error.message || '').includes('login_texora_app')) {
        const legacy: CreatorDashboardPayload = await loginCreatorByToken(clean);
        if (legacy.ok && legacy.creator) {
          return {
            ok: true,
            role: 'content_creator',
            profile: {
              full_name: legacy.creator.full_name,
              phone: legacy.creator.phone,
              promo_code: legacy.creator.promo_code,
            },
            creator_data: {
              creator: legacy.creator,
              commissions: legacy.commissions || [],
              withdrawals: legacy.withdrawals || [],
            },
          };
        }
        return { ok: false, message: legacy.message || 'التوكن غير مسجل.' };
      }
      return { ok: false, message: 'يرجى تفعيل ملف supabase_v2_schema.sql في Supabase أولاً.' };
    }

    const res = data as any;
    if (!res?.ok) {
      return { ok: false, message: res?.message || 'التوكن غير صحيح أو موقوف.' };
    }

    if (res.role === 'content_creator') {
      const cd = res.creator_data || {};
      if (cd.creator?.promo_code) {
        void supabase.from('analytics').insert({
          event_type: 'creator_app_login',
          page_path: `/creator/${String(cd.creator.promo_code).toUpperCase()}`,
          user_agent: 'TexoraUnifiedAppV2',
          referrer: '',
        });
      }
      return {
        ok: true,
        role: 'content_creator',
        profile: res.profile,
        creator_data: {
          creator: cd.creator,
          commissions: cd.commissions || [],
          withdrawals: cd.withdrawals || [],
        },
      };
    }

    return res as UnifiedLoginResult;
  } catch {
    return { ok: false, message: 'تعذر الاتصال بالسيرفر الآن. تأكد من الإنترنت.' };
  }
}

export async function adminProcessWithdrawal(params: {
  token: string;
  requestCode: string;
  action: 'paid' | 'rejected';
  note?: string;
}): Promise<{ ok: boolean; message: string }> {
  const { data, error } = await supabase.rpc('admin_process_withdrawal', {
    p_token: cleanTokenInput(params.token),
    p_request_code: params.requestCode,
    p_action: params.action,
    p_note: params.note || null,
  });
  if (error) return { ok: false, message: error.message };
  return data as { ok: boolean; message: string };
}

export async function adminAddFrozenCommission(params: {
  token: string;
  creatorId: string;
  projectName: string;
  amount: number;
}): Promise<{ ok: boolean; message: string }> {
  const { data, error } = await supabase.rpc('admin_add_frozen_commission', {
    p_token: cleanTokenInput(params.token),
    p_creator_id: params.creatorId,
    p_project_name: params.projectName,
    p_amount: params.amount,
  });
  if (error) return { ok: false, message: error.message };
  return data as { ok: boolean; message: string };
}

export async function adminReleaseFrozenCommission(params: {
  token: string;
  creatorId: string;
}): Promise<{ ok: boolean; message: string }> {
  const { data, error } = await supabase.rpc('admin_release_frozen_commission', {
    p_token: cleanTokenInput(params.token),
    p_creator_id: params.creatorId,
  });
  if (error) return { ok: false, message: error.message };
  return data as { ok: boolean; message: string };
}

export async function adminReviewApplication(params: {
  token: string;
  applicationCode: string;
  decision: 'approved' | 'rejected';
}): Promise<{ ok: boolean; message: string }> {
  const { data, error } = await supabase.rpc('admin_review_application', {
    p_token: cleanTokenInput(params.token),
    p_application_code: params.applicationCode,
    p_decision: params.decision,
  });
  if (error) return { ok: false, message: error.message };
  return data as { ok: boolean; message: string };
}

export async function adminUpdateReplyFilter(params: {
  token: string;
  state: ReplyFilterState;
}): Promise<{ ok: boolean; message: string }> {
  const { data, error } = await supabase.rpc('admin_update_reply_filter', {
    p_token: cleanTokenInput(params.token),
    p_mode: params.state.mode,
    p_blocked: params.state.blocked_numbers,
    p_allowed: params.state.allowed_numbers,
  });
  if (error) return { ok: false, message: error.message };
  return data as { ok: boolean; message: string };
}

export async function devClaimOrder(token: string, orderId: string): Promise<{ ok: boolean; message: string }> {
  const { data, error } = await supabase.rpc('dev_claim_order', {
    p_token: cleanTokenInput(token),
    p_order_id: orderId,
  });
  if (error) return { ok: false, message: error.message };
  return data as { ok: boolean; message: string };
}

export async function devCompleteOrder(token: string, orderId: string): Promise<{ ok: boolean; message: string }> {
  const { data, error } = await supabase.rpc('dev_complete_order', {
    p_token: cleanTokenInput(token),
    p_order_id: orderId,
  });
  if (error) return { ok: false, message: error.message };
  return data as { ok: boolean; message: string };
}
