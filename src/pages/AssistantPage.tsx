import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Send, Sparkles, Plus, Trash2, MessageSquare, AlertTriangle, RotateCcw, Check, ShieldCheck, Lock } from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiClient, ApiError } from '../api/client';
import type { AiChatMessage, AiConversation } from '../types';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { AssistantWorkspaceSkeleton } from '../components/Skeletons';
import { ReactionDock, SplitConfirmButton, type ReactionType } from '../components/OpticalGlass';
import { resolveCurrencyLocale } from '../utils/finance';
import { getPrivacyPreferences, savePrivacyPreferences } from '../utils/analytics';
import { DisabledHint } from '../components/FormPrimitives';
import { CashflowAnomalyAssistant } from '../components/CashflowAnomalyAssistant';
import { AiObservationNotice, PageHeader } from '../components/DesignPrimitives';

const SUGGESTED_QUESTIONS = [
  'Analyse my financial overview.',
  'How much did I spend this month?',
  'What are my largest expenses?',
  'Compare my monthly revenue.',
  'Summarise my cash flow.',
  'Analyse my investment portfolio.',
  'Show my financial growth.',
  'Identify unusual monthly cash flow anomalies.',
];

export function AssistantPage() {
  const [conversations, setConversations] = useState<AiConversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [lastFailedPrompt, setLastFailedPrompt] = useState('');
  const [msgReactions, setMsgReactions] = useState<Record<string, Set<ReactionType>>>({});
  const endRef = useRef<HTMLDivElement>(null);
  const { user, refreshUser } = useAuth();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const { pushToast } = useToast();
  const currency = user?.currency_preference || 'USD';
  const locale = resolveCurrencyLocale(currency);
  const aiExternalConsented = user?.ai_consent_enabled === 1;
  const [updatingAiConsent, setUpdatingAiConsent] = useState(false);

  const toggleAiConsent = async () => {
    const next = !aiExternalConsented;
    setUpdatingAiConsent(true);
    try {
      await apiClient.post('/privacy/consent', {
        method: 'assistant_opt_in',
        categories: { ai_assistant: next },
      });
      const currentPrefs = getPrivacyPreferences();
      savePrivacyPreferences(
        {
          analytics: currentPrefs.analytics,
          personalization: currentPrefs.personalization,
          ai_assistant: next,
        },
        'assistant_opt_in',
        false
      );
      await refreshUser();
      pushToast({
        title: next ? 'External AI opt-in enabled' : 'Switched to local ledger mode',
        description: next
          ? 'Redacted financial ratios may be synthesized externally when configured.'
          : 'All assistant queries execute exclusively inside your local ledger.',
      });
    } catch {
      pushToast({ title: 'Could not update AI privacy setting', variant: 'error' });
    } finally {
      setUpdatingAiConsent(false);
    }
  };

  const loadReactions = useCallback(async () => {
    try {
      const res = await apiClient.get<{
        reactions: Array<{ target_id: string; reaction: ReactionType }>;
      }>('/reactions?target_type=ai_message');
      const nextMap: Record<string, Set<ReactionType>> = {};
      for (const row of res.reactions) {
        if (!nextMap[row.target_id]) nextMap[row.target_id] = new Set<ReactionType>();
        nextMap[row.target_id].add(row.reaction);
      }
      setMsgReactions(nextMap);
    } catch {
      // Non-blocking
    }
  }, []);

  const loadConversations = useCallback(async () => {
    try {
      const res = await apiClient.get<{ conversations: AiConversation[] }>('/assistant/conversations');
      setConversations(res.conversations);
    } catch {
      // Non-blocking on initial render
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    loadConversations();
    loadReactions();
  }, [loadConversations, loadReactions]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const handleMsgReaction = async (
    targetType: 'ai_message' | 'task' | 'notification' | 'watchlist',
    targetId: string,
    reaction: ReactionType
  ) => {
    const prevSet = new Set(msgReactions[targetId] || []);
    const nextSet = new Set(prevSet);
    if (nextSet.has(reaction)) nextSet.delete(reaction);
    else nextSet.add(reaction);

    setMsgReactions((prev) => ({ ...prev, [targetId]: nextSet }));
    try {
      await apiClient.post('/reactions', {
        target_type: targetType,
        target_id: targetId,
        reaction,
      });
    } catch {
      setMsgReactions((prev) => ({ ...prev, [targetId]: prevSet }));
      pushToast({ title: 'Could not save reaction', variant: 'error' });
    }
  };

  const selectConversation = async (id: number) => {
    setActiveConvId(id);
    setErrorMsg('');
    try {
      const res = await apiClient.get<{ messages: AiChatMessage[] }>(`/assistant/conversations/${id}/messages`);
      setMessages(res.messages);
    } catch {
      pushToast({ title: 'Could not load conversation history', variant: 'error' });
    }
  };

  const startNewConversation = () => {
    setActiveConvId(null);
    setMessages([]);
    setErrorMsg('');
  };

  const clearConversation = async () => {
    if (!activeConvId) {
      setMessages([]);
      return;
    }
    try {
      await apiClient.delete(`/assistant/conversations/${activeConvId}`);
      setActiveConvId(null);
      setMessages([]);
      await loadConversations();
      pushToast({ title: 'Conversation cleared' });
    } catch {
      pushToast({ title: 'Unable to clear conversation', variant: 'error' });
    }
  };

  const sendPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || loading) return;

    setErrorMsg('');
    setLastFailedPrompt('');
    const userMsg: AiChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const res = await apiClient.post<{
        conversation_id: number;
        reply: string;
        source_mode: string;
        summary_cards: Array<{ label: string; value: string }>;
        chart_preview: Array<{ label: string; revenue: number; expenses: number }>;
      }>('/assistant/chat', {
        message: trimmed,
        conversation_id: activeConvId ?? undefined,
      });

      setActiveConvId(res.conversation_id);
      try {
        const refreshed = await apiClient.get<{ messages: AiChatMessage[] }>(
          `/assistant/conversations/${res.conversation_id}/messages`
        );
        setMessages(refreshed.messages);
      } catch {
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            content: res.reply,
            source_mode: res.source_mode,
            summary_cards: res.summary_cards,
            chart_preview: res.chart_preview,
          },
        ]);
      }
      await loadConversations();
    } catch (err) {
      const detail = err instanceof ApiError ? err.detail : 'Unable to analyze financial query.';
      setErrorMsg(detail);
      setLastFailedPrompt(trimmed);
      pushToast({
        title: 'Assistant unavailable',
        description: detail,
        variant: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="Treasury Intelligence"
        title="AUVRENTA AI"
        subtitle="Your intelligent financial companion."
        meta={
          <AiObservationNotice label="AI-generated observation · Read-only analysis over verified ledger totals" />
        }
        actions={
          <>
            <button
              type="button"
              disabled={updatingAiConsent}
              onClick={() => void toggleAiConsent()}
              title="Control whether redacted aggregate metrics may be processed externally by Gemini AI"
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors ${
                aiExternalConsented
                  ? 'border-[#186F50]/40 bg-[#186F50]/10 text-[#186F50] dark:text-[#54C99A]'
                  : 'border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] text-[#636363] dark:text-[#A3A3A3]'
              }`}
            >
              {aiExternalConsented ? (
                <ShieldCheck className="w-3.5 h-3.5" />
              ) : (
                <Lock className="w-3.5 h-3.5" />
              )}
              <span>{aiExternalConsented ? 'External AI Opt-In: On' : 'Local Ledger Mode (AI Opt-Out)'}</span>
            </button>
            <button
              type="button"
              onClick={startNewConversation}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium hover:opacity-90 transition-opacity"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New conversation</span>
            </button>
            {(messages.length > 0 || activeConvId !== null) && (
              <SplitConfirmButton
                label="Clear conversation"
                confirmLabel="Confirm clear"
                pendingLabel="Clearing…"
                icon={<Trash2 className="w-3.5 h-3.5" />}
                onConfirm={clearConversation}
              />
            )}
          </>
        }
      />

      {loadingHistory && messages.length === 0 ? (
        <AssistantWorkspaceSkeleton />
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Conversation History Sidebar */}
        <aside className="lg:col-span-3 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-[#E6E6E3] dark:border-[#303030]">
            <h2 className="text-xs font-semibold text-[#636363] dark:text-[#A3A3A3]">
              Conversation History
            </h2>
            <span className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">{conversations.length}</span>
          </div>

          {loadingHistory ? (
            <div className="space-y-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-9 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />
              ))}
            </div>
          ) : conversations.length === 0 ? (
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3] py-4 text-center">
              Your saved sessions will appear here after your first prompt.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-[420px] overflow-y-auto">
              {conversations.map((c) => {
                const active = activeConvId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => selectConversation(c.id)}
                    className={`w-full text-left rounded-xl px-3 py-2.5 text-xs flex items-center gap-2 border transition-colors ${
                      active
                        ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] border-[#171717] dark:border-[#F5F5F5] font-medium'
                        : 'border-transparent hover:bg-[#F5F5F3] dark:hover:bg-[#222222] text-[#171717] dark:text-[#F5F5F5]'
                    }`}
                  >
                    {active ? (
                      <Check className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-70" />
                    )}
                    <span className="truncate">{c.title}</span>
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        {/* Main Chat Interface */}
        <div className="lg:col-span-9 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] flex flex-col min-h-[560px]">
          <div className="flex-1 p-6 overflow-y-auto max-h-[65vh]">
            {messages.length === 0 ? (
              <div className="py-6 space-y-6">
                <div className="max-w-2xl space-y-2">
                  <div className="inline-flex items-center gap-2 rounded-lg bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-1 text-[11px] font-medium">
                    <Sparkles className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
                    <span>Authoritative Ledger Intelligence</span>
                  </div>
                  <h2 className="text-2xl font-semibold tracking-tight pt-1">Welcome to AUVRENTA AI</h2>
                  <p className="text-sm text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
                    Your financial intelligence, all in one place. Ask questions, explore your financial performance and understand your financial position.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {SUGGESTED_QUESTIONS.map((q, idx) => (
                    <motion.button
                      key={q}
                      type="button"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.22, delay: idx * 0.03 }}
                      onClick={() => sendPrompt(q)}
                      className="text-left rounded-xl bg-[#F5F5F3]/70 dark:bg-[#222222]/80 border border-[#E6E6E3] dark:border-[#303030] px-4 py-3.5 text-xs font-medium hover:border-[#171717] dark:hover:border-white/40 transition-colors flex items-center justify-between gap-2"
                    >
                      <span>{q}</span>
                      <Sparkles className="w-3.5 h-3.5 text-[#636363] dark:text-[#A3A3A3] shrink-0" />
                    </motion.button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                {messages.map((m) => (
                  <motion.div
                    key={m.id}
                    initial={{ opacity: 0.9, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.12 }}
                    className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-prose rounded-xl px-4 py-3 text-sm leading-relaxed ${
                        m.role === 'user'
                          ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                          : 'bg-[#F5F5F3] dark:bg-[#222222] text-[#171717] dark:text-[#F5F5F5]'
                      }`}
                    >
                      {m.role === 'assistant' && (
                        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3] mb-1">
                          <Sparkles className="w-3 h-3 text-[#186F50] dark:text-[#54C99A]" />
                          <span>
                            {m.source_mode === 'gemini_grounded'
                              ? 'AUVRENTA AI · Gemini Grounded Analysis'
                              : 'AUVRENTA AI · Authoritative Ledger Summary'}
                          </span>
                        </div>
                      )}
                      <p>{m.content}</p>
                    </div>

                    {m.summary_cards && m.summary_cards.length > 0 && (
                      <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2.5 w-full max-w-2xl">
                        {m.summary_cards.map((c) => (
                          <div
                            key={c.label}
                            className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-3"
                          >
                            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">{c.label}</p>
                            <p className="text-xs font-semibold font-mono-num mt-1">{c.value}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    {m.chart_preview && m.chart_preview.length > 0 && (
                      <div className="mt-3 w-full max-w-2xl rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-4">
                        <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3] mb-2">
                          Revenue vs Expenses Trajectory
                        </p>
                        <div className="h-36 w-full">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={m.chart_preview}>
                              <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: isDark ? '#929292' : '#636363' }} />
                              <YAxis hide />
                              <Tooltip
                                contentStyle={{
                                  borderRadius: '10px',
                                  border: `1px solid ${isDark ? '#303030' : '#E6E6E3'}`,
                                  backgroundColor: isDark ? '#191919' : '#FFFFFF',
                                  color: isDark ? '#F5F5F5' : '#171717',
                                  fontSize: '11px',
                                }}
                                formatter={(v) =>
                                  new Intl.NumberFormat(locale, {
                                    style: 'currency',
                                    currency,
                                    maximumFractionDigits: 0,
                                  }).format(Number(v || 0))
                                }
                              />
                              <Bar dataKey="revenue" name="Revenue" fill={isDark ? '#54C99A' : '#186F50'} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                              <Bar dataKey="expenses" name="Expenses" fill={isDark ? '#F07878' : '#B83232'} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    )}

                    {m.role === 'assistant' && (
                      <div className="mt-2.5 flex items-center gap-2">
                        <ReactionDock
                          targetType="ai_message"
                          targetId={String(m.id)}
                          activeReactions={msgReactions[String(m.id)] || new Set()}
                          onToggle={handleMsgReaction}
                          options={['helpful', 'bookmark', 'flag']}
                        />
                      </div>
                    )}
                  </motion.div>
                ))}

                {loading && (
                  <div className="flex items-center gap-2 text-xs text-[#636363] dark:text-[#A3A3A3]">
                    <span className="w-2 h-2 rounded-full bg-[#186F50] dark:bg-[#54C99A] animate-bounce" />
                    <span>Computing verified balances &amp; generating financial brief...</span>
                  </div>
                )}

                {errorMsg && (
                  <div className="rounded-xl border border-[#B83232]/30 dark:border-[#F07878]/30 bg-[#B83232]/10 dark:bg-[#F07878]/10 px-4 py-3 text-xs text-[#B83232] dark:text-[#F07878] flex items-center justify-between gap-3">
                    <span className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      {errorMsg}
                    </span>
                    {lastFailedPrompt && (
                      <button
                        type="button"
                        onClick={() => sendPrompt(lastFailedPrompt)}
                        className="inline-flex items-center gap-1 rounded-xl bg-[#171717] dark:bg-[#F5F5F5] text-white dark:text-[#171717] px-3 py-1 font-medium"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Retry
                      </button>
                    )}
                  </div>
                )}
                <div ref={endRef} />
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendPrompt(input);
            }}
            className="p-4 border-t border-[#E6E6E3] dark:border-[#303030] space-y-2"
          >
            <div className="flex items-center gap-3">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask AUVRENTA AI about your accounts, expenses, cash flow, or investments..."
                aria-label="Ask AUVRENTA AI"
                className="flex-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#171717] dark:focus:ring-white"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                aria-label="Send question"
                className="rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-5 py-2.5 text-xs font-medium inline-flex items-center gap-2 disabled:opacity-50"
              >
                <span>Send</span>
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
            <DisabledHint
              reason={
                !loading && !input.trim()
                  ? 'Type a question above or select a quick prompt card to ask AUVRENTA AI.'
                  : null
              }
            />
          </form>
        </div>
      </div>
      )}

      <CashflowAnomalyAssistant compact />
    </div>
  );
}
