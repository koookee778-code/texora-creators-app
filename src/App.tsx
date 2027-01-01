import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  MessageCircle,
  Phone,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { SARAH_WHATSAPP_NUMBER } from './supabase';
import {
  AppRole,
  ROLE_META,
  UnifiedLoginResult,
  cleanTokenInput,
  loginTexoraUnified,
} from './api';
import {
  checkNotificationPermissionStatus,
  clearTokenFromNativePrefs,
  loadTokenFromNativePrefs,
  requestRealNotificationPermission,
  saveTokenToNativePrefs,
  sendSystemNotification,
} from './notifications';
import { CreatorView } from './roles/CreatorView';
import { AdminView } from './roles/AdminView';
import { ProgrammerView } from './roles/ProgrammerView';
import { CustomerServiceView } from './roles/CustomerServiceView';

const AUTO_POLL_MS = 5000;

interface ToastAlert {
  id: string;
  title: string;
  body: string;
  tone: 'success' | 'warning' | 'info' | 'error';
}

export default function App() {
  const [stage, setStage] = useState<'splash' | 'auth' | 'welcome' | 'main'>('splash');
  const [token, setToken] = useState<string>('');
  const [tokenInput, setTokenInput] = useState<string>('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  const [session, setSession] = useState<UnifiedLoginResult | null>(null);
  const [notifPermission, setNotifPermission] = useState<'granted' | 'denied' | 'prompt'>('prompt');
  const [toast, setToast] = useState<ToastAlert | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const prevCreatorRef = useRef<any>(null);

  const pushToast = useCallback((alert: Omit<ToastAlert, 'id'>) => {
    const id = `${Date.now()}_${Math.random()}`;
    setToast({ id, ...alert });
    void sendSystemNotification({ title: alert.title, body: alert.body });
    try {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(120);
    } catch {}
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, 5200);
  }, []);

  const loadAccount = useCallback(
    async (rawToken: string, opts?: { showWelcome?: boolean; silent?: boolean }) => {
      const clean = cleanTokenInput(rawToken);
      const res = await loginTexoraUnified(clean);
      if (!res.ok || !res.role) return res;

      // Detect live changes for content creators
      if (opts?.silent && res.role === 'content_creator' && res.creator_data?.creator) {
        const next = res.creator_data.creator;
        const prev = prevCreatorRef.current;
        if (prev) {
          if (Number(next.available_balance) > Number(prev.available_balance)) {
            pushToast({
              tone: 'success',
              title: 'تم إضافة رصيد متاح للسحب',
              body: `زاد رصيدك المتاح بمبلغ ${Number(next.available_balance) - Number(prev.available_balance)} ج.م.`,
            });
          } else if (Number(next.frozen_balance) > Number(prev.frozen_balance)) {
            pushToast({
              tone: 'warning',
              title: 'ربح جديد في الرصيد المجمد',
              body: `تمت إضافة ${Number(next.frozen_balance) - Number(prev.frozen_balance)} ج.م للرصيد المجمد.`,
            });
          }
        }
        prevCreatorRef.current = next;
      } else if (res.role === 'content_creator' && res.creator_data?.creator) {
        prevCreatorRef.current = res.creator_data.creator;
      }

      setSession(res);
      setToken(clean);
      void saveTokenToNativePrefs(clean);
      if (!opts?.silent) setStage(opts?.showWelcome ? 'welcome' : 'main');
      return res;
    },
    [pushToast]
  );

  // Boot sequence: Splash -> auto-login from saved token
  useEffect(() => {
    let cancelled = false;
    const boot = async () => {
      const [savedRaw, perm] = await Promise.all([
        loadTokenFromNativePrefs(),
        checkNotificationPermissionStatus(),
      ]);
      if (!cancelled) setNotifPermission(perm);

      const savedToken = cleanTokenInput(savedRaw);
      const minSplash = new Promise((r) => setTimeout(r, 1500));

      if (savedToken) {
        const [res] = await Promise.all([
          loadAccount(savedToken, { showWelcome: true }),
          minSplash,
        ]);
        if (cancelled) return;
        if (!res.ok) {
          await clearTokenFromNativePrefs();
          setAuthError(res.message || 'انتهت صلاحية التوكن، أدخله مرة أخرى.');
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

  // Live auto-polling every 5s inside main dashboard
  useEffect(() => {
    if (stage !== 'main' || !token) return;
    const interval = window.setInterval(() => {
      void loadAccount(token, { silent: true });
    }, AUTO_POLL_MS);
    return () => window.clearInterval(interval);
  }, [stage, token, loadAccount]);

  const handleEnableNotifications = async () => {
    const result = await requestRealNotificationPermission();
    setNotifPermission(result);
    if (result === 'granted') {
      void sendSystemNotification({
        title: 'تم تفعيل إشعارات تكسورا',
        body: 'الإشعارات الفورية مفعّلة بنجاح حتى والتطبيق مغلق.',
      });
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const cleaned = cleanTokenInput(tokenInput);
    if (!cleaned || cleaned.length < 12) {
      setAuthError('أدخل التوكن الخاص بك (tx_cr_ / tx_dev_ / tx_cs_ / tx_adm_).');
      return;
    }
    setLoading(true);
    const res = await loadAccount(cleaned, { showWelcome: true });
    setLoading(false);
    if (!res.ok) {
      setAuthError(res.message || 'التوكن غير صحيح. تواصل مع الوكيل سارة.');
      return;
    }
    const perm = await requestRealNotificationPermission();
    setNotifPermission(perm);
    if (perm === 'granted') {
      void sendSystemNotification({
        title: 'أهلاً بك في تكسورا',
        body: 'الإشعارات الفورية مفعّلة بنجاح!',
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
    setToken('');
    setTokenInput('');
    setSession(null);
    setAuthError(null);
    setStage('auth');
  };

  const sarahWhatsAppLink = `https://wa.me/${SARAH_WHATSAPP_NUMBER}?text=${encodeURIComponent(
    'مرحباً سارة، محتاج توكن تطبيق تكسورا الخاص بي.'
  )}`;

  // 1) SPLASH SCREEN
  if (stage === 'splash') {
    return (
      <div className="min-h-screen bg-[#05070A] flex flex-col items-center justify-center relative overflow-hidden px-6">
        <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-emerald-500/15 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-72 h-72 rounded-full bg-amber-500/10 blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col items-center text-center animate-fade-in-up">
          <div className="w-28 h-28 rounded-3xl bg-[#0C1118] border border-emerald-400/25 shadow-[0_0_50px_rgba(16,185,129,0.22)] flex items-center justify-center p-4 animate-float-slow">
            <img src="./texora-logo.png" alt="Texora" className="w-full h-full object-contain rounded-2xl" />
          </div>
          <h1 className="mt-6 text-3xl font-extrabold tracking-tight bg-gradient-to-l from-white via-emerald-100 to-amber-300 bg-clip-text text-transparent">
            تكسورا
          </h1>
          <p className="mt-1.5 text-sm text-slate-400 font-medium">المنظومة الذكية الموحدة للفريق</p>
          <div className="mt-8 flex items-center gap-2 text-xs text-emerald-400/90">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>جاري تشغيل نسختك...</span>
          </div>
        </div>
      </div>
    );
  }

  // 2) SINGLE TOKEN AUTH SCREEN (Auto-detects role!)
  if (stage === 'auth') {
    return (
      <div className="min-h-screen bg-[#05070A] flex flex-col justify-center px-5 py-10 safe-top safe-bottom relative overflow-hidden">
        <div className="absolute top-0 right-0 w-72 h-72 rounded-full bg-emerald-500/12 blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-72 h-72 rounded-full bg-amber-500/10 blur-3xl pointer-events-none" />
        <div className="relative z-10 max-w-md w-full mx-auto animate-fade-in-up">
          <div className="flex flex-col items-center text-center mb-6">
            <div className="w-20 h-20 rounded-2xl bg-[#0C1118] border border-emerald-400/25 p-3 flex items-center justify-center">
              <img src="./texora-logo.png" alt="Texora" className="w-full h-full object-contain rounded-xl" />
            </div>
            <h1 className="mt-4 text-2xl font-extrabold text-white">دخول منظومة تكسورا</h1>
            <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
              أدخل التوكن الخاص بك وسيفتح التطبيق تلقائياً النسخة المخصصة لدورك (مدير • مبرمج • خدمة عملاء • صانع محتوى).
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5 text-[10px] font-bold">
              <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-400/25">مدير</span>
              <span className="px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-400/25">مبرمج</span>
              <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-400/25">خدمة عملاء</span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">صانع محتوى</span>
            </div>
          </div>

          <form onSubmit={handleLoginSubmit} className="bg-[#0C1118] border border-white/10 rounded-3xl p-5 shadow-2xl space-y-4">
            <div>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-300 mb-2">
                <KeyRound className="w-4 h-4 text-emerald-400" />
                <span>توكن الدخول الخاص بك</span>
              </label>
              <input
                type="text"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                dir="ltr"
                placeholder="tx_cr_ / tx_dev_ / tx_cs_ / tx_adm_..."
                className="w-full bg-[#05070A] border border-white/15 focus:border-emerald-400 rounded-2xl px-4 py-3.5 text-sm text-white placeholder-slate-500 outline-none font-mono text-left"
                autoComplete="off"
                autoCapitalize="none"
              />
            </div>

            {authError && (
              <div className="flex items-start gap-2 bg-red-500/10 border border-red-400/30 text-red-200 rounded-2xl p-3 text-xs">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                <span>{authError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-gradient-to-l from-emerald-500 to-teal-500 disabled:opacity-60 text-[#04120d] font-extrabold rounded-2xl py-3.5 text-sm flex items-center justify-center gap-2"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              <span>{loading ? 'جاري كشف نسختك...' : 'دخول إلى نسختي'}</span>
            </button>

            <a
              href={sarahWhatsAppLink}
              target="_blank"
              rel="noreferrer"
              className="w-full bg-white/5 hover:bg-white/10 border border-white/10 text-emerald-300 font-bold rounded-2xl py-3 text-xs flex items-center justify-center gap-2"
            >
              <MessageCircle className="w-4 h-4" />
              <span>اطلب التوكن من سارة على واتساب</span>
            </a>
          </form>

          <p className="mt-5 text-center text-[11px] text-slate-500 flex items-center justify-center gap-1.5">
            <Lock className="w-3.5 h-3.5" />
            <span>كل نسخة معزولة ومحمية بتوكن خاص بصاحبها فقط</span>
          </p>
        </div>
      </div>
    );
  }

  const role: AppRole = session?.role || 'content_creator';
  const meta = ROLE_META[role];

  // 3) WELCOME SCREEN (Role-aware)
  if (stage === 'welcome' && session?.profile) {
    return (
      <div className="min-h-screen bg-[#05070A] flex flex-col justify-center px-5 py-10 safe-top safe-bottom relative overflow-hidden">
        <div className="relative z-10 max-w-md w-full mx-auto text-center animate-fade-in-up">
          <div className="w-20 h-20 mx-auto rounded-2xl bg-[#0C1118] border border-white/15 p-3">
            <img src="./texora-logo.png" alt="Texora" className="w-full h-full object-contain rounded-xl" />
          </div>

          <div className={`inline-flex items-center gap-1.5 mt-5 px-3 py-1 rounded-full border text-xs font-bold ${meta.badgeCls}`}>
            <Sparkles className="w-3.5 h-3.5" />
            <span>نسخة: {meta.labelAr}</span>
          </div>

          <h1 className="mt-3 text-2xl font-extrabold text-white">أهلاً بك يا {session.profile.full_name}</h1>
          <p className="mt-1 text-sm text-slate-400">{meta.subtitleAr}</p>

          <div className="mt-6 bg-[#0C1118] border border-white/10 rounded-3xl p-5 text-right space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400 flex items-center gap-1.5"><UserCheck className="w-4 h-4 text-emerald-400" /> الاسم</span>
              <span className="font-bold text-white">{session.profile.full_name}</span>
            </div>
            <div className="h-px bg-white/5" />
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400 flex items-center gap-1.5"><Phone className="w-4 h-4 text-emerald-400" /> الرقم</span>
              <span dir="ltr" className="font-mono font-bold text-slate-200">+{session.profile.phone}</span>
            </div>
          </div>

          <div className="mt-4 bg-[#0C1118] border border-white/10 rounded-2xl p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-right">
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${notifPermission === 'granted' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-300'}`}>
                <Bell className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-bold text-white">
                  {notifPermission === 'granted' ? 'الإشعارات مفعّلة' : 'السماح بإرسال الإشعارات'}
                </div>
                <div className="text-[10px] text-slate-400">تنبيهات فورية حتى والتطبيق مغلق</div>
              </div>
            </div>
            {notifPermission !== 'granted' && (
              <button onClick={handleEnableNotifications} className="px-3 py-1.5 rounded-xl bg-amber-400 text-slate-950 font-extrabold text-[11px]">
                تفعيل
              </button>
            )}
          </div>

          <button
            onClick={() => setStage('main')}
            className={`mt-5 w-full bg-gradient-to-l ${meta.accentGradient} text-slate-950 font-extrabold rounded-2xl py-3.5 text-sm flex items-center justify-center gap-2 shadow-lg`}
          >
            <span>فتح لوحة {meta.labelAr}</span>
            <ArrowUpRight className="w-4 h-4" />
          </button>

          <button onClick={handleLogout} className="mt-3 text-xs text-slate-500 hover:text-slate-300">
            تسجيل الخروج وتبديل التوكن
          </button>
        </div>
      </div>
    );
  }

  // 4) MAIN ROLE-BASED WORKSPACE
  const toastStyles =
    toast?.tone === 'success'
      ? 'bg-emerald-950/95 border-emerald-400/45 text-emerald-100'
      : toast?.tone === 'warning'
      ? 'bg-amber-950/95 border-amber-400/45 text-amber-100'
      : toast?.tone === 'error'
      ? 'bg-red-950/95 border-red-400/45 text-red-100'
      : 'bg-sky-950/95 border-sky-400/45 text-sky-100';

  return (
    <div className="min-h-screen bg-[#05070A] text-white flex flex-col">
      {toast && (
        <div className="fixed top-3 inset-x-4 z-50 max-w-md mx-auto animate-fade-in-up">
          <div className={`border backdrop-blur-xl rounded-2xl p-3.5 shadow-2xl flex items-start gap-3 ${toastStyles}`}>
            <Bell className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <div className="text-xs font-extrabold">{toast.title}</div>
              <div className="text-[11px] opacity-90 mt-0.5">{toast.body}</div>
            </div>
            <button onClick={() => setToast(null)} className="p-1 opacity-70">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <header className="sticky top-0 z-20 bg-[#05070A]/90 backdrop-blur-xl border-b border-white/5 px-4 py-3 safe-top">
        <div className="max-w-md mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img src="./texora-logo.png" alt="Texora" className="w-9 h-9 rounded-xl border border-white/15 bg-[#0C1118] p-1 object-contain" />
            <div>
              <div className="text-sm font-extrabold text-white leading-tight flex items-center gap-1.5">
                <span>{session?.profile?.full_name || 'تكسورا'}</span>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              </div>
              <span className={`inline-block mt-0.5 px-2 py-0 rounded-full border text-[9px] font-bold ${meta.badgeCls}`}>
                {meta.labelAr}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button onClick={handleRefresh} className="p-2 rounded-xl bg-white/5 border border-white/10 text-slate-200">
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-emerald-400' : ''}`} />
            </button>
            <button onClick={handleLogout} className="p-2 rounded-xl bg-white/5 border border-white/10 text-slate-300">
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {role === 'content_creator' && session?.creator_data && (
        <CreatorView
          token={token}
          creator={session.creator_data.creator}
          commissions={session.creator_data.commissions}
          withdrawals={session.creator_data.withdrawals}
          onRefresh={handleRefresh}
          onNotify={pushToast}
        />
      )}

      {role === 'admin' && session?.admin_data && (
        <AdminView
          token={token}
          data={session.admin_data}
          onRefresh={handleRefresh}
          onNotify={pushToast}
        />
      )}

      {role === 'programmer' && session?.programmer_data && (
        <ProgrammerView
          token={token}
          data={session.programmer_data}
          onRefresh={handleRefresh}
          onNotify={pushToast}
        />
      )}

      {role === 'customer_service' && session?.cs_data && (
        <CustomerServiceView data={session.cs_data} />
      )}
    </div>
  );
}
