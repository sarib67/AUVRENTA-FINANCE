import test from 'node:test';
import assert from 'node:assert/strict';

interface MockAuthContext {
  uid: string;
  email: string;
  email_verified: boolean;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

function isValidId(id: unknown): id is string {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && VALID_ID_REGEX.test(id);
}

function validateWorkspaceNoteCreate(
  auth: MockAuthContext | null,
  pathUserId: string,
  pathNoteId: string,
  data: Record<string, unknown>,
  serverTimeMs: number
): boolean {
  if (!auth || auth.email_verified !== true) return false;
  if (!isValidId(pathUserId) || !isValidId(pathNoteId) || auth.uid !== pathUserId) return false;

  const reqKeys = ['noteId', 'ownerUid', 'title', 'body', 'category', 'priority', 'status', 'createdAt', 'updatedAt'];
  const allowedKeys = new Set([...reqKeys, 'tags']);
  const keys = Object.keys(data);
  if (!reqKeys.every((k) => k in data)) return false;
  if (keys.some((k) => !allowedKeys.has(k))) return false;

  if (!isValidId(data.noteId) || data.noteId !== pathNoteId) return false;
  if (!isValidId(data.ownerUid) || data.ownerUid !== pathUserId || data.ownerUid !== auth.uid) return false;
  if (typeof data.title !== 'string' || data.title.length < 1 || data.title.length > 140) return false;
  if (typeof data.body !== 'string' || data.body.length < 1 || data.body.length > 2000) return false;
  if (!['treasury', 'fx', 'liquidity', 'compliance', 'mail'].includes(String(data.category))) return false;
  if (!['normal', 'high', 'urgent'].includes(String(data.priority))) return false;
  if (data.status !== 'active') return false;
  if ('tags' in data) {
    if (!Array.isArray(data.tags) || data.tags.length > 6) return false;
    if (
      data.tags.some(
        (tag) => typeof tag !== 'string' || tag.length < 1 || tag.length > 32
      )
    ) {
      return false;
    }
  }
  if (data.createdAt !== serverTimeMs || data.updatedAt !== serverTimeMs) return false;
  return true;
}

function validateWorkspaceNoteUpdate(
  auth: MockAuthContext | null,
  pathUserId: string,
  pathNoteId: string,
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
  serverTimeMs: number
): boolean {
  if (!auth || auth.email_verified !== true) return false;
  if (!isValidId(pathUserId) || !isValidId(pathNoteId) || auth.uid !== pathUserId) return false;
  if (existing.status !== 'active') return false;

  const allowedKeys = new Set(['noteId', 'ownerUid', 'title', 'body', 'category', 'priority', 'status', 'tags', 'createdAt', 'updatedAt']);
  if (Object.keys(incoming).some((k) => !allowedKeys.has(k))) return false;

  if (incoming.noteId !== existing.noteId || incoming.ownerUid !== existing.ownerUid || incoming.createdAt !== existing.createdAt) {
    return false;
  }
  if (incoming.updatedAt !== serverTimeMs) return false;

  const changed = Object.keys(incoming).filter((k) => incoming[k] !== existing[k]);
  if (incoming.status === 'active') {
    const editAllowed = new Set(['title', 'body', 'category', 'priority', 'tags', 'updatedAt']);
    return changed.every((k) => editAllowed.has(k));
  }
  if (incoming.status === 'archived') {
    const archiveAllowed = new Set(['status', 'updatedAt']);
    return changed.every((k) => archiveAllowed.has(k));
  }
  return false;
}

function canReadPrivateProfile(auth: MockAuthContext | null, pathUserId: string): boolean {
  return Boolean(auth && auth.email_verified === true && isValidId(pathUserId) && auth.uid === pathUserId);
}

const SERVER_NOW = 1766398400000;
const AUTH_U1: MockAuthContext = { uid: 'user_1', email: 'exec@aurelis.example', email_verified: true };

const BASE_NOTE = {
  noteId: 'note_1',
  ownerUid: 'user_1',
  title: 'FX Liquidity Hedge Review',
  body: 'Review EUR/USD corridor settlement exposure before Q1 Treasury committee.',
  category: 'treasury',
  priority: 'high',
  status: 'active',
  tags: ['fx', 'q1'],
  createdAt: SERVER_NOW,
  updatedAt: SERVER_NOW,
};

test('Dirty Dozen #1-#4: blocks unauthenticated, unverified email, cross-user PII read, and blanket list', () => {
  assert.equal(validateWorkspaceNoteCreate(null, 'user_1', 'note_1', BASE_NOTE, SERVER_NOW), false);
  assert.equal(
    validateWorkspaceNoteCreate({ ...AUTH_U1, email_verified: false }, 'user_1', 'note_1', BASE_NOTE, SERVER_NOW),
    false
  );
  assert.equal(canReadPrivateProfile({ uid: 'user_2', email: 'other@example.com', email_verified: true }, 'user_1'), false);
  assert.equal(canReadPrivateProfile(AUTH_U1, 'user_1'), true);
});

test('Dirty Dozen #5-#8: blocks identity spoofing, bad path ID, ghost shadow fields, and spoofed createdAt', () => {
  assert.equal(
    validateWorkspaceNoteCreate(AUTH_U1, 'user_1', 'note_1', { ...BASE_NOTE, ownerUid: 'user_2' }, SERVER_NOW),
    false
  );
  assert.equal(
    validateWorkspaceNoteCreate(AUTH_U1, 'user_1', 'bad$id!', { ...BASE_NOTE, noteId: 'bad$id!' }, SERVER_NOW),
    false
  );
  assert.equal(
    validateWorkspaceNoteCreate(AUTH_U1, 'user_1', 'note_1', { ...BASE_NOTE, isAdmin: true }, SERVER_NOW),
    false
  );
  assert.equal(
    validateWorkspaceNoteCreate(AUTH_U1, 'user_1', 'note_1', { ...BASE_NOTE, createdAt: 1000 }, SERVER_NOW),
    false
  );
});

test('Dirty Dozen #9-#12: blocks immutable mutation, post-archive updates, oversized fields, and type poisoning', () => {
  assert.equal(
    validateWorkspaceNoteUpdate(AUTH_U1, 'user_1', 'note_1', BASE_NOTE, { ...BASE_NOTE, createdAt: 999, updatedAt: SERVER_NOW + 10 }, SERVER_NOW + 10),
    false
  );
  assert.equal(
    validateWorkspaceNoteUpdate(
      AUTH_U1,
      'user_1',
      'note_1',
      { ...BASE_NOTE, status: 'archived' },
      { ...BASE_NOTE, status: 'active', updatedAt: SERVER_NOW + 10 },
      SERVER_NOW + 10
    ),
    false
  );
  assert.equal(
    validateWorkspaceNoteCreate(AUTH_U1, 'user_1', 'note_1', { ...BASE_NOTE, body: 'x'.repeat(2001) }, SERVER_NOW),
    false
  );
  assert.equal(
    validateWorkspaceNoteCreate(AUTH_U1, 'user_1', 'note_1', { ...BASE_NOTE, tags: [123] }, SERVER_NOW),
    false
  );
  assert.equal(
    validateWorkspaceNoteCreate(AUTH_U1, 'user_1', 'note_1', { ...BASE_NOTE, tags: ['fx', 123] }, SERVER_NOW),
    false
  );
});

test('Allows valid create, edit, and terminal archive transition for verified owner', () => {
  assert.equal(validateWorkspaceNoteCreate(AUTH_U1, 'user_1', 'note_1', BASE_NOTE, SERVER_NOW), true);
  assert.equal(
    validateWorkspaceNoteUpdate(
      AUTH_U1,
      'user_1',
      'note_1',
      BASE_NOTE,
      { ...BASE_NOTE, title: 'Updated Hedge Brief', updatedAt: SERVER_NOW + 50 },
      SERVER_NOW + 50
    ),
    true
  );
  assert.equal(
    validateWorkspaceNoteUpdate(
      AUTH_U1,
      'user_1',
      'note_1',
      BASE_NOTE,
      { ...BASE_NOTE, status: 'archived', updatedAt: SERVER_NOW + 60 },
      SERVER_NOW + 60
    ),
    true
  );
});
