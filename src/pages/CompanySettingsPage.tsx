import React, { useEffect, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Mail, Save, Upload } from 'lucide-react';
import { db, logActivity, parseFriendlyError } from '../lib/firebase.ts';
import { INDIAN_STATES, type CurrencyCode, type GstMode } from '../lib/money.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { btnPrimaryCls, btnSecondaryCls, inputCls, labelCls, useToast } from '../components/ui/Primitives.tsx';
import type { CompanySettings } from '../types/index.ts';

export function CompanySettingsPage() {
  const { profile, company, isAdmin, setCompanyLocal } = useAuth();
  const { toast } = useToast();
  const [form, setForm] = useState<CompanySettings>(company);
  const [saving, setSaving] = useState(false);
  const [smtpStatus, setSmtpStatus] = useState<{ smtpConfigured: boolean; smtpHost: string | null } | null>(null);

  useEffect(() => {
    setForm(company);
  }, [company]);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => setSmtpStatus({ smtpConfigured: Boolean(d.smtpConfigured), smtpHost: d.smtpHost || null }))
      .catch(() => {});
  }, []);

  if (!isAdmin) {
    return (
      <div className="bg-white border border-slate-200 rounded-md p-8 text-center">
        <p className="text-sm font-semibold text-slate-900">Administrator access required</p>
        <p className="text-xs text-slate-500 mt-1">Only administrators can update company details and quotation defaults.</p>
      </div>
    );
  }

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/jpg'].includes(file.type)) {
      toast('Upload a PNG or JPEG logo for PDF compatibility.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 220;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/png', 0.9);
        if (dataUrl.length > 110000) {
          toast('Compressed logo is still too large. Please choose a simpler logo image.', 'error');
          return;
        }
        setForm((prev) => ({ ...prev, logoDataUrl: dataUrl }));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    try {
      const payload = {
        companyName: form.companyName.trim().slice(0, 160),
        logoDataUrl: (form.logoDataUrl || '').slice(0, 120000),
        address: (form.address || '').trim().slice(0, 400),
        city: (form.city || '').trim().slice(0, 80),
        state: form.state,
        postalCode: (form.postalCode || '').trim().slice(0, 20),
        email: (form.email || '').trim().slice(0, 180),
        phone: (form.phone || '').trim().slice(0, 32),
        website: (form.website || '').trim().slice(0, 200),
        gstin: (form.gstin || '').trim().toUpperCase().slice(0, 20),
        bankName: (form.bankName || '').trim().slice(0, 120),
        accountName: (form.accountName || '').trim().slice(0, 120),
        accountNumber: (form.accountNumber || '').trim().slice(0, 40),
        ifscCode: (form.ifscCode || '').trim().toUpperCase().slice(0, 20),
        branch: (form.branch || '').trim().slice(0, 120),
        currency: form.currency,
        gstMode: form.gstMode,
        defaultPaymentTerms: (form.defaultPaymentTerms || '').slice(0, 500),
        defaultDeliveryTerms: (form.defaultDeliveryTerms || '').slice(0, 500),
        defaultWarrantyTerms: (form.defaultWarrantyTerms || '').slice(0, 500),
        defaultTerms: (form.defaultTerms || '').slice(0, 2000),
        defaultValidityDays: Math.max(1, Number(form.defaultValidityDays) || 30),
        quotePrefix: (form.quotePrefix || 'QT').trim().toUpperCase().slice(0, 24),
        quoteNextNumber: Math.max(1, Math.floor(Number(form.quoteNextNumber) || 1)),
        accentColor: /^#[0-9a-fA-F]{6}$/.test(form.accentColor || '') ? form.accentColor : '#0F2744',
        updatedAt: serverTimestamp(),
        updatedBy: profile.uid,
      };
      await setDoc(doc(db, 'settings', 'company'), payload);
      setCompanyLocal({ ...payload, updatedAt: null });
      await logActivity({
        entityType: 'settings',
        entityId: 'company',
        entityLabel: payload.companyName,
        action: 'updated',
        summary: 'Updated company settings and quotation defaults',
        actorUid: profile.uid,
        actorName: profile.displayName,
      });
      toast('Company settings saved.');
    } catch (err) {
      toast(parseFriendlyError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-6 max-w-4xl">
      {/* SMTP Status Notice */}
      {smtpStatus && (
        <div
          className={`border rounded-md p-4 flex items-start gap-3 text-xs ${
            smtpStatus.smtpConfigured
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <Mail className="w-4 h-4 mt-0.5 shrink-0" />
          <div>
            <p className="font-semibold">
              {smtpStatus.smtpConfigured
                ? `Email Delivery Ready (${smtpStatus.smtpHost})`
                : 'SMTP Email Service Not Configured'}
            </p>
            <p className="mt-0.5">
              {smtpStatus.smtpConfigured
                ? 'Quotations sent by email will attach the generated PDF automatically.'
                : 'Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM in server environment variables to enable live email dispatch. Until then, emails are honestly logged as unconfigured.'}
            </p>
          </div>
        </div>
      )}

      {/* Company Identity */}
      <section className="bg-white border border-slate-200 rounded-md p-6 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">Organization & GST Profile</h2>
        <div className="flex items-center gap-4">
          {form.logoDataUrl ? (
            <img
              src={form.logoDataUrl}
              alt="Company logo preview"
              className="w-16 h-16 object-contain border border-slate-200 rounded p-1 bg-white"
            />
          ) : (
            <div className="w-16 h-16 border border-dashed border-slate-300 rounded flex items-center justify-center text-[10px] text-slate-400">
              No logo
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <label className={`${btnSecondaryCls} cursor-pointer`}>
              <Upload className="w-3.5 h-3.5" /> Upload Logo (PNG/JPG)
              <input type="file" accept="image/png,image/jpeg" onChange={handleLogoUpload} className="hidden" />
            </label>
            {form.logoDataUrl && (
              <button
                type="button"
                onClick={() => setForm({ ...form, logoDataUrl: '' })}
                className="text-xs text-red-700 hover:underline px-2"
              >
                Remove
              </button>
            )}
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4 pt-2">
          <div>
            <label className={labelCls}>Company Name *</label>
            <input
              required
              value={form.companyName}
              onChange={(e) => setForm({ ...form, companyName: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>GSTIN</label>
            <input
              value={form.gstin || ''}
              onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
              placeholder="27AABCA8942K1Z5"
              className={`${inputCls} font-mono uppercase`}
            />
          </div>
          <div>
            <label className={labelCls}>Email</label>
            <input
              type="email"
              value={form.email || ''}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Phone</label>
            <input
              value={form.phone || ''}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Website</label>
            <input
              value={form.website || ''}
              onChange={(e) => setForm({ ...form, website: e.target.value })}
              placeholder="https://company.com"
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Registered State (Origin Tax State) *</label>
            <select
              required
              value={form.state}
              onChange={(e) => setForm({ ...form, state: e.target.value })}
              className={inputCls}
            >
              {INDIAN_STATES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Street Address</label>
            <input
              value={form.address || ''}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>City</label>
            <input
              value={form.city || ''}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Postal Code</label>
            <input
              value={form.postalCode || ''}
              onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
              className={inputCls}
            />
          </div>
        </div>
      </section>

      {/* Bank Details */}
      <section className="bg-white border border-slate-200 rounded-md p-6 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">Bank Account Information (Shown on PDFs)</h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Bank Name</label>
            <input value={form.bankName || ''} onChange={(e) => setForm({ ...form, bankName: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Account Holder Name</label>
            <input value={form.accountName || ''} onChange={(e) => setForm({ ...form, accountName: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Account Number</label>
            <input value={form.accountNumber || ''} onChange={(e) => setForm({ ...form, accountNumber: e.target.value })} className={`${inputCls} font-mono`} />
          </div>
          <div>
            <label className={labelCls}>IFSC Code</label>
            <input value={form.ifscCode || ''} onChange={(e) => setForm({ ...form, ifscCode: e.target.value.toUpperCase() })} className={`${inputCls} font-mono uppercase`} />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Branch</label>
            <input value={form.branch || ''} onChange={(e) => setForm({ ...form, branch: e.target.value })} className={inputCls} />
          </div>
        </div>
      </section>

      {/* Quotation Defaults */}
      <section className="bg-white border border-slate-200 rounded-md p-6 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">Quotation Numbering, Tax & PDF Branding</h2>
        <div className="grid sm:grid-cols-3 gap-4">
          <div>
            <label className={labelCls}>Default Currency</label>
            <select
              value={form.currency}
              onChange={(e) => setForm({ ...form, currency: e.target.value as CurrencyCode })}
              className={inputCls}
            >
              <option value="INR">INR (₹)</option>
              <option value="USD">USD ($)</option>
              <option value="EUR">EUR (€)</option>
              <option value="GBP">GBP (£)</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Default GST Mode</label>
            <select
              value={form.gstMode}
              onChange={(e) => setForm({ ...form, gstMode: e.target.value as GstMode })}
              className={inputCls}
            >
              <option value="exclusive">Exclusive (GST added)</option>
              <option value="inclusive">Inclusive (GST in rate)</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Default Validity (Days)</label>
            <input
              type="number"
              min="1"
              value={form.defaultValidityDays || 30}
              onChange={(e) => setForm({ ...form, defaultValidityDays: Number(e.target.value) })}
              className={`${inputCls} font-mono`}
            />
          </div>
          <div>
            <label className={labelCls}>Number Prefix</label>
            <input
              value={form.quotePrefix}
              onChange={(e) => setForm({ ...form, quotePrefix: e.target.value.toUpperCase() })}
              className={`${inputCls} font-mono uppercase`}
            />
          </div>
          <div>
            <label className={labelCls}>Next Sequence Number</label>
            <input
              type="number"
              min="1"
              value={form.quoteNextNumber}
              onChange={(e) => setForm({ ...form, quoteNextNumber: Number(e.target.value) })}
              className={`${inputCls} font-mono`}
            />
          </div>
          <div>
            <label className={labelCls}>PDF Accent Color</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={form.accentColor || '#0F2744'}
                onChange={(e) => setForm({ ...form, accentColor: e.target.value })}
                className="w-10 h-9 border border-slate-300 rounded cursor-pointer"
              />
              <input
                value={form.accentColor || '#0F2744'}
                onChange={(e) => setForm({ ...form, accentColor: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </div>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4 pt-2">
          <div>
            <label className={labelCls}>Default Payment Terms</label>
            <textarea
              rows={2}
              value={form.defaultPaymentTerms || ''}
              onChange={(e) => setForm({ ...form, defaultPaymentTerms: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Default Delivery Terms</label>
            <textarea
              rows={2}
              value={form.defaultDeliveryTerms || ''}
              onChange={(e) => setForm({ ...form, defaultDeliveryTerms: e.target.value })}
              className={inputCls}
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Default Warranty</label>
            <input
              value={form.defaultWarrantyTerms || ''}
              onChange={(e) => setForm({ ...form, defaultWarrantyTerms: e.target.value })}
              className={inputCls}
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Default Terms & Conditions</label>
            <textarea
              rows={4}
              value={form.defaultTerms || ''}
              onChange={(e) => setForm({ ...form, defaultTerms: e.target.value })}
              className={inputCls}
            />
          </div>
        </div>
      </section>

      <div className="flex justify-end">
        <button type="submit" disabled={saving} className={btnPrimaryCls}>
          <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Company Settings'}
        </button>
      </div>
    </form>
  );
}
