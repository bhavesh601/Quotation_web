import React, { useEffect, useState } from 'react';
import { collection, doc, getDocs, limit, query, serverTimestamp, updateDoc } from 'firebase/firestore';
import { ShieldCheck } from 'lucide-react';
import { db, logActivity, parseFriendlyError } from '../lib/firebase.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { SkeletonRows, useToast } from '../components/ui/Primitives.tsx';
import type { UserProfile, UserRole } from '../types/index.ts';

export function UserManagementPage() {
  const { profile, isAdmin } = useAuth();
  const { toast } = useToast();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);

  const loadUsers = async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const snap = await getDocs(query(collection(db, 'users'), limit(150)));
      const list = snap.docs.map((d) => d.data() as UserProfile);
      list.sort((a, b) => a.displayName.localeCompare(b.displayName));
      setUsers(list);
    } catch (err) {
      toast(parseFriendlyError(err), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  const updateUserField = async (target: UserProfile, patch: { role?: UserRole; isActive?: boolean }) => {
    if (!profile || !isAdmin) return;
    if (target.uid === profile.uid && patch.isActive === false) {
      toast('You cannot deactivate your own admin account.', 'error');
      return;
    }
    try {
      await updateDoc(doc(db, 'users', target.uid), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
      await logActivity({
        entityType: 'user',
        entityId: target.uid,
        entityLabel: target.displayName,
        action: 'updated_role',
        summary: `Updated access for ${target.displayName}: ${patch.role ? `role → ${patch.role}` : ''} ${patch.isActive !== undefined ? `active → ${patch.isActive}` : ''}`.trim(),
        actorUid: profile.uid,
        actorName: profile.displayName,
      });
      setUsers((prev) => prev.map((u) => (u.uid === target.uid ? { ...u, ...patch } : u)));
      toast(`Updated ${target.displayName}.`);
    } catch (err) {
      toast(parseFriendlyError(err), 'error');
    }
  };

  if (!isAdmin) {
    return (
      <div className="bg-white border border-slate-200 rounded-md p-8 text-center">
        <p className="text-sm font-semibold text-slate-900">Administrator access required</p>
        <p className="text-xs text-slate-500 mt-1">Only workspace administrators can manage employee roles and permissions.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-md p-4 flex items-start gap-3 text-xs text-slate-600">
        <ShieldCheck className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
        <div>
          <p className="font-semibold text-slate-900">Team Onboarding & Role Governance</p>
          <p className="mt-0.5">
            New employees join by signing in with Google (or registering if Email/Password auth is enabled). They automatically receive the <span className="font-semibold">Employee</span> role—allowing quotation creation, assigned customer management, and read-only access to the centralized master product catalogue. Only <span className="font-semibold">Admin</span> users can edit master product prices, GST rates, company settings, or manage team roles.
          </p>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">User</th>
                <th className="py-2.5 px-4">Email</th>
                <th className="py-2.5 px-4">Designation</th>
                <th className="py-2.5 px-4">Role</th>
                <th className="py-2.5 px-4">Access Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <SkeletonRows rows={4} cols={5} />
              ) : (
                users.map((u) => (
                  <tr key={u.uid} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-medium text-slate-900 text-xs">
                      {u.displayName}
                      {u.uid === profile?.uid && (
                        <span className="text-slate-400 font-normal ml-1.5">(You)</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">{u.email}</td>
                    <td className="py-3 px-4 text-xs text-slate-600">{u.designation || '-'}</td>
                    <td className="py-3 px-4">
                      <select
                        value={u.role}
                        onChange={(e) => updateUserField(u, { role: e.target.value as UserRole })}
                        className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white text-slate-800"
                      >
                        <option value="employee">Employee</option>
                        <option value="admin">Admin</option>
                      </select>
                    </td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        disabled={u.uid === profile?.uid}
                        onClick={() => updateUserField(u, { isActive: !u.isActive })}
                        className={`text-xs font-semibold hover:underline disabled:opacity-50 ${
                          u.isActive ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {u.isActive ? 'Active' : 'Disabled'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
