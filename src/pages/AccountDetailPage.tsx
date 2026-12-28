import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ArrowLeft, Check, Copy, Eye, EyeOff } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiClient } from '../api/client';
import type { Account, Transaction } from '../types';
import { chunkReferenceCode, formatCentsExact, maskAccountNumber, resolveCurrencyLocale } from '../utils/finance';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { MotionCard, MotionSection } from '../components/MotionPrimitives';
import { TableLedgerSkeleton } from '../components/Skeletons';
import { LiveDownloadButton } from '../components/OpticalGlass';
import { useCopyToClipboard } from '../hooks/usePerceivedPerf';

export function AccountDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const { pushToast } = useToast();
  const { copiedId, copy } = useCopyToClipboard();
  const [account, setAccount] = useState<Account | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [history, setHistory] = useState<Array<{ date: string; balance_cents: number }>>([]);
  const [loading, setLoading] = useState(true);
  const [revealNumber, setRevealNumber] = useState(false);

  useEffect(() => {
    if (!id) return;
    apiClient
      .get<{ account: Account; transactions: Transaction[]; history: Array<{ date: string; balance_cents: number }> }>(
        `/accounts/${id}`
      )
      .then((res) => {
        setAccount(res.account);
        setTransactions(res.transactions);
        setHistory(res.history);
      })
      .catch(() => {
        pushToast({ title: 'Account not found', variant: 'error' });
        navigate('/accounts');
      })
      .finally(() => setLoading(false));
  }, [id, navigate, pushToast]);

  if (loading || !account) {
    return <TableLedgerSkeleton rows={6} />;
  }

  const currency = user?.currency_preference || account.currency || 'USD';
  const locale = resolveCurrencyLocale(currency);

  const chartData = history.map((h) => ({
    date: h.date,
    balance: Math.round(h.balance_cents / 100),
  }));

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/accounts'))}
        className="inline-flex items-center gap-2 min-h-[38px] text-xs font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Back to Accounts
      </button>

      <MotionSection className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#636363] dark:text-[#A3A3A3] capitalize">
            <span>{account.account_type.replace('_', ' ')}</span>
            <span>·</span>
            <span className="font-mono-num">{maskAccountNumber(account.account_number, revealNumber)}</span>
            <button
              type="button"
              onClick={() => setRevealNumber((v) => !v)}
              aria-label={revealNumber ? 'Hide full account number' : 'Show full account number'}
              title={revealNumber ? 'Hide account number' : 'Reveal account number'}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1 text-[10px] font-medium hover:text-[#171717] dark:hover:text-white"
            >
              {revealNumber ? <EyeOff className="w-2.5 h-2.5" /> : <Eye className="w-2.5 h-2.5" />}
              <span>{revealNumber ? 'Hide' : 'Show'}</span>
            </button>
            <button
              type="button"
              onClick={() => void copy(account.account_number, 'acct-detail-num')}
              aria-label="Copy account number"
              title="Copy account number"
              className="inline-flex items-center gap-1 rounded-lg border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1 text-[10px] font-medium hover:text-[#171717] dark:hover:text-white"
            >
              {copiedId === 'acct-detail-num' ? (
                <>
                  <Check className="w-2.5 h-2.5 text-[#186F50] dark:text-[#54C99A]" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-2.5 h-2.5" />
                  <span>Copy</span>
                </>
              )}
            </button>
            <span>· {account.institution}</span>
          </div>
          <h1 className="text-3xl font-semibold tracking-tight mt-1">{account.name}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="text-right mr-2">
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">Available Balance</p>
            <p className="text-2xl font-semibold font-mono-num">{formatCentsExact(account.balance_cents, currency)}</p>
          </div>
          <LiveDownloadButton
            endpoint={`/accounts/${account.id}/statement`}
            filename={`statement-${account.account_number}.csv`}
            label="Statement CSV"
            variant="solid"
          />
        </div>
      </MotionSection>

      <MotionCard index={0} className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6">
        <h2 className="text-base font-semibold tracking-[-0.015em] mb-4">Balance Trajectory</h2>
        {chartData.length === 0 ? (
          <div className="h-64 rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] flex flex-col items-center justify-center text-center px-6">
            <p className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">No balance movements recorded yet</p>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-1">
              Current balance is {formatCentsExact(account.balance_cents, currency)}. Post transactions to plot balance history over time.
            </p>
          </div>
        ) : (
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={isDark ? '#2A2A2A' : '#E6E6E3'} />
              <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: isDark ? '#929292' : '#636363' }} />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11, fill: isDark ? '#929292' : '#636363' }}
                tickFormatter={(v) =>
                  new Intl.NumberFormat(locale, {
                    style: 'currency',
                    currency,
                    notation: 'compact',
                    maximumFractionDigits: 1,
                  }).format(Number(v || 0))
                }
              />
              <Tooltip
                contentStyle={{
                  borderRadius: '12px',
                  border: `1px solid ${isDark ? '#303030' : '#E6E6E3'}`,
                  backgroundColor: isDark ? '#191919' : '#FFFFFF',
                  color: isDark ? '#F5F5F5' : '#171717',
                  fontSize: '12px',
                }}
                formatter={(v) =>
                  new Intl.NumberFormat(locale, {
                    style: 'currency',
                    currency,
                    maximumFractionDigits: 0,
                  }).format(Number(v || 0))
                }
              />
              <Area
                type="monotone"
                dataKey="balance"
                stroke={isDark ? '#54C99A' : '#186F50'}
                fill={isDark ? '#54C99A' : '#186F50'}
                fillOpacity={0.14}
                strokeWidth={2.2}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        )}
      </MotionCard>

      <MotionCard index={1} className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6">
        <h2 className="text-base font-semibold tracking-[-0.015em] mb-4">Account Ledger ({transactions.length})</h2>
        {transactions.length === 0 ? (
          <div className="py-10 rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] text-center space-y-1.5">
            <p className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">No transactions posted to this account yet</p>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
              Ledger entries recorded on this account will appear here.
            </p>
          </div>
        ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E6E6E3] dark:border-[#303030] text-[#636363] dark:text-[#A3A3A3]">
                <th className="py-2.5 font-medium">Reference</th>
                <th className="py-2.5 font-medium">Title</th>
                <th className="py-2.5 font-medium">Category</th>
                <th className="py-2.5 font-medium">Date</th>
                <th className="py-2.5 font-medium">Status</th>
                <th className="py-2.5 font-medium text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
              {transactions.map((t) => (
                <tr key={t.id}>
                  <td className="py-3 font-mono-num text-[#636363] dark:text-[#A3A3A3]">{chunkReferenceCode(t.reference_code)}</td>
                  <td className="py-3 font-medium">{t.title}</td>
                  <td className="py-3 text-[#636363] dark:text-[#A3A3A3]">{t.category}</td>
                  <td className="py-3 font-mono-num text-[#636363] dark:text-[#A3A3A3]">{t.occurred_at.slice(0, 10)}</td>
                  <td className="py-3 capitalize">{t.status}</td>
                  <td className="py-3 text-right font-mono-num font-semibold">
                    {formatCentsExact(t.amount_cents, currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}
      </MotionCard>
    </div>
  );
}
