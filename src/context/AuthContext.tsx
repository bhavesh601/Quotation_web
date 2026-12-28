import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as fbSignOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  auth,
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testConnection,
} from '../lib/firebase.ts';
import type { CompanySettings, UserProfile } from '../types/index.ts';

// Set to true to re-enable the login / registration screen and role-based auth gating.
export const AUTH_REQUIRED = false;

const OPEN_WORKSPACE_UID = 'workspace_admin';

export const DEFAULT_OPEN_PROFILE: UserProfile = {
  uid: OPEN_WORKSPACE_UID,
  displayName: 'Veera it Admin',
  email: BOOTSTRAP_ADMIN_EMAIL,
  phone: '',
  designation: 'Administrator',
  signatureText: 'Authorized Signatory',
  role: 'admin',
  isActive: true,
  createdAt: null,
  updatedAt: null,
};

export const DEFAULT_COMPANY_SETTINGS: CompanySettings = {
  companyName: 'Veera it',
  logoDataUrl: '',
  address: '',
  city: '',
  state: 'Maharashtra',
  postalCode: '',
  email: '',
  phone: '',
  website: '',
  gstin: '',
  bankName: '',
  accountName: '',
  accountNumber: '',
  ifscCode: '',
  branch: '',
  currency: 'INR',
  gstMode: 'exclusive',
  defaultPaymentTerms: '50% advance along with purchase order, 50% balance before dispatch.',
  defaultDeliveryTerms: 'Ex-Works within 2 weeks from receipt of confirmed PO.',
  defaultWarrantyTerms: '12 months standard warranty against manufacturing defects.',
  defaultTerms:
    '1. Prices are quoted in INR unless stated otherwise.\n2. Freight and insurance charged extra at actuals.\n3. Quotation validity as specified above.',
  defaultValidityDays: 30,
  quotePrefix: 'QT',
  quoteNextNumber: 1,
  accentColor: '#0F2744',
};

interface AuthContextValue {
  authRequired: boolean;
  authReady: boolean;
  firebaseUser: User | null;
  profile: UserProfile | null;
  company: CompanySettings;
  isAdmin: boolean;
  profileError: string | null;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (name: string, email: string, password: string) => Promise<void>;
  sendResetEmail: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshCompany: () => Promise<void>;
  setCompanyLocal: (settings: CompanySettings) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [company, setCompany] = useState<CompanySettings>(DEFAULT_COMPANY_SETTINGS);
  const [profileError, setProfileError] = useState<string | null>(null);

  const loadCompany = useCallback(async () => {
    try {
      const snap = await getDoc(doc(db, 'settings', 'company'));
      if (snap.exists()) {
        setCompany({ ...DEFAULT_COMPANY_SETTINGS, ...(snap.data() as Partial<CompanySettings>) });
      }
    } catch {
      // Keep defaults silently until company settings are created by Admin
    }
  }, []);

  const ensureWorkspaceProfile = useCallback(async (): Promise<UserProfile> => {
    const userRef = doc(db, 'users', OPEN_WORKSPACE_UID);
    try {
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        return snap.data() as UserProfile;
      }
      const initialDoc = {
        uid: DEFAULT_OPEN_PROFILE.uid,
        displayName: DEFAULT_OPEN_PROFILE.displayName,
        email: DEFAULT_OPEN_PROFILE.email,
        phone: '',
        designation: DEFAULT_OPEN_PROFILE.designation,
        signatureText: DEFAULT_OPEN_PROFILE.signatureText,
        role: 'admin' as const,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(userRef, initialDoc);
      return DEFAULT_OPEN_PROFILE;
    } catch {
      return DEFAULT_OPEN_PROFILE;
    }
  }, []);

  const ensureUserProfile = useCallback(async (user: User): Promise<UserProfile | null> => {
    const userRef = doc(db, 'users', user.uid);
    try {
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        return snap.data() as UserProfile;
      }

      const isBootstrap =
        Boolean(user.emailVerified) &&
        (user.email || '').toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();

      const newProfile = {
        uid: user.uid,
        displayName: (user.displayName || user.email?.split('@')[0] || 'Team Member').slice(0, 120),
        email: (user.email || '').slice(0, 180),
        phone: '',
        designation: isBootstrap ? 'Administrator' : 'Sales Executive',
        signatureText: (user.displayName || user.email?.split('@')[0] || '').slice(0, 200),
        role: isBootstrap ? 'admin' : 'employee',
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(userRef, newProfile);
      return {
        ...newProfile,
        role: isBootstrap ? 'admin' : 'employee',
        createdAt: null,
        updatedAt: null,
      } as UserProfile;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
      return null;
    }
  }, []);

  useEffect(() => {
    testConnection();

    if (!AUTH_REQUIRED) {
      let active = true;
      (async () => {
        const [p] = await Promise.all([ensureWorkspaceProfile(), loadCompany()]);
        if (!active) return;
        setProfile(p);
        setAuthReady(true);
      })();
      return () => {
        active = false;
      };
    }

    const unsub = onAuthStateChanged(auth, async (user) => {
      setProfileError(null);
      setFirebaseUser(user);
      if (user) {
        try {
          const p = await ensureUserProfile(user);
          setProfile(p);
          if (p?.isActive) {
            await loadCompany();
          }
        } catch (err) {
          setProfileError(err instanceof Error ? err.message : 'Unable to load user profile.');
          setProfile(null);
        }
      } else {
        setProfile(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [ensureUserProfile, ensureWorkspaceProfile, loadCompany]);

  const signInWithGoogle = useCallback(async () => {
    await signInWithPopup(auth, googleProvider);
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email.trim(), password);
  }, []);

  const registerWithEmail = useCallback(async (name: string, email: string, password: string) => {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    if (name.trim()) {
      await updateProfile(cred.user, { displayName: name.trim() });
    }
  }, []);

  const sendResetEmail = useCallback(async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const signOut = useCallback(async () => {
    if (!AUTH_REQUIRED) return;
    await fbSignOut(auth);
    setProfile(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!AUTH_REQUIRED) {
      const snap = await getDoc(doc(db, 'users', OPEN_WORKSPACE_UID));
      if (snap.exists()) {
        setProfile(snap.data() as UserProfile);
      }
      return;
    }
    if (!auth.currentUser) return;
    const snap = await getDoc(doc(db, 'users', auth.currentUser.uid));
    if (snap.exists()) {
      setProfile(snap.data() as UserProfile);
    }
  }, []);

  const refreshCompany = useCallback(async () => {
    await loadCompany();
  }, [loadCompany]);

  const isAdmin = !AUTH_REQUIRED
    ? true
    : Boolean(profile?.isActive && profile?.role === 'admin') ||
      Boolean(
        firebaseUser?.emailVerified &&
          (firebaseUser?.email || '').toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()
      );

  return (
    <AuthContext.Provider
      value={{
        authRequired: AUTH_REQUIRED,
        authReady,
        firebaseUser,
        profile,
        company,
        isAdmin,
        profileError,
        signInWithGoogle,
        signInWithEmail,
        registerWithEmail,
        sendResetEmail,
        signOut,
        refreshProfile,
        refreshCompany,
        setCompanyLocal: setCompany,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
