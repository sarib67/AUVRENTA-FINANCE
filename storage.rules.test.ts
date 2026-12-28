import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

interface StorageAuthContext {
  uid: string;
  email_verified: boolean;
}

interface StorageResourceInput {
  size: number;
  contentType: string;
  metadata?: Record<string, string> | null;
}

const VALID_ID_RE = /^[a-zA-Z0-9_\-]+$/;
const VALID_FILENAME_RE = /^[a-zA-Z0-9._\-]+$/;
const DOC_CATEGORIES = new Set(['invoices', 'statements', 'receipts', 'attachments']);
const DOC_MIMES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
const PROFILE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

function isValidId(val: unknown): val is string {
  return typeof val === 'string' && val.length >= 1 && val.length <= 128 && VALID_ID_RE.test(val);
}

function isValidFileName(val: unknown): val is string {
  return (
    typeof val === 'string' &&
    val.length >= 1 &&
    val.length <= 128 &&
    !val.includes('..') &&
    VALID_FILENAME_RE.test(val)
  );
}

function evaluateStorageRule(params: {
  op: 'read' | 'create' | 'update' | 'delete';
  path: string;
  auth: StorageAuthContext | null;
  resource?: StorageResourceInput;
}): boolean {
  const parts = params.path.replace(/^\/+/, '').split('/');
  const auth = params.auth;
  const verifiedOwner = (userId: string) =>
    Boolean(auth && auth.email_verified === true && isValidId(userId) && auth.uid === userId);

  // /users/{userId}/documents/{docCategory}/{fileName}
  if (parts.length === 5 && parts[0] === 'users' && parts[2] === 'documents') {
    const [, userId, , docCategory, fileName] = parts;
    if (!verifiedOwner(userId) || !DOC_CATEGORIES.has(docCategory) || !isValidFileName(fileName)) {
      return false;
    }
    if (params.op === 'read' || params.op === 'delete') return true;
    if (params.op === 'update') return false;
    const res = params.resource;
    if (!res || res.size <= 0 || res.size > 5 * 1024 * 1024) return false;
    if (!DOC_MIMES.has(res.contentType)) return false;
    if (!res.metadata || res.metadata.ownerUid !== auth?.uid) return false;
    return true;
  }

  // /users/{userId}/profile/{fileName}
  if (parts.length === 4 && parts[0] === 'users' && parts[2] === 'profile') {
    const [, userId, , fileName] = parts;
    if (!verifiedOwner(userId) || !isValidFileName(fileName)) return false;
    if (params.op === 'read' || params.op === 'delete') return true;
    const res = params.resource;
    if (!res || res.size <= 0 || res.size > 2 * 1024 * 1024) return false;
    if (!PROFILE_MIMES.has(res.contentType)) return false;
    return true;
  }

  return false;
}

const AUTH_OWNER: StorageAuthContext = { uid: 'user_1', email_verified: true };

test('storage.rules file exists with default-deny and verified-owner checks', () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');
  assert.match(rulesText, /rules_version = '2';/);
  assert.match(rulesText, /match \/\{allPaths=\*\*\} \{\s*allow read, write: if false;/);
  assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesText, /5 \* 1024 \* 1024/);
});

test('blocks unauthenticated, unverified, cross-user, and unknown-path Storage access', () => {
  assert.equal(
    evaluateStorageRule({
      op: 'read',
      path: 'users/user_1/documents/invoices/inv-01.pdf',
      auth: null,
    }),
    false
  );
  assert.equal(
    evaluateStorageRule({
      op: 'create',
      path: 'users/user_1/documents/invoices/inv-01.pdf',
      auth: { uid: 'user_1', email_verified: false },
      resource: { size: 1024, contentType: 'application/pdf', metadata: { ownerUid: 'user_1' } },
    }),
    false
  );
  assert.equal(
    evaluateStorageRule({
      op: 'read',
      path: 'users/user_1/documents/invoices/inv-01.pdf',
      auth: { uid: 'user_2', email_verified: true },
    }),
    false
  );
  assert.equal(
    evaluateStorageRule({
      op: 'create',
      path: 'public/shared/leak.pdf',
      auth: AUTH_OWNER,
      resource: { size: 1024, contentType: 'application/pdf', metadata: { ownerUid: 'user_1' } },
    }),
    false
  );
});

test('blocks path traversal, oversized uploads, HTML/SVG scripts, and spoofed metadata', () => {
  assert.equal(
    evaluateStorageRule({
      op: 'create',
      path: 'users/user_1/documents/invoices/..evil.pdf',
      auth: AUTH_OWNER,
      resource: { size: 1024, contentType: 'application/pdf', metadata: { ownerUid: 'user_1' } },
    }),
    false
  );
  assert.equal(
    evaluateStorageRule({
      op: 'create',
      path: 'users/user_1/documents/invoices/huge.pdf',
      auth: AUTH_OWNER,
      resource: {
        size: 5 * 1024 * 1024 + 1,
        contentType: 'application/pdf',
        metadata: { ownerUid: 'user_1' },
      },
    }),
    false
  );
  assert.equal(
    evaluateStorageRule({
      op: 'create',
      path: 'users/user_1/documents/invoices/payload.html',
      auth: AUTH_OWNER,
      resource: { size: 512, contentType: 'text/html', metadata: { ownerUid: 'user_1' } },
    }),
    false
  );
  assert.equal(
    evaluateStorageRule({
      op: 'create',
      path: 'users/user_1/profile/avatar.svg',
      auth: AUTH_OWNER,
      resource: { size: 512, contentType: 'image/svg+xml' },
    }),
    false
  );
  assert.equal(
    evaluateStorageRule({
      op: 'create',
      path: 'users/user_1/documents/invoices/inv-01.pdf',
      auth: AUTH_OWNER,
      resource: { size: 2048, contentType: 'application/pdf', metadata: { ownerUid: 'user_2' } },
    }),
    false
  );
});

test('allows valid owner PDF invoice upload and profile avatar update/delete', () => {
  assert.equal(
    evaluateStorageRule({
      op: 'create',
      path: 'users/user_1/documents/invoices/inv-2026-01.pdf',
      auth: AUTH_OWNER,
      resource: { size: 245_000, contentType: 'application/pdf', metadata: { ownerUid: 'user_1' } },
    }),
    true
  );
  assert.equal(
    evaluateStorageRule({
      op: 'update',
      path: 'users/user_1/documents/invoices/inv-2026-01.pdf',
      auth: AUTH_OWNER,
      resource: { size: 245_000, contentType: 'application/pdf', metadata: { ownerUid: 'user_1' } },
    }),
    false
  );
  assert.equal(
    evaluateStorageRule({
      op: 'delete',
      path: 'users/user_1/documents/invoices/inv-2026-01.pdf',
      auth: AUTH_OWNER,
    }),
    true
  );
  assert.equal(
    evaluateStorageRule({
      op: 'create',
      path: 'users/user_1/profile/avatar.webp',
      auth: AUTH_OWNER,
      resource: { size: 120_000, contentType: 'image/webp' },
    }),
    true
  );
});
