import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Database, Plus } from 'lucide-react';
import { db, handleFirestoreError, OperationType, parseFriendlyError } from '../lib/firebase.ts';
import { formatCompactCurrency, formatCurrency } from '../lib/money.ts';
import { seedSampleWorkspaceData } from '../lib/sampleData.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
  QuotationStatusText,
  useToast,
} from '../components/ui/Primitives.tsx';
import type {
  ActivityLogRecord,
  FollowUpRecord,
  PageRoute,
  QuotationRecord,
} from '../types/index.ts';

type DatePreset = 'all' | 'today' | '7d' | '30d' | 'month' | 'custom';

function getDateRange(preset: DatePreset, customFrom: string, customTo: string): [string, string] {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  if (preset === 'today') return [today, today];
  if (preset === '7d') {
    const d = new Date(now);
    d.setDate(d.getDate() - 6);
    return [d.toISOString().slice(0, 10), today];
  }
  if (preset === '30d') {
    const d = new Date(now);
    d.setDate(d.getDate() - 29);
    return [d.toISOString().slice(0, 10), today];
  }
  if (preset === 'month') {
    return [`${today.slice(0, 7)}-01`, today];
  }
  if (preset === 'custom') return [customFrom, customTo];
  return ['', ''];
}

export function DashboardPage({
  onNavigate,
  onOpenQuotation,
  onCreateQuotation,
}: {
  onNavigate: (r: PageRoute) => void;
  onOpenQuotation: (id: string) => void;
  onCreateQuotation: () => void;
}) {
  const { profile, company, isAdmin, refreshCompany } = useAuth();
  const { toast } = useToast();

  const [quotes, setQuotes] = useState<QuotationRecord[]>([]);
  const [followups, setFollowups] = useState<FollowUpRecord[]>([]);
  const [activities, setActivities] = useState<ActivityLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [canSeed, setCanSeed] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const [preset, setPreset] = useState<DatePreset>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const loadDashboard = async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const qQuery = isAdmin
        ? query(collection(db, 'quotations'), limit(300))
        : query(collection(db, 'quotations'), where('salespersonUid', '==', profile.uid), limit(300));
      const fQuery = isAdmin
        ? query(collection(db, 'followups'), where('status', '==', 'pending'), limit(25))
        : query(
            collection(db, 'followups'),
            where('assignedToUid', '==', profile.uid),
            where('status', '==', 'pending'),
            limit(25)
          );
      const aQuery = isAdmin
        ? query(collection(db, 'activityLogs'), limit(15))
        : query(collection(db, 'activityLogs'), where('actorUid', '==', profile.uid), limit(15));

      const [qSnap, fSnap, aSnap] = await Promise.all([
        getDocs(qQuery),
        getDocs(fQuery).catch(() => null),
        getDocs(aQuery).catch(() => null),
      ]);

      const qList = qSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<QuotationRecord, 'id'>) }));
      qList.sort((a, b) => (b.quoteDate || '').localeCompare(a.quoteDate || ''));
      setQuotes(qList);

      if (fSnap) {
        const fList = fSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FollowUpRecord, 'id'>) }));
        fList.sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
        setFollowups(fList);
      }
      if (aSnap) {
        const aList = aSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ActivityLogRecord, 'id'>) }));
        aList.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setActivities(aList.slice(0, 8));
      }

      if (isAdmin && qList.length === 0) {
        const seedSnap = await getDoc(doc(db, 'meta', 'seedState')).catch(() => null);
        setCanSeed(!seedSnap?.exists());
      } else {
        setCanSeed(false);
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, 'quotations');
      } catch (wrapped) {
        toast(parseFriendlyError(wrapped), 'error');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid, isAdmin]);

  const handleLoadSample = async () => {
    if (!profile) return;
    setSeeding(true);
    try {
      const res = await seedSampleWorkspaceData(profile);
      toast(res.message);
      await refreshCompany();
      await loadDashboard();
    } catch (err) {
      toast(parseFriendlyError(err), 'error');
    } finally {
      setSeeding(false);
    }
  };

  const [fromDate, toDate] = useMemo(
    () => getDateRange(preset, customFrom, customTo),
    [preset, customFrom, customTo]
  );

  const filteredQuotes = useMemo(() => {
    return quotes.filter((q) => {
      const d = q.quoteDate || '';
      if (fromDate && d < fromDate) return false;
      if (toDate && d > toDate) return false;
      return true;
    });
  }, [quotes, fromDate, toDate]);

  const metrics = useMemo(() => {
    const counts = {
      total: filteredQuotes.length,
      draft: 0,
      sent: 0,
      viewed: 0,
      accepted: 0,
      rejected: 0,
      expired: 0,
    };
    let totalValue = 0;
    let acceptedValue = 0;

    for (const q of filteredQuotes) {
      counts[q.status] = (counts[q.status] || 0) + 1;
      const val = q.totals?.grandTotal || 0;
      totalValue += val;
      if (q.status === 'accepted') acceptedValue += val;
    }
    const decided = counts.accepted + counts.rejected;
    const acceptanceRate = decided > 0 ? Math.round((counts.accepted / decided) * 100) : 0;
    return { counts, totalValue, acceptedValue, acceptanceRate };
  }, [filteredQuotes]);

  const monthlyData = useMemo(() => {
    const map = new Map<string, { month: string; count: number; value: number }>();
    for (const q of filteredQuotes) {
      const m = (q.quoteDate || '').slice(0, 7);
      if (!m) continue;
      const entry = map.get(m) || { month: m, count: 0, value: 0 };
      entry.count += 1;
      entry.value += q.totals?.grandTotal || 0;
      map.set(m, entry);
    }
    return Array.from(map.values()).sort((a, b) => a.month.localeCompare(b.month)).slice(-8);
  }, [filteredQuotes]);

  const todayISO = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-6">
      {/* Header & Date Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <p className="text-sm text-slate-600">
            Overview of {isAdmin ? 'all company' : 'your'} quotation pipeline and follow-ups
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-md overflow-x-auto max-w-full">
            {(
              [
                ['all', 'All time'],
                ['today', 'Today'],
                ['7d', '7 days'],
                ['30d', '30 days'],
                ['month', 'This month'],
                ['custom', 'Custom'],
              ] as Array<[DatePreset, string]>
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setPreset(k)}
                className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                  preset === k
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          {preset === 'custom' && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className={`${inputCls} py-1 text-xs font-mono w-36`}
              />
              <span className="text-slate-400 text-xs">to</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className={`${inputCls} py-1 text-xs font-mono w-36`}
              />
            </div>
          )}
        </div>
      </div>

      {/* Optional Demo Data Setup Banner (Only when workspace is blank & Admin) */}
      {canSeed && !loading && (
        <div className="bg-white border border-slate-200 rounded-md p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Database className="w-5 h-5 text-blue-700 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-slate-900">Your workspace is ready</p>
              <p className="text-xs text-slate-500 mt-0.5">
                Start by creating your first quotation, or load clearly labeled sample demo records (5 customers, 6 master products, 5 quotations, 3 follow-ups) to test every workflow right away.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleLoadSample}
              disabled={seeding}
              className={btnSecondaryCls}
            >
              {seeding ? 'Loading...' : 'Load Demo Data'}
            </button>
            <button type="button" onClick={onCreateQuotation} className={btnPrimaryCls}>
              <Plus className="w-4 h-4" /> First Quotation
            </button>
          </div>
        </div>
      )}

      {/* Primary KPI Grid (Single-elevation, hairline dividers — no card clutter) */}
      <div className="bg-white border border-slate-200 rounded-md grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-slate-200">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Total Quotation Value</p>
          <p className="font-mono text-2xl font-semibold text-slate-900 mt-1.5 tabular-nums">
            {loading ? '—' : formatCompactCurrency(metrics.totalValue, company.currency)}
          </p>
          <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {formatCurrency(metrics.totalValue, company.currency)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Accepted Value</p>
          <p className="font-mono text-2xl font-semibold text-emerald-700 mt-1.5 tabular-nums">
            {loading ? '—' : formatCompactCurrency(metrics.acceptedValue, company.currency)}
          </p>
          <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {metrics.counts.accepted} accepted quotations
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Total Quotations</p>
          <p className="font-mono text-2xl font-semibold text-slate-900 mt-1.5 tabular-nums">
            {loading ? '—' : metrics.counts.total}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {metrics.counts.draft} draft · {metrics.counts.sent + metrics.counts.viewed} sent
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Acceptance Rate</p>
          <p className="font-mono text-2xl font-semibold text-blue-700 mt-1.5 tabular-nums">
            {loading ? '—' : `${metrics.acceptanceRate}%`}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {metrics.counts.rejected} rejected · {metrics.counts.expired} expired
          </p>
        </div>
      </div>

      {/* Status Breakdown Strip */}
      <div className="grid grid-cols-3 sm:grid-cols-6 bg-white border border-slate-200 rounded-md divide-x divide-slate-200 text-center">
        {[
          ['Draft', metrics.counts.draft, 'text-slate-700'],
          ['Sent', metrics.counts.sent, 'text-blue-700'],
          ['Viewed', metrics.counts.viewed, 'text-indigo-700'],
          ['Accepted', metrics.counts.accepted, 'text-emerald-700'],
          ['Rejected', metrics.counts.rejected, 'text-red-700'],
          ['Expired', metrics.counts.expired, 'text-amber-700'],
        ].map(([label, val, cls]) => (
          <div key={label as string} className="py-3 px-2">
            <p className="text-[11px] font-medium text-slate-500">{label}</p>
            <p className={`font-mono text-lg font-semibold tabular-nums mt-0.5 ${cls}`}>
              {loading ? '—' : val}
            </p>
          </div>
        ))}
      </div>

      {/* Charts + Follow-ups Split */}
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-md p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900">Monthly Quotation Activity</h2>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs text-blue-700 font-medium inline-flex items-center gap-1 hover:underline"
            >
              Full reports <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {monthlyData.length === 0 ? (
            <div className="h-60 flex items-center justify-center text-xs text-slate-400">
              No quotation data in the selected date range.
            </div>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyData} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => formatCompactCurrency(Number(v), company.currency)}
                  />
                  <Tooltip
                    formatter={(val: unknown) => [formatCurrency(Number(val), company.currency), 'Quotation Value']}
                    contentStyle={{
                      fontSize: '12px',
                      borderColor: '#E2E8F0',
                      borderRadius: '6px',
                      boxShadow: '0 4px 12px rgba(15,23,42,0.08)',
                    }}
                  />
                  <Bar dataKey="value" fill="#1D4ED8" radius={[3, 3, 0, 0]} maxBarSize={44} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Pending Follow-ups */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-md p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900">Pending Follow-ups</h2>
            <button
              type="button"
              onClick={() => onNavigate('followups')}
              className="text-xs text-blue-700 font-medium hover:underline"
            >
              View all
            </button>
          </div>
          {followups.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">No pending follow-ups.</p>
          ) : (
            <ul className="divide-y divide-slate-100 flex-1">
              {followups.slice(0, 5).map((f) => {
                const overdue = f.dueDate && f.dueDate < todayISO;
                return (
                  <li key={f.id} className="py-2.5 text-xs">
                    <p className="font-medium text-slate-900">{f.title}</p>
                    <p className="text-slate-500 mt-0.5 truncate">
                      {f.customerName || 'Customer'}
                      {f.quoteNumber ? ` · ${f.quoteNumber}` : ''}
                    </p>
                    <p className={`font-mono mt-1 ${overdue ? 'text-red-700 font-semibold' : 'text-slate-500'}`}>
                      {overdue ? `Overdue (${f.dueDate})` : `Due ${f.dueDate}`}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Recent Quotations + Activity Feed */}
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Recent Quotations</h2>
            <button
              type="button"
              onClick={() => onNavigate('quotations')}
              className="text-xs text-blue-700 font-medium hover:underline"
            >
              All quotations
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Quote No.</th>
                  <th className="py-2.5 px-4 font-medium">Customer</th>
                  <th className="py-2.5 px-4 font-medium">Date</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredQuotes.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      No quotations recorded yet.
                    </td>
                  </tr>
                ) : (
                  filteredQuotes.slice(0, 6).map((q) => (
                    <tr key={q.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenQuotation(q.id)}
                          className="font-mono font-semibold text-blue-700 hover:underline"
                        >
                          {q.quoteNumber}
                        </button>
                      </td>
                      <td className="py-2.5 px-4 text-slate-900 font-medium truncate max-w-[200px]">
                        {q.customerSnapshot?.companyName || '-'}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {q.quoteDate}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <QuotationStatusText status={q.status} />
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                        {formatCurrency(q.totals?.grandTotal || 0, company.currency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-md p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Recent Activity</h2>
          {activities.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">No recent updates yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {activities.map((a) => (
                <li key={a.id} className="py-2.5 text-xs">
                  <p className="text-slate-800 leading-snug">{a.summary}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {a.actorName || 'User'} ·{' '}
                    {a.createdAt?.toDate ? a.createdAt.toDate().toLocaleDateString() : 'Just now'}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
