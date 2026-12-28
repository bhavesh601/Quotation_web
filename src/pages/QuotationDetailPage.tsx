import React, { useEffect, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  CalendarClock,
  Copy,
  Download,
  GitBranch,
  History,
  Link2,
  Mail,
  Pencil,
  Printer,
} from 'lucide-react';
import {
  db,
  generateShareToken,
  handleFirestoreError,
  logActivity,
  OperationType,
  parseFriendlyError,
} from '../lib/firebase.ts';
import { buildPdfRequestPayload, downloadQuotationPdf } from '../lib/export.ts';
import { formatCurrency } from '../lib/money.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { QuotationDocument } from '../components/QuotationDocument.tsx';
import {
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
  labelCls,
  Modal,
  QuotationStatusText,
  useToast,
} from '../components/ui/Primitives.tsx';
import type {
  EmailLogRecord,
  FollowUpRecord,
  QuotationRecord,
  QuotationRevisionRecord,
  QuotationStatus,
} from '../types/index.ts';

export function QuotationDetailPage({
  quotationId,
  onBack,
  onEdit,
  onRevise,
  onDuplicate,
}: {
  quotationId: string;
  onBack: () => void;
  onEdit: (q: QuotationRecord) => void;
  onRevise: (q: QuotationRecord) => void;
  onDuplicate: (q: QuotationRecord) => void;
}) {
  const { profile, company, isAdmin } = useAuth();
  const { toast } = useToast();

  const [quote, setQuote] = useState<QuotationRecord | null>(null);
  const [revisions, setRevisions] = useState<QuotationRevisionRecord[]>([]);
  const [emailLogs, setEmailLogs] = useState<EmailLogRecord[]>([]);
  const [followups, setFollowups] = useState<FollowUpRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);

  // Email modal
  const [emailOpen, setEmailOpen] = useState(false);
  const [emailTo, setEmailTo] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailMessage, setEmailMessage] = useState('');
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailResult, setEmailResult] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  // Revision comparison
  const [compareRev, setCompareRev] = useState<QuotationRevisionRecord | null>(null);

  // Share link
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [creatingLink, setCreatingLink] = useState(false);

  // Quick Follow-up
  const [fuOpen, setFuOpen] = useState(false);
  const [fuTitle, setFuTitle] = useState('');
  const [fuDate, setFuDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 3);
    return d.toISOString().slice(0, 10);
  });
  const [fuNotes, setFuNotes] = useState('');

  const loadAll = async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const snap = await getDoc(doc(db, 'quotations', quotationId));
      if (!snap.exists()) {
        setQuote(null);
        return;
      }
      const qData = { id: snap.id, ...(snap.data() as Omit<QuotationRecord, 'id'>) };

      // Check if customer accepted/rejected via public share link and sync status cleanly
      if (qData.shareToken && (qData.status === 'sent' || qData.status === 'viewed')) {
        try {
          const pubSnap = await getDoc(doc(db, 'publicQuotes', qData.shareToken));
          if (pubSnap.exists()) {
            const pub = pubSnap.data();
            if (pub.status === 'accepted' || pub.status === 'rejected') {
              await updateDoc(doc(db, 'quotations', qData.id), {
                status: pub.status,
                customerResponseNote: pub.customerNote || '',
                updatedAt: serverTimestamp(),
              });
              qData.status = pub.status;
              qData.customerResponseNote = pub.customerNote || '';
            }
          }
        } catch {
          // Non-fatal
        }
      }

      setQuote(qData);
      setEmailTo(qData.customerSnapshot?.email || '');
      setEmailSubject(`Quotation ${qData.quoteNumber} from ${company.companyName}`);
      setEmailMessage(
        `Dear ${qData.customerSnapshot?.name || 'Sir/Madam'},\n\nPlease find attached our commercial quotation ${qData.quoteNumber} totaling ${formatCurrency(qData.totals?.grandTotal || 0, company.currency)}, valid until ${qData.validUntil}.\n\nPlease reach out if you have any questions.\n\nRegards,\n${profile.displayName}\n${company.companyName}`
      );

      const mailQ = isAdmin
        ? query(collection(db, 'emailLogs'), where('quotationId', '==', quotationId), limit(20))
        : query(
            collection(db, 'emailLogs'),
            where('quotationId', '==', quotationId),
            where('sentByUid', '==', profile.uid),
            limit(20)
          );
      const fuQ = isAdmin
        ? query(collection(db, 'followups'), where('quotationId', '==', quotationId), limit(20))
        : query(
            collection(db, 'followups'),
            where('quotationId', '==', quotationId),
            where('assignedToUid', '==', profile.uid),
            limit(20)
          );

      const [revSnap, mailSnap, fuSnap] = await Promise.all([
        getDocs(
          query(
            collection(db, 'quotations', quotationId, 'revisions'),
            orderBy('revisionNumber', 'desc'),
            limit(20)
          )
        ).catch(() => null),
        getDocs(mailQ).catch(() => null),
        getDocs(fuQ).catch(() => null),
      ]);

      if (revSnap) {
        setRevisions(
          revSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<QuotationRevisionRecord, 'id'>) }))
        );
      }
      if (mailSnap) {
        setEmailLogs(
          mailSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EmailLogRecord, 'id'>) }))
        );
      }
      if (fuSnap) {
        setFollowups(
          fuSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FollowUpRecord, 'id'>) }))
        );
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.GET, `quotations/${quotationId}`);
      } catch (wrapped) {
        toast(parseFriendlyError(wrapped), 'error');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quotationId, profile?.uid]);

  const handleStatusChange = async (status: QuotationStatus) => {
    if (!quote || !profile) return;
    try {
      await updateDoc(doc(db, 'quotations', quote.id), {
        status,
        updatedAt: serverTimestamp(),
      });
      await logActivity({
        entityType: 'quotation',
        entityId: quote.id,
        entityLabel: quote.quoteNumber,
        action: 'status_changed',
        summary: `Updated ${quote.quoteNumber} status to ${status}`,
        actorUid: profile.uid,
        actorName: profile.displayName,
      });
      setQuote({ ...quote, status });
      toast(`Status updated to ${status}.`);
    } catch (err) {
      toast(parseFriendlyError(err), 'error');
    }
  };

  const handlePdf = async () => {
    if (!quote) return;
    setDownloading(true);
    try {
      await downloadQuotationPdf(company, quote);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'PDF download failed.', 'error');
    } finally {
      setDownloading(false);
    }
  };

  const handleCreateShareLink = async () => {
    if (!quote || !profile) return;
    setCreatingLink(true);
    try {
      const token = quote.shareToken && quote.shareToken.length >= 16 ? quote.shareToken : generateShareToken();
      if (token !== quote.shareToken) {
        await updateDoc(doc(db, 'quotations', quote.id), {
          shareToken: token,
          updatedAt: serverTimestamp(),
        });
      }
      await setDoc(doc(db, 'publicQuotes', token), {
        quotationId: quote.id,
        ownerUid: quote.createdByUid,
        quoteNumber: quote.quoteNumber,
        revisionNumber: quote.revisionNumber || 1,
        status: quote.status === 'accepted' || quote.status === 'rejected' ? quote.status : 'pending',
        companySnapshot: {
          companyName: company.companyName,
          logoDataUrl: company.logoDataUrl || '',
          address: company.address || '',
          city: company.city || '',
          state: company.state,
          postalCode: company.postalCode || '',
          email: company.email || '',
          phone: company.phone || '',
          website: company.website || '',
          gstin: company.gstin || '',
          bankName: company.bankName || '',
          accountName: company.accountName || '',
          accountNumber: company.accountNumber || '',
          ifscCode: company.ifscCode || '',
          branch: company.branch || '',
          currency: company.currency,
          accentColor: company.accentColor || '#0F2744',
        },
        quoteSnapshot: {
          quoteNumber: quote.quoteNumber,
          revisionNumber: quote.revisionNumber || 1,
          quoteDate: quote.quoteDate,
          validUntil: quote.validUntil,
          referenceNumber: quote.referenceNumber || '',
          salespersonName: quote.salespersonName || '',
          customerSnapshot: quote.customerSnapshot,
          taxType: quote.taxType,
          gstMode: quote.gstMode,
          items: quote.items,
          totals: quote.totals,
          paymentTerms: quote.paymentTerms || '',
          deliveryTerms: quote.deliveryTerms || '',
          warrantyInfo: quote.warrantyInfo || '',
          notes: quote.notes || '',
          termsAndConditions: quote.termsAndConditions || '',
          additionalInstructions: quote.additionalInstructions || '',
        },
        createdAt: serverTimestamp(),
      });

      const url = `${window.location.origin}/?share=${token}`;
      setShareUrl(url);
      await navigator.clipboard?.writeText(url).catch(() => {});
      toast('Public share link created and copied to clipboard.');
    } catch (err) {
      toast(parseFriendlyError(err), 'error');
    } finally {
      setCreatingLink(false);
    }
  };

  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quote || !profile) return;
    setSendingEmail(true);
    setEmailResult(null);

    try {
      const payload = buildPdfRequestPayload(company, quote);
      const res = await fetch('/api/quotations/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: emailTo.trim(),
          subject: emailSubject.trim(),
          message: emailMessage.trim(),
          payload,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        const logStatus = data.configured === false ? 'unconfigured' : 'failed';
        await addDoc(collection(db, 'emailLogs'), {
          quotationId: quote.id,
          quoteNumber: quote.quoteNumber,
          recipientEmail: emailTo.trim().slice(0, 180),
          subject: emailSubject.trim().slice(0, 240),
          bodyPreview: emailMessage.trim().slice(0, 600),
          status: logStatus,
          errorMessage: (data.message || data.error || 'Delivery failed').slice(0, 400),
          sentByUid: profile.uid,
          sentByName: profile.displayName,
          createdAt: serverTimestamp(),
        });
        setEmailResult({ kind: 'error', text: data.message || data.error || 'Email could not be sent.' });
        await loadAll();
        return;
      }

      await addDoc(collection(db, 'emailLogs'), {
        quotationId: quote.id,
        quoteNumber: quote.quoteNumber,
        recipientEmail: emailTo.trim().slice(0, 180),
        subject: emailSubject.trim().slice(0, 240),
        bodyPreview: emailMessage.trim().slice(0, 600),
        status: 'sent',
        sentByUid: profile.uid,
        sentByName: profile.displayName,
        createdAt: serverTimestamp(),
      });

      if (quote.status === 'draft') {
        await updateDoc(doc(db, 'quotations', quote.id), {
          status: 'sent',
          updatedAt: serverTimestamp(),
        });
      }

      setEmailResult({ kind: 'ok', text: `Quotation emailed successfully to ${emailTo.trim()} with PDF attached.` });
      await loadAll();
    } catch (err) {
      setEmailResult({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to send email.',
      });
    } finally {
      setSendingEmail(false);
    }
  };

  const handleAddFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quote || !profile || !fuTitle.trim()) return;
    try {
      await addDoc(collection(db, 'followups'), {
        title: fuTitle.trim().slice(0, 160),
        notes: fuNotes.trim().slice(0, 1000),
        dueDate: fuDate,
        status: 'pending',
        priority: 'medium',
        type: 'call',
        customerId: quote.customerId,
        customerName: quote.customerSnapshot?.companyName || '',
        quotationId: quote.id,
        quoteNumber: quote.quoteNumber,
        assignedToUid: profile.uid,
        assignedToName: profile.displayName,
        createdByUid: profile.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      toast('Follow-up scheduled.');
      setFuOpen(false);
      setFuTitle('');
      setFuNotes('');
      await loadAll();
    } catch (err) {
      toast(parseFriendlyError(err), 'error');
    }
  };

  if (loading) {
    return <p className="text-sm text-slate-500 py-12 text-center">Loading quotation...</p>;
  }

  if (!quote) {
    return (
      <div className="bg-white border border-slate-200 rounded-md p-10 text-center">
        <p className="text-sm font-semibold text-slate-900">Quotation not found</p>
        <button type="button" onClick={onBack} className={`${btnSecondaryCls} mt-4`}>
          Back to All Quotations
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="no-print bg-white border border-slate-200 rounded-md p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={onBack}
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded mt-0.5"
            aria-label="Back to quotations"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="font-display text-lg font-semibold text-slate-900">
                {quote.quoteNumber}
                {quote.revisionNumber > 1 ? ` (Rev ${quote.revisionNumber})` : ''}
              </h2>
              <span className="text-slate-300">·</span>
              <QuotationStatusText status={quote.status} />
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {quote.customerSnapshot?.companyName} ·{' '}
              <span className="font-mono font-semibold text-slate-800">
                {formatCurrency(quote.totals?.grandTotal || 0, company.currency)}
              </span>
              {quote.customerResponseNote ? ` · Customer note: "${quote.customerResponseNote}"` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={quote.status}
            onChange={(e) => handleStatusChange(e.target.value as QuotationStatus)}
            className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-md text-slate-800"
            aria-label="Update status"
          >
            <option value="draft">Draft</option>
            <option value="sent">Sent</option>
            <option value="viewed">Viewed</option>
            <option value="accepted">Accepted</option>
            <option value="rejected">Rejected</option>
            <option value="expired">Expired</option>
          </select>
          <button type="button" onClick={() => onEdit(quote)} className={btnSecondaryCls}>
            <Pencil className="w-3.5 h-3.5" /> Edit
          </button>
          <button type="button" onClick={() => onRevise(quote)} className={btnSecondaryCls}>
            <GitBranch className="w-3.5 h-3.5" /> New Revision
          </button>
          <button type="button" onClick={() => onDuplicate(quote)} className={btnSecondaryCls}>
            <Copy className="w-3.5 h-3.5" /> Duplicate
          </button>
          <button type="button" onClick={() => window.print()} className={btnSecondaryCls}>
            <Printer className="w-3.5 h-3.5" /> Print
          </button>
          <button type="button" onClick={handlePdf} disabled={downloading} className={btnSecondaryCls}>
            <Download className="w-3.5 h-3.5" /> {downloading ? 'PDF...' : 'PDF'}
          </button>
          <button
            type="button"
            onClick={handleCreateShareLink}
            disabled={creatingLink}
            className={btnSecondaryCls}
          >
            <Link2 className="w-3.5 h-3.5" /> Share Link
          </button>
          <button
            type="button"
            onClick={() => {
              setEmailResult(null);
              setEmailOpen(true);
            }}
            className={btnPrimaryCls}
          >
            <Mail className="w-3.5 h-3.5" /> Send Email
          </button>
        </div>
      </div>

      {shareUrl && (
        <div className="no-print bg-blue-50 border border-blue-200 rounded-md px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="min-w-0">
            <span className="font-semibold text-blue-900">Public Customer Link: </span>
            <span className="font-mono text-blue-800 break-all">{shareUrl}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(shareUrl);
              toast('Copied link.');
            }}
            className="text-blue-800 font-semibold hover:underline shrink-0"
          >
            Copy link
          </button>
        </div>
      )}

      {/* Commercial Document */}
      <QuotationDocument
        company={company}
        quoteNumber={quote.quoteNumber}
        revisionNumber={quote.revisionNumber}
        quoteDate={quote.quoteDate}
        validUntil={quote.validUntil}
        referenceNumber={quote.referenceNumber}
        salespersonName={quote.salespersonName}
        customer={quote.customerSnapshot}
        taxType={quote.taxType}
        gstMode={quote.gstMode}
        items={quote.items}
        totals={quote.totals}
        paymentTerms={quote.paymentTerms}
        deliveryTerms={quote.deliveryTerms}
        warrantyInfo={quote.warrantyInfo}
        notes={quote.notes}
        termsAndConditions={quote.termsAndConditions}
        additionalInstructions={quote.additionalInstructions}
      />

      {/* Revision History, Follow-ups, and Email Logs */}
      <div className="no-print grid lg:grid-cols-3 gap-5 max-w-4xl mx-auto">
        {/* Revisions */}
        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-slate-500" /> Revision History
            </h3>
            <button
              type="button"
              onClick={() => onRevise(quote)}
              className="text-xs text-blue-700 font-medium hover:underline"
            >
              + Revise
            </button>
          </div>
          {revisions.length === 0 ? (
            <p className="text-xs text-slate-500">Current version is Rev {quote.revisionNumber}. No prior revisions archived.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {revisions.map((r) => (
                <div key={r.id} className="py-2 text-xs flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono font-semibold text-slate-900">Rev {r.revisionNumber}</p>
                    <p className="text-slate-600">{r.changeSummary}</p>
                    <p className="font-mono text-slate-500 mt-0.5">
                      {formatCurrency(r.grandTotal, company.currency)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCompareRev(r)}
                    className="text-blue-700 font-medium hover:underline shrink-0"
                  >
                    Compare
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Linked Follow-ups */}
        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5">
              <CalendarClock className="w-3.5 h-3.5 text-slate-500" /> Follow-ups
            </h3>
            <button
              type="button"
              onClick={() => setFuOpen(true)}
              className="text-xs text-blue-700 font-medium hover:underline"
            >
              + Add
            </button>
          </div>
          {followups.length === 0 ? (
            <p className="text-xs text-slate-500">No follow-up reminders linked to this quotation.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {followups.map((f) => (
                <div key={f.id} className="py-2 text-xs">
                  <p className={`font-medium ${f.status === 'completed' ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                    {f.title}
                  </p>
                  <p className="font-mono text-slate-500 mt-0.5">
                    Due {f.dueDate} · {f.status}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Email Dispatch Logs */}
        <div className="bg-white border border-slate-200 rounded-md p-4">
          <h3 className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5 mb-3">
            <Mail className="w-3.5 h-3.5 text-slate-500" /> Email History
          </h3>
          {emailLogs.length === 0 ? (
            <p className="text-xs text-slate-500">No emails sent for this quotation yet.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {emailLogs.map((log) => (
                <div key={log.id} className="py-2 text-xs">
                  <p className="font-medium text-slate-900 truncate">{log.recipientEmail}</p>
                  <p
                    className={`capitalize font-medium ${
                      log.status === 'sent' ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {log.status}
                  </p>
                  {log.errorMessage && (
                    <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">{log.errorMessage}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Email Modal */}
      <Modal
        open={emailOpen}
        onClose={() => !sendingEmail && setEmailOpen(false)}
        title={`Send ${quote.quoteNumber} via Email`}
        subtitle="The server generates and attaches the PDF quotation when SMTP is configured."
        size="md"
        footer={
          <>
            <button type="button" onClick={() => setEmailOpen(false)} className={btnSecondaryCls}>
              Close
            </button>
            <button type="submit" form="email-quote-form" disabled={sendingEmail} className={btnPrimaryCls}>
              {sendingEmail ? 'Sending...' : 'Send Email with PDF'}
            </button>
          </>
        }
      >
        <form id="email-quote-form" onSubmit={handleSendEmail} className="space-y-4">
          {emailResult && (
            <div
              className={`px-3 py-2.5 rounded-md text-xs border leading-relaxed ${
                emailResult.kind === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-amber-50 border-amber-200 text-amber-800'
              }`}
            >
              {emailResult.text}
            </div>
          )}
          <div>
            <label className={labelCls}>Recipient Email *</label>
            <input
              type="email"
              required
              value={emailTo}
              onChange={(e) => setEmailTo(e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Subject *</label>
            <input
              required
              value={emailSubject}
              onChange={(e) => setEmailSubject(e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Message</label>
            <textarea
              rows={5}
              value={emailMessage}
              onChange={(e) => setEmailMessage(e.target.value)}
              className={inputCls}
            />
          </div>
        </form>
      </Modal>

      {/* Side-by-side Revision Comparison Modal */}
      <Modal
        open={Boolean(compareRev)}
        onClose={() => setCompareRev(null)}
        title={`Compare Revision ${compareRev?.revisionNumber} vs Current (Rev ${quote.revisionNumber})`}
        size="xl"
      >
        {compareRev && (
          <div className="grid md:grid-cols-2 gap-4 text-xs">
            <div className="border border-slate-200 rounded-md p-4 bg-slate-50">
              <p className="font-mono font-semibold text-slate-800 mb-1">
                Previous: Rev {compareRev.revisionNumber}
              </p>
              <p className="text-slate-500 mb-3">
                Grand Total:{' '}
                <span className="font-mono font-bold text-slate-900">
                  {formatCurrency(compareRev.grandTotal, company.currency)}
                </span>
              </p>
              <ul className="space-y-2 divide-y divide-slate-200">
                {(compareRev.snapshot.items || []).map((it, i) => (
                  <li key={i} className="pt-2 flex justify-between gap-2">
                    <span className="text-slate-700">
                      {it.name} ({it.qty} {it.unit})
                    </span>
                    <span className="font-mono tabular-nums text-slate-900 shrink-0">
                      {formatCurrency(it.lineTotal, company.currency)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="border border-blue-200 rounded-md p-4 bg-blue-50/30">
              <p className="font-mono font-semibold text-blue-900 mb-1">
                Current: Rev {quote.revisionNumber}
              </p>
              <p className="text-slate-600 mb-3">
                Grand Total:{' '}
                <span className="font-mono font-bold text-slate-900">
                  {formatCurrency(quote.totals?.grandTotal || 0, company.currency)}
                </span>
              </p>
              <ul className="space-y-2 divide-y divide-slate-200">
                {(quote.items || []).map((it, i) => (
                  <li key={i} className="pt-2 flex justify-between gap-2">
                    <span className="text-slate-700">
                      {it.name} ({it.qty} {it.unit})
                    </span>
                    <span className="font-mono tabular-nums text-slate-900 shrink-0">
                      {formatCurrency(it.lineTotal, company.currency)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </Modal>

      {/* Quick Follow-up Modal */}
      <Modal
        open={fuOpen}
        onClose={() => setFuOpen(false)}
        title="Schedule Follow-up Reminder"
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setFuOpen(false)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" form="quick-fu-form" className={btnPrimaryCls}>
              Save Reminder
            </button>
          </>
        }
      >
        <form id="quick-fu-form" onSubmit={handleAddFollowUp} className="space-y-3">
          <div>
            <label className={labelCls}>Title *</label>
            <input
              required
              value={fuTitle}
              onChange={(e) => setFuTitle(e.target.value)}
              placeholder="Call regarding commercial approval"
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Due Date *</label>
            <input
              type="date"
              required
              value={fuDate}
              onChange={(e) => setFuDate(e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </div>
          <div>
            <label className={labelCls}>Notes</label>
            <textarea
              rows={2}
              value={fuNotes}
              onChange={(e) => setFuNotes(e.target.value)}
              className={inputCls}
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
