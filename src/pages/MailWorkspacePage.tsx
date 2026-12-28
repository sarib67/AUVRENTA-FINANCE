import React, { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Archive,
  CheckCircle2,
  Cloud,
  FileText,
  Inbox,
  LogOut,
  Mail,
  PenSquare,
  Plus,
  RefreshCw,
  Reply,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { FieldLabel } from '../components/FormPrimitives';
import { MotionCard, MotionSection } from '../components/MotionPrimitives';
import { PageHeader } from '../components/DesignPrimitives';
import { useToast } from '../context/ToastContext';
import {
  archiveWorkspaceNote,
  BLUEPRINT_BOUNDS,
  clearGmailAccessToken,
  createWorkspaceNote,
  deleteWorkspaceNote,
  googleLogout,
  googleSignIn,
  initGoogleAuth,
  subscribeWorkspaceNotes,
  syncUserPrivateProfile,
  updateWorkspaceNote,
  type WorkspaceNoteCategory,
  type WorkspaceNotePriority,
  type WorkspaceNoteRecord,
} from '../lib/firebase';
import {
  archiveGmailMessage,
  GmailApiError,
  listGmailMessages,
  markGmailMessageRead,
  sendGmailMessage,
  trashGmailMessage,
  type GmailMessageSummary,
} from '../lib/gmail';
import { AppSelect } from '../components/AppSelect';

type PendingMailMutation =
  | { kind: 'send'; to: string; subject: string; body: string; inReplyTo?: string }
  | { kind: 'archive'; message: GmailMessageSummary }
  | { kind: 'trash'; message: GmailMessageSummary }
  | { kind: 'delete-note'; note: WorkspaceNoteRecord };

function GoogleOfficialSignInButton({
  disabled,
  onClick,
  label = 'Sign in with Google',
}: {
  disabled: boolean;
  onClick: () => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="gsi-material-button"
    >
      <div className="gsi-material-button-content-wrapper">
        <div className="gsi-material-button-icon" aria-hidden="true">
          <svg
            version="1.1"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 48 48"
            style={{ display: 'block' }}
          >
            <path
              fill="#EA4335"
              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
            />
            <path
              fill="#4285F4"
              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
            />
            <path
              fill="#FBBC05"
              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
            />
            <path
              fill="#34A853"
              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
            />
            <path fill="none" d="M0 0h48v48H0z" />
          </svg>
        </div>
        <span className="gsi-material-button-contents">{label}</span>
      </div>
    </button>
  );
}

function MailWorkspaceInner() {
  const { pushToast } = useToast();

  // Google Workspace + Firebase Auth gating
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Live Gmail state
  const [messages, setMessages] = useState<GmailMessageSummary[]>([]);
  const [selectedMsgId, setSelectedMsgId] = useState<string | null>(null);
  const [mailLoading, setMailLoading] = useState(false);
  const [mailError, setMailError] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [mutatingMail, setMutatingMail] = useState(false);

  // Confirmation modal for destructive/mutating operations
  const [pendingAction, setPendingAction] = useState<PendingMailMutation | null>(null);

  // Cross-device Firestore Treasury Briefs state
  const [notes, setNotes] = useState<WorkspaceNoteRecord[]>([]);
  const [notesLoading, setNotesLoading] = useState(false);
  const [notesError, setNotesError] = useState<Error | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [noteCategory, setNoteCategory] = useState<WorkspaceNoteCategory>('treasury');
  const [notePriority, setNotePriority] = useState<WorkspaceNotePriority>('normal');
  const [noteTagsText, setNoteTagsText] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  // Propagate Firestore permission diagnostics into ErrorBoundary
  if (notesError) {
    throw notesError;
  }

  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (signedInUser, token) => {
        setGoogleUser(signedInUser);
        setAccessToken(token);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setGoogleUser(null);
        setAccessToken(null);
        setMessages([]);
        setSelectedMsgId(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, []);

  const loadInbox = useCallback(
    async (token: string, queryText: string) => {
      setMailLoading(true);
      setMailError(null);
      try {
        const items = await listGmailMessages(token, {
          queryText,
          maxResults: 15,
          labelIds: queryText.trim() ? undefined : ['INBOX'],
        });
        setMessages(items);
        setSelectedMsgId((prev) => {
          if (prev && items.some((m) => m.id === prev)) return prev;
          return items[0]?.id ?? null;
        });
      } catch (err) {
        if (err instanceof GmailApiError && err.status === 401) {
          clearGmailAccessToken();
          setAccessToken(null);
          setNeedsAuth(true);
          setAuthNotice('Your Google session expired. Sign in again to refresh Gmail access.');
          return;
        }
        setMailError(err instanceof Error ? err.message : 'Unable to load Gmail messages.');
      } finally {
        setMailLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (needsAuth || !accessToken || !googleUser) return;
    void loadInbox(accessToken, activeQuery);
  }, [needsAuth, accessToken, googleUser, activeQuery, loadInbox]);

  useEffect(() => {
    if (needsAuth || !googleUser?.uid) {
      setNotes([]);
      return;
    }
    setNotesLoading(true);
    void syncUserPrivateProfile(googleUser, { gmailConnected: Boolean(accessToken) }).catch(() => {
      // Non-blocking profile sync
    });

    const unsub = subscribeWorkspaceNotes(
      googleUser.uid,
      (items) => {
        setNotes(items);
        setNotesLoading(false);
      },
      (err) => {
        setNotesLoading(false);
        setNotesError(err);
      }
    );
    return unsub;
  }, [needsAuth, googleUser, accessToken]);

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const { user, accessToken: freshToken } = await googleSignIn();
      setGoogleUser(user);
      setAccessToken(freshToken);
      setNeedsAuth(false);
      pushToast({
        title: 'Google Workspace connected',
        description: `Signed in as ${user.email || 'Google account'}.`,
      });
    } catch (err) {
      console.error('Google sign-in failed:', err);
      setAuthNotice('Sign-in was cancelled or blocked. Allow pop-ups and try again.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    await googleLogout();
    setMessages([]);
    setNotes([]);
    setSelectedMsgId(null);
    setNeedsAuth(true);
    pushToast({ title: 'Disconnected Google Workspace', description: 'In-memory token cleared.' });
  };

  const handleSelectEmail = async (msg: GmailMessageSummary) => {
    setSelectedMsgId(msg.id);
    if (msg.isUnread && accessToken) {
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, isUnread: false } : m))
      );
      try {
        await markGmailMessageRead(accessToken, msg.id);
      } catch {
        // Non-blocking read mark
      }
    }
  };

  const executeConfirmedAction = async () => {
    if (!pendingAction) return;
    setMutatingMail(true);
    try {
      if (pendingAction.kind === 'delete-note') {
        if (googleUser?.uid) {
          await deleteWorkspaceNote(googleUser.uid, pendingAction.note.noteId);
          pushToast({ title: 'Brief deleted', description: pendingAction.note.title });
        }
        setPendingAction(null);
        return;
      }

      if (!accessToken) {
        setNeedsAuth(true);
        setPendingAction(null);
        return;
      }

      if (pendingAction.kind === 'send') {
        await sendGmailMessage(accessToken, {
          to: pendingAction.to,
          subject: pendingAction.subject,
          body: pendingAction.body,
          inReplyTo: pendingAction.inReplyTo,
        });
        setComposeOpen(false);
        setComposeTo('');
        setComposeSubject('');
        setComposeBody('');
        pushToast({ title: 'Email sent', description: `Dispatched to ${pendingAction.to}.` });
        await loadInbox(accessToken, activeQuery);
      } else if (pendingAction.kind === 'archive') {
        await archiveGmailMessage(accessToken, pendingAction.message.id);
        setMessages((prev) => prev.filter((m) => m.id !== pendingAction.message.id));
        pushToast({ title: 'Message archived', description: pendingAction.message.subject });
      } else if (pendingAction.kind === 'trash') {
        await trashGmailMessage(accessToken, pendingAction.message.id);
        setMessages((prev) => prev.filter((m) => m.id !== pendingAction.message.id));
        pushToast({ title: 'Moved to Trash', description: pendingAction.message.subject });
      }
      setPendingAction(null);
    } catch (err) {
      if (err instanceof GmailApiError && err.status === 401) {
        clearGmailAccessToken();
        setAccessToken(null);
        setNeedsAuth(true);
        setAuthNotice('Your Gmail authorization expired. Sign in again to continue.');
      } else {
        pushToast({
          title: 'Operation failed',
          description: err instanceof Error ? err.message : 'Please try again.',
          variant: 'error',
        });
      }
    } finally {
      setMutatingMail(false);
    }
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!googleUser?.uid) return;
    setSavingNote(true);
    const parsedTags = noteTagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    try {
      if (editingNoteId) {
        await updateWorkspaceNote(googleUser.uid, editingNoteId, {
          title: noteTitle,
          body: noteBody,
          category: noteCategory,
          priority: notePriority,
          tags: parsedTags,
        });
        pushToast({ title: 'Brief updated', description: 'Synced to cloud storage.' });
      } else {
        await createWorkspaceNote(googleUser.uid, {
          title: noteTitle,
          body: noteBody,
          category: noteCategory,
          priority: notePriority,
          tags: parsedTags,
        });
        pushToast({ title: 'Brief saved', description: 'Synced across your authorized sessions.' });
      }
      setEditingNoteId(null);
      setNoteTitle('');
      setNoteBody('');
      setNoteTagsText('');
    } catch (err) {
      setNotesError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setSavingNote(false);
    }
  };

  const handleArchiveNote = async (note: WorkspaceNoteRecord) => {
    if (!googleUser?.uid || note.status === 'archived') return;
    try {
      await archiveWorkspaceNote(googleUser.uid, note.noteId);
      pushToast({ title: 'Brief locked & archived', description: note.title });
    } catch (err) {
      setNotesError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const selectedMessage = messages.find((m) => m.id === selectedMsgId) ?? messages[0] ?? null;

  if (isCheckingAuth) {
    return (
      <div className="space-y-4 py-8">
        <div className="h-8 w-64 rounded-xl skeleton-box" />
        <div className="h-64 rounded-[18px] skeleton-box" />
      </div>
    );
  }

  if (needsAuth) {
    return (
      <div className="space-y-6">
        <PageHeader
          kicker="Google Workspace & Firestore"
          title="Treasury Mail & Cloud Briefs"
          subtitle="Connect Google Workspace to manage live treasury correspondence and cross-device encrypted briefs."
        />

        <MotionCard className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 sm:p-8 max-w-2xl">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center shrink-0">
              <Mail className="w-5 h-5 text-[#186F50] dark:text-[#54C99A]" />
            </div>
            <div className="space-y-3">
              <h2 className="text-base font-semibold tracking-[-0.015em]">Connect your Google account</h2>
              <p className="text-sm text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
                Signing in unlocks two live capabilities for your authenticated session:
              </p>
              <ul className="text-xs text-[#636363] dark:text-[#A3A3A3] space-y-1.5 list-disc pl-4">
                <li>
                  <strong className="text-[#171717] dark:text-[#F5F5F5]">Gmail Integration:</strong> Read your live inbox, search counterparty threads, and send emails with explicit confirmation prompts before any change.
                </li>
                <li>
                  <strong className="text-[#171717] dark:text-[#F5F5F5]">Cloud Firestore Briefs:</strong> Save and archive owner-isolated treasury briefs linked to correspondence across sessions.
                </li>
              </ul>

              {authNotice && (
                <p
                  role="alert"
                  className="rounded-xl bg-[#B83232]/10 border border-[#B83232]/30 px-3.5 py-2 text-xs text-[#B83232] dark:text-[#F07878]"
                >
                  {authNotice}
                </p>
              )}

              <div className="pt-2">
                <GoogleOfficialSignInButton
                  disabled={isLoggingIn}
                  onClick={handleGoogleLogin}
                  label={isLoggingIn ? 'Connecting to Google...' : 'Sign in with Google'}
                />
              </div>
              <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                Access tokens remain strictly in memory for the current session and are cleared immediately on sign-out.
              </p>
            </div>
          </div>
        </MotionCard>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <PageHeader
        kicker="Google Workspace & Firestore"
        title="Treasury Mail & Cloud Briefs"
        subtitle={
          <>
            Connected as <strong className="text-[#171717] dark:text-[#F5F5F5]">{googleUser?.email}</strong> · Live Gmail + Firestore sync
          </>
        }
        actions={
          <>
            <button
              type="button"
              onClick={() => {
                setComposeTo('');
                setComposeSubject('');
                setComposeBody('');
                setComposeOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium hover:opacity-90"
            >
              <PenSquare className="w-3.5 h-3.5" />
              <span>Compose Email</span>
            </button>
            <button
              type="button"
              onClick={() => accessToken && void loadInbox(accessToken, activeQuery)}
              disabled={mailLoading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] px-3.5 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${mailLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => void handleGoogleLogout()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] px-3.5 py-2 text-xs font-medium text-[#B83232] dark:text-[#F07878] hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Disconnect Google</span>
            </button>
          </>
        }
      />

      {/* Main 12-Col Layout: Gmail (7) + Cloud Treasury Briefs (5) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Gmail Panel */}
        <MotionCard className="lg:col-span-7 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Inbox className="w-4 h-4 text-[#186F50] dark:text-[#54C99A]" />
              <h2 className="text-base font-semibold tracking-[-0.015em]">Live Gmail Inbox</h2>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setActiveQuery(searchInput);
              }}
              className="flex items-center gap-1.5 w-full sm:w-auto"
            >
              <div className="relative flex-1 sm:w-64">
                <Search className="w-3.5 h-3.5 text-[#636363] dark:text-[#A3A3A3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search Gmail threads..."
                  aria-label="Search Gmail messages"
                  className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#171717] dark:focus:ring-white"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3 py-1.5 text-xs font-medium"
              >
                Search
              </button>
            </form>
          </div>

          {mailError && (
            <div className="rounded-xl bg-[#B83232]/10 border border-[#B83232]/30 p-3 flex items-center justify-between text-xs text-[#B83232] dark:text-[#F07878]">
              <span>{mailError}</span>
              <button
                type="button"
                onClick={() => accessToken && void loadInbox(accessToken, activeQuery)}
                className="underline font-semibold"
              >
                Retry
              </button>
            </div>
          )}

          {mailLoading && messages.length === 0 ? (
            <div className="space-y-2.5">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-16 rounded-xl skeleton-box" />
              ))}
            </div>
          ) : messages.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] p-8 text-center space-y-2">
              <Mail className="w-7 h-7 mx-auto text-[#636363] dark:text-[#A3A3A3]" />
              <p className="text-sm font-semibold">No Gmail messages found</p>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                {activeQuery
                  ? `No messages matched "${activeQuery}".`
                  : 'Your Gmail Inbox returned zero messages.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              {/* Message list */}
              <div className="md:col-span-5 space-y-1.5 max-h-[460px] overflow-y-auto pr-1">
                {messages.map((msg) => {
                  const active = selectedMessage?.id === msg.id;
                  return (
                    <button
                      key={msg.id}
                      type="button"
                      onClick={() => void handleSelectEmail(msg)}
                      className={`w-full text-left rounded-xl p-3 border transition-colors ${
                        active
                          ? 'bg-[#171717] text-white dark:bg-[#222222] border-[#171717] dark:border-white/40'
                          : 'bg-[#F5F5F3]/70 dark:bg-[#101010]/40 border-[#E6E6E3] dark:border-[#303030] hover:border-[#171717]/30'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold truncate">{msg.from}</span>
                        {msg.isUnread && (
                          <span className="w-2 h-2 rounded-full bg-[#186F50] dark:bg-[#54C99A] shrink-0" title="Unread" />
                        )}
                      </div>
                      <p className="text-xs font-medium truncate mt-0.5">{msg.subject}</p>
                      <p
                        className={`text-[11px] truncate mt-0.5 ${
                          active ? 'text-[#A3A3A3]' : 'text-[#636363] dark:text-[#A3A3A3]'
                        }`}
                      >
                        {msg.snippet}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Message reader */}
              {selectedMessage && (
                <div className="md:col-span-7 rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3]/50 dark:bg-[#101010]/40 p-4 flex flex-col justify-between gap-4 max-h-[460px] overflow-y-auto">
                  <div className="space-y-3">
                    <div>
                      <h3 className="text-base font-semibold leading-snug">{selectedMessage.subject}</h3>
                      <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-1">
                        From: <span className="text-[#171717] dark:text-[#F5F5F5]">{selectedMessage.from}</span>
                      </p>
                      {selectedMessage.date && (
                        <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                          {selectedMessage.date}
                        </p>
                      )}
                    </div>

                    <div className="pt-3 border-t border-[#E6E6E3] dark:border-[#303030] text-xs leading-relaxed whitespace-pre-wrap break-words text-[#171717] dark:text-[#F5F5F5]">
                      {selectedMessage.bodyText || selectedMessage.snippet || '(Empty message body)'}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#E6E6E3] dark:border-[#303030] flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setComposeTo(selectedMessage.from);
                        setComposeSubject(
                          selectedMessage.subject.startsWith('Re:')
                            ? selectedMessage.subject
                            : `Re: ${selectedMessage.subject}`
                        );
                        setComposeBody('');
                        setComposeOpen(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3 py-1.5 text-xs font-medium"
                    >
                      <Reply className="w-3 h-3" />
                      <span>Reply</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setEditingNoteId(null);
                        setNoteTitle(selectedMessage.subject.slice(0, BLUEPRINT_BOUNDS.NOTE_TITLE_MAX));
                        setNoteBody(
                          `From: ${selectedMessage.from}\n\n${selectedMessage.bodyText.slice(0, 1700)}`
                        );
                        setNoteCategory('mail');
                        setNotePriority('normal');
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] px-3 py-1.5 text-xs font-medium"
                    >
                      <FileText className="w-3 h-3" />
                      <span>Save as Brief</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setPendingAction({ kind: 'archive', message: selectedMessage })
                      }
                      className="inline-flex items-center gap-1 rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] px-3 py-1.5 text-xs font-medium"
                    >
                      <Archive className="w-3 h-3" />
                      <span>Archive</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setPendingAction({ kind: 'trash', message: selectedMessage })
                      }
                      className="inline-flex items-center gap-1 rounded-xl border border-[#B83232]/40 text-[#B83232] dark:text-[#F07878] px-3 py-1.5 text-xs font-medium"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Trash</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </MotionCard>

        {/* Cross-Device Firestore Briefs Panel */}
        <MotionCard className="lg:col-span-5 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cloud className="w-4 h-4 text-[#186F50] dark:text-[#54C99A]" />
              <h2 className="text-base font-semibold tracking-[-0.015em]">Cloud Treasury Briefs</h2>
            </div>
            <span className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
              {notes.length} synced
            </span>
          </div>

          <form onSubmit={handleSaveNote} className="space-y-3 border-b border-[#E6E6E3] dark:border-[#303030] pb-4">
            <div>
              <FieldLabel htmlFor="brief-title" required>
                {editingNoteId ? 'Edit Brief Headline' : 'New Treasury Brief'}
              </FieldLabel>
              <input
                id="brief-title"
                maxLength={BLUEPRINT_BOUNDS.NOTE_TITLE_MAX}
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="e.g. Q4 EUR settlement follow-up"
                className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <FieldLabel htmlFor="brief-cat">Category</FieldLabel>
                <AppSelect
                  id="brief-cat"
                  value={noteCategory}
                  onChange={(e) => setNoteCategory(e.target.value as WorkspaceNoteCategory)}
                  className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-2 text-xs"
                >
                  {BLUEPRINT_BOUNDS.NOTE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c.charAt(0).toUpperCase() + c.slice(1)}
                    </option>
                  ))}
                </AppSelect>
              </div>
              <div>
                <FieldLabel htmlFor="brief-prio">Priority</FieldLabel>
                <AppSelect
                  id="brief-prio"
                  value={notePriority}
                  onChange={(e) => setNotePriority(e.target.value as WorkspaceNotePriority)}
                  className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-2 text-xs"
                >
                  {BLUEPRINT_BOUNDS.NOTE_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p.charAt(0).toUpperCase() + p.slice(1)}
                    </option>
                  ))}
                </AppSelect>
              </div>
            </div>

            <div>
              <FieldLabel htmlFor="brief-body" required>
                Executive Summary
              </FieldLabel>
              <textarea
                id="brief-body"
                rows={3}
                maxLength={BLUEPRINT_BOUNDS.NOTE_BODY_MAX}
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                placeholder="Summarize counterparty obligations, FX limits, or escalation dates..."
                className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
              />
            </div>

            <div>
              <FieldLabel htmlFor="brief-tags" optional>
                Tags (comma-separated, max 6)
              </FieldLabel>
              <input
                id="brief-tags"
                value={noteTagsText}
                onChange={(e) => setNoteTagsText(e.target.value)}
                placeholder="fx, settlement, q4"
                className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-xs"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              {editingNoteId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingNoteId(null);
                    setNoteTitle('');
                    setNoteBody('');
                    setNoteTagsText('');
                  }}
                  className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-xs"
                >
                  Cancel Edit
                </button>
              )}
              <button
                type="submit"
                disabled={savingNote || !noteTitle.trim() || !noteBody.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-1.5 text-xs font-medium disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{savingNote ? 'Syncing...' : editingNoteId ? 'Update Brief' : 'Save Cloud Brief'}</span>
              </button>
            </div>
          </form>

          {/* Notes List */}
          {notesLoading ? (
            <div className="space-y-2">
              <div className="h-16 rounded-xl skeleton-box" />
              <div className="h-16 rounded-xl skeleton-box" />
            </div>
          ) : notes.length === 0 ? (
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3] text-center py-6">
              No cloud briefs saved yet. Create one above or capture notes directly from an email thread.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-[300px] overflow-y-auto pr-1">
              {notes.map((n) => (
                <div
                  key={n.noteId}
                  className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3]/70 dark:bg-[#101010]/40 p-3 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">{n.title}</p>
                      <p className="text-[11px] font-medium capitalize text-[#636363] dark:text-[#A3A3A3]">
                        {n.category} · {n.priority} · {n.status}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {n.status === 'active' && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNoteId(n.noteId);
                              setNoteTitle(n.title);
                              setNoteBody(n.body);
                              setNoteCategory(n.category);
                              setNotePriority(n.priority);
                              setNoteTagsText((n.tags ?? []).join(', '));
                            }}
                            className="text-[11px] font-medium px-2 py-1 rounded-lg hover:bg-white dark:hover:bg-[#222222]"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleArchiveNote(n)}
                            title="Archive and lock brief"
                            aria-label={`Archive ${n.title}`}
                            className="p-1.5 rounded-lg text-[#636363] hover:text-[#186F50] dark:hover:text-[#54C99A]"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => setPendingAction({ kind: 'delete-note', note: n })}
                        aria-label={`Delete ${n.title}`}
                        className="p-1.5 rounded-lg text-[#636363] hover:text-[#B83232] dark:hover:text-[#F07878]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-[#636363] dark:text-[#A3A3A3] line-clamp-3 whitespace-pre-wrap">
                    {n.body}
                  </p>
                </div>
              ))}
            </div>
          )}
        </MotionCard>
      </div>

      {/* Compose Email Modal (routes to mandatory Confirmation Dialog before send) */}
      {composeOpen && (
        <div className="fixed inset-0 z-[1050] flex items-center justify-center p-4 bg-black/45 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="compose-email-title"
            className="w-full max-w-lg rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between">
              <h2 id="compose-email-title" className="text-base font-semibold tracking-[-0.015em]">
                Compose Gmail Message
              </h2>
              <button
                type="button"
                aria-label="Close compose dialog"
                onClick={() => setComposeOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setPendingAction({
                  kind: 'send',
                  to: composeTo.trim(),
                  subject: composeSubject.trim(),
                  body: composeBody.trim(),
                });
              }}
              className="space-y-3"
            >
              <div>
                <FieldLabel htmlFor="compose-to" required>
                  Recipient Email
                </FieldLabel>
                <input
                  id="compose-to"
                  type="text"
                  required
                  value={composeTo}
                  onChange={(e) => setComposeTo(e.target.value)}
                  placeholder="counterparty@example.com"
                  className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                />
              </div>

              <div>
                <FieldLabel htmlFor="compose-subject" required>
                  Subject
                </FieldLabel>
                <input
                  id="compose-subject"
                  type="text"
                  required
                  value={composeSubject}
                  onChange={(e) => setComposeSubject(e.target.value)}
                  placeholder="Settlement schedule & liquidity memo"
                  className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                />
              </div>

              <div>
                <FieldLabel htmlFor="compose-body" required>
                  Message
                </FieldLabel>
                <textarea
                  id="compose-body"
                  rows={5}
                  required
                  value={composeBody}
                  onChange={(e) => setComposeBody(e.target.value)}
                  className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setComposeOpen(false)}
                  className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!composeTo.trim() || !composeSubject.trim() || !composeBody.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-5 py-2 text-xs font-medium disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Review &amp; Send</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Mandatory User Confirmation Dialog Before Sending, Archiving, or Deleting */}
      {pendingAction && (
        <div className="fixed inset-0 z-[1150] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-mutation-title"
            className="w-full max-w-md rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 shadow-2xl space-y-4"
          >
            <h2 id="confirm-mutation-title" className="text-base font-semibold tracking-[-0.015em]">
              {pendingAction.kind === 'send'
                ? 'Confirm Email Dispatch'
                : pendingAction.kind === 'archive'
                  ? 'Archive Gmail Message?'
                  : pendingAction.kind === 'trash'
                    ? 'Move Message to Trash?'
                    : 'Delete Cloud Brief?'}
            </h2>

            <div className="text-xs text-[#636363] dark:text-[#A3A3A3] space-y-2 leading-relaxed">
              {pendingAction.kind === 'send' && (
                <>
                  <p>
                    You are about to send an email via your Google account (
                    <strong className="text-[#171717] dark:text-[#F5F5F5]">{googleUser?.email}</strong>):
                  </p>
                  <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-3 space-y-1">
                    <p><strong>To:</strong> {pendingAction.to}</p>
                    <p><strong>Subject:</strong> {pendingAction.subject}</p>
                  </div>
                </>
              )}
              {pendingAction.kind === 'archive' && (
                <p>
                  Remove &ldquo;<strong className="text-[#171717] dark:text-[#F5F5F5]">{pendingAction.message.subject}</strong>&rdquo; from your Gmail Inbox? The message remains searchable in All Mail.
                </p>
              )}
              {pendingAction.kind === 'trash' && (
                <p>
                  Move &ldquo;<strong className="text-[#171717] dark:text-[#F5F5F5]">{pendingAction.message.subject}</strong>&rdquo; to your Gmail Trash?
                </p>
              )}
              {pendingAction.kind === 'delete-note' && (
                <p>
                  Permanently delete the synced brief &ldquo;<strong className="text-[#171717] dark:text-[#F5F5F5]">{pendingAction.note.title}</strong>&rdquo; from Cloud Firestore? This action cannot be undone.
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={mutatingMail}
                onClick={() => setPendingAction(null)}
                className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={mutatingMail}
                onClick={() => void executeConfirmedAction()}
                className={`rounded-xl px-5 py-2 text-xs font-medium disabled:opacity-50 ${
                  pendingAction.kind === 'trash' || pendingAction.kind === 'delete-note'
                    ? 'bg-[#B83232] text-white'
                    : 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                }`}
              >
                {mutatingMail
                  ? 'Processing...'
                  : pendingAction.kind === 'send'
                    ? 'Confirm Send'
                    : pendingAction.kind === 'archive'
                      ? 'Confirm Archive'
                      : pendingAction.kind === 'trash'
                        ? 'Confirm Trash'
                        : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function MailWorkspacePage() {
  return <MailWorkspaceInner />;
}
