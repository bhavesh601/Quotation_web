import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ArrowUpDown,
  Copy,
  Download,
  Eye,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { db, handleFirestoreError, logActivity, OperationType, parseFriendlyError } from '../lib/firebase.ts';
import { downloadQuotationPdf } from '../lib/export.ts';
import { formatCurrency } from '../lib/money.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  btnPrimaryCls,
  ConfirmDialog,
  EmptyState,
  inputCls,
  QuotationStatusText,
  SkeletonRows,
  useToast,
} from '../components/ui/Primitives.tsx';
import type { QuotationRecord, QuotationStatus } from '../types/index.ts';

const STATUS_TABS: Array<{ id: 'all' | QuotationStatus; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'draft', label: 'Draft' },
  { id: 'sent', label: 'Sent' },
  { id: 'viewed', label: 'Viewed' },
  { id: 'accepted', label: 'Accepted' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'expired', label: 'Expired' },
];

export function AllQuotationsPage({
  onOpenQuotation,
  onEditQuotation,
  onDuplicateQuotation,
  onCreateNew,
}: {
  onOpenQuotation: (id: string) => void;
  onEditQuotation: (q: QuotationRecord) => void;
  onDuplicateQuotation: (q: QuotationRecord) => void;
  onCreateNew: () => void;
}) {
  const { profile, company, isAdmin } = useAuth();
  const { toast } = useToast();
  const [quotes, setQuotes] = useState<QuotationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | QuotationStatus>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState<'date' | 'amount'>('date');
  const [sortAsc, setSortAsc] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<QuotationRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [pdfId, setPdfId] = useState<string | null>(null);

  const loadQuotations = async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const q = isAdmin
        ? query(collection(db, 'quotations'), limit(250))
        : query(collection(db, 'quotations'), where('salespersonUid', '==', profile.uid), limit(250));
      const snap = await getDocs(q);
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<QuotationRecord, 'id'>) }));

      // Automatically mark expired sent/viewed quotations whose validity date has passed
      const today = new Date().toISOString().slice(0, 10);
      const expiredFixes = list.filter(
        (item) =>
          (item.status === 'sent' || item.status === 'viewed') &&
          item.validUntil &&
          item.validUntil < today
      );
      if (expiredFixes.length > 0) {
        await Promise.all(
          expiredFixes.map(async (item) => {
            try {
              await updateDoc(doc(db, 'quotations', item.id), {
                status: 'expired',
                updatedAt: serverTimestamp(),
              });
              item.status = 'expired';
            } catch {
              // Ignore if user lacks permission
            }
          })
        );
      }

      setQuotes(list);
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
    loadQuotations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid, isAdmin]);

  const handleDelete = async () => {
    if (!deleteTarget || !profile) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, 'quotations', deleteTarget.id));
      await logActivity({
        entityType: 'quotation',
        entityId: deleteTarget.id,
        entityLabel: deleteTarget.quoteNumber,
        action: 'deleted',
        summary: `Deleted draft quotation ${deleteTarget.quoteNumber}`,
        actorUid: profile.uid,
        actorName: profile.displayName,
      });
      setQuotes((prev) => prev.filter((x) => x.id !== deleteTarget.id));
      toast('Draft quotation deleted.');
      setDeleteTarget(null);
    } catch (err) {
      toast(parseFriendlyError(err), 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handlePdf = async (q: QuotationRecord) => {
    setPdfId(q.id);
    try {
      await downloadQuotationPdf(company, q);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'PDF download failed.', 'error');
    } finally {
      setPdfId(null);
    }
  };

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return quotes
      .filter((q) => {
        if (statusFilter !== 'all' && q.status !== statusFilter) return false;
        if (dateFrom && (q.quoteDate || '') < dateFrom) return false;
        if (dateTo && (q.quoteDate || '') > dateTo) return false;
        if (!s) return true;
        return (
          q.quoteNumber.toLowerCase().includes(s) ||
          (q.customerSnapshot?.companyName || '').toLowerCase().includes(s) ||
          (q.customerSnapshot?.name || '').toLowerCase().includes(s) ||
          (q.salespersonName || '').toLowerCase().includes(s)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'amount') {
          return sortAsc
            ? (a.totals?.grandTotal || 0) - (b.totals?.grandTotal || 0)
            : (b.totals?.grandTotal || 0) - (a.totals?.grandTotal || 0);
        }
        return sortAsc
          ? (a.quoteDate || '').localeCompare(b.quoteDate || '')
          : (b.quoteDate || '').localeCompare(a.quoteDate || '');
      });
  }, [quotes, search, statusFilter, dateFrom, dateTo, sortBy, sortAsc]);

  const toggleSort = (col: 'date' | 'amount') => {
    if (sortBy === col) setSortAsc(!sortAsc);
    else {
      setSortBy(col);
      setSortAsc(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-sm text-slate-500">
          {filtered.length} {filtered.length === 1 ? 'quotation' : 'quotations'} shown · Value:{' '}
          <span className="font-mono font-semibold text-slate-800 tabular-nums">
            {formatCurrency(
              filtered.reduce((acc, q) => acc + (q.totals?.grandTotal || 0), 0),
              company.currency
            )}
          </span>
        </p>
        <button type="button" onClick={onCreateNew} className={btnPrimaryCls}>
          <Plus className="w-4 h-4" /> Create Quotation
        </button>
      </div>

      {/* Status Tabs */}
      <div className="overflow-x-auto pb-1">
        <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-md min-w-max">
          {STATUS_TABS.map((tab) => {
            const count =
              tab.id === 'all' ? quotes.length : quotes.filter((q) => q.status === tab.id).length;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label} <span className="font-mono text-slate-400 ml-1">{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-md p-3 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search quote number, customer, or salesperson..."
            className={`${inputCls} pl-9`}
          />
        </div>
        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          className={`${inputCls} sm:w-40 font-mono text-xs`}
          aria-label="From date"
        />
        <input
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          className={`${inputCls} sm:w-40 font-mono text-xs`}
          aria-label="To date"
        />
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Quote No.</th>
                <th className="py-2.5 px-4">Customer</th>
                <th className="py-2.5 px-4">
                  <button
                    type="button"
                    onClick={() => toggleSort('date')}
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    Date <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-4">Valid Until</th>
                <th className="py-2.5 px-4 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('amount')}
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    Total <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-4">Created By</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <SkeletonRows rows={6} cols={8} />
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8}>
                    <EmptyState
                      title="No quotations found"
                      description="Create a commercial quotation or adjust your search filters."
                      actionLabel="Create Quotation"
                      onAction={onCreateNew}
                    />
                  </td>
                </tr>
              ) : (
                filtered.map((q) => (
                  <tr key={q.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onOpenQuotation(q.id)}
                        className="font-mono text-xs font-semibold text-blue-700 hover:underline"
                      >
                        {q.quoteNumber}
                        {q.revisionNumber > 1 ? ` · Rev ${q.revisionNumber}` : ''}
                      </button>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900 text-xs">
                        {q.customerSnapshot?.companyName || '-'}
                      </p>
                      <p className="text-[11px] text-slate-500">{q.customerSnapshot?.name}</p>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                      {q.quoteDate}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                      {q.validUntil}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                      {formatCurrency(q.totals?.grandTotal || 0, company.currency)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {q.salespersonName || q.createdByName || '-'}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <QuotationStatusText status={q.status} />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenQuotation(q.id)}
                          title="View details"
                          className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditQuotation(q)}
                          title="Edit"
                          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicateQuotation(q)}
                          title="Duplicate"
                          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePdf(q)}
                          disabled={pdfId === q.id}
                          title="Download PDF"
                          className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded disabled:opacity-40"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                        {q.status === 'draft' && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(q)}
                            title="Delete draft"
                            className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Draft Quotation"
        message={`Permanently delete draft quotation "${deleteTarget?.quoteNumber}"? This cannot be undone.`}
        confirmLabel="Delete Draft"
        destructive
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
