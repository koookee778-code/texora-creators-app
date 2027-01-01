import React, { useState } from 'react';
import { Award, CheckCircle2, Clock, Code2, Inbox, Loader2, Rocket } from 'lucide-react';
import { ProgrammerDashboardData, devClaimOrder, devCompleteOrder, formatDateAr } from '../api';

function daysRemaining(assignedAt?: string | null): number {
  if (!assignedAt) return 14;
  const elapsed = (Date.now() - new Date(assignedAt).getTime()) / (1000 * 60 * 60 * 24);
  return Math.max(0, Math.ceil(14 - elapsed));
}

export function ProgrammerView({
  token,
  data,
  onRefresh,
  onNotify,
}: {
  token: string;
  data: ProgrammerDashboardData;
  onRefresh: () => Promise<void>;
  onNotify: (n: { title: string; body: string; tone: 'success' | 'error' | 'info' | 'warning' }) => void;
}) {
  const [tab, setTab] = useState<'available' | 'mine' | 'stats'>('available');
  const [busyId, setBusyId] = useState<string | null>(null);

  const activeProjects = data.my_orders.filter((o) => o.status !== 'completed');
  const completedProjects = data.my_orders.filter((o) => o.status === 'completed');

  const handleClaim = async (orderId: string) => {
    setBusyId(orderId);
    const res = await devClaimOrder(token, orderId);
    setBusyId(null);
    onNotify({ tone: res.ok ? 'success' : 'error', title: 'استلام مشروع', body: res.message });
    await onRefresh();
    if (res.ok) setTab('mine');
  };

  const handleComplete = async (orderId: string) => {
    setBusyId(orderId);
    const res = await devCompleteOrder(token, orderId);
    setBusyId(null);
    onNotify({ tone: res.ok ? 'success' : 'error', title: 'تسليم مشروع', body: res.message });
    await onRefresh();
  };

  return (
    <>
      <main className="flex-1 max-w-md w-full mx-auto px-4 pt-5 space-y-4 pb-24">
        {tab === 'available' && (
          <div className="space-y-3 animate-fade-in-up">
            <h2 className="text-sm font-extrabold text-cyan-300 px-1">
              المشاريع المتاحة للاستلام ({data.available_orders.length})
            </h2>
            {data.available_orders.length === 0 ? (
              <div className="bg-[#0C1118] border border-white/5 rounded-3xl p-8 text-center text-xs text-slate-500">
                لا توجد مشاريع جديدة منتظرة حالياً.
              </div>
            ) : (
              data.available_orders.map((o) => (
                <div key={o.id} className="bg-[#0C1118] border border-cyan-400/25 rounded-3xl p-4 space-y-3">
                  <div>
                    <div className="text-sm font-extrabold text-white">{o.service_title || 'مشروع برمجة'}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{o.order_code || o.id.slice(0, 8)} • {formatDateAr(o.created_at)}</div>
                    {o.details && <p className="text-xs text-slate-300 mt-2 leading-relaxed line-clamp-3">{o.details}</p>}
                  </div>
                  <button
                    disabled={busyId === o.id}
                    onClick={() => handleClaim(o.id)}
                    className="w-full py-2.5 rounded-2xl bg-gradient-to-l from-cyan-400 to-blue-500 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1.5"
                  >
                    {busyId === o.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Rocket className="w-4 h-4" />}
                    <span>استلام المشروع الآن</span>
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'mine' && (
          <div className="space-y-3 animate-fade-in-up">
            <h2 className="text-sm font-extrabold text-white px-1">مشاريعي الحالية ({activeProjects.length})</h2>
            {activeProjects.length === 0 ? (
              <div className="bg-[#0C1118] border border-white/5 rounded-3xl p-8 text-center text-xs text-slate-500">
                لم تستلم أي مشروع حالياً.
              </div>
            ) : (
              activeProjects.map((o) => {
                const rem = daysRemaining(o.assigned_at);
                const pct = Math.max(6, Math.min(100, ((14 - rem) / 14) * 100));
                return (
                  <div key={o.id} className="bg-[#0C1118] border border-white/10 rounded-3xl p-4 space-y-3">
                    <div className="flex justify-between items-start gap-2">
                      <div>
                        <div className="text-sm font-bold text-white">{o.service_title}</div>
                        <div className="text-[11px] text-slate-400">{o.client_name} • {o.order_code || ''}</div>
                      </div>
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-cyan-500/15 text-cyan-300 text-[10px] font-bold">
                        <Clock className="w-3 h-3" />
                        متبقي {rem} يوم
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                      <div style={{ width: `${pct}%` }} className="h-full bg-gradient-to-l from-cyan-400 to-emerald-400 rounded-full" />
                    </div>
                    <button
                      disabled={busyId === o.id}
                      onClick={() => handleComplete(o.id)}
                      className="w-full py-2.5 rounded-2xl bg-emerald-500 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1.5"
                    >
                      {busyId === o.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                      <span>تسليم المشروع</span>
                    </button>
                  </div>
                );
              })
            )}
          </div>
        )}

        {tab === 'stats' && (
          <div className="space-y-4 animate-fade-in-up">
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-[#0C1118] border border-cyan-400/25 rounded-3xl p-5 text-center">
                <Code2 className="w-6 h-6 text-cyan-400 mx-auto mb-2" />
                <div className="text-3xl font-extrabold text-white">{activeProjects.length}</div>
                <div className="text-xs text-slate-400 mt-1">قيد التنفيذ</div>
              </div>
              <div className="bg-[#0C1118] border border-emerald-400/25 rounded-3xl p-5 text-center">
                <Award className="w-6 h-6 text-emerald-400 mx-auto mb-2" />
                <div className="text-3xl font-extrabold text-emerald-300">{completedProjects.length}</div>
                <div className="text-xs text-slate-400 mt-1">مشاريع مسلّمة</div>
              </div>
            </div>
          </div>
        )}
      </main>

      <nav className="fixed bottom-0 inset-x-0 z-30 bg-[#0A0F16]/95 backdrop-blur-xl border-t border-white/10 safe-bottom">
        <div className="max-w-md mx-auto grid grid-cols-3 px-3 pt-2 gap-1.5">
          {[
            { id: 'available', label: 'المتاحة', icon: <Inbox className="w-4 h-4" /> },
            { id: 'mine', label: 'مشاريعي', icon: <Code2 className="w-4 h-4" /> },
            { id: 'stats', label: 'إنجازي', icon: <Award className="w-4 h-4" /> },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id as any)}
              className={`flex flex-col items-center justify-center py-2 rounded-2xl transition ${
                tab === item.id ? 'bg-cyan-500/15 text-cyan-300' : 'text-slate-400'
              }`}
            >
              {item.icon}
              <span className="text-[11px] font-bold mt-1">{item.label}</span>
            </button>
          ))}
        </div>
      </nav>
    </>
  );
}
