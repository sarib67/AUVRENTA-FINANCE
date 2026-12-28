import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import {
  attemptChunkRecoveryReload,
  CHUNK_RECOVERY_STORAGE_KEY,
  extractErrorMessage,
  isChunkLoadError,
} from '../utils/chunkRecovery';
import { reportClientError } from '../utils/errorTracking';

interface State {
  hasError: boolean;
  message: string;
  isChunkError: boolean;
  cooldownBlocked: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = {
    hasError: false,
    message: '',
    isChunkError: false,
    cooldownBlocked: false,
  };

  private onFallbackEvent = (evt: Event) => {
    const custom = evt as CustomEvent<{ message?: string }>;
    this.setState({
      hasError: true,
      isChunkError: true,
      cooldownBlocked: true,
      message:
        custom.detail?.message ||
        'A newer deployment of Auvrenta is available, and automatic refresh is paused briefly to prevent a reload loop.',
    });
  };

  componentDidMount() {
    window.addEventListener('aurelis:chunk-recovery-fallback', this.onFallbackEvent);
  }

  componentWillUnmount() {
    window.removeEventListener('aurelis:chunk-recovery-fallback', this.onFallbackEvent);
  }

  static getDerivedStateFromError(error: Error): State {
    const chunkErr = isChunkLoadError(error);
    if (chunkErr) {
      const attempt = attemptChunkRecoveryReload();
      return {
        hasError: true,
        isChunkError: true,
        cooldownBlocked: !attempt.triggered,
        message: extractErrorMessage(error) || 'A newer application version was deployed.',
      };
    }
    return {
      hasError: true,
      isChunkError: false,
      cooldownBlocked: false,
      message: error.message || 'An unexpected interface error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    if (isChunkLoadError(error)) return;
    reportClientError({
      source: 'client',
      severity: 'fatal',
      message: error.message || 'React boundary crash',
      context: info.componentStack?.trim().split('\n')[0] || 'ErrorBoundary',
      route: typeof window !== 'undefined' ? window.location.pathname : '/',
    });
  }

  private handleManualReload = () => {
    try {
      window.sessionStorage.removeItem(CHUNK_RECOVERY_STORAGE_KEY);
    } catch {
      // Ignore storage access errors
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="min-h-screen flex items-center justify-center bg-[#F5F5F3] dark:bg-[#101010] p-6 text-[#171717] dark:text-[#F5F5F5]"
        >
          <div className="max-w-md w-full rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4 shadow-sm">
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-[#B87A14] dark:text-[#E5B567]" />
              </span>
              <div>
                <h2 className="text-lg font-semibold leading-tight">
                  {this.state.isChunkError ? 'Application update required' : 'Unable to render view'}
                </h2>
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                  {this.state.isChunkError
                    ? 'Updated deployment assets detected'
                    : 'Your active session and route remain preserved'}
                </p>
              </div>
            </div>

            <p className="text-sm text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
              {this.state.isChunkError
                ? 'A newer version of Auvrenta was deployed while this tab was open. Reload once to fetch the latest interface modules—your session and current route will be restored.'
                : this.state.message}
            </p>

            {this.state.cooldownBlocked && (
              <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-3 text-xs text-[#636363] dark:text-[#A3A3A3]">
                Automatic reload protection paused repeated refreshes for 10 seconds. Use the button below to reload safely.
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={this.handleManualReload}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] text-xs font-semibold hover:opacity-90 transition-opacity"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reload Workspace</span>
              </button>
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, isChunkError: false, cooldownBlocked: false })}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full border border-[#E6E6E3] dark:border-[#303030] text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors"
              >
                Try Again
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
