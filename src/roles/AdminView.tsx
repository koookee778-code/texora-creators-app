import React, { useState } from 'react';
import {
  Ban,
  Briefcase,
  CheckCircle2,
  Coins,
  Crown,
  LayoutDashboard,
  Loader2,
  Plus,
  Shield,
  Trash2,
  Unlock,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import {
  AdminDashboardData,
  adminAddFrozenCommission,
  adminProcessWithdrawal,
  adminReleaseFrozenCommission,
  adminReviewApplication,
  adminUpdateReplyFilter,
  formatDateAr,
  formatEgp,
} from '../api';

export function AdminView({
  token,
  data,
  onRefresh,
  onNotify,
}: {
  token: string;
  data: AdminDashboardData;
  onRefresh: () => Promise<void>;
  onNotify: (n: { title: string; body: string; tone: 'success' | 'error' | 'info' | 'warning' }) => void;
}) {
  const [tab, setTab] = useState<'overview' | 'ops' | 'projects' | 'sarah'>('overview');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Quick commission form
  const [commCreatorId, setCommCreatorId] = useState<string>('');
  const [commProject, setCommProject] = useState('');
  const [commAmount, setCommAmount] = useState('500');

  // Sarah reply filter input
  const [filterPhone, setFilterPhone] = useState('');
  const [filterNote, setFilterNote] = useState('');

  const pendingWds = data.withdrawals.filter((w) => w.status === 'pending');
  const pendingApps = data.applications.filter((a) => a.status === 'pending_approval' || a.status === 'registered');
  const totalFrozen = data.creators.reduce((s, c) => s + Number(c.frozen_balance || 0), 0);
  const activeOrders = data.orders.filter((o) => o.status === 'in_progress');
  const pendingOrders = data.orders.filter((o) => (o.status || 'pending') === 'pending');

  const handleWithdrawal = async (code: string, action: 'paid' | 'rejected') => {
    setBusyId(code);
    const res = await adminProcessWithdrawal({ token, requestCode: code, action });
    setBusyId(null);
    onNotify({ tone: res.ok ? 'success' : 'error', title: action === 'paid' ? 'تأكيد التحويل' : 'رفض السحب', body: res.message });
    await onRefresh();
  };

  const handleAddCommission = async (e: React.FormEvent) => {
    e.preventDefault();
    const cid = commCreatorId || data.creators[0]?.id;
    const amt = Number(commAmount);
    if (!cid || !commProject.trim()) return;
    setBusyId('add_comm');
    const res = await adminAddFrozenCommission({ token, creatorId: cid, projectName: commProject.trim(), amount: amt });
    setBusyId(null);
    onNotify({ tone: res.ok ? 'success' : 'error', title: 'عمولة مجمدة', body: res.message });
    if (res.ok) {
      setCommProject('');
      setCommAmount('500');
      await onRefresh();
    }
  };

  const handleRelease = async (creatorId: string) => {
    setBusyId(`rel_${creatorId}`);
    const res = await adminReleaseFrozenCommission({ token, creatorId });
    setBusyId(null);
    onNotify({ tone: res.ok ? 'success' : 'error', title: 'تحرير عمولة', body: res.message });
    await onRefresh();
  };

  const handleAppDecision = async (code: string, decision: 'approved' | 'rejected') => {
    setBusyId(code);
    const res = await adminReviewApplication({ token, applicationCode: code, decision });
    setBusyId(null);
    onNotify({ tone: res.ok ? 'success' : 'error', title: decision === 'approved' ? 'قبول متقدم' : 'رفض متقدم', body: res.message });
    await onRefresh();
  };

  const updateFilter = async (next: AdminDashboardData['reply_filter']) => {
    setBusyId('filter');
    const res = await adminUpdateReplyFilter({ token, state: next });
    setBusyId(null);
    onNotify({ tone: res.ok ? 'success' : 'error', title: 'تحكم سارة', body: res.message });
    await onRefresh();
  };

  const addFilterNumber = async (list: 'blocked' | 'allowed') => {
    const clean = filterPhone.replace(/\D/g, '');
    if (clean.length < 8) return;
    const entry = { phone: clean, note: filterNote.trim() || undefined, addedAt: new Date().toISOString() };
    const next = {
      ...data.reply_filter,
      blocked_numbers: list === 'blocked'
        ? [...data.reply_filter.blocked_numbers.filter((x) => x.phone !== clean), entry]
        : data.reply_filter.blocked_numbers.filter((x) => x.phone !== clean),
      allowed_numbers: list === 'allowed'
        ? [...data.reply_filter.allowed_numbers.filter((x) => x.phone !== clean), entry]
        : data.reply_filter.allowed_numbers.filter((x) => x.phone !== clean),
    };
    setFilterPhone('');
    setFilterNote('');
    await updateFilter(next);
  };

  return (
    <>
      <main className="flex-1 max-w-md w-full mx-auto px-4 pt-5 space-y-4 pb-24">
        {tab === 'overview' && (
          <div className="space-y-4 animate-fade-in-up">
            <div className="bg-gradient-to-l from-amber-500/20 via-[#12100a] to-[#0C1118] border border-amber-400/35 rounded-3xl p-5">
              <div className="flex items-center gap-2 text-amber-300 text-xs font-extrabold">
                <Crown className="w-4 h-4" />
                <span>غرفة القيادة — تكسورا</span>
              </div>
              <div className="grid grid-cols-2 gap-3 mt-4">
                <div className="bg-black/30 rounded-2xl p-3">
                  <div className="text-[11px] text-slate-400">طلبات سحب معلقة</div>
                  <div className="text-2xl font-extrabold text-amber-300 mt-1">{pendingWds.length}</div>
                </div>
                <div className="bg-black/30 rounded-2xl p-3">
                  <div className="text-[11px] text-slate-400">العمولات المجمدة</div>
                  <div className="text-xl font-extrabold text-white mt-1">{formatEgp(totalFrozen)} ج.م</div>
                </div>
                <div className="bg-black/30 rounded-2xl p-3">
                  <div className="text-[11px] text-slate-400">مشاريع قيد التنفيذ</div>
                  <div className="text-2xl font-extrabold text-cyan-300 mt-1">{activeOrders.length}</div>
                </div>
                <div className="bg-black/30 rounded-2xl p-3">
                  <div className="text-[11px] text-slate-400">مشاريع منتظرة</div>
                  <div className="text-2xl font-extrabold text-emerald-300 mt-1">{pendingOrders.length}</div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button onClick={() => setTab('ops')} className="bg-[#0C1118] border border-white/10 rounded-2xl p-4 text-right">
                <Users className="w-5 h-5 text-amber-300 mb-2" />
                <div className="text-xs text-slate-400">صناع المحتوى</div>
                <div className="text-xl font-extrabold text-white">{data.creators.length}</div>
              </button>
              <button onClick={() => setTab('ops')} className="bg-[#0C1118] border border-white/10 rounded-2xl p-4 text-right">
                <Briefcase className="w-5 h-5 text-fuchsia-300 mb-2" />
                <div className="text-xs text-slate-400">متقدمي التوظيف</div>
                <div className="text-xl font-extrabold text-white">{pendingApps.length}</div>
              </button>
            </div>
          </div>
        )}

        {tab === 'ops' && (
          <div className="space-y-5 animate-fade-in-up">
            {/* Withdrawals */}
            <section className="space-y-2.5">
              <h2 className="text-sm font-extrabold text-amber-300">طلبات السحب المعلقة ({pendingWds.length})</h2>
              {pendingWds.length === 0 ? (
                <div className="bg-[#0C1118] border border-white/5 rounded-2xl p-4 text-center text-xs text-slate-500">لا توجد طلبات سحب معلقة حالياً.</div>
              ) : (
                pendingWds.map((w) => (
                  <div key={w.id} className="bg-[#0C1118] border border-amber-400/25 rounded-2xl p-4 space-y-3">
                    <div className="flex justify-between items-start gap-2">
                      <div>
                        <div className="text-sm font-bold text-white">{w.creator_name}</div>
                        <div dir="ltr" className="text-xs font-mono text-slate-400 text-right">{w.payout_number} • {w.method}</div>
                        <div className="text-[10px] text-slate-500">{w.request_code} • {formatDateAr(w.created_at)}</div>
                      </div>
                      <div className="text-lg font-extrabold text-amber-300">{formatEgp(w.amount)} ج.م</div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        disabled={busyId === w.request_code}
                        onClick={() => handleWithdrawal(w.request_code, 'paid')}
                        className="py-2 rounded-xl bg-emerald-500 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1"
                      >
                        {busyId === w.request_code ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                        تأكيد التحويل
                      </button>
                      <button
                        disabled={busyId === w.request_code}
                        onClick={() => handleWithdrawal(w.request_code, 'rejected')}
                        className="py-2 rounded-xl bg-red-500/20 border border-red-400/35 text-red-200 font-bold text-xs flex items-center justify-center gap-1"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        رفض واسترداد
                      </button>
                    </div>
                  </div>
                ))
              )}
            </section>

            {/* Quick Add Frozen Commission */}
            <form onSubmit={handleAddCommission} className="bg-[#0C1118] border border-white/10 rounded-3xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-300">
                <Coins className="w-4 h-4" />
                إضافة ربح مجمد (300 إلى 1000 ج.م)
              </div>
              <select
                value={commCreatorId || data.creators[0]?.id || ''}
                onChange={(e) => setCommCreatorId(e.target.value)}
                className="w-full bg-[#05070A] border border-white/15 rounded-xl px-3 py-2.5 text-xs text-white"
              >
                {data.creators.map((c) => (
                  <option key={c.id} value={c.id}>{c.full_name} ({c.promo_code})</option>
                ))}
              </select>
              <div className="grid grid-cols-3 gap-2">
                <input
                  value={commProject}
                  onChange={(e) => setCommProject(e.target.value)}
                  placeholder="اسم المشروع"
                  className="col-span-2 bg-[#05070A] border border-white/15 rounded-xl px-3 py-2.5 text-xs text-white"
                />
                <input
                  type="number"
                  min={300}
                  max={1000}
                  value={commAmount}
                  onChange={(e) => setCommAmount(e.target.value)}
                  className="bg-[#05070A] border border-white/15 rounded-xl px-3 py-2.5 text-xs text-white font-bold"
                />
              </div>
              <button
                type="submit"
                disabled={busyId === 'add_comm'}
                className="w-full py-2.5 rounded-xl bg-amber-400 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1"
              >
                {busyId === 'add_comm' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                إضافة للرصيد المجمد
              </button>
            </form>

            {/* Creators quick release */}
            <section className="space-y-2">
              <h2 className="text-sm font-extrabold text-white">تحرير عمولات صناع المحتوى</h2>
              {data.creators.map((c) => (
                <div key={c.id} className="bg-[#0C1118] border border-white/10 rounded-2xl p-3.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-white">{c.full_name}</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      مجمد: <strong className="text-amber-300">{formatEgp(c.frozen_balance)}</strong> | متاح: <strong className="text-emerald-300">{formatEgp(c.available_balance)}</strong>
                    </div>
                  </div>
                  <button
                    disabled={Number(c.frozen_balance) <= 0 || busyId === `rel_${c.id}`}
                    onClick={() => handleRelease(c.id)}
                    className="px-3 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-400/35 text-emerald-300 disabled:opacity-40 text-[11px] font-bold flex items-center gap-1"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    فك عمولة
                  </button>
                </div>
              ))}
            </section>

            {/* Pending Job Applications */}
            {pendingApps.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-sm font-extrabold text-white">طلبات التوظيف المنتظرة</h2>
                {pendingApps.map((a) => (
                  <div key={a.id} className="bg-[#0C1118] border border-white/10 rounded-2xl p-3.5 space-y-2">
                    <div className="flex justify-between">
                      <div>
                        <div className="text-xs font-bold text-white">{a.full_name || 'بدون اسم'}</div>
                        <div className="text-[10px] text-slate-400">{a.application_code} • {a.top_specialty || '-'}</div>
                      </div>
                      <span className="text-[10px] text-amber-300 font-bold">{a.status}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => handleAppDecision(a.application_code, 'approved')}
                        className="py-1.5 rounded-xl bg-emerald-500 text-slate-950 font-bold text-[11px]"
                      >
                        قبول
                      </button>
                      <button
                        onClick={() => handleAppDecision(a.application_code, 'rejected')}
                        className="py-1.5 rounded-xl bg-red-500/20 text-red-200 font-bold text-[11px]"
                      >
                        رفض
                      </button>
                    </div>
                  </div>
                ))}
              </section>
            )}
          </div>
        )}

        {tab === 'projects' && (
          <div className="space-y-2.5 animate-fade-in-up">
            <h2 className="text-sm font-extrabold text-white px-1">آخر المشاريع ({data.orders.length})</h2>
            {data.orders.map((o) => (
              <div key={o.id} className="bg-[#0C1118] border border-white/10 rounded-2xl p-4">
                <div className="flex justify-between items-start gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white truncate">{o.service_title || 'مشروع جديد'}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{o.client_name} • {o.order_code || o.id.slice(0, 8)}</div>
                    {o.assigned_to_name && (
                      <div className="text-[10px] text-cyan-300 mt-0.5">المسؤول: {o.assigned_to_name}</div>
                    )}
                  </div>
                  <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/10 text-amber-200">
                    {o.status === 'completed' ? 'مكتمل' : o.status === 'in_progress' ? 'جاري التنفيذ' : 'معلق'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'sarah' && (
          <div className="space-y-4 animate-fade-in-up">
            <div className="bg-[#0C1118] border border-amber-400/25 rounded-3xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-extrabold text-amber-300">
                <Shield className="w-4 h-4" />
                وضع الرد التلقائي لسارة
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => updateFilter({ ...data.reply_filter, mode: 'all_except_blocked' })}
                  className={`p-2.5 rounded-xl text-xs font-bold border ${
                    data.reply_filter.mode === 'all_except_blocked'
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                      : 'bg-[#05070A] border-white/10 text-slate-400'
                  }`}
                >
                  الرد على الكل عدا الممنوعين
                </button>
                <button
                  onClick={() => updateFilter({ ...data.reply_filter, mode: 'only_allowed' })}
                  className={`p-2.5 rounded-xl text-xs font-bold border ${
                    data.reply_filter.mode === 'only_allowed'
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-[#05070A] border-white/10 text-slate-400'
                  }`}
                >
                  القائمة المسموحة فقط
                </button>
              </div>
            </div>

            <div className="bg-[#0C1118] border border-white/10 rounded-3xl p-4 space-y-2.5">
              <input
                dir="ltr"
                value={filterPhone}
                onChange={(e) => setFilterPhone(e.target.value)}
                placeholder="010xxxxxxxx أو 9665xxxxxxxx"
                className="w-full bg-[#05070A] border border-white/15 rounded-xl px-3 py-2.5 text-sm text-white text-left font-mono"
              />
              <input
                value={filterNote}
                onChange={(e) => setFilterNote(e.target.value)}
                placeholder="اسم أو ملاحظة (اختياري)"
                className="w-full bg-[#05070A] border border-white/15 rounded-xl px-3 py-2.5 text-xs text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => addFilterNumber('blocked')}
                  className="py-2 rounded-xl bg-red-500/20 border border-red-400/35 text-red-200 font-bold text-xs flex items-center justify-center gap-1"
                >
                  <Ban className="w-3.5 h-3.5" />
                  منع من الرد
                </button>
                <button
                  onClick={() => addFilterNumber('allowed')}
                  className="py-2 rounded-xl bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 font-bold text-xs flex items-center justify-center gap-1"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  إضافة للمسموح
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-extrabold text-red-300">الأرقام الممنوعة ({data.reply_filter.blocked_numbers.length})</div>
              {data.reply_filter.blocked_numbers.map((b) => (
                <div key={b.phone} className="bg-[#0C1118] border border-red-400/20 rounded-xl p-3 flex items-center justify-between">
                  <div>
                    <div dir="ltr" className="text-xs font-mono text-white text-right">{b.phone}</div>
                    {b.note && <div className="text-[10px] text-slate-400">{b.note}</div>}
                  </div>
                  <button
                    onClick={() =>
                      updateFilter({
                        ...data.reply_filter,
                        blocked_numbers: data.reply_filter.blocked_numbers.filter((x) => x.phone !== b.phone),
                      })
                    }
                    className="p-1.5 text-red-300"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      <nav className="fixed bottom-0 inset-x-0 z-30 bg-[#0A0F16]/95 backdrop-blur-xl border-t border-white/10 safe-bottom">
        <div className="max-w-md mx-auto grid grid-cols-4 px-2 pt-2 gap-1">
          {[
            { id: 'overview', label: 'القيادة', icon: <LayoutDashboard className="w-4 h-4" /> },
            { id: 'ops', label: 'العمليات', icon: <Wallet className="w-4 h-4" /> },
            { id: 'projects', label: 'المشاريع', icon: <Briefcase className="w-4 h-4" /> },
            { id: 'sarah', label: 'سارة', icon: <Shield className="w-4 h-4" /> },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id as any)}
              className={`flex flex-col items-center justify-center py-2 rounded-2xl transition ${
                tab === item.id ? 'bg-amber-500/15 text-amber-300' : 'text-slate-400'
              }`}
            >
              {item.icon}
              <span className="text-[10px] font-bold mt-1">{item.label}</span>
            </button>
          ))}
        </div>
      </nav>
    </>
  );
}
