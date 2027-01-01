import React, { useState } from 'react';
import { Award, ClipboardList, MessageCircle, Users } from 'lucide-react';
import { CustomerServiceDashboardData, formatDateAr } from '../api';

export function CustomerServiceView({ data }: { data: CustomerServiceDashboardData }) {
  const [tab, setTab] = useState<'followups' | 'orders' | 'stats'>('followups');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'in_progress' | 'completed'>('all');

  const filteredOrders =
    statusFilter === 'all'
      ? data.orders
      : data.orders.filter((o) => (o.status || 'pending') === statusFilter);

  const openWhatsApp = (phone?: string | null) => {
    const clean = String(phone || '').replace(/\D/g, '');
    if (!clean) return;
    window.open(`https://wa.me/${clean}`, '_blank');
  };

  return (
    <>
      <main className="flex-1 max-w-md w-full mx-auto px-4 pt-5 space-y-4 pb-24">
        {tab === 'followups' && (
          <div className="space-y-3 animate-fade-in-up">
            <h2 className="text-sm font-extrabold text-sky-300 px-1">متابعات العملاء ({data.clients.length})</h2>
            {data.clients.length === 0 ? (
              <div className="bg-[#0C1118] border border-white/5 rounded-3xl p-8 text-center text-xs text-slate-500">
                لا توجد بيانات عملاء حالياً.
              </div>
            ) : (
              data.clients.map((cl) => (
                <div key={cl.id} className="bg-[#0C1118] border border-white/10 rounded-2xl p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white truncate">{cl.name || 'عميل جديد'}</div>
                    <div dir="ltr" className="text-xs font-mono text-slate-400 text-right">{cl.phone}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">
                      طلبات: {cl.orders_count || 0} • {formatDateAr(cl.last_contact)}
                    </div>
                  </div>
                  <button
                    onClick={() => openWhatsApp(cl.phone)}
                    className="shrink-0 px-3 py-2 rounded-xl bg-[#25D366] text-slate-950 font-extrabold text-xs flex items-center gap-1"
                  >
                    <MessageCircle className="w-4 h-4" />
                    واتساب
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'orders' && (
          <div className="space-y-3 animate-fade-in-up">
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {[
                { id: 'all', label: 'الكل' },
                { id: 'pending', label: 'معلق' },
                { id: 'in_progress', label: 'قيد التنفيذ' },
                { id: 'completed', label: 'مكتمل' },
              ].map((pill) => (
                <button
                  key={pill.id}
                  onClick={() => setStatusFilter(pill.id as any)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold shrink-0 ${
                    statusFilter === pill.id ? 'bg-sky-400 text-slate-950' : 'bg-white/5 text-slate-300'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
            {filteredOrders.map((o) => (
              <div key={o.id} className="bg-[#0C1118] border border-white/10 rounded-2xl p-4 space-y-2">
                <div className="flex justify-between items-start gap-2">
                  <div>
                    <div className="text-sm font-bold text-white">{o.service_title || 'طلب جديد'}</div>
                    <div className="text-[11px] text-slate-400">{o.client_name} • {o.order_code || ''}</div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/15 text-sky-300">
                    {o.status === 'completed' ? 'مكتمل' : o.status === 'in_progress' ? 'تنفيذ' : 'معلق'}
                  </span>
                </div>
                {o.phone && (
                  <button
                    onClick={() => openWhatsApp(o.phone)}
                    className="w-full py-2 rounded-xl bg-white/5 hover:bg-white/10 text-emerald-300 font-bold text-xs flex items-center justify-center gap-1.5"
                  >
                    <MessageCircle className="w-4 h-4" />
                    تواصل مع العميل واتساب
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === 'stats' && (
          <div className="grid grid-cols-2 gap-3 animate-fade-in-up">
            <div className="bg-[#0C1118] border border-sky-400/25 rounded-3xl p-5 text-center">
              <Users className="w-6 h-6 text-sky-400 mx-auto mb-2" />
              <div className="text-3xl font-extrabold text-white">{data.clients.length}</div>
              <div className="text-xs text-slate-400 mt-1">العملاء</div>
            </div>
            <div className="bg-[#0C1118] border border-indigo-400/25 rounded-3xl p-5 text-center">
              <ClipboardList className="w-6 h-6 text-indigo-400 mx-auto mb-2" />
              <div className="text-3xl font-extrabold text-indigo-300">{data.orders.length}</div>
              <div className="text-xs text-slate-400 mt-1">الطلبات</div>
            </div>
          </div>
        )}
      </main>

      <nav className="fixed bottom-0 inset-x-0 z-30 bg-[#0A0F16]/95 backdrop-blur-xl border-t border-white/10 safe-bottom">
        <div className="max-w-md mx-auto grid grid-cols-3 px-3 pt-2 gap-1.5">
          {[
            { id: 'followups', label: 'المتابعات', icon: <Users className="w-4 h-4" /> },
            { id: 'orders', label: 'الطلبات', icon: <ClipboardList className="w-4 h-4" /> },
            { id: 'stats', label: 'إنجازي', icon: <Award className="w-4 h-4" /> },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id as any)}
              className={`flex flex-col items-center justify-center py-2 rounded-2xl transition ${
                tab === item.id ? 'bg-sky-500/15 text-sky-300' : 'text-slate-400'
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
