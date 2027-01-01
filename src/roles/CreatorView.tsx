import React, { useState } from 'react';
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Home,
  Loader2,
  Lock,
  Share2,
  ShoppingBag,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import {
  CreatorCommission,
  CreatorProfile,
  CreatorWithdrawal,
  WithdrawalMethod,
  requestCreatorWithdrawal,
} from '../supabase';
import { formatDateAr, formatEgp } from '../api';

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
    placeholder: 'username@instapay أو 010xxxxxxxx',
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

export function CreatorView({
  token,
  creator,
  commissions,
  withdrawals,
  onRefresh,
  onNotify,
}: {
  token: string;
  creator: CreatorProfile;
  commissions: CreatorCommission[];
  withdrawals: CreatorWithdrawal[];
  onRefresh: () => Promise<void>;
  onNotify: (n: { title: string; body: string; tone: 'success' | 'error' | 'info' | 'warning' }) => void;
}) {
  const [activeTab, setActiveTab] = useState<'home' | 'wallet'>('home');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const [withdrawModalOpen, setWithdrawModalOpen] = useState(false);
  const [method, setMethod] = useState<WithdrawalMethod>('vodafone_cash');
  const [payoutNumber, setPayoutNumber] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [submittingWithdraw, setSubmittingWithdraw] = useState(false);

  const referralLink = `https://txoraa.com/?ref=${creator.promo_code}`;
  const selectedMethodObj = WITHDRAWAL_METHODS.find((m) => m.id === method) || WITHDRAWAL_METHODS[0];

  const copyText = async (txt: string, type: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(txt);
      if (type === 'code') {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 1800);
      } else {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 1800);
      }
    } catch {
      // ignore
    }
  };

  const handleWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setWithdrawError(null);
    const amount = Number(amountInput);
    const available = Number(creator.available_balance || 0);
    const cleanedNumber = payoutNumber.trim();

    if (!Number.isFinite(amount) || amount <= 0) {
      setWithdrawError('من فضلك أدخل مبلغاً صحيحاً أكبر من صفر.');
      return;
    }
    if (amount > available) {
      setWithdrawError(`رصيدك المتاح (${formatEgp(available)} ج.م) غير كافٍ لسحب ${formatEgp(amount)} ج.م.`);
      return;
    }
    if (method === 'instapay') {
      if (cleanedNumber.length < 5) {
        setWithdrawError('أدخل عنوان إنستا باي أو الرقم المربوط بالحساب.');
        return;
      }
    } else if (!/^01[0125]\d{8}$/.test(cleanedNumber.replace(/\D/g, ''))) {
      setWithdrawError('أدخل رقم محفظة مصري صحيح (11 رقم يبدأ بـ 01).');
      return;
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
      setWithdrawError(res.message || 'تعذر تنفيذ طلب السحب.');
      return;
    }

    setAmountInput('');
    setPayoutNumber('');
    setWithdrawModalOpen(false);
    onNotify({
      tone: 'success',
      title: 'تم إرسال طلب السحب للإدارة',
      body: `طلب ${res.withdrawal?.request_code || ''} بمبلغ ${formatEgp(amount)} ج.م وصل للمدير على واتساب.`,
    });
    await onRefresh();
  };

  return (
    <>
      <main className="flex-1 max-w-md w-full mx-auto px-4 pt-5 space-y-5 pb-24">
        {activeTab === 'home' && (
          <div className="space-y-4 animate-fade-in-up">
            {/* Promo Code + Ready Share Link Card */}
            <div className="bg-gradient-to-l from-emerald-500/15 via-[#0C1118] to-[#0C1118] border border-emerald-400/25 rounded-3xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] text-emerald-300/90 font-semibold">الكود الترويجي الخاص بك</p>
                  <p dir="ltr" className="text-xl font-mono font-extrabold text-white mt-0.5 tracking-wider text-right">
                    {creator.promo_code}
                  </p>
                </div>
                <button
                  onClick={() => copyText(creator.promo_code, 'code')}
                  className="px-3.5 py-2 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-[#04120d] font-bold text-xs flex items-center gap-1.5 transition"
                >
                  {copiedCode ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedCode ? 'تم النسخ' : 'نسخ الكود'}</span>
                </button>
              </div>
              <div className="flex items-center gap-2 pt-2 border-t border-white/10">
                <span dir="ltr" className="flex-1 truncate text-[11px] font-mono text-slate-300 text-left">
                  {referralLink}
                </span>
                <button
                  onClick={() => copyText(referralLink, 'link')}
                  className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-[11px] font-bold text-emerald-200 flex items-center gap-1 shrink-0"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? 'نُسخ!' : 'مشاركة'}</span>
                </button>
              </div>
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

            <div className="bg-white/[0.03] border border-white/8 rounded-2xl p-3.5 text-xs text-slate-300 leading-relaxed">
              💡 كل مشروع ناجح بتاخد عليه عمولة من <span className="text-emerald-300 font-bold">300 إلى 1000 ج.م</span> يحددها الأدمن، بتنزل في <span className="text-amber-300 font-bold">الرصيد المجمد</span> وبمجرد تسليم المشروع تتحول تلقائياً لمحفظتك.
            </div>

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
                          <div className="text-[11px] text-slate-500 mt-0.5">{formatDateAr(c.created_at)}</div>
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

        {activeTab === 'wallet' && (
          <div className="space-y-5 animate-fade-in-up">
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
                onClick={() => {
                  setWithdrawError(null);
                  setWithdrawModalOpen(true);
                }}
                className="mt-5 w-full bg-gradient-to-l from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-[#04120d] font-extrabold rounded-2xl py-3.5 text-sm transition flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/25"
              >
                <ArrowUpRight className="w-5 h-5" />
                <span>سحب الأرباح</span>
              </button>
            </div>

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
                        ? { label: 'تم التحويل', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25', icon: <CheckCircle2 className="w-3 h-3" /> }
                        : w.status === 'rejected'
                        ? { label: 'مرفوض (مُسترد)', cls: 'bg-red-500/15 text-red-300 border-red-400/25', icon: <XCircle className="w-3 h-3" /> }
                        : { label: 'قيد المراجعة', cls: 'bg-amber-500/15 text-amber-300 border-amber-400/25', icon: <Clock className="w-3 h-3" /> };
                    return (
                      <div key={w.id} className="bg-[#0C1118] border border-white/10 rounded-2xl p-4 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-white">{METHOD_LABEL[w.method] || w.method}</div>
                          <div dir="ltr" className="text-xs font-mono text-slate-400 truncate text-right mt-0.5">{w.payout_number}</div>
                          <div className="text-[10px] text-slate-500 mt-0.5">{w.request_code} • {formatDateAr(w.created_at)}</div>
                        </div>
                        <div className="text-left shrink-0">
                          <div className="text-sm font-extrabold text-white">{formatEgp(w.amount)} ج.م</div>
                          <span className={`inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${statusBadge.cls}`}>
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

      {withdrawModalOpen && (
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
              <button onClick={() => setWithdrawModalOpen(false)} className="p-2 rounded-xl bg-white/5 text-slate-300">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleWithdrawSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-2.5">
                {WITHDRAWAL_METHODS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setMethod(item.id);
                      setWithdrawError(null);
                    }}
                    className={`p-3 rounded-2xl border text-xs font-extrabold transition text-center ${
                      method === item.id
                        ? `bg-gradient-to-l ${item.accent} shadow-md`
                        : 'bg-[#05070A] border-white/10 text-slate-400'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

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
                  className="w-full bg-[#05070A] border border-white/15 focus:border-emerald-400 rounded-2xl px-4 py-3 text-sm text-white outline-none text-left font-mono"
                />
                <p className="text-[10px] text-slate-500 mt-1">{selectedMethodObj.hint}</p>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-300">المبلغ المطلوب (ج.م)</label>
                  <button
                    type="button"
                    onClick={() => setAmountInput(String(creator.available_balance || 0))}
                    className="text-[11px] font-bold text-emerald-400"
                  >
                    سحب الكل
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
                  className="w-full bg-[#05070A] border border-white/15 focus:border-emerald-400 rounded-2xl px-4 py-3 text-sm text-white outline-none text-left font-bold"
                />
              </div>

              {withdrawError && (
                <div className="bg-red-500/10 border border-red-400/30 text-red-200 rounded-2xl p-3 text-xs">
                  {withdrawError}
                </div>
              )}

              <button
                type="submit"
                disabled={submittingWithdraw || Number(creator.available_balance) <= 0}
                className="w-full bg-gradient-to-l from-emerald-500 to-teal-500 disabled:opacity-50 text-[#04120d] font-extrabold rounded-2xl py-3.5 text-sm flex items-center justify-center gap-2"
              >
                {submittingWithdraw ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowUpRight className="w-4 h-4" />}
                <span>تأكيد طلب السحب</span>
              </button>
            </form>
          </div>
        </div>
      )}

      <nav className="fixed bottom-0 inset-x-0 z-30 bg-[#0A0F16]/95 backdrop-blur-xl border-t border-white/10 safe-bottom">
        <div className="max-w-md mx-auto grid grid-cols-2 px-4 pt-2 gap-2">
          <button
            onClick={() => setActiveTab('home')}
            className={`flex flex-col items-center justify-center py-2 rounded-2xl transition ${
              activeTab === 'home' ? 'bg-emerald-500/15 text-emerald-400' : 'text-slate-400'
            }`}
          >
            <Home className="w-5 h-5" />
            <span className="text-xs font-bold mt-1">الرئيسية</span>
          </button>
          <button
            onClick={() => setActiveTab('wallet')}
            className={`flex flex-col items-center justify-center py-2 rounded-2xl transition ${
              activeTab === 'wallet' ? 'bg-emerald-500/15 text-emerald-400' : 'text-slate-400'
            }`}
          >
            <Wallet className="w-5 h-5" />
            <span className="text-xs font-bold mt-1">المحفظة</span>
          </button>
        </div>
      </nav>
    </>
  );
}
