import React, { useEffect, useState } from 'react';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, logActivity, OperationType, parseFriendlyError } from '../lib/firebase.ts';
import { INDIAN_STATES } from '../lib/money.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { btnPrimaryCls, btnSecondaryCls, inputCls, labelCls, Modal, useToast } from './ui/Primitives.tsx';
import type { CustomerRecord, CustomerType, UserProfile } from '../types/index.ts';

interface Props {
  open: boolean;
  onClose: () => void;
  editing?: CustomerRecord | null;
  teamUsers?: UserProfile[];
  onSaved: (customer: CustomerRecord) => void;
}

const EMPTY_FORM = {
  name: '',
  companyName: '',
  email: '',
  phone: '',
  altPhone: '',
  billingAddress: '',
  shippingAddress: '',
  gstin: '',
  state: 'Maharashtra',
  city: '',
  postalCode: '',
  customerType: 'business' as CustomerType,
  notes: '',
  assignedToUid: '',
};

export function CustomerFormModal({ open, onClose, editing, teamUsers = [], onSaved }: Props) {
  const { profile, isAdmin } = useAuth();
  const { toast } = useToast();
  const [form, setForm] = useState(EMPTY_FORM);
  const [sameShipping, setSameShipping] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setForm({
        name: editing.name || '',
        companyName: editing.companyName || '',
        email: editing.email || '',
        phone: editing.phone || '',
        altPhone: editing.altPhone || '',
        billingAddress: editing.billingAddress || '',
        shippingAddress: editing.shippingAddress || '',
        gstin: editing.gstin || '',
        state: editing.state || 'Maharashtra',
        city: editing.city || '',
        postalCode: editing.postalCode || '',
        customerType: editing.customerType || 'business',
        notes: editing.notes || '',
        assignedToUid: editing.assignedToUid || profile?.uid || '',
      });
      setSameShipping(!editing.shippingAddress || editing.shippingAddress === editing.billingAddress);
    } else {
      setForm({ ...EMPTY_FORM, assignedToUid: profile?.uid || '' });
      setSameShipping(true);
    }
  }, [open, editing, profile?.uid]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    if (!form.name.trim() || !form.companyName.trim()) {
      toast('Customer name and company name are required.', 'error');
      return;
    }

    setSaving(true);
    const assignedUid = isAdmin && form.assignedToUid ? form.assignedToUid : editing?.assignedToUid || profile.uid;
    const assignedUser = teamUsers.find((u) => u.uid === assignedUid);
    const assignedToName =
      assignedUser?.displayName || (assignedUid === profile.uid ? profile.displayName : editing?.assignedToName || '');

    const shippingAddress = sameShipping ? form.billingAddress.trim() : form.shippingAddress.trim();

    try {
      if (editing) {
        const updatePayload = isAdmin
          ? {
              name: form.name.trim().slice(0, 120),
              companyName: form.companyName.trim().slice(0, 160),
              email: form.email.trim().slice(0, 180),
              phone: form.phone.trim().slice(0, 32),
              altPhone: form.altPhone.trim().slice(0, 32),
              billingAddress: form.billingAddress.trim().slice(0, 400),
              shippingAddress: shippingAddress.slice(0, 400),
              gstin: form.gstin.trim().toUpperCase().slice(0, 20),
              state: form.state,
              city: form.city.trim().slice(0, 80),
              postalCode: form.postalCode.trim().slice(0, 20),
              customerType: form.customerType,
              notes: form.notes.trim().slice(0, 1000),
              assignedToUid: assignedUid,
              assignedToName: assignedToName.slice(0, 120),
              updatedAt: serverTimestamp(),
            }
          : {
              name: form.name.trim().slice(0, 120),
              companyName: form.companyName.trim().slice(0, 160),
              email: form.email.trim().slice(0, 180),
              phone: form.phone.trim().slice(0, 32),
              altPhone: form.altPhone.trim().slice(0, 32),
              billingAddress: form.billingAddress.trim().slice(0, 400),
              shippingAddress: shippingAddress.slice(0, 400),
              gstin: form.gstin.trim().toUpperCase().slice(0, 20),
              state: form.state,
              city: form.city.trim().slice(0, 80),
              postalCode: form.postalCode.trim().slice(0, 20),
              customerType: form.customerType,
              notes: form.notes.trim().slice(0, 1000),
              updatedAt: serverTimestamp(),
            };

        await updateDoc(doc(db, 'customers', editing.id), updatePayload);
        await logActivity({
          entityType: 'customer',
          entityId: editing.id,
          entityLabel: form.companyName.trim(),
          action: 'updated',
          summary: `Updated customer profile for ${form.companyName.trim()}`,
          actorUid: profile.uid,
          actorName: profile.displayName,
        });
        toast('Customer updated.');
        onSaved({
          ...editing,
          ...updatePayload,
          updatedAt: editing.updatedAt,
        });
      } else {
        const createPayload = {
          name: form.name.trim().slice(0, 120),
          companyName: form.companyName.trim().slice(0, 160),
          email: form.email.trim().slice(0, 180),
          phone: form.phone.trim().slice(0, 32),
          altPhone: form.altPhone.trim().slice(0, 32),
          billingAddress: form.billingAddress.trim().slice(0, 400),
          shippingAddress: shippingAddress.slice(0, 400),
          gstin: form.gstin.trim().toUpperCase().slice(0, 20),
          state: form.state,
          city: form.city.trim().slice(0, 80),
          postalCode: form.postalCode.trim().slice(0, 20),
          customerType: form.customerType,
          notes: form.notes.trim().slice(0, 1000),
          assignedToUid: assignedUid,
          assignedToName: assignedToName.slice(0, 120),
          createdByUid: profile.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        const ref = await addDoc(collection(db, 'customers'), createPayload);
        await logActivity({
          entityType: 'customer',
          entityId: ref.id,
          entityLabel: form.companyName.trim(),
          action: 'created',
          summary: `Added new customer ${form.companyName.trim()}`,
          actorUid: profile.uid,
          actorName: profile.displayName,
        });
        toast('Customer added.');
        onSaved({
          id: ref.id,
          ...createPayload,
          createdAt: null,
          updatedAt: null,
        });
      }
      onClose();
    } catch (err) {
      try {
        handleFirestoreError(err, editing ? OperationType.UPDATE : OperationType.CREATE, 'customers');
      } catch (wrapped) {
        toast(parseFriendlyError(wrapped), 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Edit Customer' : 'Add Customer'}
      subtitle="Customer state determines automatic CGST/SGST vs IGST tax treatment."
      size="lg"
      footer={
        <>
          <button type="button" onClick={onClose} className={btnSecondaryCls}>
            Cancel
          </button>
          <button type="submit" form="customer-form" disabled={saving} className={btnPrimaryCls}>
            {saving ? 'Saving...' : editing ? 'Save changes' : 'Add customer'}
          </button>
        </>
      }
    >
      <form id="customer-form" onSubmit={handleSubmit} className="grid sm:grid-cols-2 gap-4">
        <div>
          <label className={labelCls}>Contact Name *</label>
          <input
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="Rajesh Kulkarni"
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls}>Company Name *</label>
          <input
            required
            value={form.companyName}
            onChange={(e) => setForm({ ...form, companyName: e.target.value })}
            placeholder="Sahyadri Precision Engineering"
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls}>Email</label>
          <input
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            placeholder="procurement@company.com"
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls}>Phone Number</label>
          <input
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            placeholder="+91 98220 00000"
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls}>Alternate Phone</label>
          <input
            value={form.altPhone}
            onChange={(e) => setForm({ ...form, altPhone: e.target.value })}
            placeholder="+91 20 2712 0000"
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls}>GSTIN</label>
          <input
            value={form.gstin}
            onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
            placeholder="27AAECS4419M1Z8"
            className={`${inputCls} font-mono uppercase`}
          />
        </div>
        <div>
          <label className={labelCls}>Customer Type</label>
          <select
            value={form.customerType}
            onChange={(e) => setForm({ ...form, customerType: e.target.value as CustomerType })}
            className={inputCls}
          >
            <option value="business">Business</option>
            <option value="enterprise">Enterprise</option>
            <option value="distributor">Distributor</option>
            <option value="government">Government</option>
            <option value="individual">Individual</option>
          </select>
        </div>
        <div>
          <label className={labelCls}>State (Place of Supply) *</label>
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
        <div>
          <label className={labelCls}>City</label>
          <input
            value={form.city}
            onChange={(e) => setForm({ ...form, city: e.target.value })}
            placeholder="Pune"
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls}>Postal Code</label>
          <input
            value={form.postalCode}
            onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
            placeholder="411026"
            className={inputCls}
          />
        </div>
        <div className="sm:col-span-2">
          <label className={labelCls}>Billing Address</label>
          <textarea
            rows={2}
            value={form.billingAddress}
            onChange={(e) => setForm({ ...form, billingAddress: e.target.value })}
            placeholder="Street, industrial estate, landmark..."
            className={inputCls}
          />
        </div>
        <div className="sm:col-span-2">
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer mb-2">
            <input
              type="checkbox"
              checked={sameShipping}
              onChange={(e) => setSameShipping(e.target.checked)}
              className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            Shipping address is the same as billing address
          </label>
          {!sameShipping && (
            <textarea
              rows={2}
              value={form.shippingAddress}
              onChange={(e) => setForm({ ...form, shippingAddress: e.target.value })}
              placeholder="Shipping / site delivery address..."
              className={inputCls}
            />
          )}
        </div>
        {isAdmin && teamUsers.length > 0 && (
          <div className="sm:col-span-2">
            <label className={labelCls}>Assigned Sales Representative</label>
            <select
              value={form.assignedToUid}
              onChange={(e) => setForm({ ...form, assignedToUid: e.target.value })}
              className={inputCls}
            >
              {teamUsers.map((u) => (
                <option key={u.uid} value={u.uid}>
                  {u.displayName} ({u.role})
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="sm:col-span-2">
          <label className={labelCls}>Notes</label>
          <textarea
            rows={2}
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            placeholder="Account preferences, credit limits, key contacts..."
            className={inputCls}
          />
        </div>
      </form>
    </Modal>
  );
}
