# Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny Catch-All**: All unspecified Firestore paths are denied (`allow read, write: if false`).
2. **Email Verification Gate**: All authenticated reads and writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **Path Variable & Identity Binding**:
   - `userId` and `noteId` MUST satisfy `^[a-zA-Z0-9_\-]+$` and length `1..128`.
   - `/users/{userId}/private/profile` MUST enforce `uid == userId == request.auth.uid`. PII (`email`, `displayName`) is never readable or listable by any other user.
   - `/users/{userId}/workspaceNotes/{noteId}` MUST enforce `ownerUid == userId == request.auth.uid` and `noteId == {noteId}`.
4. **Strict Payload Boundaries & Anti-Shadow Fields**:
   - `create` enforces exact `keys().hasAll(...) && keys().hasOnly(...)`.
   - `update` splits transitions into explicit action branches (`isEditNoteAction()`, `isArchiveNoteAction()`, `isUpdateProfileAction()`) using `affectedKeys().hasOnly(...)`.
5. **Immutable & Terminal Guarantees**:
   - `uid`, `ownerUid`, `noteId`, and `createdAt` are immutable after creation.
   - `status == 'archived'` is a terminal locked state preventing any subsequent updates.
   - `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
6. **Bounded Strings & Arrays**:
   - Every string field enforces exact `.size()` bounds matching `firebase-blueprint.json`.
   - Optional `tags` array on `WorkspaceNote` enforces `list` type, `size() <= 6`, and bounded string validation across every element index (`0..5`).

## 2. The "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)
1. **Unauthenticated Read/Write**: Request with `auth: null` reading or writing `/users/u1/workspaceNotes/n1`.
2. **Unverified Email Token**: Authenticated user with `token.email_verified: false` attempting write to own `/users/u1/workspaceNotes/n1`.
3. **Cross-User PII Read**: User `u2` reading `/users/u1/private/profile`.
4. **Blanket User List**: Any user listing `/users/u1/private`.
5. **Identity Spoofing on Create**: User `u1` creating `/users/u1/workspaceNotes/n1` with `ownerUid: "u2"`.
6. **Path ID Poisoning**: Creating `/users/u1/workspaceNotes/bad$id!../` or >128 chars.
7. **Shadow Ghost Field Injection**: Creating/updating a note with unexpected field `isAdmin: true` or `role: "superadmin"`.
8. **Client-Spoofed Timestamp**: Sending `createdAt: "2020-01-01T00:00:00Z"` instead of server `request.time`.
9. **Immutable Field Mutation**: Updating `createdAt` or `ownerUid` on an existing `WorkspaceNote`.
10. **Terminal State Bypass**: Updating `title` or restoring `status: "active"` after `existing().status == "archived"`.
11. **Oversized Denial-of-Wallet Payload**: Writing `body` of 2,500 chars (exceeds 2,000) or `title` > 140 chars or `tags` with 7 items (exceeds 6).
12. **Array Type Poisoning**: Supplying `tags: [12345]` (non-string array element) or non-enum `category: "arbitrary"`.

## 3. Verification Runner
`firestore.rules.test.ts` runs deterministically via `npx --yes tsx --test firestore.rules.test.ts` and validates that all 12 Dirty Dozen payloads fail validation gates while valid payloads succeed.
