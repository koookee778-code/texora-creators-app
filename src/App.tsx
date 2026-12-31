import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Home,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  MessageCircle,
  Phone,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  UserCheck,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import {
  CreatorCommission,
  CreatorProfile,
  CreatorWithdrawal,
  SARAH_WHATSAPP_NUMBER,
  WithdrawalMethod,
  loginCreatorByToken,
  requestCreatorWithdrawal,
} from './supabase';
import {
  checkNotificationPermissionStatus,
  clearTokenFromNativePrefs,
  loadTokenFromNativePrefs,
  requestRealNotificationPermission,
  saveTokenToNativePrefs,
  sendSystemNotification,
} from './notifications';

const AUTO_POLL_MS = 5000;

interface ToastAlert {
  id: string;
  title: string;
  body: string;
  tone: 'success' | 'warning' | 'info' | 'error';
}

const WITHDRAWAL_METHODS: Array<{
  id: WithdrawalMethod;
  label: string;
  placeholder: string;
  hint: string;
  accent: string;
}> = [
  {
    id: 'instapay',
    label: 'إنستا باي',
    placeholder: 'مثال: username@instapay أو 010xxxxxxxx',
    hint: 'أدخل عنوان إنستا باي أو الرقم المربوط به',
    accent: 'from-violet-500/20 to-fuchsia-500/10 border-violet-400/35 text-violet-200',
  },
  {
    id: 'vodafone_cash',
    label: 'فودافون كاش',
    placeholder: '010xxxxxxxx',
    hint: 'أدخل رقم محفظة فودافون كاش (11 رقم)',
    accent: 'from-red-500/20 to-rose-500/10 border-red-400/35 text-red-200',
  },
  {
    id: 'etisalat_cash',
    label: 'اتصالات كاش',
    placeholder: '011xxxxxxxx',
    hint: 'أدخل رقم محفظة اتصالات كاش (11 رقم)',
    accent: 'from-emerald-500/20 to-green-500/10 border-emerald-400/35 text-emerald-200',
  },
  {
    id: 'orange_cash',
    label: 'أورنج كاش',
    placeholder: '012xxxxxxxx',
    hint: 'أدخل رقم محفظة أورنج كاش (11 رقم)',
    accent: 'from-orange-500/20 to-amber-500/10 border-orange-400/35 text-orange-200',
  },
];

const METHOD_LABEL: Record<WithdrawalMethod, string> = {
  instapay: 'إنستا باي',
  vodafone_cash: 'فودافون كاش',
  etisalat_cash: 'اتصالات كاش',
  orange_cash: 'أورنج كاش',
};

function formatEgp(value: number | string | undefined): string {
  const num = Number(value || 0);
  return num.toLocaleString('en-EG', { maximumFractionDigits: 2 });
}

function formatDate(iso: string): string {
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

function cleanTokenInput(raw: string): string {
  return raw.replace(/[`'"\u200B-\u200F\uFEFF\s]+/g, '').trim();
}

export default function App() {
  const [stage, setStage] = useState<'splash' | 'auth' | 'welcome' | 'main'>('splash');
  const [activeTab, setActiveTab] = useState<'home' | 'wallet'>('home');

  const [token, setToken] = useState<string>('');
  const [tokenInput, setTokenInput] = useState<string>('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  const [creator, setCreator] = useState<CreatorProfile | null>(null);
  const [commissions, setCommissions] = useState<CreatorCommission[]>([]);
  const [withdrawals, setWithdrawals] = useState<CreatorWithdrawal[]>([]);
  const [copiedCode, setCopiedCode] = useState(false);

  // Realtime toast notification queue + native Android permission state
  const [toast, setToast] = useState<ToastAlert | null>(null);
  const [notifPermission, setNotifPermission] = useState<'granted' | 'denied' | 'prompt'>('prompt');
  const toastTimerRef = useRef<number | null>(null);
  const prevCreatorRef = useRef<CreatorProfile | null>(null);
  const prevWithdrawalsRef = useRef<CreatorWithdrawal[]>([]);

  // Withdraw modal state
  const [withdrawModalOpen, setWithdrawModalOpen] = useState(false);
  const [method, setMethod] = useState<WithdrawalMethod>('vodafone_cash');
  const [payoutNumber, setPayoutNumber] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [withdrawSuccess, setWithdrawSuccess] = useState<string | null>(null);
  const [submittingWithdraw, setSubmittingWithdraw] = useState(false);

  const pushToast = useCallback((alert: Omit<ToastAlert, 'id'>) => {
    const id = `${Date.now()}_${Math.random()}`;
    setToast({ id, ...alert });
    // Mirror every alert to a REAL Android system notification (status bar + sound + vibration)
    void sendSystemNotification({ title: alert.title, body: alert.body });
    try {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(120);
      }
    } catch {
      // Ignore if vibration unsupported
    }
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, 5500);
  }, []);

  const detectChangesAndNotify = useCallback(
    (nextCreator: CreatorProfile, nextWithdrawals: CreatorWithdrawal[]) => {
      const prev = prevCreatorRef.current;
      const prevWds = prevWithdrawalsRef.current;

      if (prev) {
        const availDiff = Number(nextCreator.available_balance) - Number(prev.available_balance);
        const frozenDiff = Number(nextCreator.frozen_balance) - Number(prev.frozen_balance);
        const ordersDiff = Number(nextCreator.orders_count) - Number(prev.orders_count);
        const visitorsDiff = Number(nextCreator.visitors_count) - Number(prev.visitors_count);

        // Withdrawal status changes take highest priority
        for (const w of nextWithdrawals) {
          const old = prevWds.find((x) => x.id === w.id);
          if (old && old.status !== w.status) {
            if (w.status === 'paid') {
              pushToast({
                tone: 'success',
                title: 'تم تحويل أرباحك بنجاح',
                body: `تم تأكيد تحويل ${formatEgp(w.amount)} ج.م عبر ${METHOD_LABEL[w.method]} (طلب ${w.request_code}).`,
              });
              return;
            }
            if (w.status === 'rejected') {
              pushToast({
                tone: 'error',
                title: 'تم رفض طلب السحب واسترداد المبلغ',
                body: `رجع مبلغ ${formatEgp(w.amount)} ج.م لرصيدك المتاح (طلب ${w.request_code}).`,
              });
              return;
            }
          }
        }

        if (availDiff > 0 && frozenDiff < 0) {
          pushToast({
            tone: 'success',
            title: 'تم تحرير رصيدك المجمد',
            body: `نزل لك ${formatEgp(availDiff)} ج.م في الرصيد المتاح للسحب الآن!`,
          });
        } else if (availDiff > 0) {
          pushToast({
            tone: 'success',
            title: 'إضافة رصيد متاح جديد',
            body: `زاد رصيدك المتاح للسحب بمبلغ ${formatEgp(availDiff)} ج.م.`,
          });
        } else if (frozenDiff > 0) {
          pushToast({
            tone: 'warning',
            title: 'ربح جديد في الرصيد المجمد',
            body: `تمت إضافة ${formatEgp(frozenDiff)} ج.م إلى الرصيد المجمد لحين تسليم المشروع.`,
          });
        } else if (ordersDiff > 0) {
          pushToast({
            tone: 'info',
            title: 'طلب جديد من الكود الخاص بك',
            body: `وصل عدد الطلبات إلى ${nextCreator.orders_count} طلب!`,
          });
        } else if (visitorsDiff > 0) {
          pushToast({
            tone: 'info',
            title: 'زيارة جديدة عبر كودك',
            body: `وصل إجمالي الزيارات من الكود إلى ${nextCreator.visitors_count}.`,
          });
        }
      }

      prevCreatorRef.current = nextCreator;
      prevWithdrawalsRef.current = nextWithdrawals;
    },
    [pushToast]
  );

  const loadAccount = useCallback(
    async (rawToken: string, opts?: { showWelcome?: boolean; silent?: boolean }) => {
      const clean = cleanTokenInput(rawToken);
      const res = await loginCreatorByToken(clean);
      if (!res.ok || !res.creator) {
        return res;
      }

      const nextComms = res.commissions || [];
      const nextWds = res.withdrawals || [];

      if (opts?.silent) {
        detectChangesAndNotify(res.creator, nextWds);
      } else {
        prevCreatorRef.current = res.creator;
        prevWithdrawalsRef.current = nextWds;
      }

      setCreator(res.creator);
      setCommissions(nextComms);
      setWithdrawals(nextWds);
      setToken(clean);
      void saveTokenToNativePrefs(clean);

      if (!opts?.silent) {
        setStage(opts?.showWelcome ? 'welcome' : 'main');
      }
      return res;
    },
    [detectChangesAndNotify]
  );

  // Boot sequence: Splash screen -> check saved token + check native notification permission
  useEffect(() => {
    let cancelled = false;
    const boot = async () => {
      const [savedRaw, perm] = await Promise.all([
        loadTokenFromNativePrefs(),
        checkNotificationPermissionStatus(),
      ]);
      if (!cancelled) setNotifPermission(perm);

      const savedToken = cleanTokenInput(savedRaw);
      const minSplash = new Promise((r) => setTimeout(r, 1650));

      if (savedToken) {
        const [res] = await Promise.all([
          loadAccount(savedToken, { showWelcome: true }),
          minSplash,
        ]);
        if (cancelled) return;
        if (!res.ok) {
          await clearTokenFromNativePrefs();
          setAuthError(res.message || 'انتهت صلاحية التوكن، أدخل التوكن مرة أخرى.');
          setStage('auth');
        }
      } else {
        await minSplash;
        if (!cancelled) setStage('auth');
      }
    };
    boot();
    return () => {
      cancelled = true;
    };
  }, [loadAccount]);

  // Live automatic polling every 5 seconds while inside the main app (instant updates + notifications)
  useEffect(() => {
    if (stage !== 'main' || !token) return;
    const interval = window.setInterval(() => {
      loadAccount(token, { silent: true });
    }, AUTO_POLL_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        loadAccount(token, { silent: true });
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [stage, token, loadAccount]);

  const handleEnableNotifications = async () => {
    const result = await requestRealNotificationPermission();
    setNotifPermission(result);
    if (result === 'granted') {
      void sendSystemNotification({
        title: 'تم تفعيل إشعارات تكسورا',
        body: 'هيوصلك إشعار فوري عند أي ربح مجمد أو متاح أو طلب سحب جديد.',
      });
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const cleaned = cleanTokenInput(tokenInput);
    if (!cleaned || cleaned.length < 12) {
      setAuthError('من فضلك أدخل توكن التطبيق الصحيح (يبدأ بـ tx_cr_).');
      return;
    }
    setLoading(true);
    const res = await loadAccount(cleaned, { showWelcome: true });
    setLoading(false);
    if (!res.ok) {
      setAuthError(res.message || 'التوكن غير صحيح. تواصل مع الوكيل سارة.');
      return;
    }
    // Ask for REAL Android POST_NOTIFICATIONS permission right during registration/login
    const perm = await requestRealNotificationPermission();
    setNotifPermission(perm);
    if (perm === 'granted') {
      void sendSystemNotification({
        title: 'أهلاً بك في تكسورا',
        body: 'الإشعارات الفورية مفعّلة! هيوصلك تنبيه عند أي تغيير في رصيدك أو طلبات السحب.',
      });
    }
  };

  const handleRefresh = async () => {
    if (!token || refreshing) return;
    setRefreshing(true);
    await loadAccount(token, { silent: true });
    setRefreshing(false);
  };

  const handleLogout = () => {
    void clearTokenFromNativePrefs();
    prevCreatorRef.current = null;
    prevWithdrawalsRef.current = [];
    setToken('');
    setTokenInput('');
    setCreator(null);
    setCommissions([]);
    setWithdrawals([]);
    setAuthError(null);
    setWithdrawError(null);
    setWithdrawSuccess(null);
    setWithdrawModalOpen(false);
    setStage('auth');
  };

  const copyPromoCode = async () => {
    if (!creator?.promo_code) return;
    try {
      await navigator.clipboard.writeText(creator.promo_code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      setCopiedCode(false);
    }
  };

  const openWithdrawModal = () => {
    setWithdrawError(null);
    setWithdrawSuccess(null);
    setWithdrawModalOpen(true);
  };

  const handleWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creator || !token) return;
    setWithdrawError(null);
    setWithdrawSuccess(null);

    const amount = Number(amountInput);
    const available = Number(creator.available_balance || 0);
    const cleanedNumber = payoutNumber.trim();

    if (!Number.isFinite(amount) || amount <= 0) {
      setWithdrawError('من فضلك أدخل مبلغاً صحيحاً أكبر من صفر.');
      return;
    }

    if (amount > available) {
      setWithdrawError(
        `رصيدك المتاح حالياً (${formatEgp(available)} ج.م) غير كافٍ لسحب ${formatEgp(amount)} ج.م.`
      );
      return;
    }

    if (method === 'instapay') {
      if (cleanedNumber.length < 5) {
        setWithdrawError('أدخل عنوان إنستا باي أو الرقم المربوط بالحساب بشكل صحيح.');
        return;
      }
    } else {
      const digits = cleanedNumber.replace(/\D/g, '');
      if (!/^01[0125]\d{8}$/.test(digits)) {
        setWithdrawError('من فضلك أدخل رقم محفظة مصري صحيح (11 رقم يبدأ بـ 01).');
        return;
      }
    }

    setSubmittingWithdraw(true);
    const res = await requestCreatorWithdrawal({
      token,
      amount,
      method,
      payoutNumber: cleanedNumber,
    });
    setSubmittingWithdraw(false);

    if (!res.ok) {
      setWithdrawError(res.message || 'تعذر تنفيذ طلب السحب، حاول مرة أخرى.');
      return;
    }

    setAmountInput('');
    setPayoutNumber('');
    setWithdrawModalOpen(false);
    pushToast({
      tone: 'success',
      title: 'تم إرسال طلب السحب للإدارة',
      body: `طلب ${res.withdrawal?.request_code || ''} بمبلغ ${formatEgp(amount)} ج.م وصل للمدير على واتساب.`,
    });
    await loadAccount(token, { silent: true });
  };

  const sarahWhatsAppLink = `https://wa.me/${SARAH_WHATSAPP_NUMBER}?text=${encodeURIComponent(
    'مرحباً سارة، محتاج توكن تطبيق تكسورا لصناع المحتوى الخاص بي.'
  )}`;

  // =========================================================================
  // 1) SPLASH SCREEN (شاشة البداية بشعار تكسورا)
  // =========================================================================
  if (stage === 'splash') {
    return (
      <div className="min-h-screen bg-[#05070A] flex flex-col items-center justify-center relative overflow-hidden px-6">
        <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-emerald-500/15 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-72 h-72 rounded-full bg-cyan-500/10 blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col items-center text-center animate-fade-in-up">
          <div className="w-28 h-28 rounded-3xl bg-[#0C1118] border border-emerald-400/25 shadow-[0_0_50px_rgba(16,185,129,0.22)] flex items-center justify-center p-4 animate-float-slow">
            <img src="./texora-logo.png" alt="Texora Logo" className="w-full h-full object-contain rounded-2xl" />
          </div>
          <h1 className="mt-6 text-3xl font-extrabold tracking-tight bg-gradient-to-l from-white via-emerald-100 to-emerald-400 bg-clip-text text-transparent">
            تكسورا
          </h1>
          <p className="mt-1.5 text-sm text-slate-400 font-medium">بوابة صناع المحتوى والأرباح</p>
          <div className="mt-8 flex items-center gap-2 text-xs text-emerald-400/90">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>جاري تجهيز حسابك...</span>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 2) TOKEN AUTH SCREEN
  // =========================================================================
  if (stage === 'auth') {
    return (
      <div className="min-h-screen bg-[#05070A] flex flex-col justify-center px-5 py-10 safe-top safe-bottom relative overflow-hidden">
        <div className="absolute top-0 right-0 w-72 h-72 rounded-full bg-emerald-500/12 blur-3xl pointer-events-none" />
        <div className="relative z-10 max-w-md w-full mx-auto animate-fade-in-up">
          <div className="flex flex-col items-center text-center mb-7">
            <div className="w-20 h-20 rounded-2xl bg-[#0C1118] border border-emerald-400/25 shadow-[0_0_36px_rgba(16,185,129,0.18)] p-3 flex items-center justify-center">
              <img src="./texora-logo.png" alt="Texora" className="w-full h-full object-contain rounded-xl" />
            </div>
            <h1 className="mt-4 text-2xl font-extrabold text-white">تفعيل حساب صانع المحتوى</h1>
            <p className="mt-2 text-sm text-slate-400 leading-relaxed">
              أدخل توكن التطبيق الخاص بك اللي استلمته من الوكيل <span className="text-emerald-400 font-bold">سارة</span> عشان تفتح حسابك المعزول بأمان.
            </p>
          </div>

          <form
            onSubmit={handleLoginSubmit}
            className="bg-[#0C1118] border border-white/10 rounded-3xl p-5 shadow-2xl space-y-4"
          >
            <div>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-300 mb-2">
                <KeyRound className="w-4 h-4 text-emerald-400" />
                <span>توكن التطبيق الخاص بك</span>
              </label>
              <input
                type="text"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                dir="ltr"
                placeholder="tx_cr_live_..."
                className="w-full bg-[#05070A] border border-white/15 focus:border-emerald-400 rounded-2xl px-4 py-3.5 text-sm text-white placeholder-slate-500 outline-none transition font-mono text-left"
                autoComplete="off"
                autoCapitalize="none"
              />
            </div>

            {authError && (
              <div className="flex items-start gap-2.5 bg-red-500/10 border border-red-400/30 text-red-200 rounded-2xl p-3 text-xs leading-relaxed">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                <span>{authError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-gradient-to-l from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 disabled:opacity-60 text-[#04120d] font-extrabold rounded-2xl py-3.5 text-sm transition flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جاري التحقق من التوكن...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>دخول إلى حسابي</span>
                </>
              )}
            </button>

            <div className="pt-2 border-t border-white/5">
              <a
                href={sarahWhatsAppLink}
                target="_blank"
                rel="noreferrer"
                className="w-full bg-white/5 hover:bg-white/10 border border-white/10 text-emerald-300 font-bold rounded-2xl py-3 text-xs transition flex items-center justify-center gap-2"
              >
                <MessageCircle className="w-4 h-4" />
                <span>معندكش توكن؟ اطلبه من سارة على واتساب</span>
              </a>
            </div>
          </form>

          <p className="mt-5 text-center text-[11px] text-slate-500 flex items-center justify-center gap-1.5">
            <Lock className="w-3.5 h-3.5" />
            <span>كل حساب معزول ومرتبط بتوكن سري خاص ببيانات صاحبه فقط</span>
          </p>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 3) WELCOME SCREEN
  // =========================================================================
  if (stage === 'welcome' && creator) {
    return (
      <div className="min-h-screen bg-[#05070A] flex flex-col justify-center px-5 py-10 safe-top safe-bottom relative overflow-hidden">
        <div className="absolute -top-20 left-1/2 -translate-x-1/2 w-80 h-80 rounded-full bg-emerald-500/15 blur-3xl pointer-events-none" />
        <div className="relative z-10 max-w-md w-full mx-auto text-center animate-fade-in-up">
          <div className="w-20 h-20 mx-auto rounded-2xl bg-[#0C1118] border border-emerald-400/30 p-3 shadow-[0_0_40px_rgba(16,185,129,0.2)]">
            <img src="./texora-logo.png" alt="Texora" className="w-full h-full object-contain rounded-xl" />
          </div>

          <div className="inline-flex items-center gap-1.5 mt-5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-400/25 text-emerald-300 text-xs font-bold">
            <Sparkles className="w-3.5 h-3.5" />
            <span>تم التحقق من هويتك بنجاح</span>
          </div>

          <h1 className="mt-3 text-2xl font-extrabold text-white">
            أهلاً بك يا <span className="text-emerald-400">{creator.full_name}</span>
          </h1>
          <p className="mt-1.5 text-sm text-slate-400">سعيدين بانضمامك لفريق صناع المحتوى في تكسورا</p>

          <div className="mt-6 bg-[#0C1118] border border-white/10 rounded-3xl p-5 text-right space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-400 flex items-center gap-1.5">
                <UserCheck className="w-4 h-4 text-emerald-400" />
                الاسم المسجل
              </span>
              <span className="text-sm font-bold text-white">{creator.full_name}</span>
            </div>
            <div className="h-px bg-white/5" />
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-400 flex items-center gap-1.5">
                <Phone className="w-4 h-4 text-emerald-400" />
                رقم الواتساب
              </span>
              <span dir="ltr" className="text-sm font-mono font-bold text-slate-200">
                +{creator.phone}
              </span>
            </div>
            <div className="h-px bg-white/5" />
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-400 flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-emerald-400" />
                الكود الترويجي
              </span>
              <span dir="ltr" className="text-sm font-mono font-extrabold text-emerald-300">
                {creator.promo_code}
              </span>
            </div>
          </div>

          <div className="mt-4 bg-[#0C1118] border border-white/10 rounded-2xl p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-right">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  notifPermission === 'granted'
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-amber-500/15 text-amber-300'
                }`}
              >
                <Bell className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-bold text-white">
                  {notifPermission === 'granted' ? 'الإشعارات الحقيقية مفعّلة' : 'السماح بإرسال الإشعارات'}
                </div>
                <div className="text-[10px] text-slate-400">
                  {notifPermission === 'granted'
                    ? 'ستصلك تنبيهات الأرباح والسحب حتى في الخلفية'
                    : 'فعّلها لتصلك إشعارات الأرباح والسحب فوراً'}
                </div>
              </div>
            </div>
            {notifPermission !== 'granted' && (
              <button
                type="button"
                onClick={handleEnableNotifications}
                className="shrink-0 px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#05070A] font-extrabold text-[11px] transition"
              >
                تفعيل
              </button>
            )}
          </div>

          <button
            onClick={() => setStage('main')}
            className="mt-5 w-full bg-gradient-to-l from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-[#04120d] font-extrabold rounded-2xl py-3.5 text-sm transition flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20"
          >
            <span>الدخول إلى الرئيسية والمحفظة</span>
            <ArrowUpRight className="w-4 h-4" />
          </button>

          <button onClick={handleLogout} className="mt-3 text-xs text-slate-500 hover:text-slate-300 transition">
            ليس حسابك؟ تسجيل الخروج وتبديل التوكن
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 4) MAIN APP (الرئيسية + المحفظة النظيفة مع نافذة السحب + إشعارات فورية)
  // =========================================================================
  const selectedMethodObj = WITHDRAWAL_METHODS.find((m) => m.id === method) || WITHDRAWAL_METHODS[0];

  const toastStyles =
    toast?.tone === 'success'
      ? 'bg-emerald-950/95 border-emerald-400/45 text-emerald-100'
      : toast?.tone === 'warning'
      ? 'bg-amber-950/95 border-amber-400/45 text-amber-100'
      : toast?.tone === 'error'
      ? 'bg-red-950/95 border-red-400/45 text-red-100'
      : 'bg-sky-950/95 border-sky-400/45 text-sky-100';

  return (
    <div className="min-h-screen bg-[#05070A] text-white flex flex-col pb-24">
      {/* Live In-App Toast Notification Banner */}
      {toast && (
        <div className="fixed top-3 inset-x-4 z-50 max-w-md mx-auto animate-fade-in-up">
          <div className={`border backdrop-blur-xl rounded-2xl p-3.5 shadow-2xl flex items-start gap-3 ${toastStyles}`}>
            <div className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
              <Bell className="w-4 h-4" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-extrabold">{toast.title}</div>
              <div className="text-[11px] opacity-90 mt-0.5 leading-relaxed">{toast.body}</div>
            </div>
            <button onClick={() => setToast(null)} className="p-1 opacity-70 hover:opacity-100">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Top Bar */}
      <header className="sticky top-0 z-20 bg-[#05070A]/90 backdrop-blur-xl border-b border-white/5 px-4 py-3 safe-top">
        <div className="max-w-md mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img
              src="./texora-logo.png"
              alt="Texora"
              className="w-9 h-9 rounded-xl border border-emerald-400/25 bg-[#0C1118] p-1 object-contain"
            />
            <div>
              <div className="text-sm font-extrabold text-white leading-tight flex items-center gap-1.5">
                <span>{creator?.full_name || 'تكسورا'}</span>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" title="تحديث مباشر" />
              </div>
              <div dir="ltr" className="text-[11px] text-slate-400 font-mono leading-tight text-right">
                +{creator?.phone}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleRefresh}
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 transition"
              title="تحديث البيانات"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-emerald-400' : ''}`} />
            </button>
            <button
              onClick={handleLogout}
              className="p-2 rounded-xl bg-white/5 hover:bg-red-500/15 border border-white/10 hover:border-red-400/30 text-slate-300 hover:text-red-300 transition"
              title="تسجيل الخروج"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-md w-full mx-auto px-4 pt-5 space-y-5">
        {activeTab === 'home' && creator && (
          <div className="space-y-4 animate-fade-in-up">
            {/* Promo Code Card */}
            <div className="bg-gradient-to-l from-emerald-500/15 via-[#0C1118] to-[#0C1118] border border-emerald-400/25 rounded-3xl p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] text-emerald-300/90 font-semibold">الكود الترويجي الخاص بك</p>
                <p dir="ltr" className="text-xl font-mono font-extrabold text-white mt-0.5 tracking-wider text-right">
                  {creator.promo_code}
                </p>
              </div>
              <button
                onClick={copyPromoCode}
                className="px-3.5 py-2 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-[#04120d] font-bold text-xs flex items-center gap-1.5 transition"
              >
                {copiedCode ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedCode ? 'تم النسخ' : 'نسخ الكود'}</span>
              </button>
            </div>

            {/* 4 Core KPI Cards */}
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-[#0C1118] border border-emerald-400/30 rounded-3xl p-4">
                <div className="w-9 h-9 rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center mb-3">
                  <Wallet className="w-5 h-5" />
                </div>
                <p className="text-xs text-slate-400 font-semibold">الرصيد الحالي</p>
                <p className="text-xl font-extrabold text-emerald-400 mt-1">
                  {formatEgp(creator.available_balance)} <span className="text-xs font-bold">ج.م</span>
                </p>
                <p className="text-[10px] text-emerald-300/70 mt-1">جاهز للسحب الآن</p>
              </div>

              <div className="bg-[#0C1118] border border-amber-400/25 rounded-3xl p-4">
                <div className="w-9 h-9 rounded-2xl bg-amber-500/15 text-amber-400 flex items-center justify-center mb-3">
                  <Lock className="w-5 h-5" />
                </div>
                <p className="text-xs text-slate-400 font-semibold">الرصيد المجمد</p>
                <p className="text-xl font-extrabold text-amber-300 mt-1">
                  {formatEgp(creator.frozen_balance)} <span className="text-xs font-bold">ج.م</span>
                </p>
                <p className="text-[10px] text-amber-200/70 mt-1">لحد ما البيعة تتم</p>
              </div>

              <div className="bg-[#0C1118] border border-white/10 rounded-3xl p-4">
                <div className="w-9 h-9 rounded-2xl bg-cyan-500/15 text-cyan-400 flex items-center justify-center mb-3">
                  <Users className="w-5 h-5" />
                </div>
                <p className="text-xs text-slate-400 font-semibold">دخلوا من الكود</p>
                <p className="text-2xl font-extrabold text-white mt-1">{creator.visitors_count}</p>
                <p className="text-[10px] text-slate-500 mt-1">إجمالي الزيارات</p>
              </div>

              <div className="bg-[#0C1118] border border-white/10 rounded-3xl p-4">
                <div className="w-9 h-9 rounded-2xl bg-violet-500/15 text-violet-400 flex items-center justify-center mb-3">
                  <ShoppingBag className="w-5 h-5" />
                </div>
                <p className="text-xs text-slate-400 font-semibold">عملوا طلبات</p>
                <p className="text-2xl font-extrabold text-white mt-1">{creator.orders_count}</p>
                <p className="text-[10px] text-slate-500 mt-1">عملاء طلبوا مشاريع</p>
              </div>
            </div>

            {/* Info Banner */}
            <div className="bg-white/[0.03] border border-white/8 rounded-2xl p-3.5 text-xs text-slate-300 leading-relaxed">
              💡 كل مشروع ناجح بتاخد عليه عمولة من <span className="text-emerald-300 font-bold">300 إلى 1000 ج.م</span> يحددها الأدمن، بتنزل في <span className="text-amber-300 font-bold">الرصيد المجمد</span> وبمجرد تسليم المشروع واستلام باقي المبلغ تتحول تلقائياً لمحفظتك.
            </div>

            {/* Recent Commissions */}
            <section className="space-y-2.5">
              <h2 className="text-sm font-extrabold text-white px-1">أرباح المشاريع المسجلة</h2>
              {commissions.length === 0 ? (
                <div className="bg-[#0C1118] border border-white/5 rounded-3xl p-6 text-center text-xs text-slate-500">
                  لا توجد عمولات مشاريع مسجلة حتى الآن.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {commissions.map((c) => {
                    const isFrozen = c.status === 'frozen';
                    const isReleased = c.status === 'released';
                    return (
                      <div
                        key={c.id}
                        className="bg-[#0C1118] border border-white/10 rounded-2xl p-4 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-white truncate">{c.project_name}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">{formatDate(c.created_at)}</div>
                        </div>
                        <div className="text-left shrink-0">
                          <div className="text-sm font-extrabold text-white">{formatEgp(c.amount)} ج.م</div>
                          <span
                            className={`inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              isReleased
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/25'
                                : isFrozen
                                ? 'bg-amber-500/15 text-amber-300 border border-amber-400/25'
                                : 'bg-red-500/15 text-red-300 border border-red-400/25'
                            }`}
                          >
                            {isReleased ? 'تم التحرير' : isFrozen ? 'مجمد' : 'ملغي'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === 'wallet' && creator && (
          <div className="space-y-5 animate-fade-in-up">
            {/* Clean Balance Hero Card + Withdraw Button */}
            <div className="bg-gradient-to-bl from-emerald-500/20 via-[#0C1118] to-[#0C1118] border border-emerald-400/30 rounded-3xl p-6 text-center">
              <p className="text-xs text-emerald-200/90 font-semibold">الرصيد المتاح للسحب</p>
              <div className="text-4xl font-extrabold text-white mt-2">
                {formatEgp(creator.available_balance)}{' '}
                <span className="text-lg font-bold text-emerald-400">ج.م</span>
              </div>

              <div className="mt-4 pt-4 border-t border-white/10 grid grid-cols-2 gap-3 text-xs">
                <div className="bg-white/[0.03] rounded-2xl py-2.5 px-3">
                  <div className="text-slate-400">الرصيد المجمد</div>
                  <div className="text-sm font-extrabold text-amber-300 mt-0.5">
                    {formatEgp(creator.frozen_balance)} ج.م
                  </div>
                </div>
                <div className="bg-white/[0.03] rounded-2xl py-2.5 px-3">
                  <div className="text-slate-400">إجمالي المسحوب</div>
                  <div className="text-sm font-extrabold text-slate-100 mt-0.5">
                    {formatEgp(creator.total_withdrawn)} ج.م
                  </div>
                </div>
              </div>

              <button
                onClick={openWithdrawModal}
                className="mt-5 w-full bg-gradient-to-l from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-[#04120d] font-extrabold rounded-2xl py-3.5 text-sm transition flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/25"
              >
                <ArrowUpRight className="w-5 h-5" />
                <span>سحب الأرباح</span>
              </button>
            </div>

            {/* Withdrawals History */}
            <section className="space-y-2.5">
              <h2 className="text-sm font-extrabold text-white px-1">سجل طلبات السحب</h2>
              {withdrawals.length === 0 ? (
                <div className="bg-[#0C1118] border border-white/5 rounded-3xl p-8 text-center text-xs text-slate-500">
                  لا توجد طلبات سحب سابقة.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {withdrawals.map((w) => {
                    const statusBadge =
                      w.status === 'paid'
                        ? {
                            label: 'تم التحويل',
                            cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25',
                            icon: <CheckCircle2 className="w-3 h-3" />,
                          }
                        : w.status === 'rejected'
                        ? {
                            label: 'مرفوض (مُسترد)',
                            cls: 'bg-red-500/15 text-red-300 border-red-400/25',
                            icon: <XCircle className="w-3 h-3" />,
                          }
                        : {
                            label: 'قيد المراجعة',
                            cls: 'bg-amber-500/15 text-amber-300 border-amber-400/25',
                            icon: <Clock className="w-3 h-3" />,
                          };
                    return (
                      <div
                        key={w.id}
                        className="bg-[#0C1118] border border-white/10 rounded-2xl p-4 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-white">
                            {METHOD_LABEL[w.method] || w.method}
                          </div>
                          <div dir="ltr" className="text-xs font-mono text-slate-400 truncate text-right mt-0.5">
                            {w.payout_number}
                          </div>
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            {w.request_code} • {formatDate(w.created_at)}
                          </div>
                        </div>
                        <div className="text-left shrink-0">
                          <div className="text-sm font-extrabold text-white">{formatEgp(w.amount)} ج.م</div>
                          <span
                            className={`inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${statusBadge.cls}`}
                          >
                            {statusBadge.icon}
                            <span>{statusBadge.label}</span>
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      {/* Withdraw Bottom Sheet Modal */}
      {withdrawModalOpen && creator && (
        <div
          className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm flex items-end justify-center p-0 sm:p-4 sm:items-center"
          onClick={() => setWithdrawModalOpen(false)}
        >
          <div
            className="w-full max-w-md bg-[#0C1118] border border-white/15 rounded-t-3xl sm:rounded-3xl p-5 safe-bottom shadow-2xl space-y-4 animate-fade-in-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-white">طلب سحب أرباح</h3>
                <p className="text-[11px] text-emerald-400 font-semibold mt-0.5">
                  المتاح للسحب: {formatEgp(creator.available_balance)} ج.م
                </p>
              </div>
              <button
                onClick={() => setWithdrawModalOpen(false)}
                className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleWithdrawSubmit} className="space-y-4">
              {/* Method Selector */}
              <div>
                <p className="text-xs font-semibold text-slate-400 mb-2">اختر وسيلة السحب</p>
                <div className="grid grid-cols-2 gap-2.5">
                  {WITHDRAWAL_METHODS.map((item) => {
                    const active = method === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setMethod(item.id);
                          setWithdrawError(null);
                        }}
                        className={`p-3 rounded-2xl border text-xs font-extrabold transition text-center ${
                          active
                            ? `bg-gradient-to-l ${item.accent} shadow-md`
                            : 'bg-[#05070A] border-white/10 text-slate-400 hover:border-white/20'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Payout Number */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  {method === 'instapay' ? 'عنوان / رقم إنستا باي' : `رقم محفظة ${selectedMethodObj.label}`}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={payoutNumber}
                  onChange={(e) => setPayoutNumber(e.target.value)}
                  placeholder={selectedMethodObj.placeholder}
                  className="w-full bg-[#05070A] border border-white/15 focus:border-emerald-400 rounded-2xl px-4 py-3 text-sm text-white placeholder-slate-500 outline-none text-left font-mono"
                />
                <p className="text-[10px] text-slate-500 mt-1">{selectedMethodObj.hint}</p>
              </div>

              {/* Amount */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-300">المبلغ المطلوب (ج.م)</label>
                  <button
                    type="button"
                    onClick={() => setAmountInput(String(creator.available_balance || 0))}
                    className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300"
                  >
                    سحب الكل ({formatEgp(creator.available_balance)})
                  </button>
                </div>
                <input
                  type="number"
                  step="any"
                  min="1"
                  dir="ltr"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="مثال: 500"
                  className="w-full bg-[#05070A] border border-white/15 focus:border-emerald-400 rounded-2xl px-4 py-3 text-sm text-white placeholder-slate-500 outline-none text-left font-bold"
                />
              </div>

              {withdrawError && (
                <div className="flex items-start gap-2 bg-red-500/10 border border-red-400/30 text-red-200 rounded-2xl p-3 text-xs leading-relaxed">
                  <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                  <span>{withdrawError}</span>
                </div>
              )}

              {withdrawSuccess && (
                <div className="flex items-start gap-2 bg-emerald-500/10 border border-emerald-400/30 text-emerald-200 rounded-2xl p-3 text-xs leading-relaxed">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                  <span>{withdrawSuccess}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submittingWithdraw || Number(creator.available_balance) <= 0}
                className="w-full bg-gradient-to-l from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 disabled:opacity-50 text-[#04120d] font-extrabold rounded-2xl py-3.5 text-sm transition flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20"
              >
                {submittingWithdraw ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جاري إرسال طلب السحب...</span>
                  </>
                ) : (
                  <>
                    <ArrowUpRight className="w-4 h-4" />
                    <span>تأكيد طلب السحب</span>
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Bottom Navigation Bar (قسمين فقط: الرئيسية و المحفظة) */}
      <nav className="fixed bottom-0 inset-x-0 z-30 bg-[#0A0F16]/95 backdrop-blur-xl border-t border-white/10 safe-bottom">
        <div className="max-w-md mx-auto grid grid-cols-2 px-4 pt-2 gap-2">
          <button
            onClick={() => setActiveTab('home')}
            className={`flex flex-col items-center justify-center py-2 rounded-2xl transition ${
              activeTab === 'home' ? 'bg-emerald-500/15 text-emerald-400' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Home className="w-5 h-5" />
            <span className="text-xs font-bold mt-1">الرئيسية</span>
          </button>

          <button
            onClick={() => setActiveTab('wallet')}
            className={`flex flex-col items-center justify-center py-2 rounded-2xl transition ${
              activeTab === 'wallet' ? 'bg-emerald-500/15 text-emerald-400' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Wallet className="w-5 h-5" />
            <span className="text-xs font-bold mt-1">المحفظة</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
