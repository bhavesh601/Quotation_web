import React, { useEffect, useState } from 'react';
import { doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { CheckCircle2, Download, Printer, XCircle } from 'lucide-react';
import { db } from '../lib/firebase.ts';
import { downloadQuotationPdf } from '../lib/export.ts';
import { QuotationDocument } from '../components/QuotationDocument.tsx';
import type { PublicQuoteRecord } from '../types/index.ts';
import { btnPrimaryCls, btnSecondaryCls, inputCls, labelCls } from '../components/ui/Primitives.tsx';

export function PublicQuotePage({ token }: { token: string }) {
  const [data, setData] = useState<PublicQuoteRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const snap = await getDoc(doc(db, 'publicQuotes', token));
        if (!active) return;
        if (!snap.exists()) {
          setError('This quotation link is invalid or has been revoked.');
        } else {
          setData(snap.data() as PublicQuoteRecord);
        }
      } catch {
        if (active) setError('Unable to load quotation. Please check the link and try again.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [token]);

  const handleRespond = async (decision: 'accepted' | 'rejected') => {
    if (!data) return;
    setSubmitting(true);
    setError(null);
    try {
      await updateDoc(doc(db, 'publicQuotes', token), {
        status: decision,
        customerNote: note.trim().slice(0, 500),
        respondedAt: serverTimestamp(),
      });
      setData({ ...data, status: decision, customerNote: note.trim() });
    } catch {
      setError('Could not record your response. Please contact the sender directly.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePdf = async () => {
    if (!data) return;
    setDownloading(true);
    try {
      await downloadQuotationPdf(data.companySnapshot, data.quoteSnapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF download failed.');
    } finally {
      setDownloading(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <p className="text-sm text-slate-500">Loading quotation...</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-lg p-8 text-center">
          <h1 className="text-base font-semibold text-slate-900">Quotation Unavailable</h1>
          <p className="text-sm text-slate-600 mt-2">{error || 'Link not found.'}</p>
        </div>
      </div>
    );
  }

  const q = data.quoteSnapshot;
  return (
    <div className="min-h-screen bg-slate-100 py-8 px-4 sm:px-6">
      <div className="no-print max-w-4xl mx-auto mb-5 flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-md px-5 py-3.5">
        <div>
          <p className="text-sm font-semibold text-slate-900">
            Quotation {q.quoteNumber}
            {q.revisionNumber > 1 ? ` (Rev ${q.revisionNumber})` : ''}
          </p>
          <p className="text-xs text-slate-500">
            From {data.companySnapshot.companyName} · Status:{' '}
            <span className="font-semibold text-slate-800 capitalize">{data.status}</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => window.print()} className={btnSecondaryCls}>
            <Printer className="w-4 h-4" /> Print
          </button>
          <button type="button" onClick={handlePdf} disabled={downloading} className={btnPrimaryCls}>
            <Download className="w-4 h-4" /> {downloading ? 'Generating...' : 'Download PDF'}
          </button>
        </div>
      </div>

      <QuotationDocument
        company={data.companySnapshot}
        quoteNumber={q.quoteNumber}
        revisionNumber={q.revisionNumber}
        quoteDate={q.quoteDate}
        validUntil={q.validUntil}
        referenceNumber={q.referenceNumber}
        salespersonName={q.salespersonName}
        customer={q.customerSnapshot}
        taxType={q.taxType}
        gstMode={q.gstMode}
        items={q.items}
        totals={q.totals}
        paymentTerms={q.paymentTerms}
        deliveryTerms={q.deliveryTerms}
        warrantyInfo={q.warrantyInfo}
        notes={q.notes}
        termsAndConditions={q.termsAndConditions}
        additionalInstructions={q.additionalInstructions}
      />

      {/* Customer Accept / Reject Box */}
      <div className="no-print max-w-4xl mx-auto mt-5 bg-white border border-slate-200 rounded-md p-5">
        {data.status === 'pending' ? (
          <div className="space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Respond to this Quotation</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Confirm your acceptance or share feedback if changes are required.
              </p>
            </div>
            <div>
              <label className={labelCls} htmlFor="pub-note">
                Optional Note / PO Reference
              </label>
              <textarea
                id="pub-note"
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g., Approved against PO #PO-2026-084..."
                className={inputCls}
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleRespond('accepted')}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium rounded-md disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" /> Accept Quotation
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleRespond('rejected')}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-white border border-red-300 text-red-700 hover:bg-red-50 text-sm font-medium rounded-md disabled:opacity-50"
              >
                <XCircle className="w-4 h-4" /> Reject Quotation
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-3">
            {data.status === 'accepted' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 mt-0.5" />
            ) : (
              <XCircle className="w-5 h-5 text-red-600 mt-0.5" />
            )}
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Quotation {data.status === 'accepted' ? 'Accepted' : 'Rejected'}
              </p>
              {data.customerNote && (
                <p className="text-xs text-slate-600 mt-1">Note: {data.customerNote}</p>
              )}
              <p className="text-xs text-slate-500 mt-1">Your response has been recorded.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
