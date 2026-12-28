import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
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
import { Check, Plus, Trash2 } from 'lucide-react';
import { db, handleFirestoreError, logActivity, OperationType, parseFriendlyError } from '../lib/firebase.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  btnPrimaryCls,
  btnSecondaryCls,
  EmptyState,
  inputCls,
  labelCls,
  Modal,
  SkeletonRows,
  useToast,
} from '../components/ui/Primitives.tsx';
import type {
  CustomerRecord,
  FollowUpPriority,
  FollowUpRecord,
  FollowUpType,
  QuotationRecord,
  UserProfile,
} from '../types/index.ts';

export function FollowUpsPage({
  onOpenQuotation,
}: {
  onOpenQuotation: (id: string) => void;
}) {
  const { profile, isAdmin } = useAuth();
  const { toast } = useToast();

  const [items, setItems] = useState<FollowUpRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [quotations, setQuotations] = useState<QuotationRecord[]>([]);
  const [teamUsers, setTeamUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'pending' | 'overdue' | 'completed' | 'all'>('pending');

  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [dueDate, setDueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [priority, setPriority] = useState<FollowUpPriority>('medium');
  const [type, setType] = useState<FollowUpType>('call');
  const [customerId, setCustomerId] = useState('');
  const [quotationId, setQuotationId] = useState('');
  const [assignedToUid, setAssignedToUid] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const fuQ = isAdmin
        ? query(collection(db, 'followups'), limit(200))
        : query(collection(db, 'followups'), where('assignedToUid', '==', profile.uid), limit(200));
      const cQ = isAdmin
        ? query(collection(db, 'customers'), limit(200))
        : query(collection(db, 'customers'), where('assignedToUid', '==', profile.uid), limit(200));
      const qQ = isAdmin
        ? query(collection(db, 'quotations'), limit(200))
        : query(collection(db, 'quotations'), where('salespersonUid', '==', profile.uid), limit(200));

      const [fuSnap, cSnap, qSnap] = await Promise.all([
        getDocs(fuQ),
        getDocs(cQ),
        getDocs(qQ),
      ]);

      const fList = fuSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FollowUpRecord, 'id'>) }));
      fList.sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
      setItems(fList);

      setCustomers(cSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CustomerRecord, 'id'>) })));
      setQuotations(qSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<QuotationRecord, 'id'>) })));

      if (isAdmin) {
        const uSnap = await getDocs(query(collection(db, 'users'), limit(100)));
        setTeamUsers(uSnap.docs.map((d) => d.data() as UserProfile));
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, 'followups');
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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !customerId || !title.trim()) {
      toast('Title and customer are required.', 'error');
      return;
    }
    setSaving(true);
    try {
      const cust = customers.find((c) => c.id === customerId);
      const quote = quotations.find((q) => q.id === quotationId);
      const targetUid = isAdmin && assignedToUid ? assignedToUid : profile.uid;
      const targetUser = teamUsers.find((u) => u.uid === targetUid);

      await addDoc(collection(db, 'followups'), {
        title: title.trim().slice(0, 160),
        notes: notes.trim().slice(0, 1000),
        dueDate,
        status: 'pending',
        priority,
        type,
        customerId,
        customerName: (cust?.companyName || '').slice(0, 160),
        quotationId: quotationId || '',
        quoteNumber: quote?.quoteNumber || '',
        assignedToUid: targetUid,
        assignedToName: (targetUser?.displayName || profile.displayName).slice(0, 120),
        createdByUid: profile.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await logActivity({
        entityType: 'followup',
        entityId: customerId,
        entityLabel: cust?.companyName || 'Customer',
        action: 'scheduled',
        summary: `Scheduled follow-up: ${title.trim()} (due ${dueDate})`,
        actorUid: profile.uid,
        actorName: profile.displayName,
      });

      toast('Follow-up scheduled.');
      setOpen(false);
      setTitle('');
      setNotes('');
      setQuotationId('');
      await loadData();
    } catch (err) {
      toast(parseFriendlyError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleComplete = async (item: FollowUpRecord) => {
    const next = item.status === 'completed' ? 'pending' : 'completed';
    try {
      await updateDoc(doc(db, 'followups', item.id), {
        status: next,
        completedAt: next === 'completed' ? serverTimestamp() : null,
        updatedAt: serverTimestamp(),
      });
      setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, status: next } : x)));
      toast(next === 'completed' ? 'Marked completed.' : 'Reopened follow-up.');
    } catch (err) {
      toast(parseFriendlyError(err), 'error');
    }
  };

  const removeItem = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'followups', id));
      setItems((prev) => prev.filter((x) => x.id !== id));
      toast('Follow-up removed.');
    } catch (err) {
      toast(parseFriendlyError(err), 'error');
    }
  };

  const todayISO = new Date().toISOString().slice(0, 10);

  const filtered = useMemo(() => {
    return items.filter((i) => {
      if (tab === 'pending') return i.status === 'pending';
      if (tab === 'overdue') return i.status === 'pending' && i.dueDate < todayISO;
      if (tab === 'completed') return i.status === 'completed';
      return true;
    });
  }, [items, tab, todayISO]);

  const counts = useMemo(
    () => ({
      pending: items.filter((i) => i.status === 'pending').length,
      overdue: items.filter((i) => i.status === 'pending' && i.dueDate < todayISO).length,
      completed: items.filter((i) => i.status === 'completed').length,
      all: items.length,
    }),
    [items, todayISO]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-md">
          {(['pending', 'overdue', 'completed', 'all'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`px-3 py-1.5 text-xs font-medium rounded capitalize transition-colors ${
                tab === t ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t} <span className={`font-mono ml-1 ${t === 'overdue' && counts.overdue > 0 ? 'text-red-600' : 'text-slate-400'}`}>{counts[t]}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            setAssignedToUid(profile?.uid || '');
            setCustomerId(customers[0]?.id || '');
            setOpen(true);
          }}
          className={btnPrimaryCls}
        >
          <Plus className="w-4 h-4" /> Add Follow-up
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4 w-10">Done</th>
                <th className="py-2.5 px-4">Task & Notes</th>
                <th className="py-2.5 px-4">Customer / Quote</th>
                <th className="py-2.5 px-4">Type / Priority</th>
                <th className="py-2.5 px-4">Due Date</th>
                <th className="py-2.5 px-4">Assigned</th>
                <th className="py-2.5 px-4 text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <SkeletonRows rows={4} cols={7} />
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      title="No follow-ups in this view"
                      description="Schedule follow-up calls, emails, or meetings linked to your quotations."
                    />
                  </td>
                </tr>
              ) : (
                filtered.map((f) => {
                  const overdue = f.status === 'pending' && f.dueDate < todayISO;
                  return (
                    <tr key={f.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => toggleComplete(f)}
                          className={`w-5 h-5 rounded border flex items-center justify-center transition-colors ${
                            f.status === 'completed'
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'border-slate-300 hover:border-blue-600'
                          }`}
                          aria-label="Toggle completed"
                        >
                          {f.status === 'completed' && <Check className="w-3.5 h-3.5" />}
                        </button>
                      </td>
                      <td className="py-3 px-4 max-w-[300px]">
                        <p className={`text-xs font-medium ${f.status === 'completed' ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                          {f.title}
                        </p>
                        {f.notes && <p className="text-[11px] text-slate-500 mt-0.5 truncate">{f.notes}</p>}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <p className="text-slate-800 font-medium">{f.customerName || '-'}</p>
                        {f.quotationId && f.quoteNumber && (
                          <button
                            type="button"
                            onClick={() => onOpenQuotation(f.quotationId!)}
                            className="font-mono text-blue-700 hover:underline text-[11px]"
                          >
                            {f.quoteNumber}
                          </button>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs capitalize text-slate-600 whitespace-nowrap">
                        {f.type} ·{' '}
                        <span className={f.priority === 'high' ? 'text-red-700 font-semibold' : f.priority === 'medium' ? 'text-amber-700 font-medium' : 'text-slate-500'}>
                          {f.priority}
                        </span>
                      </td>
                      <td className={`py-3 px-4 font-mono text-xs whitespace-nowrap ${overdue ? 'text-red-700 font-semibold' : 'text-slate-600'}`}>
                        {overdue ? `${f.dueDate} (overdue)` : f.dueDate}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {f.assignedToName || '-'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => removeItem(f.id)}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                          aria-label="Delete follow-up"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Schedule Follow-up"
        size="md"
        footer={
          <>
            <button type="button" onClick={() => setOpen(false)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" form="followup-form" disabled={saving} className={btnPrimaryCls}>
              {saving ? 'Saving...' : 'Save Follow-up'}
            </button>
          </>
        }
      >
        <form id="followup-form" onSubmit={handleSave} className="space-y-4">
          <div>
            <label className={labelCls}>Title *</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Follow up on revised commercial terms"
              className={inputCls}
            />
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Customer *</label>
              <select
                required
                value={customerId}
                onChange={(e) => {
                  setCustomerId(e.target.value);
                  setQuotationId('');
                }}
                className={inputCls}
              >
                <option value="">Select customer...</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.companyName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Linked Quotation (optional)</label>
              <select
                value={quotationId}
                onChange={(e) => setQuotationId(e.target.value)}
                className={inputCls}
              >
                <option value="">None</option>
                {quotations
                  .filter((q) => !customerId || q.customerId === customerId)
                  .map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.quoteNumber}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Due Date *</label>
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className={`${inputCls} font-mono`}
              />
            </div>
            <div>
              <label className={labelCls}>Interaction Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as FollowUpType)}
                className={inputCls}
              >
                <option value="call">Phone Call</option>
                <option value="email">Email</option>
                <option value="meeting">Meeting</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="note">Internal Note</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as FollowUpPriority)}
                className={inputCls}
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
            {isAdmin && teamUsers.length > 0 && (
              <div>
                <label className={labelCls}>Assign To</label>
                <select
                  value={assignedToUid}
                  onChange={(e) => setAssignedToUid(e.target.value)}
                  className={inputCls}
                >
                  {teamUsers.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.displayName}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <div>
            <label className={labelCls}>Notes</label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={inputCls}
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
