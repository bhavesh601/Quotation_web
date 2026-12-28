import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Download,
  Lock,
  Plus,
  Printer,
  Search,
  Trash2,
} from 'lucide-react';
import {
  db,
  generateShareToken,
  handleFirestoreError,
  logActivity,
  OperationType,
  parseFriendlyError,
} from '../lib/firebase.ts';
import { downloadQuotationPdf } from '../lib/export.ts';
import {
  amountInWords,
  calculateQuotation,
  determineTaxType,
  formatCurrency,
  formatQuoteNumber,
  GST_RATES,
  INDIAN_STATES,
  PRODUCT_UNITS,
  type DiscountType,
  type GstMode,
  type QuotationLineInput,
} from '../lib/money.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { CustomerFormModal } from '../components/CustomerFormModal.tsx';
import { QuotationDocument } from '../components/QuotationDocument.tsx';
import {
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
  labelCls,
  Modal,
  useToast,
} from '../components/ui/Primitives.tsx';
import type {
  CustomerRecord,
  ProductRecord,
  QuotationRecord,
  QuotationStatus,
  UserProfile,
} from '../types/index.ts';

const STEPS = [
  { id: 1, label: 'Customer' },
  { id: 2, label: 'Details' },
  { id: 3, label: 'Line Items' },
  { id: 4, label: 'Calculations' },
  { id: 5, label: 'Terms' },
  { id: 6, label: 'Preview & Save' },
];

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + (days || 30));
  return d.toISOString().slice(0, 10);
}

export interface BuilderModeProps {
  mode: 'create' | 'edit' | 'revise' | 'duplicate';
  initialQuotation?: QuotationRecord | null;
  initialCustomer?: CustomerRecord | null;
  onCancel: () => void;
  onSaved: (quotationId: string) => void;
}

export function QuotationBuilderPage({
  mode,
  initialQuotation,
  initialCustomer,
  onCancel,
  onSaved,
}: BuilderModeProps) {
  const { profile, company, isAdmin, refreshCompany } = useAuth();
  const { toast } = useToast();

  const [step, setStep] = useState(1);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [teamUsers, setTeamUsers] = useState<UserProfile[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(true);

  // Builder State (preserved seamlessly across all steps)
  const [customerId, setCustomerId] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [quickAddCustOpen, setQuickAddCustOpen] = useState(false);

  const [quoteNumber, setQuoteNumber] = useState(() =>
    formatQuoteNumber(company.quotePrefix, company.quoteNextNumber)
  );
  const [quoteDate, setQuoteDate] = useState(todayISO());
  const [validUntil, setValidUntil] = useState(addDaysISO(company.defaultValidityDays || 30));
  const [referenceNumber, setReferenceNumber] = useState('');
  const [salespersonUid, setSalespersonUid] = useState(profile?.uid || '');
  const [salespersonName, setSalespersonName] = useState(profile?.displayName || '');
  const [gstMode, setGstMode] = useState<GstMode>(company.gstMode || 'exclusive');
  const [customerStateOverride, setCustomerStateOverride] = useState('');

  const [items, setItems] = useState<QuotationLineInput[]>([]);
  const [globalDiscountType, setGlobalDiscountType] = useState<DiscountType>('percent');
  const [globalDiscountValue, setGlobalDiscountValue] = useState<number>(0);

  const [paymentTerms, setPaymentTerms] = useState(company.defaultPaymentTerms || '');
  const [deliveryTerms, setDeliveryTerms] = useState(company.defaultDeliveryTerms || '');
  const [warrantyInfo, setWarrantyInfo] = useState(company.defaultWarrantyTerms || '');
  const [notes, setNotes] = useState('');
  const [termsAndConditions, setTermsAndConditions] = useState(company.defaultTerms || '');
  const [additionalInstructions, setAdditionalInstructions] = useState('');
  const [changeSummary, setChangeSummary] = useState('');

  // Product picker modal
  const [pickerOpen, setPickerOpen] = useState(false);
  const [prodSearch, setProdSearch] = useState('');
  const [prodCat, setProdCat] = useState('all');

  const [saving, setSaving] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  // Hydrate references
  useEffect(() => {
    if (!profile) return;
    let active = true;
    (async () => {
      setLoadingRefs(true);
      try {
        const custQ = isAdmin
          ? query(collection(db, 'customers'), limit(250))
          : query(collection(db, 'customers'), where('assignedToUid', '==', profile.uid), limit(250));
        const prodQ = query(
          collection(db, 'products'),
          where('status', '==', 'active'),
          limit(300)
        );
        const [cSnap, pSnap] = await Promise.all([getDocs(custQ), getDocs(prodQ)]);
        if (!active) return;
        const cList = cSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CustomerRecord, 'id'>) }));
        cList.sort((a, b) => a.companyName.localeCompare(b.companyName));
        setCustomers(cList);
        const pList = pSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ProductRecord, 'id'>) }));
        pList.sort((a, b) => a.name.localeCompare(b.name));
        setProducts(pList);

        if (isAdmin) {
          const uSnap = await getDocs(query(collection(db, 'users'), limit(100)));
          if (active) setTeamUsers(uSnap.docs.map((d) => d.data() as UserProfile));
        }
      } catch (err) {
        toast(parseFriendlyError(err), 'error');
      } finally {
        if (active) setLoadingRefs(false);
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid, isAdmin]);

  // Pre-fill state based on mode
  useEffect(() => {
    if (initialQuotation && (mode === 'edit' || mode === 'revise' || mode === 'duplicate')) {
      setCustomerId(initialQuotation.customerId);
      setCustomerStateOverride(initialQuotation.customerSnapshot?.state || '');
      if (mode === 'duplicate') {
        setQuoteNumber(formatQuoteNumber(company.quotePrefix, company.quoteNextNumber));
        setQuoteDate(todayISO());
        setValidUntil(addDaysISO(company.defaultValidityDays || 30));
      } else {
        setQuoteNumber(initialQuotation.quoteNumber);
        setQuoteDate(initialQuotation.quoteDate);
        setValidUntil(initialQuotation.validUntil);
      }
      setReferenceNumber(initialQuotation.referenceNumber || '');
      setSalespersonUid(initialQuotation.salespersonUid || profile?.uid || '');
      setSalespersonName(initialQuotation.salespersonName || profile?.displayName || '');
      setGstMode(initialQuotation.gstMode || 'exclusive');
      setItems(
        (initialQuotation.items || []).map((it) => ({
          id: it.id || `li_${Math.random().toString(36).slice(2, 8)}`,
          productId: it.productId,
          isCustom: Boolean(it.isCustom),
          name: it.name,
          sku: it.sku,
          hsnCode: it.hsnCode || '',
          description: it.description || '',
          unit: it.unit || 'Pieces',
          qty: Number(it.qty) || 1,
          unitPrice: Number(it.unitPrice) || 0,
          discountType: it.discountType || 'percent',
          discountValue: Number(it.discountValue) || 0,
          gstRate: Number(it.gstRate) || 0,
        }))
      );
      setGlobalDiscountType(initialQuotation.globalDiscountType || 'percent');
      setGlobalDiscountValue(Number(initialQuotation.globalDiscountValue) || 0);
      setPaymentTerms(initialQuotation.paymentTerms || '');
      setDeliveryTerms(initialQuotation.deliveryTerms || '');
      setWarrantyInfo(initialQuotation.warrantyInfo || '');
      setNotes(initialQuotation.notes || '');
      setTermsAndConditions(initialQuotation.termsAndConditions || '');
      setAdditionalInstructions(initialQuotation.additionalInstructions || '');
      if (mode === 'edit' || mode === 'revise') setStep(3);
    } else if (initialCustomer) {
      setCustomerId(initialCustomer.id);
      setCustomerStateOverride(initialCustomer.state);
      setStep(2);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, initialQuotation?.id, initialCustomer?.id]);

  const selectedCustomer = useMemo(
    () =>
      customers.find((c) => c.id === customerId) ||
      (initialCustomer && initialCustomer.id === customerId ? initialCustomer : null),
    [customers, customerId, initialCustomer]
  );

  const effectiveCustomerSnapshot = useMemo(() => {
    if (selectedCustomer) {
      return {
        name: selectedCustomer.name,
        companyName: selectedCustomer.companyName,
        email: selectedCustomer.email,
        phone: selectedCustomer.phone,
        billingAddress: selectedCustomer.billingAddress || '',
        shippingAddress: selectedCustomer.shippingAddress || selectedCustomer.billingAddress || '',
        gstin: selectedCustomer.gstin || '',
        state: customerStateOverride || selectedCustomer.state,
        city: selectedCustomer.city || '',
        postalCode: selectedCustomer.postalCode || '',
      };
    }
    if (initialQuotation?.customerSnapshot && customerId === initialQuotation.customerId) {
      return {
        ...initialQuotation.customerSnapshot,
        state: customerStateOverride || initialQuotation.customerSnapshot.state,
      };
    }
    return {
      name: '',
      companyName: '',
      email: '',
      phone: '',
      billingAddress: '',
      shippingAddress: '',
      gstin: '',
      state: company.state || 'Maharashtra',
      city: '',
      postalCode: '',
    };
  }, [selectedCustomer, initialQuotation, customerId, customerStateOverride, company.state]);

  const taxType = useMemo(
    () => determineTaxType(company.state, effectiveCustomerSnapshot.state),
    [company.state, effectiveCustomerSnapshot.state]
  );

  const calculated = useMemo(
    () =>
      calculateQuotation(items, taxType, gstMode, globalDiscountType, globalDiscountValue),
    [items, taxType, gstMode, globalDiscountType, globalDiscountValue]
  );

  const addCatalogProduct = (p: ProductRecord) => {
    // Save immutable snapshot of centralized master product details
    setItems((prev) => [
      ...prev,
      {
        id: `li_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        productId: p.id,
        isCustom: false,
        name: p.name,
        sku: p.sku,
        hsnCode: p.hsnCode || '',
        description: p.description || '',
        unit: p.unit,
        qty: 1,
        unitPrice: p.unitPrice,
        discountType: 'percent',
        discountValue: 0,
        gstRate: p.gstRate,
      },
    ]);
    setPickerOpen(false);
    toast(`Added snapshot: ${p.name}`);
  };

  const addCustomItem = () => {
    setItems((prev) => [
      ...prev,
      {
        id: `custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        isCustom: true,
        name: '',
        sku: 'CUSTOM',
        hsnCode: '',
        description: '',
        unit: 'Services',
        qty: 1,
        unitPrice: 0,
        discountType: 'percent',
        discountValue: 0,
        gstRate: 18,
      },
    ]);
  };

  const updateLine = (id: string, patch: Partial<QuotationLineInput>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const removeLine = (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
  };

  const saveDefaultTerms = async () => {
    if (!isAdmin || !profile) return;
    try {
      await updateDoc(doc(db, 'settings', 'company'), {
        defaultPaymentTerms: paymentTerms.slice(0, 500),
        defaultDeliveryTerms: deliveryTerms.slice(0, 500),
        defaultWarrantyTerms: warrantyInfo.slice(0, 500),
        defaultTerms: termsAndConditions.slice(0, 2000),
        updatedAt: serverTimestamp(),
        updatedBy: profile.uid,
      });
      await refreshCompany();
      toast('Saved default terms to Company Settings.');
    } catch (err) {
      toast(parseFriendlyError(err), 'error');
    }
  };

  const handleSaveQuotation = async (targetStatus: QuotationStatus) => {
    if (!profile) return;
    if (!customerId) {
      toast('Please select a customer in Step 1.', 'error');
      setStep(1);
      return;
    }
    if (items.length === 0) {
      toast('Add at least one product or custom item in Step 3.', 'error');
      setStep(3);
      return;
    }
    if (items.some((it) => !it.name.trim())) {
      toast('Every line item requires a name.', 'error');
      setStep(3);
      return;
    }

    setSaving(true);
    try {
      let finalQuoteNumber = quoteNumber.trim() || formatQuoteNumber(company.quotePrefix, company.quoteNextNumber);

      if (mode === 'create' || mode === 'duplicate') {
        // Atomically claim next sequence number if company settings doc exists
        try {
          const nextNum = await runTransaction(db, async (tx) => {
            const sRef = doc(db, 'settings', 'company');
            const snap = await tx.get(sRef);
            if (!snap.exists()) return null;
            const current = Number(snap.data()?.quoteNextNumber) || 1;
            tx.update(sRef, { quoteNextNumber: current + 1, updatedAt: serverTimestamp() });
            return current;
          });
          if (nextNum !== null && finalQuoteNumber === formatQuoteNumber(company.quotePrefix, company.quoteNextNumber)) {
            finalQuoteNumber = formatQuoteNumber(company.quotePrefix, nextNum);
          }
        } catch {
          // If settings/company doesn't exist yet, use typed quoteNumber
        }

        const qRef = await addDoc(collection(db, 'quotations'), {
          quoteNumber: finalQuoteNumber.slice(0, 40),
          revisionNumber: 1,
          status: targetStatus,
          quoteDate,
          validUntil,
          referenceNumber: referenceNumber.trim().slice(0, 80),
          salespersonUid: salespersonUid || profile.uid,
          salespersonName: (salespersonName || profile.displayName).slice(0, 120),
          customerId,
          customerSnapshot: effectiveCustomerSnapshot,
          companyState: company.state,
          customerState: effectiveCustomerSnapshot.state,
          taxType,
          gstMode,
          items: calculated.lines,
          globalDiscountType,
          globalDiscountValue: Number(globalDiscountValue) || 0,
          totals: calculated.totals,
          paymentTerms: paymentTerms.slice(0, 1000),
          deliveryTerms: deliveryTerms.slice(0, 1000),
          warrantyInfo: warrantyInfo.slice(0, 1000),
          notes: notes.slice(0, 1500),
          termsAndConditions: termsAndConditions.slice(0, 3000),
          additionalInstructions: additionalInstructions.slice(0, 1000),
          shareToken: generateShareToken(),
          createdByUid: profile.uid,
          createdByName: profile.displayName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await refreshCompany();
        await logActivity({
          entityType: 'quotation',
          entityId: qRef.id,
          entityLabel: finalQuoteNumber,
          action: targetStatus === 'draft' ? 'created_draft' : 'created_sent',
          summary: `${mode === 'duplicate' ? 'Duplicated' : 'Created'} quotation ${finalQuoteNumber} for ${effectiveCustomerSnapshot.companyName}`,
          actorUid: profile.uid,
          actorName: profile.displayName,
        });
        toast(targetStatus === 'draft' ? 'Quotation saved as draft.' : 'Quotation saved and marked sent.');
        onSaved(qRef.id);
      } else if (initialQuotation) {
        const nextRevision =
          mode === 'revise' ? (initialQuotation.revisionNumber || 1) + 1 : initialQuotation.revisionNumber || 1;

        if (mode === 'revise') {
          // Persist immutable snapshot of previous revision BEFORE updating main document
          await addDoc(collection(db, 'quotations', initialQuotation.id, 'revisions'), {
            revisionNumber: initialQuotation.revisionNumber || 1,
            changeSummary: (changeSummary.trim() || `Archived before creating Rev ${nextRevision}`).slice(0, 400),
            savedByUid: profile.uid,
            savedByName: profile.displayName,
            savedAt: serverTimestamp(),
            grandTotal: initialQuotation.totals?.grandTotal || 0,
            snapshot: {
              quoteNumber: initialQuotation.quoteNumber,
              revisionNumber: initialQuotation.revisionNumber || 1,
              quoteDate: initialQuotation.quoteDate,
              validUntil: initialQuotation.validUntil,
              taxType: initialQuotation.taxType,
              gstMode: initialQuotation.gstMode,
              items: initialQuotation.items,
              globalDiscountType: initialQuotation.globalDiscountType || 'percent',
              globalDiscountValue: initialQuotation.globalDiscountValue || 0,
              totals: initialQuotation.totals,
              paymentTerms: initialQuotation.paymentTerms || '',
              deliveryTerms: initialQuotation.deliveryTerms || '',
              warrantyInfo: initialQuotation.warrantyInfo || '',
              notes: initialQuotation.notes || '',
              termsAndConditions: initialQuotation.termsAndConditions || '',
            },
          });
        }

        const shareToken = initialQuotation.shareToken || generateShareToken();
        await updateDoc(doc(db, 'quotations', initialQuotation.id), {
          quoteNumber: finalQuoteNumber.slice(0, 40),
          revisionNumber: nextRevision,
          status: targetStatus,
          quoteDate,
          validUntil,
          referenceNumber: referenceNumber.trim().slice(0, 80),
          salespersonUid: salespersonUid || profile.uid,
          salespersonName: (salespersonName || profile.displayName).slice(0, 120),
          customerId,
          customerSnapshot: effectiveCustomerSnapshot,
          companyState: company.state,
          customerState: effectiveCustomerSnapshot.state,
          taxType,
          gstMode,
          items: calculated.lines,
          globalDiscountType,
          globalDiscountValue: Number(globalDiscountValue) || 0,
          totals: calculated.totals,
          paymentTerms: paymentTerms.slice(0, 1000),
          deliveryTerms: deliveryTerms.slice(0, 1000),
          warrantyInfo: warrantyInfo.slice(0, 1000),
          notes: notes.slice(0, 1500),
          termsAndConditions: termsAndConditions.slice(0, 3000),
          additionalInstructions: additionalInstructions.slice(0, 1000),
          shareToken,
          updatedAt: serverTimestamp(),
        });

        // If a public quote link already exists, refresh its snapshot safely when editing/revising
        if (initialQuotation.shareToken && targetStatus !== 'draft') {
          await setDoc(
            doc(db, 'publicQuotes', initialQuotation.shareToken),
            {
              quotationId: initialQuotation.id,
              ownerUid: initialQuotation.createdByUid,
              quoteNumber: finalQuoteNumber,
              revisionNumber: nextRevision,
              status: 'pending',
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
                quoteNumber: finalQuoteNumber,
                revisionNumber: nextRevision,
                quoteDate,
                validUntil,
                referenceNumber,
                salespersonName,
                customerSnapshot: effectiveCustomerSnapshot,
                taxType,
                gstMode,
                items: calculated.lines,
                totals: calculated.totals,
                paymentTerms,
                deliveryTerms,
                warrantyInfo,
                notes,
                termsAndConditions,
                additionalInstructions,
              },
              createdAt: serverTimestamp(),
            },
            { merge: false }
          ).catch(() => {});
        }

        await logActivity({
          entityType: 'quotation',
          entityId: initialQuotation.id,
          entityLabel: `${finalQuoteNumber}${nextRevision > 1 ? ` Rev ${nextRevision}` : ''}`,
          action: mode === 'revise' ? 'revised' : 'updated',
          summary:
            mode === 'revise'
              ? `Created Revision ${nextRevision} for ${finalQuoteNumber}`
              : `Updated quotation ${finalQuoteNumber}`,
          actorUid: profile.uid,
          actorName: profile.displayName,
        });

        toast(
          mode === 'revise'
            ? `Saved Revision ${nextRevision}. Previous version archived in revision history.`
            : 'Quotation updated.'
        );
        onSaved(initialQuotation.id);
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'quotations');
      } catch (wrapped) {
        toast(parseFriendlyError(wrapped), 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadPreviewPdf = async () => {
    setDownloadingPdf(true);
    try {
      await downloadQuotationPdf(company, {
        quoteNumber,
        revisionNumber:
          mode === 'revise' && initialQuotation
            ? (initialQuotation.revisionNumber || 1) + 1
            : initialQuotation?.revisionNumber || 1,
        quoteDate,
        validUntil,
        referenceNumber,
        salespersonName,
        taxType,
        gstMode,
        customerSnapshot: effectiveCustomerSnapshot,
        items: calculated.lines,
        totals: calculated.totals,
        paymentTerms,
        deliveryTerms,
        warrantyInfo,
        notes,
        termsAndConditions,
        additionalInstructions,
      });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'PDF download failed.', 'error');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    return customers.filter(
      (c) =>
        !q ||
        c.companyName.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        (c.gstin || '').toLowerCase().includes(q) ||
        c.state.toLowerCase().includes(q)
    );
  }, [customers, customerSearch]);

  const prodCategories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category).filter(Boolean))).sort(),
    [products]
  );

  const filteredProducts = useMemo(() => {
    const q = prodSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (prodCat !== 'all' && p.category !== prodCat) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q)
      );
    });
  }, [products, prodSearch, prodCat]);

  return (
    <div className="space-y-5">
      {/* Header & Cancel */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            {mode === 'revise'
              ? `Create Revision ${(initialQuotation?.revisionNumber || 1) + 1} for ${quoteNumber}`
              : mode === 'edit'
                ? `Edit Quotation ${quoteNumber}`
                : mode === 'duplicate'
                  ? 'Duplicate Quotation'
                  : 'New Commercial Quotation'}
          </h2>
          <p className="text-xs text-slate-500">
            {taxType === 'inter'
              ? `Inter-state supply (${company.state} → ${effectiveCustomerSnapshot.state}): IGST applied`
              : `Intra-state supply (${company.state}): CGST + SGST applied`}{' '}
            · Total: <span className="font-mono font-semibold text-slate-800">{formatCurrency(calculated.totals.grandTotal, company.currency)}</span>
          </p>
        </div>
        <button type="button" onClick={onCancel} className={btnSecondaryCls}>
          Cancel
        </button>
      </div>

      {/* Stepper */}
      <div className="no-print bg-white border border-slate-200 rounded-md p-2 overflow-x-auto">
        <div className="flex items-center min-w-max gap-1">
          {STEPS.map((s) => {
            const active = step === s.id;
            const done = step > s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                className={`flex items-center gap-2 px-3 py-2 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-700 text-white'
                    : done
                      ? 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                      : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <span
                  className={`w-4.5 h-4.5 rounded-full text-[10px] font-mono flex items-center justify-center ${
                    active
                      ? 'bg-white/20 text-white'
                      : done
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {done ? <Check className="w-3 h-3" /> : s.id}
                </span>
                {s.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Step Content */}
      <div className={step === 6 ? '' : 'bg-white border border-slate-200 rounded-md p-5 sm:p-6'}>
        {/* STEP 1: SELECT CUSTOMER */}
        {step === 1 && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">1. Select Customer</h3>
                <p className="text-xs text-slate-500">
                  Choose an existing customer or add a new one without losing your quotation progress.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuickAddCustOpen(true)}
                className={btnPrimaryCls}
              >
                <Plus className="w-4 h-4" /> Add New Customer
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder="Search customer company, contact, GSTIN, or state..."
                className={`${inputCls} pl-9`}
              />
            </div>

            {loadingRefs ? (
              <p className="text-sm text-slate-500 py-8 text-center">Loading customers...</p>
            ) : filteredCustomers.length === 0 ? (
              <div className="py-10 text-center border border-dashed border-slate-300 rounded-md">
                <p className="text-sm text-slate-600">No matching customers found.</p>
                <button
                  type="button"
                  onClick={() => setQuickAddCustOpen(true)}
                  className={`${btnSecondaryCls} mt-3`}
                >
                  <Plus className="w-4 h-4" /> Create Customer Now
                </button>
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[420px] overflow-y-auto pr-1">
                {filteredCustomers.map((c) => {
                  const selected = customerId === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setCustomerId(c.id);
                        setCustomerStateOverride(c.state);
                      }}
                      className={`text-left p-4 rounded-md border transition-colors ${
                        selected
                          ? 'border-blue-700 bg-blue-50/50 ring-1 ring-blue-700'
                          : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-semibold text-slate-900 leading-snug">
                          {c.companyName}
                        </p>
                        {selected && <Check className="w-4 h-4 text-blue-700 shrink-0" />}
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5">{c.name}</p>
                      <p className="text-xs text-slate-500 mt-1.5">
                        {c.city ? `${c.city}, ` : ''}
                        {c.state}
                      </p>
                      {c.gstin && (
                        <p className="text-[11px] font-mono text-slate-500 mt-1">{c.gstin}</p>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* STEP 2: QUOTATION INFORMATION */}
        {step === 2 && (
          <div className="space-y-5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">2. Quotation Details & Tax Setup</h3>
              <p className="text-xs text-slate-500">
                Verify numbering, validity dates, GST pricing mode, and supply state.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className={labelCls}>Quotation Number *</label>
                <input
                  value={quoteNumber}
                  disabled={mode === 'revise'}
                  onChange={(e) => setQuoteNumber(e.target.value)}
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className={labelCls}>Quotation Date *</label>
                <input
                  type="date"
                  value={quoteDate}
                  onChange={(e) => setQuoteDate(e.target.value)}
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className={labelCls}>Valid Until *</label>
                <input
                  type="date"
                  value={validUntil}
                  onChange={(e) => setValidUntil(e.target.value)}
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className={labelCls}>Reference / RFQ Number</label>
                <input
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="RFQ-2026-104"
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className={labelCls}>Salesperson</label>
                {isAdmin && teamUsers.length > 0 ? (
                  <select
                    value={salespersonUid}
                    onChange={(e) => {
                      const u = teamUsers.find((t) => t.uid === e.target.value);
                      setSalespersonUid(e.target.value);
                      setSalespersonName(u?.displayName || '');
                    }}
                    className={inputCls}
                  >
                    {teamUsers.map((u) => (
                      <option key={u.uid} value={u.uid}>
                        {u.displayName}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input value={salespersonName} disabled className={inputCls} />
                )}
              </div>
              <div>
                <label className={labelCls}>GST Pricing Mode</label>
                <select
                  value={gstMode}
                  onChange={(e) => setGstMode(e.target.value as GstMode)}
                  className={inputCls}
                >
                  <option value="exclusive">Tax Exclusive (GST added on top)</option>
                  <option value="inclusive">Tax Inclusive (GST inside rate)</option>
                </select>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 grid sm:grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>Company State (Origin)</label>
                <input value={company.state} disabled className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>Customer State (Place of Supply)</label>
                <select
                  value={customerStateOverride || effectiveCustomerSnapshot.state}
                  onChange={(e) => setCustomerStateOverride(e.target.value)}
                  className={inputCls}
                >
                  {INDIAN_STATES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5 text-xs text-slate-700">
              Tax Treatment Determined:{' '}
              <span className="font-semibold text-slate-900">
                {taxType === 'inter' ? 'Inter-state (IGST)' : 'Intra-state (CGST + SGST split 50/50)'}
              </span>{' '}
              based on Company State ({company.state}) vs Place of Supply ({effectiveCustomerSnapshot.state}).
            </div>

            {mode === 'revise' && (
              <div>
                <label className={labelCls}>Revision Change Summary</label>
                <input
                  value={changeSummary}
                  onChange={(e) => setChangeSummary(e.target.value)}
                  placeholder="e.g., Updated delivery terms and revised quantity discount"
                  className={inputCls}
                />
              </div>
            )}
          </div>
        )}

        {/* STEP 3: LINE ITEMS */}
        {step === 3 && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">3. Products & Services</h3>
                <p className="text-xs text-slate-500">
                  Selecting a master product saves a price & GST snapshot into this quotation.
                  {!isAdmin && ' Master catalogue prices and GST rates are locked for employees.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={addCustomItem}
                  className={btnSecondaryCls}
                >
                  <Plus className="w-4 h-4" /> Add Custom Item
                </button>
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  className={btnPrimaryCls}
                >
                  <Search className="w-4 h-4" /> Add from Catalogue
                </button>
              </div>
            </div>

            {items.length === 0 ? (
              <div className="py-12 border border-dashed border-slate-300 rounded-md text-center">
                <p className="text-sm font-medium text-slate-700">No items added yet</p>
                <p className="text-xs text-slate-500 mt-1">
                  Pick items from the centralized Admin-managed catalogue or add a custom line item.
                </p>
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  className={`${btnPrimaryCls} mt-4`}
                >
                  <Search className="w-4 h-4" /> Browse Product Catalogue
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-md">
                <table className="w-full text-xs text-left min-w-[900px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">Item / Description</th>
                      <th className="py-2.5 px-2 font-medium w-20">Qty</th>
                      <th className="py-2.5 px-2 font-medium w-24">Unit</th>
                      <th className="py-2.5 px-2 font-medium w-28 text-right">Unit Price</th>
                      <th className="py-2.5 px-2 font-medium w-32">Discount</th>
                      <th className="py-2.5 px-2 font-medium w-20 text-right">GST %</th>
                      <th className="py-2.5 px-3 font-medium w-28 text-right">Line Total</th>
                      <th className="py-2.5 px-2 w-10" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {calculated.lines.map((line) => {
                      const lockMaster = !line.isCustom && !isAdmin;
                      return (
                        <tr key={line.id} className="align-top">
                          <td className="py-2.5 px-3 space-y-1.5 min-w-[240px]">
                            <div className="flex items-center gap-1.5">
                              <input
                                value={line.name}
                                disabled={lockMaster}
                                onChange={(e) => updateLine(line.id, { name: e.target.value })}
                                placeholder="Item name"
                                className="w-full px-2 py-1 text-xs font-medium border border-slate-300 rounded disabled:bg-slate-50 disabled:text-slate-800"
                              />
                              {lockMaster && (
                                <span title="Master product snapshot (locked)">
                                  <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                </span>
                              )}
                            </div>
                            <textarea
                              rows={1}
                              value={line.description}
                              onChange={(e) => updateLine(line.id, { description: e.target.value })}
                              placeholder="Optional description..."
                              className="w-full px-2 py-1 text-[11px] text-slate-600 border border-slate-200 rounded"
                            />
                            <p className="text-[10px] font-mono text-slate-400">
                              {line.isCustom ? 'Custom line item' : `Catalogue SKU: ${line.sku}`}
                            </p>
                          </td>
                          <td className="py-2.5 px-2">
                            <input
                              type="number"
                              min="0.01"
                              step="0.01"
                              value={line.qty}
                              onChange={(e) =>
                                updateLine(line.id, { qty: Math.max(0, Number(e.target.value)) })
                              }
                              className="w-full px-2 py-1 text-xs font-mono text-right border border-slate-300 rounded"
                            />
                          </td>
                          <td className="py-2.5 px-2">
                            <select
                              value={line.unit}
                              disabled={lockMaster}
                              onChange={(e) => updateLine(line.id, { unit: e.target.value })}
                              className="w-full px-1.5 py-1 text-xs border border-slate-300 rounded disabled:bg-slate-50"
                            >
                              {PRODUCT_UNITS.map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-2">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              disabled={lockMaster}
                              value={line.unitPrice}
                              onChange={(e) =>
                                updateLine(line.id, {
                                  unitPrice: Math.max(0, Number(e.target.value)),
                                })
                              }
                              className="w-full px-2 py-1 text-xs font-mono text-right border border-slate-300 rounded disabled:bg-slate-50"
                            />
                          </td>
                          <td className="py-2.5 px-2">
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={line.discountValue}
                                onChange={(e) =>
                                  updateLine(line.id, {
                                    discountValue: Math.max(0, Number(e.target.value)),
                                  })
                                }
                                className="w-16 px-1.5 py-1 text-xs font-mono text-right border border-slate-300 rounded"
                              />
                              <select
                                value={line.discountType}
                                onChange={(e) =>
                                  updateLine(line.id, {
                                    discountType: e.target.value as DiscountType,
                                  })
                                }
                                className="px-1 py-1 text-[11px] border border-slate-300 rounded"
                              >
                                <option value="percent">%</option>
                                <option value="fixed">₹</option>
                              </select>
                            </div>
                          </td>
                          <td className="py-2.5 px-2">
                            <select
                              value={line.gstRate}
                              disabled={lockMaster}
                              onChange={(e) =>
                                updateLine(line.id, { gstRate: Number(e.target.value) })
                              }
                              className="w-full px-1 py-1 text-xs font-mono text-right border border-slate-300 rounded disabled:bg-slate-50"
                            >
                              {GST_RATES.map((r) => (
                                <option key={r} value={r}>
                                  {r}%
                                </option>
                              ))}
                              {!GST_RATES.includes(line.gstRate as 0 | 5 | 12 | 18 | 28) && (
                                <option value={line.gstRate}>{line.gstRate}%</option>
                              )}
                            </select>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                            {formatCurrency(line.lineTotal, company.currency)}
                          </td>
                          <td className="py-2.5 px-2 text-center">
                            <button
                              type="button"
                              onClick={() => removeLine(line.id)}
                              className="p-1 text-slate-400 hover:text-red-600 rounded"
                              aria-label="Remove line item"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* STEP 4: AUTOMATIC CALCULATIONS & DISCOUNTS */}
        {step === 4 && (
          <div className="space-y-6">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">4. Tax & Total Calculations</h3>
              <p className="text-xs text-slate-500">
                All figures are computed using integer-paise precision to prevent rounding drift.
              </p>
            </div>

            <div className="grid md:grid-cols-12 gap-6">
              <div className="md:col-span-7 space-y-5">
                <div className="grid sm:grid-cols-2 gap-4 pb-5 border-b border-slate-200">
                  <div>
                    <label className={labelCls}>Additional Overall Discount Type</label>
                    <select
                      value={globalDiscountType}
                      onChange={(e) => setGlobalDiscountType(e.target.value as DiscountType)}
                      className={inputCls}
                    >
                      <option value="percent">Percentage (%)</option>
                      <option value="fixed">Fixed Amount ({company.currency})</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Overall Discount Value</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={globalDiscountValue}
                      onChange={(e) => setGlobalDiscountValue(Math.max(0, Number(e.target.value)))}
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                </div>

                <div>
                  <p className="text-xs font-semibold text-slate-700 mb-2">GST Slab Breakdown</p>
                  <div className="border border-slate-200 rounded-md overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="py-2 px-3 text-left font-medium">GST Rate</th>
                          <th className="py-2 px-3 text-right font-medium">Taxable Value</th>
                          {taxType === 'inter' ? (
                            <th className="py-2 px-3 text-right font-medium">IGST</th>
                          ) : (
                            <>
                              <th className="py-2 px-3 text-right font-medium">CGST</th>
                              <th className="py-2 px-3 text-right font-medium">SGST</th>
                            </>
                          )}
                          <th className="py-2 px-3 text-right font-medium">Total Tax</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                        {calculated.totals.taxSlabs.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-4 text-center text-slate-400 font-sans">
                              Add line items to compute GST breakdown.
                            </td>
                          </tr>
                        ) : (
                          calculated.totals.taxSlabs.map((s) => (
                            <tr key={s.rate}>
                              <td className="py-2 px-3">{s.rate}%</td>
                              <td className="py-2 px-3 text-right">
                                {formatCurrency(s.taxable, company.currency)}
                              </td>
                              {taxType === 'inter' ? (
                                <td className="py-2 px-3 text-right">
                                  {formatCurrency(s.igst, company.currency)}
                                </td>
                              ) : (
                                <>
                                  <td className="py-2 px-3 text-right">
                                    {formatCurrency(s.cgst, company.currency)}
                                  </td>
                                  <td className="py-2 px-3 text-right">
                                    {formatCurrency(s.sgst, company.currency)}
                                  </td>
                                </>
                              )}
                              <td className="py-2 px-3 text-right font-semibold">
                                {formatCurrency(s.totalTax, company.currency)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div>
                  <p className="text-xs text-slate-500">Amount in Words</p>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5">
                    {amountInWords(calculated.totals.grandTotal, company.currency)}
                  </p>
                </div>
              </div>

              <div className="md:col-span-5">
                <div className="bg-slate-50 border border-slate-200 rounded-md p-5 space-y-2.5 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Subtotal</span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {formatCurrency(calculated.totals.subtotal, company.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>Item Discounts</span>
                    <span className="font-mono tabular-nums">
                      - {formatCurrency(calculated.totals.itemDiscounts, company.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>Overall Discount</span>
                    <span className="font-mono tabular-nums">
                      - {formatCurrency(calculated.totals.globalDiscount, company.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-2.5">
                    <span className="text-slate-700 font-medium">Taxable Amount</span>
                    <span className="font-mono tabular-nums font-medium text-slate-900">
                      {formatCurrency(calculated.totals.taxableAmount, company.currency)}
                    </span>
                  </div>
                  {taxType === 'inter' ? (
                    <div className="flex justify-between">
                      <span className="text-slate-600">IGST</span>
                      <span className="font-mono tabular-nums text-slate-900">
                        {formatCurrency(calculated.totals.igst, company.currency)}
                      </span>
                    </div>
                  ) : (
                    <>
                      <div className="flex justify-between">
                        <span className="text-slate-600">CGST</span>
                        <span className="font-mono tabular-nums text-slate-900">
                          {formatCurrency(calculated.totals.cgst, company.currency)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-600">SGST</span>
                        <span className="font-mono tabular-nums text-slate-900">
                          {formatCurrency(calculated.totals.sgst, company.currency)}
                        </span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-500">Round Off</span>
                    <span className="font-mono tabular-nums text-slate-700">
                      {calculated.totals.roundOff >= 0 ? '+' : '-'}{' '}
                      {formatCurrency(Math.abs(calculated.totals.roundOff), company.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between items-center border-t border-slate-300 pt-3">
                    <span className="font-semibold text-slate-900">Grand Total</span>
                    <span className="font-mono text-lg font-bold tabular-nums text-slate-900">
                      {formatCurrency(calculated.totals.grandTotal, company.currency)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 5: TERMS & CONDITIONS */}
        {step === 5 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">5. Commercial Terms & Notes</h3>
                <p className="text-xs text-slate-500">
                  Prefilled from your Company Settings. Customize for this quotation if needed.
                </p>
              </div>
              {isAdmin && (
                <button type="button" onClick={saveDefaultTerms} className={btnSecondaryCls}>
                  Save as Default Terms
                </button>
              )}
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>Payment Terms</label>
                <textarea
                  rows={3}
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Delivery Terms</label>
                <textarea
                  rows={3}
                  value={deliveryTerms}
                  onChange={(e) => setDeliveryTerms(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Warranty Information</label>
                <textarea
                  rows={3}
                  value={warrantyInfo}
                  onChange={(e) => setWarrantyInfo(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Customer Notes</label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional commercial note shown on the quotation..."
                  className={inputCls}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls}>Terms & Conditions</label>
                <textarea
                  rows={5}
                  value={termsAndConditions}
                  onChange={(e) => setTermsAndConditions(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls}>Additional Instructions</label>
                <textarea
                  rows={2}
                  value={additionalInstructions}
                  onChange={(e) => setAdditionalInstructions(e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>
          </div>
        )}

        {/* STEP 6: PREVIEW & SAVE */}
        {step === 6 && (
          <div className="space-y-4">
            <div className="no-print bg-white border border-slate-200 rounded-md p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">6. Final Preview & Save</h3>
                <p className="text-xs text-slate-500">
                  Verify customer details, GST breakdown, and terms before saving.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => window.print()} className={btnSecondaryCls}>
                  <Printer className="w-4 h-4" /> Print
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPreviewPdf}
                  disabled={downloadingPdf}
                  className={btnSecondaryCls}
                >
                  <Download className="w-4 h-4" /> {downloadingPdf ? 'Generating...' : 'PDF'}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSaveQuotation('draft')}
                  className={btnSecondaryCls}
                >
                  {saving ? 'Saving...' : 'Save as Draft'}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSaveQuotation('sent')}
                  className={btnPrimaryCls}
                >
                  {saving ? 'Saving...' : 'Save & Mark Sent'}
                </button>
              </div>
            </div>

            <QuotationDocument
              company={company}
              quoteNumber={quoteNumber}
              revisionNumber={
                mode === 'revise' && initialQuotation
                  ? (initialQuotation.revisionNumber || 1) + 1
                  : initialQuotation?.revisionNumber || 1
              }
              quoteDate={quoteDate}
              validUntil={validUntil}
              referenceNumber={referenceNumber}
              salespersonName={salespersonName}
              customer={effectiveCustomerSnapshot}
              taxType={taxType}
              gstMode={gstMode}
              items={calculated.lines}
              totals={calculated.totals}
              paymentTerms={paymentTerms}
              deliveryTerms={deliveryTerms}
              warrantyInfo={warrantyInfo}
              notes={notes}
              termsAndConditions={termsAndConditions}
              additionalInstructions={additionalInstructions}
            />
          </div>
        )}
      </div>

      {/* Step Footer Navigation */}
      <div className="no-print flex items-center justify-between pt-1">
        <button
          type="button"
          onClick={() => setStep((s) => Math.max(1, s - 1))}
          disabled={step === 1}
          className={btnSecondaryCls}
        >
          <ArrowLeft className="w-4 h-4" /> Previous
        </button>
        {step < 6 && (
          <button
            type="button"
            onClick={() => setStep((s) => Math.min(6, s + 1))}
            className={btnPrimaryCls}
          >
            Next: {STEPS[step].label} <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Quick Add Customer Inline Modal (preserves builder state) */}
      <CustomerFormModal
        open={quickAddCustOpen}
        onClose={() => setQuickAddCustOpen(false)}
        teamUsers={teamUsers}
        onSaved={(newCust) => {
          setCustomers((prev) => [newCust, ...prev]);
          setCustomerId(newCust.id);
          setCustomerStateOverride(newCust.state);
        }}
      />

      {/* Centralized Master Product Selector Modal */}
      <Modal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="Select from Master Product Catalogue"
        subtitle="Active products published by administrators. Adding inserts a permanent price & GST snapshot."
        size="xl"
      >
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={prodSearch}
                onChange={(e) => setProdSearch(e.target.value)}
                placeholder="Search by name, SKU, or description..."
                className={`${inputCls} pl-9`}
                autoFocus
              />
            </div>
            <select
              value={prodCat}
              onChange={(e) => setProdCat(e.target.value)}
              className={`${inputCls} sm:w-48`}
            >
              <option value="all">All categories</option>
              {prodCategories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="border border-slate-200 rounded-md overflow-x-auto max-h-96">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 text-slate-500">
                <tr>
                  <th className="py-2 px-3">Product</th>
                  <th className="py-2 px-3">SKU</th>
                  <th className="py-2 px-3">Unit</th>
                  <th className="py-2 px-3 text-right">Price</th>
                  <th className="py-2 px-3 text-right">GST</th>
                  <th className="py-2 px-3 text-right">Add</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProducts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No active master products match your search.
                    </td>
                  </tr>
                ) : (
                  filteredProducts.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3">
                        <p className="font-medium text-slate-900">{p.name}</p>
                        {p.description && (
                          <p className="text-[11px] text-slate-500 truncate max-w-xs">
                            {p.description}
                          </p>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-600">{p.sku}</td>
                      <td className="py-2.5 px-3 text-slate-600">{p.unit}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium">
                        {formatCurrency(p.unitPrice, company.currency)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{p.gstRate}%</td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => addCatalogProduct(p)}
                          className="px-2.5 py-1 bg-blue-700 text-white rounded text-xs font-medium hover:bg-blue-800"
                        >
                          Select
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </Modal>
    </div>
  );
}
