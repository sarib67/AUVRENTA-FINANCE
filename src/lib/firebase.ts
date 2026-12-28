import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider, type AppCheck } from 'firebase/app-check';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocFromServer,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';

export const GMAIL_SCOPES = [
  'https://mail.google.com/',
  'https://www.googleapis.com/auth/gmail.addons.current.action.compose',
  'https://www.googleapis.com/auth/gmail.addons.current.message.action',
  'https://www.googleapis.com/auth/gmail.addons.current.message.metadata',
  'https://www.googleapis.com/auth/gmail.addons.current.message.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/gmail.insert',
  'https://www.googleapis.com/auth/gmail.labels',
  'https://www.googleapis.com/auth/gmail.metadata',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.settings.basic',
  'https://www.googleapis.com/auth/gmail.settings.sharing',
] as const;

// Volumetric bounds synchronized verbatim with firebase-blueprint.json & firestore.rules
export const BLUEPRINT_BOUNDS = {
  ID_REGEX: /^[a-zA-Z0-9_\-]+$/,
  ID_MAX: 128,
  DISPLAY_NAME_MAX: 120,
  PREFERRED_HUB_MAX: 120,
  NOTE_TITLE_MAX: 140,
  NOTE_BODY_MAX: 2000,
  NOTE_TAGS_MAX: 6,
  NOTE_TAG_LEN_MAX: 32,
  NOTE_CATEGORIES: ['treasury', 'fx', 'liquidity', 'compliance', 'mail'] as const,
  NOTE_PRIORITIES: ['normal', 'high', 'urgent'] as const,
} as const;

export type WorkspaceNoteCategory = (typeof BLUEPRINT_BOUNDS.NOTE_CATEGORIES)[number];
export type WorkspaceNotePriority = (typeof BLUEPRINT_BOUNDS.NOTE_PRIORITIES)[number];
export type WorkspaceNoteStatus = 'active' | 'archived';

export interface WorkspaceNoteRecord {
  noteId: string;
  ownerUid: string;
  title: string;
  body: string;
  category: WorkspaceNoteCategory;
  priority: WorkspaceNotePriority;
  status: WorkspaceNoteStatus;
  tags?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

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

export interface FirebaseEnvConfigShape {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
  recaptchaSiteKey: string;
}

function readPublicEnv(key: string): string {
  const val = (import.meta.env as Record<string, unknown> | undefined)?.[key];
  return typeof val === 'string' ? val.trim() : '';
}

// Strict environment-based Firebase configuration (zero hardcoded API keys in repository)
export const resolvedFirebaseConfig: FirebaseEnvConfigShape = {
  apiKey: readPublicEnv('VITE_FIREBASE_API_KEY'),
  authDomain: readPublicEnv('VITE_FIREBASE_AUTH_DOMAIN') || 'inbound-origin-blhpf.firebaseapp.com',
  projectId: readPublicEnv('VITE_FIREBASE_PROJECT_ID') || 'inbound-origin-blhpf',
  storageBucket:
    readPublicEnv('VITE_FIREBASE_STORAGE_BUCKET') || 'inbound-origin-blhpf.firebasestorage.app',
  messagingSenderId: readPublicEnv('VITE_FIREBASE_MESSAGING_SENDER_ID'),
  appId: readPublicEnv('VITE_FIREBASE_APP_ID'),
  firestoreDatabaseId:
    readPublicEnv('VITE_FIREBASE_FIRESTORE_DATABASE_ID') ||
    'ai-studio-aurelisfinancial-0f0477d0-cdbb-42c6-ae7d-5fe52e496463',
  recaptchaSiteKey: readPublicEnv('VITE_FIREBASE_APP_CHECK_SITE_KEY'),
};

export function isFirebaseConfigured(): boolean {
  return Boolean(resolvedFirebaseConfig.apiKey && resolvedFirebaseConfig.projectId);
}

let appSingleton: FirebaseApp | null = null;
let dbSingleton: Firestore | null = null;
let authSingleton: Auth | null = null;
let appCheckSingleton: AppCheck | null = null;

if (isFirebaseConfigured()) {
  try {
    appSingleton = getApps().length > 0 ? getApp() : initializeApp(resolvedFirebaseConfig);
    dbSingleton = resolvedFirebaseConfig.firestoreDatabaseId
      ? getFirestore(appSingleton, resolvedFirebaseConfig.firestoreDatabaseId)
      : getFirestore(appSingleton);
    authSingleton = getAuth(appSingleton);

    const siteKey = resolvedFirebaseConfig.recaptchaSiteKey;
    if (typeof window !== 'undefined' && siteKey) {
      if (import.meta.env.DEV) {
        const debugToken = readPublicEnv('VITE_FIREBASE_APP_CHECK_DEBUG_TOKEN');
        if (debugToken) {
          (self as unknown as Record<string, unknown>).FIREBASE_APPCHECK_DEBUG_TOKEN =
            debugToken === 'true' ? true : debugToken;
        }
      }
      appCheckSingleton = initializeAppCheck(appSingleton, {
        provider: new ReCaptchaEnterpriseProvider(siteKey),
        isTokenAutoRefreshEnabled: true,
      });
    }
  } catch {
    appCheckSingleton = null;
  }
}

export const app = appSingleton;
export const db = dbSingleton;
export const auth = authSingleton;
export const appCheck = appCheckSingleton;

export function isFirebaseAppCheckConfigured(): boolean {
  return Boolean(resolvedFirebaseConfig.recaptchaSiteKey);
}

export function getFirebaseWebApiKey(): string {
  return resolvedFirebaseConfig.apiKey;
}

function isValidPathId(id: string): boolean {
  return (
    typeof id === 'string' &&
    id.length >= 1 &&
    id.length <= BLUEPRINT_BOUNDS.ID_MAX &&
    BLUEPRINT_BOUNDS.ID_REGEX.test(id)
  );
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const currentUser = auth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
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

export async function testFirestoreConnection(): Promise<void> {
  if (!db) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

const provider = new GoogleAuthProvider();
for (const scope of GMAIL_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({ prompt: 'select_account' });

// Strictly in-memory OAuth access token cache (never stored in Web Storage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;

export function initGoogleAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
): Unsubscribe {
  if (!auth) {
    cachedAccessToken = null;
    onAuthFailure?.();
    return () => {};
  }
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user && user.emailVerified !== false) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export async function googleSignIn(): Promise<{ user: User; accessToken: string }> {
  if (!auth) {
    throw new Error(
      'Firebase Web authentication is not configured. Set VITE_FIREBASE_API_KEY in your environment.'
    );
  }
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    if (result.user.emailVerified === false) {
      await auth.signOut().catch(() => {});
      throw new Error('Google account email must be verified before connecting workspace access.');
    }
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to get access token from Google sign-in.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getGmailAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearGmailAccessToken(): void {
  cachedAccessToken = null;
}

export async function googleLogout(): Promise<void> {
  if (auth) {
    await auth.signOut();
  }
  cachedAccessToken = null;
}

function sanitizeNoteTags(rawTags: string[] | undefined): string[] {
  if (!Array.isArray(rawTags)) return [];
  const cleaned: string[] = [];
  for (const tag of rawTags) {
    const trimmed = String(tag || '').trim().slice(0, BLUEPRINT_BOUNDS.NOTE_TAG_LEN_MAX);
    if (trimmed && !cleaned.includes(trimmed)) {
      cleaned.push(trimmed);
    }
    if (cleaned.length >= BLUEPRINT_BOUNDS.NOTE_TAGS_MAX) break;
  }
  return cleaned;
}

export async function syncUserPrivateProfile(
  user: User,
  options?: { gmailConnected?: boolean; preferredHub?: string }
): Promise<void> {
  if (!db) return;
  const uid = user.uid;
  const email = (user.email || '').trim().slice(0, 254);
  if (user.emailVerified === false || !isValidPathId(uid) || !email) return;

  const path = `users/${uid}/private/profile`;
  const ref = doc(db, 'users', uid, 'private', 'profile');
  const displayName = (user.displayName || email.split('@')[0] || 'Treasury Officer')
    .trim()
    .slice(0, BLUEPRINT_BOUNDS.DISPLAY_NAME_MAX);
  const preferredHub = options?.preferredHub
    ? options.preferredHub.trim().slice(0, BLUEPRINT_BOUNDS.PREFERRED_HUB_MAX)
    : undefined;

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        uid,
        email,
        displayName,
        ...(preferredHub !== undefined ? { preferredHub } : {}),
        gmailConnected: options?.gmailConnected ?? true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        ...(preferredHub !== undefined ? { preferredHub } : {}),
        gmailConnected: options?.gmailConnected ?? true,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeWorkspaceNotes(
  userId: string,
  onData: (notes: WorkspaceNoteRecord[]) => void,
  onPermissionError: (err: Error) => void
): Unsubscribe {
  if (!db) {
    onData([]);
    return () => {};
  }
  if (!isValidPathId(userId)) {
    onPermissionError(new Error('Invalid workspace user identifier.'));
    return () => {};
  }
  const path = `users/${userId}/workspaceNotes`;
  const notesQuery = query(
    collection(db, 'users', userId, 'workspaceNotes'),
    orderBy('updatedAt', 'desc'),
    orderBy(documentId()),
    limit(50)
  );
  return onSnapshot(
    notesQuery,
    (snapshot) => {
      const items: WorkspaceNoteRecord[] = snapshot.docs.map((d) => {
        const raw = d.data() as WorkspaceNoteRecord;
        return {
          ...raw,
          noteId: raw.noteId || d.id,
        };
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onPermissionError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function createWorkspaceNote(
  userId: string,
  input: {
    title: string;
    body: string;
    category: WorkspaceNoteCategory;
    priority: WorkspaceNotePriority;
    tags?: string[];
  }
): Promise<string> {
  if (!db) {
    throw new Error('Firebase Firestore is not configured. Set VITE_FIREBASE_API_KEY in your environment.');
  }
  if (!isValidPathId(userId)) {
    throw new Error('Invalid workspace user identifier.');
  }
  const title = input.title.trim().slice(0, BLUEPRINT_BOUNDS.NOTE_TITLE_MAX);
  const body = input.body.trim().slice(0, BLUEPRINT_BOUNDS.NOTE_BODY_MAX);
  if (!title || !body) {
    throw new Error('Note title and summary are required.');
  }

  const category: WorkspaceNoteCategory = BLUEPRINT_BOUNDS.NOTE_CATEGORIES.includes(input.category)
    ? input.category
    : 'treasury';
  const priority: WorkspaceNotePriority = BLUEPRINT_BOUNDS.NOTE_PRIORITIES.includes(input.priority)
    ? input.priority
    : 'normal';
  const tags = sanitizeNoteTags(input.tags);

  const noteId = `note_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `users/${userId}/workspaceNotes/${noteId}`;

  try {
    await setDoc(doc(db, 'users', userId, 'workspaceNotes', noteId), {
      noteId,
      ownerUid: userId,
      title,
      body,
      category,
      priority,
      status: 'active',
      ...(tags.length > 0 ? { tags } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return noteId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateWorkspaceNote(
  userId: string,
  noteId: string,
  updates: {
    title: string;
    body: string;
    category: WorkspaceNoteCategory;
    priority: WorkspaceNotePriority;
    tags?: string[];
  }
): Promise<void> {
  if (!db) {
    throw new Error('Firebase Firestore is not configured. Set VITE_FIREBASE_API_KEY in your environment.');
  }
  if (!isValidPathId(userId) || !isValidPathId(noteId)) {
    throw new Error('Invalid workspace note identifier.');
  }
  const title = updates.title.trim().slice(0, BLUEPRINT_BOUNDS.NOTE_TITLE_MAX);
  const body = updates.body.trim().slice(0, BLUEPRINT_BOUNDS.NOTE_BODY_MAX);
  if (!title || !body) {
    throw new Error('Note title and summary are required.');
  }
  const tags = sanitizeNoteTags(updates.tags);
  const path = `users/${userId}/workspaceNotes/${noteId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'workspaceNotes', noteId), {
      title,
      body,
      category: updates.category,
      priority: updates.priority,
      tags,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function archiveWorkspaceNote(userId: string, noteId: string): Promise<void> {
  if (!db) {
    throw new Error('Firebase Firestore is not configured. Set VITE_FIREBASE_API_KEY in your environment.');
  }
  if (!isValidPathId(userId) || !isValidPathId(noteId)) {
    throw new Error('Invalid workspace note identifier.');
  }
  const path = `users/${userId}/workspaceNotes/${noteId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'workspaceNotes', noteId), {
      status: 'archived',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWorkspaceNote(userId: string, noteId: string): Promise<void> {
  if (!db) {
    throw new Error('Firebase Firestore is not configured. Set VITE_FIREBASE_API_KEY in your environment.');
  }
  if (!isValidPathId(userId) || !isValidPathId(noteId)) {
    throw new Error('Invalid workspace note identifier.');
  }
  const path = `users/${userId}/workspaceNotes/${noteId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'workspaceNotes', noteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
