import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  CheckCircle2,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  RefreshCw,
  TableProperties,
} from 'lucide-react';
import { apiClient } from '../api/client';
import type { AnalyticsOverview } from '../types';
import { useToast } from '../context/ToastContext';
import { MENU_ENTER_TRANSITION, MENU_EXIT_TRANSITION } from '../utils/motionCurves';
import {
  buildAnalyticsPdfBytes,
  buildAnalyticsSummaryCsv,
  buildExportFilename,
  formatCadenceLabel,
  triggerBlobDownload,
  type AnalyticsExportCadence,
} from '../utils/analyticsExport';

interface AnalyticsExportMenuProps {
  overview: AnalyticsOverview | null;
  currency: string;
  days: number;
  cadence: AnalyticsExportCadence;
}

export function AnalyticsExportMenu({
  overview,
  currency,
  days,
  cadence,
}: AnalyticsExportMenuProps) {
  const [open, setOpen] = useState(false);
  const [alignLeft, setAlignLeft] = useState(false);
  const [ledgerState, setLedgerState] = useState<'idle' | 'downloading' | 'complete' | 'error'>('idle');
  const [ledgerPercent, setLedgerPercent] = useState<number | null>(null);
  const [lastCompletedKind, setLastCompletedKind] = useState<'pdf' | 'summary-csv' | 'ledger-csv' | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const resetTimerRef = useRef<number | null>(null);
  const { pushToast } = useToast();
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
    };
  }, []);

  const handleToggleOpen = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next && triggerRef.current) {
        const rect = triggerRef.current.getBoundingClientRect();
        // If right-aligning a 300px menu would overflow past the left edge, anchor left-0 instead.
        setAlignLeft(rect.right < 316);
      }
      return next;
    });
  };

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const markRecentCompletion = (kind: 'pdf' | 'summary-csv' | 'ledger-csv') => {
    setLastCompletedKind(kind);
    if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
    resetTimerRef.current = window.setTimeout(() => {
      setLastCompletedKind(null);
      setLedgerState('idle');
      setLedgerPercent(null);
    }, 2400);
  };

  const handleDownloadPdf = () => {
    if (!overview) {
      pushToast({ title: 'Analytics still loading', description: 'Wait for figures to finish loading.', variant: 'info' });
      return;
    }
    const pdfBytes = buildAnalyticsPdfBytes({ overview, currency, days, cadence });
    const filename = buildExportFilename('executive-report', cadence, 'pdf');
    triggerBlobDownload(pdfBytes as BlobPart, filename, 'application/pdf');
    markRecentCompletion('pdf');
    setOpen(false);
    pushToast({
      title: 'Executive PDF report downloaded',
      description: `${filename} · ${currency}`,
    });
  };

  const handleDownloadSummaryCsv = () => {
    if (!overview) {
      pushToast({ title: 'Analytics still loading', description: 'Wait for figures to finish loading.', variant: 'info' });
      return;
    }
    const csv = buildAnalyticsSummaryCsv({ overview, currency, days, cadence });
    const filename = buildExportFilename('analytics-summary', cadence, 'csv');
    triggerBlobDownload(csv, filename, 'text/csv;charset=utf-8;');
    markRecentCompletion('summary-csv');
    setOpen(false);
    pushToast({
      title: 'Analytics summary CSV downloaded',
      description: `${filename} · ${currency}`,
    });
  };

  const handleDownloadLedgerCsv = async () => {
    if (ledgerState === 'downloading') return;
    setLedgerState('downloading');
    setLedgerPercent(null);

    try {
      let token = apiClient.getToken();
      if (!token) {
        token = await apiClient.refreshAccessToken();
      }
      const apiBase = import.meta.env.VITE_API_BASE_URL || '/api/v1';
      const url = `${apiBase}/analytics/export`;
      const res = await fetch(url, {
        method: 'GET',
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const contentLengthHeader = res.headers.get('Content-Length');
      const totalBytes = contentLengthHeader ? Number(contentLengthHeader) : 0;
      const chunks: Uint8Array[] = [];
      let received = 0;

      if (res.body) {
        const reader = res.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            received += value.byteLength;
            if (totalBytes > 0) {
              setLedgerPercent(Math.min(100, Math.round((received / totalBytes) * 100)));
            }
          }
        }
      } else {
        const buf = new Uint8Array(await res.arrayBuffer());
        chunks.push(buf);
      }

      const blob = new Blob(chunks as BlobPart[], {
        type: res.headers.get('Content-Type') || 'text/csv;charset=utf-8;',
      });
      const filename = buildExportFilename('ledger-transactions', cadence, 'csv');
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);

      setLedgerPercent(100);
      setLedgerState('complete');
      markRecentCompletion('ledger-csv');
      setOpen(false);
      pushToast({
        title: 'Ledger transactions CSV exported',
        description: filename,
      });
    } catch {
      setLedgerState('error');
      pushToast({
        title: 'Ledger CSV export failed',
        description: 'Check connection and retry.',
        variant: 'error',
      });
    }
  };

  const handlePrintStatement = () => {
    setOpen(false);
    pushToast({ title: 'Opening print-ready statement', description: 'Select Save as PDF in print dialog if needed.' });
    window.setTimeout(() => window.print(), 180);
  };

  return (
    <div ref={containerRef} className="relative inline-block" data-print-hide="true">
      <button
        ref={triggerRef}
        type="button"
        data-testid="analytics-export-menu-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={handleToggleOpen}
        className="inline-flex items-center gap-2 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3.5 py-2 text-xs font-semibold hover:opacity-92 transition-opacity whitespace-nowrap btn-tactile"
      >
        {lastCompletedKind ? (
          <CheckCircle2 className="w-3.5 h-3.5 text-[#54C99A] dark:text-[#186F50]" aria-hidden="true" />
        ) : (
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
        )}
        <span>{lastCompletedKind ? 'Report Exported' : 'Export Report'}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            aria-label="Download financial report formats"
            data-testid="analytics-export-menu"
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: MENU_ENTER_TRANSITION }}
            exit={
              prefersReducedMotion
                ? { opacity: 0, transition: { duration: 0.1 } }
                : { opacity: 0, y: -4, scale: 0.985, transition: MENU_EXIT_TRANSITION }
            }
            className={`absolute mt-2 z-50 w-[min(300px,calc(100vw-2rem))] rounded-[16px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] shadow-[0_18px_42px_-12px_rgba(18,18,18,0.22)] dark:shadow-[0_20px_48px_-12px_rgba(0,0,0,0.65)] p-1.5 ${
              alignLeft ? 'left-0 origin-top-left' : 'right-0 origin-top-right'
            }`}
          >
            <div className="px-3 py-2 border-b border-[#E6E6E3] dark:border-[#2A2A2A] flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#171717] dark:text-[#F5F5F5]">
                Export Financial Report
              </span>
              <span className="text-[10px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                {formatCadenceLabel(cadence)} · {days}D · {currency}
              </span>
            </div>

            <div className="py-1 space-y-0.5">
              <button
                type="button"
                role="menuitem"
                data-testid="export-pdf-download"
                onClick={handleDownloadPdf}
                className="w-full flex items-start gap-2.5 rounded-xl px-3 py-2.5 text-left hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors group"
              >
                <span className="w-7 h-7 rounded-lg bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] inline-flex items-center justify-center shrink-0 mt-0.5">
                  <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                      Executive Report
                    </span>
                    <span className="text-[10px] font-mono-num font-semibold text-[#8E744B] dark:text-[#D5BE97]">
                      .PDF
                    </span>
                  </span>
                  <span className="block text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                    KPI summary, monthly P&amp;L &amp; expense mix
                  </span>
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                data-testid="export-summary-csv"
                onClick={handleDownloadSummaryCsv}
                className="w-full flex items-start gap-2.5 rounded-xl px-3 py-2.5 text-left hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors group"
              >
                <span className="w-7 h-7 rounded-lg bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] text-[#186F50] dark:text-[#54C99A] inline-flex items-center justify-center shrink-0 mt-0.5">
                  <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                      Analytics Summary
                    </span>
                    <span className="text-[10px] font-mono-num font-semibold text-[#186F50] dark:text-[#54C99A]">
                      .CSV
                    </span>
                  </span>
                  <span className="block text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                    Period KPIs, trend series &amp; categories ({currency})
                  </span>
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                data-testid="export-ledger-csv"
                disabled={ledgerState === 'downloading'}
                onClick={() => void handleDownloadLedgerCsv()}
                className="w-full flex items-start gap-2.5 rounded-xl px-3 py-2.5 text-left hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors disabled:opacity-60"
              >
                <span className="w-7 h-7 rounded-lg bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] text-[#171717] dark:text-[#F5F5F5] inline-flex items-center justify-center shrink-0 mt-0.5">
                  {ledgerState === 'error' ? (
                    <RefreshCw className="w-3.5 h-3.5 text-[#B83232] dark:text-[#F07878]" aria-hidden="true" />
                  ) : (
                    <TableProperties className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                      {ledgerState === 'downloading'
                        ? ledgerPercent !== null
                          ? `Streaming Ledger ${ledgerPercent}%`
                          : 'Streaming Ledger…'
                        : 'Full Ledger Transactions'}
                    </span>
                    <span className="text-[10px] font-mono-num font-semibold text-[#636363] dark:text-[#A3A3A3]">
                      .CSV
                    </span>
                  </span>
                  <span className="block text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                    Complete transaction history from database
                  </span>
                </span>
              </button>
            </div>

            <div className="pt-1 border-t border-[#E6E6E3] dark:border-[#2A2A2A]">
              <button
                type="button"
                role="menuitem"
                data-testid="export-print-view"
                onClick={handlePrintStatement}
                className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-left hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors"
              >
                <Printer className="w-3.5 h-3.5 text-[#636363] dark:text-[#A3A3A3] shrink-0" aria-hidden="true" />
                <span className="text-xs font-medium text-[#171717] dark:text-[#F5F5F5]">
                  Print / Save Statement View
                </span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
