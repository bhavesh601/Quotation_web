import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import { ArrowUpDown, Eye, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { db, handleFirestoreError, logActivity, OperationType, parseFriendlyError } from '../lib/firebase.ts';
import { formatCurrency } from '../lib/money.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { CustomerFormModal } from '../components/CustomerFormModal.tsx';
import {
  btnPrimaryCls,
  btnSecondaryCls,
  ConfirmDialog,
  EmptyState,
  inputCls,
  Modal,
  QuotationStatusText,
  SkeletonRows,
  useToast,
} from '../components/ui/Primitives.tsx';
import type { CustomerRecord, QuotationRecord, UserProfile } from '../types/index.ts';

export function CustomersPage({
  onOpenQuotation,
  onCreateQuoteForCustomer,
}: {
  onOpenQuotation: (id: string) => void;
  onCreateQuoteForCustomer: (customer: CustomerRecord) => void;
}) {
  const { profile, company, isAdmin } = useAuth();
  const { toast } = useToast();
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [teamUsers, setTeamUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [stateFilter, setStateFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'company' | 'state'>('company');
  const [sortAsc, setSortAsc] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CustomerRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [detailCustomer, setDetailCustomer] = useState<CustomerRecord | null>(null);
  const [historyQuotes, setHistoryQuotes] = useState<QuotationRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const loadData = async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const custQuery = isAdmin
        ? query(collection(db, 'customers'), limit(200))
        : query(collection(db, 'customers'), where('assignedToUid', '==', profile.uid), limit(200));
      const snap = await getDocs(custQuery);
      setCustomers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CustomerRecord, 'id'>) })));

      if (isAdmin) {
        const uSnap = await getDocs(query(collection(db, 'users'), limit(100)));
        setTeamUsers(uSnap.docs.map((d) => d.data() as UserProfile));
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, 'customers');
      } catch (wrapped) {
        toast(parseFriendlyError(wrapped), 'error');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid, isAdmin]);

  const openDetail = async (c: CustomerRecord) => {
    setDetailCustomer(c);
    setLoadingHistory(true);
    setHistoryQuotes([]);
    try {
      const q = isAdmin
        ? query(collection(db, 'quotations'), where('customerId', '==', c.id), limit(50))
        : query(
            collection(db, 'quotations'),
            where('customerId', '==', c.id),
            where('salespersonUid', '==', profile?.uid || ''),
            limit(50)
          );
      const snap = await getDocs(q);
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<QuotationRecord, 'id'>) }));
      list.sort((a, b) => (b.quoteDate || '').localeCompare(a.quoteDate || ''));
      setHistoryQuotes(list);
    } catch {
      setHistoryQuotes([]);
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !profile) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, 'customers', deleteTarget.id));
      await logActivity({
        entityType: 'customer',
        entityId: deleteTarget.id,
        entityLabel: deleteTarget.companyName,
        action: 'deleted',
        summary: `Deleted customer ${deleteTarget.companyName}`,
        actorUid: profile.uid,
        actorName: profile.displayName,
      });
      setCustomers((prev) => prev.filter((c) => c.id !== deleteTarget.id));
      toast('Customer deleted.');
      setDeleteTarget(null);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `customers/${deleteTarget.id}`);
      } catch (wrapped) {
        toast(parseFriendlyError(wrapped), 'error');
      }
    } finally {
      setDeleting(false);
    }
  };

  const availableStates = useMemo(
    () => Array.from(new Set(customers.map((c) => c.state).filter(Boolean))).sort(),
    [customers]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers
      .filter((c) => {
        if (typeFilter !== 'all' && c.customerType !== typeFilter) return false;
        if (stateFilter !== 'all' && c.state !== stateFilter) return false;
        if (!q) return true;
        return (
          c.companyName.toLowerCase().includes(q) ||
          c.name.toLowerCase().includes(q) ||
          (c.email || '').toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q) ||
          (c.gstin || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const av = sortBy === 'company' ? a.companyName : a.state;
        const bv = sortBy === 'company' ? b.companyName : b.state;
        return sortAsc ? av.localeCompare(bv) : bv.localeCompare(av);
      });
  }, [customers, search, typeFilter, stateFilter, sortBy, sortAsc]);

  const toggleSort = (col: 'company' | 'state') => {
    if (sortBy === col) setSortAsc(!sortAsc);
    else {
      setSortBy(col);
      setSortAsc(true);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-sm text-slate-500">
            {customers.length} {customers.length === 1 ? 'customer' : 'customers'} in{' '}
            {isAdmin ? 'workspace' : 'your assigned accounts'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditing(null);
            setFormOpen(true);
          }}
          className={btnPrimaryCls}
        >
          <Plus className="w-4 h-4" /> Add Customer
        </button>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white border border-slate-200 rounded-md p-3 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search company, contact, email, phone, or GSTIN..."
            className={`${inputCls} pl-9`}
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className={`${inputCls} sm:w-40`}
        >
          <option value="all">All types</option>
          <option value="business">Business</option>
          <option value="enterprise">Enterprise</option>
          <option value="distributor">Distributor</option>
          <option value="government">Government</option>
          <option value="individual">Individual</option>
        </select>
        <select
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value)}
          className={`${inputCls} sm:w-44`}
        >
          <option value="all">All states</option>
          {availableStates.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {/* Customers Table */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">
                  <button
                    type="button"
                    onClick={() => toggleSort('company')}
                    className="inline-flex items-center gap-1 hover:text-slate-800"
                  >
                    Company / Contact <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-4">Phone / Email</th>
                <th className="py-2.5 px-4">GSTIN</th>
                <th className="py-2.5 px-4">
                  <button
                    type="button"
                    onClick={() => toggleSort('state')}
                    className="inline-flex items-center gap-1 hover:text-slate-800"
                  >
                    State / City <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-4">Type</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <SkeletonRows rows={5} cols={6} />
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <EmptyState
                      title="No customers found"
                      description={
                        search || typeFilter !== 'all' || stateFilter !== 'all'
                          ? 'Try adjusting your search or filter criteria.'
                          : 'Add your first customer to start creating commercial quotations.'
                      }
                      actionLabel={!search ? 'Add Customer' : undefined}
                      onAction={() => {
                        setEditing(null);
                        setFormOpen(true);
                      }}
                    />
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => openDetail(c)}
                        className="text-left group"
                      >
                        <p className="font-medium text-slate-900 group-hover:text-blue-700">
                          {c.companyName}
                        </p>
                        <p className="text-xs text-slate-500">{c.name}</p>
                      </button>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <p className="font-mono">{c.phone || '-'}</p>
                      <p className="text-slate-500 truncate max-w-[200px]">{c.email || '-'}</p>
                    </td>
                    <td className="py-3 px-4 text-xs font-mono text-slate-700">
                      {c.gstin || '-'}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">
                      <p>{c.state}</p>
                      {c.city && <p className="text-slate-500">{c.city}</p>}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 capitalize">
                      {c.customerType}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openDetail(c)}
                          title="View details & quotation history"
                          className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(c);
                            setFormOpen(true);
                          }}
                          title="Edit customer"
                          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(c)}
                            title="Delete customer"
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

      {/* Add/Edit Modal */}
      <CustomerFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editing={editing}
        teamUsers={teamUsers}
        onSaved={(saved) => {
          setCustomers((prev) => {
            const exists = prev.some((p) => p.id === saved.id);
            return exists ? prev.map((p) => (p.id === saved.id ? saved : p)) : [saved, ...prev];
          });
        }}
      />

      {/* Customer Detail & Quotation History Modal */}
      <Modal
        open={Boolean(detailCustomer)}
        onClose={() => setDetailCustomer(null)}
        title={detailCustomer?.companyName || 'Customer Details'}
        subtitle={detailCustomer ? `${detailCustomer.name} · ${detailCustomer.customerType}` : undefined}
        size="xl"
        footer={
          detailCustomer && (
            <>
              <button
                type="button"
                onClick={() => setDetailCustomer(null)}
                className={btnSecondaryCls}
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = detailCustomer;
                  setDetailCustomer(null);
                  onCreateQuoteForCustomer(target);
                }}
                className={btnPrimaryCls}
              >
                <Plus className="w-4 h-4" /> Create Quotation
              </button>
            </>
          )
        }
      >
        {detailCustomer && (
          <div className="space-y-6">
            <div className="grid sm:grid-cols-2 gap-4 text-xs pb-5 border-b border-slate-200">
              <div className="space-y-1.5">
                <p className="font-semibold text-slate-500 uppercase tracking-wider text-[10px]">
                  Contact & Tax
                </p>
                <p className="text-slate-800">{detailCustomer.email || '-'}</p>
                <p className="font-mono text-slate-800">{detailCustomer.phone || '-'}</p>
                {detailCustomer.altPhone && (
                  <p className="font-mono text-slate-600">Alt: {detailCustomer.altPhone}</p>
                )}
                <p className="font-mono text-slate-800">
                  GSTIN: {detailCustomer.gstin || 'Not provided'}
                </p>
              </div>
              <div className="space-y-1.5">
                <p className="font-semibold text-slate-500 uppercase tracking-wider text-[10px]">
                  Address
                </p>
                <p className="text-slate-700 whitespace-pre-line">
                  {detailCustomer.billingAddress || '-'}
                </p>
                <p className="text-slate-600">
                  {[detailCustomer.city, detailCustomer.state, detailCustomer.postalCode]
                    .filter(Boolean)
                    .join(', ')}
                </p>
                {detailCustomer.assignedToName && (
                  <p className="text-slate-500 pt-1">
                    Account Owner: {detailCustomer.assignedToName}
                  </p>
                )}
              </div>
            </div>

            {detailCustomer.notes && (
              <div className="text-xs">
                <p className="font-semibold text-slate-500 uppercase tracking-wider text-[10px] mb-1">
                  Notes
                </p>
                <p className="text-slate-700">{detailCustomer.notes}</p>
              </div>
            )}

            <div>
              <h3 className="text-sm font-semibold text-slate-900 mb-3">Quotation History</h3>
              <div className="border border-slate-200 rounded-md overflow-hidden">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 px-3 font-medium">Quote No.</th>
                      <th className="py-2 px-3 font-medium">Date</th>
                      <th className="py-2 px-3 font-medium">Valid Until</th>
                      <th className="py-2 px-3 font-medium">Status</th>
                      <th className="py-2 px-3 font-medium text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {loadingHistory ? (
                      <SkeletonRows rows={3} cols={5} />
                    ) : historyQuotes.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-slate-500">
                          No quotations created for this customer yet.
                        </td>
                      </tr>
                    ) : (
                      historyQuotes.map((q) => (
                        <tr key={q.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3">
                            <button
                              type="button"
                              onClick={() => {
                                setDetailCustomer(null);
                                onOpenQuotation(q.id);
                              }}
                              className="font-mono font-semibold text-blue-700 hover:underline"
                            >
                              {q.quoteNumber}
                              {q.revisionNumber > 1 ? ` Rev ${q.revisionNumber}` : ''}
                            </button>
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                            {q.quoteDate}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                            {q.validUntil}
                          </td>
                          <td className="py-2.5 px-3">
                            <QuotationStatusText status={q.status} />
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                            {formatCurrency(q.totals?.grandTotal || 0, company.currency)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Customer"
        message={`Delete "${deleteTarget?.companyName}" permanently? Existing quotations will retain their saved customer snapshots.`}
        confirmLabel="Delete"
        destructive
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
