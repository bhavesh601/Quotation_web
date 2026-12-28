import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const BOOTSTRAP_ADMIN_EMAIL = 'bsalunke2022@gmail.com';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export function parseFriendlyError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(raw) as FirestoreErrorInfo;
    if (parsed?.error) {
      if (parsed.error.includes('Quota exceeded')) {
        return 'Daily Firestore quota exceeded. Quota resets at midnight Pacific time.';
      }
      if (parsed.error.includes('Missing or insufficient permissions')) {
        return 'You do not have permission to perform this action.';
      }
      return parsed.error;
    }
  } catch {
    // Not a structured Firestore JSON error
  }
  if (raw.includes('Quota exceeded')) {
    return 'Daily Firestore quota exceeded. Quota resets at midnight Pacific time.';
  }
  if (raw.includes('Missing or insufficient permissions')) {
    return 'You do not have permission to perform this action.';
  }
  return raw || 'An unexpected error occurred.';
}

export async function logActivity(params: {
  entityType: 'customer' | 'product' | 'quotation' | 'followup' | 'user' | 'settings';
  entityId: string;
  entityLabel: string;
  action: string;
  summary: string;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  try {
    await addDoc(collection(db, 'activityLogs'), {
      entityType: params.entityType,
      entityId: params.entityId.slice(0, 128),
      entityLabel: params.entityLabel.slice(0, 160),
      action: params.action.slice(0, 60),
      summary: params.summary.slice(0, 400),
      actorUid: params.actorUid,
      actorName: (params.actorName || 'User').slice(0, 120),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Activity logging should not disrupt core user workflows
  }
}

export function generateShareToken(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const arr = new Uint8Array(28);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => chars[b % chars.length]).join('');
}

export function cleanFirestoreId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
