import React, { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, FileSpreadsheet } from 'lucide-react';
import { db, parseFriendlyError } from '../lib/firebase.ts';
import { exportRowsToCsv, exportRowsToExcel } from '../lib/export.ts';
import { formatCompactCurrency, formatCurrency } from '../lib/money.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { btnSecondaryCls, inputCls, useToast } from '../components/ui/Primitives.tsx';
import type { QuotationRecord } from '../types/index.ts';

const PIE_COLORS = ['#16A34A', '#DC2626', '#2563EB', '#D97706', '#64748B', '#4F46E5'];

export function ReportsPage() {
  const { profile, company, isAdmin } = useAuth();
  const { toast } = useToast();
  const [quotes, setQuotes] = useState<QuotationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  useEffect(() => {
    if (!profile) return;
    (async () => {
      setLoading(true);
      try {
        const q = isAdmin
          ? query(collection(db, 'quotations'), limit(400))
          : query(collection(db, 'quotations'), where('salespersonUid', '==', profile.uid), limit(400));
        const snap = await getDocs(q);
        setQuotes(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<QuotationRecord, 'id'>) })));
      } catch (err) {
        toast(parseFriendlyError(err), 'error');
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid, isAdmin]);

  const filtered = useMemo(
    () =>
      quotes.filter((q) => {
        if (dateFrom && (q.quoteDate || '') < dateFrom) return false;
        if (dateTo && (q.quoteDate || '') > dateTo) return false;
        return true;
      }),
    [quotes, dateFrom, dateTo]
  );

  const summary = useMemo(() => {
    const totalValue = filtered.reduce((acc, q) => acc + (q.totals?.grandTotal || 0), 0);
    const accepted = filtered.filter((q) => q.status === 'accepted');
    const rejected = filtered.filter((q) => q.status === 'rejected');
    const decided = accepted.length + rejected.length;
    const convRate = decided > 0 ? (accepted.length / decided) * 100 : 0;
    const acceptedVal = accepted.reduce((acc, q) => acc + (q.totals?.grandTotal || 0), 0);
    return { totalValue, acceptedVal, acceptedCount: accepted.length, rejectedCount: rejected.length, convRate };
  }, [filtered]);

  const monthlyTrend = useMemo(() => {
    const map = new Map<string, { month: string; total: number; accepted: number; rejected: number; value: number }>();
    for (const q of filtered) {
      const m = (q.quoteDate || '').slice(0, 7);
      if (!m) continue;
      const e = map.get(m) || { month: m, total: 0, accepted: 0, rejected: 0, value: 0 };
      e.total += 1;
      e.value += q.totals?.grandTotal || 0;
      if (q.status === 'accepted') e.accepted += 1;
      if (q.status === 'rejected') e.rejected += 1;
      map.set(m, e);
    }
    return Array.from(map.values()).sort((a, b) => a.month.localeCompare(b.month));
  }, [filtered]);

  const statusBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    for (const q of filtered) {
      map.set(q.status, (map.get(q.status) || 0) + 1);
    }
    return Array.from(map.entries()).map(([name, value]) => ({
      name: name.charAt(0).toUpperCase() + name.slice(1),
      value,
    }));
  }, [filtered]);

  const topCustomers = useMemo(() => {
    const map = new Map<string, { name: string; quotes: number; value: number; accepted: number }>();
    for (const q of filtered) {
      const key = q.customerSnapshot?.companyName || 'Unknown';
      const e = map.get(key) || { name: key, quotes: 0, value: 0, accepted: 0 };
      e.quotes += 1;
      e.value += q.totals?.grandTotal || 0;
      if (q.status === 'accepted') e.accepted += q.totals?.grandTotal || 0;
      map.set(key, e);
    }
    return Array.from(map.values()).sort((a, b) => b.value - a.value).slice(0, 10);
  }, [filtered]);

  const topProducts = useMemo(() => {
    const map = new Map<string, { name: string; sku: string; qty: number; revenue: number }>();
    for (const q of filtered) {
      for (const it of q.items || []) {
        const key = it.sku && it.sku !== 'CUSTOM' ? it.sku : it.name;
        const e = map.get(key) || { name: it.name, sku: it.sku || 'CUSTOM', qty: 0, revenue: 0 };
        e.qty += Number(it.qty) || 0;
        e.revenue += Number(it.lineTaxable) || 0;
        map.set(key, e);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 10);
  }, [filtered]);

  const employeePerf = useMemo(() => {
    const map = new Map<string, { name: string; total: number; accepted: number; value: number }>();
    for (const q of filtered) {
      const key = q.salespersonName || q.createdByName || 'Unassigned';
      const e = map.get(key) || { name: key, total: 0, accepted: 0, value: 0 };
      e.total += 1;
      if (q.status === 'accepted') e.accepted += 1;
      e.value += q.totals?.grandTotal || 0;
      map.set(key, e);
    }
    return Array.from(map.values()).sort((a, b) => b.value - a.value);
  }, [filtered]);

  const exportReport = (fmt: 'csv' | 'xlsx') => {
    const rows = filtered.map((q) => ({
      'Quote Number': q.quoteNumber,
      Revision: q.revisionNumber || 1,
      Date: q.quoteDate,
      'Valid Until': q.validUntil,
      Customer: q.customerSnapshot?.companyName || '',
      State: q.customerSnapshot?.state || '',
      Salesperson: q.salespersonName || q.createdByName || '',
      Status: q.status,
      Taxable: q.totals?.taxableAmount || 0,
      CGST: q.totals?.cgst || 0,
      SGST: q.totals?.sgst || 0,
      IGST: q.totals?.igst || 0,
      'Grand Total': q.totals?.grandTotal || 0,
    }));
    if (fmt === 'csv') exportRowsToCsv(rows, 'QuoteLedger_Analytics_Report.csv');
    else exportRowsToExcel(rows, 'QuoteLedger_Analytics_Report.xlsx', 'Quotations Report');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className={`${inputCls} w-40 text-xs font-mono`}
            aria-label="Report start date"
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className={`${inputCls} w-40 text-xs font-mono`}
            aria-label="Report end date"
          />
          {(dateFrom || dateTo) && (
            <button
              type="button"
              onClick={() => {
                setDateFrom('');
                setDateTo('');
              }}
              className="text-xs text-blue-700 hover:underline px-2"
            >
              Reset
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => exportReport('csv')} className={btnSecondaryCls}>
            <Download className="w-4 h-4" /> Export CSV
          </button>
          <button type="button" onClick={() => exportReport('xlsx')} className={btnSecondaryCls}>
            <FileSpreadsheet className="w-4 h-4" /> Export Excel
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="bg-white border border-slate-200 rounded-md grid grid-cols-2 lg:grid-cols-4 divide-x divide-slate-200">
        <div className="p-5">
          <p className="text-xs text-slate-500">Total Pipeline Value</p>
          <p className="font-mono text-xl font-semibold text-slate-900 mt-1 tabular-nums">
            {loading ? '—' : formatCurrency(summary.totalValue, company.currency)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500">Won / Accepted Value</p>
          <p className="font-mono text-xl font-semibold text-emerald-700 mt-1 tabular-nums">
            {loading ? '—' : formatCurrency(summary.acceptedVal, company.currency)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500">Conversion Rate</p>
          <p className="font-mono text-xl font-semibold text-blue-700 mt-1 tabular-nums">
            {loading ? '—' : `${summary.convRate.toFixed(1)}%`}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500">Accepted vs Rejected</p>
          <p className="font-mono text-xl font-semibold text-slate-900 mt-1 tabular-nums">
            {loading ? '—' : `${summary.acceptedCount} / ${summary.rejectedCount}`}
          </p>
        </div>
      </div>

      {/* Charts */}
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-md p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Monthly Quotations: Accepted vs Rejected</h2>
          {monthlyTrend.length === 0 ? (
            <p className="text-xs text-slate-400 h-64 flex items-center justify-center">No data available.</p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="total" name="Created" fill="#2563EB" radius={[2, 2, 0, 0]} />
                  <Bar dataKey="accepted" name="Accepted" fill="#16A34A" radius={[2, 2, 0, 0]} />
                  <Bar dataKey="rejected" name="Rejected" fill="#DC2626" radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-md p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Status Distribution</h2>
          {statusBreakdown.length === 0 ? (
            <p className="text-xs text-slate-400 h-64 flex items-center justify-center">No data available.</p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusBreakdown}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={80}
                    paddingAngle={2}
                  >
                    {statusBreakdown.map((entry, idx) => (
                      <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Tables */}
      <div className="grid lg:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">Top Customers by Quotation Value</h2>
          </div>
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 px-4">Customer</th>
                <th className="py-2 px-4 text-right">Quotes</th>
                <th className="py-2 px-4 text-right">Total Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {topCustomers.length === 0 ? (
                <tr><td colSpan={3} className="py-6 text-center text-slate-400">No records.</td></tr>
              ) : (
                topCustomers.map((c) => (
                  <tr key={c.name}>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{c.name}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">{c.quotes}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatCompactCurrency(c.value, company.currency)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">Best-Performing Products (Quoted Taxable Value)</h2>
          </div>
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 px-4">Product</th>
                <th className="py-2 px-4 text-right">Qty</th>
                <th className="py-2 px-4 text-right">Quoted Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {topProducts.length === 0 ? (
                <tr><td colSpan={3} className="py-6 text-center text-slate-400">No line items yet.</td></tr>
              ) : (
                topProducts.map((p) => (
                  <tr key={p.sku + p.name}>
                    <td className="py-2.5 px-4">
                      <p className="font-medium text-slate-900">{p.name}</p>
                      <p className="font-mono text-[10px] text-slate-400">{p.sku}</p>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">{p.qty}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatCompactCurrency(p.revenue, company.currency)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {isAdmin && (
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">Employee Quotation Performance</h2>
          </div>
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 px-4">Employee</th>
                <th className="py-2 px-4 text-right">Total Quotations</th>
                <th className="py-2 px-4 text-right">Accepted</th>
                <th className="py-2 px-4 text-right">Total Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {employeePerf.map((e) => (
                <tr key={e.name}>
                  <td className="py-2.5 px-4 font-medium text-slate-900">{e.name}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">{e.total}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700 font-medium">{e.accepted}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                    {formatCurrency(e.value, company.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
