import React, { useEffect, useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Save } from 'lucide-react';
import { db, parseFriendlyError } from '../lib/firebase.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { btnPrimaryCls, btnSecondaryCls, inputCls, labelCls, useToast } from '../components/ui/Primitives.tsx';

export function ProfileSettingsPage() {
  const { authRequired, profile, isAdmin, refreshProfile, sendResetEmail } = useAuth();
  const { toast } = useToast();

  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [designation, setDesignation] = useState('');
  const [signatureText, setSignatureText] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setDisplayName(profile.displayName || '');
    setPhone(profile.phone || '');
    setDesignation(profile.designation || '');
    setSignatureText(profile.signatureText || '');
  }, [profile]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    try {
      const userRef = doc(db, 'users', profile.uid);
      const existing = await getDoc(userRef);
      if (existing.exists()) {
        await updateDoc(userRef, {
          displayName: displayName.trim().slice(0, 120),
          phone: phone.trim().slice(0, 32),
          designation: designation.trim().slice(0, 100),
          signatureText: signatureText.trim().slice(0, 200),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(userRef, {
          uid: profile.uid,
          displayName: displayName.trim().slice(0, 120) || 'Veera it Admin',
          email: (profile.email || 'bsalunke2022@gmail.com').slice(0, 180),
          phone: phone.trim().slice(0, 32),
          designation: designation.trim().slice(0, 100),
          signatureText: signatureText.trim().slice(0, 200),
          role: profile.role || 'admin',
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await refreshProfile();
      toast('Profile updated.');
    } catch (err) {
      toast(parseFriendlyError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!profile?.email) return;
    try {
      await sendResetEmail(profile.email);
      toast('Password reset email sent.');
    } catch (err) {
      toast(parseFriendlyError(err), 'error');
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-md p-6 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Your Profile</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Role: <span className="font-semibold text-slate-800">{isAdmin ? 'Admin' : 'Employee'}</span> · {profile?.email}
          </p>
        </div>

        <div className="grid sm:grid-cols-2 gap-4 pt-2">
          <div>
            <label className={labelCls}>Full Name *</label>
            <input
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Phone</label>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className={inputCls}
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Designation</label>
            <input
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
              placeholder="Sales Manager"
              className={inputCls}
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Quotation Sign-off Text</label>
            <input
              value={signatureText}
              onChange={(e) => setSignatureText(e.target.value)}
              placeholder="Priya Deshmukh, Senior Sales Engineer"
              className={inputCls}
            />
          </div>
        </div>

        <div className="pt-2 flex items-center justify-end">
          <button type="submit" disabled={saving} className={btnPrimaryCls}>
            <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Profile'}
          </button>
        </div>
      </form>

      {authRequired && (
        <div className="bg-white border border-slate-200 rounded-md p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Account Security</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Send a password reset link if you sign in with email and password.
            </p>
          </div>
          <button type="button" onClick={handleReset} className={btnSecondaryCls}>
            Send Password Reset Email
          </button>
        </div>
      )}
    </div>
  );
}
