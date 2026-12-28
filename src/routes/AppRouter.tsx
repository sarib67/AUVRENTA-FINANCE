import React, { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { LoadingScreen } from '../components/LoadingScreen';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { attemptChunkRecoveryReload, isChunkLoadError } from '../utils/chunkRecovery';

function lazyWithRecovery<T extends React.ComponentType<unknown>>(
  importer: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    try {
      return await importer();
    } catch (err) {
      if (isChunkLoadError(err)) {
        const res = attemptChunkRecoveryReload();
        if (res.triggered) {
          // Keep Suspense pending cleanly while the browser completes the reload
          return new Promise<{ default: T }>(() => {});
        }
      }
      throw err;
    }
  });
}

const LoginPage = lazyWithRecovery(() => import('../pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazyWithRecovery(() => import('../pages/RegisterPage').then((m) => ({ default: m.RegisterPage })));
const PrivacyPolicyPage = lazyWithRecovery(() => import('../pages/PrivacyPolicyPage').then((m) => ({ default: m.PrivacyPolicyPage })));
const TermsPage = lazyWithRecovery(() => import('../pages/TermsPage').then((m) => ({ default: m.TermsPage })));
const DashboardPage = lazyWithRecovery(() => import('../pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const AccountsPage = lazyWithRecovery(() => import('../pages/AccountsPage').then((m) => ({ default: m.AccountsPage })));
const AccountDetailPage = lazyWithRecovery(() => import('../pages/AccountDetailPage').then((m) => ({ default: m.AccountDetailPage })));
const TransactionsPage = lazyWithRecovery(() => import('../pages/TransactionsPage').then((m) => ({ default: m.TransactionsPage })));
const PaymentsPage = lazyWithRecovery(() => import('../pages/PaymentsPage').then((m) => ({ default: m.PaymentsPage })));
const InvestmentsPage = lazyWithRecovery(() => import('../pages/InvestmentsPage').then((m) => ({ default: m.InvestmentsPage })));
const ClientsPage = lazyWithRecovery(() => import('../pages/ClientsPage').then((m) => ({ default: m.ClientsPage })));
const AnalyticsPage = lazyWithRecovery(() => import('../pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));
const TreasuryPage = lazyWithRecovery(() => import('../pages/TreasuryPage').then((m) => ({ default: m.TreasuryPage })));
const WorkspacePage = lazyWithRecovery(() => import('../pages/WorkspacePage').then((m) => ({ default: m.WorkspacePage })));
const AutomationsPage = lazyWithRecovery(() => import('../pages/AutomationsPage').then((m) => ({ default: m.AutomationsPage })));
const NetworkMapPage = lazyWithRecovery(() => import('../pages/NetworkMapPage').then((m) => ({ default: m.NetworkMapPage })));
const MailWorkspacePage = lazyWithRecovery(() => import('../pages/MailWorkspacePage').then((m) => ({ default: m.MailWorkspacePage })));
const AssistantPage = lazyWithRecovery(() => import('../pages/AssistantPage').then((m) => ({ default: m.AssistantPage })));
const ToolsPage = lazyWithRecovery(() => import('../pages/ToolsPage').then((m) => ({ default: m.ToolsPage })));
const HelpPage = lazyWithRecovery(() => import('../pages/HelpPage').then((m) => ({ default: m.HelpPage })));
const SettingsPage = lazyWithRecovery(() => import('../pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const PublicCheckoutPage = lazyWithRecovery(() => import('../pages/PublicCheckoutPage').then((m) => ({ default: m.PublicCheckoutPage })));
const NotFoundPage = lazyWithRecovery(() => import('../pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })));


function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function PublicOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (user) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export function AppRouter() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <Routes>
        <Route path="/privacy" element={<PrivacyPolicyPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/pay/:token" element={<PublicCheckoutPage />} />

        <Route
          path="/login"
          element={
            <PublicOnlyRoute>
              <LoginPage />
            </PublicOnlyRoute>
          }
        />
        <Route
          path="/register"
          element={
            <PublicOnlyRoute>
              <RegisterPage />
            </PublicOnlyRoute>
          }
        />

        <Route
          path="/"
          element={
            <ProtectedRoute>
              <DashboardLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<DashboardPage />} />
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="accounts" element={<AccountsPage />} />
          <Route path="accounts/:id" element={<AccountDetailPage />} />
          <Route path="transactions" element={<TransactionsPage />} />
          <Route path="payments" element={<PaymentsPage />} />
          <Route path="investments" element={<InvestmentsPage />} />
          <Route path="clients" element={<ClientsPage />} />
          <Route path="analytics" element={<AnalyticsPage />} />
          <Route path="treasury" element={<TreasuryPage />} />
          <Route path="workspace" element={<WorkspacePage />} />
          <Route path="network" element={<NetworkMapPage />} />
          <Route path="mail" element={<MailWorkspacePage />} />
          <Route path="assistant" element={<AssistantPage />} />
          <Route path="tools" element={<ToolsPage />} />
          <Route path="help" element={<HelpPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="automations" element={<AutomationsPage />} />

          <Route path="dashboard/treasury" element={<TreasuryPage />} />
          <Route path="dashboard/workspace" element={<WorkspacePage />} />
          <Route path="dashboard/network-map" element={<NetworkMapPage />} />
          <Route path="dashboard/ai-assistant" element={<AssistantPage />} />
          <Route path="dashboard/financial-tools" element={<ToolsPage />} />
          <Route path="dashboard/help-centre" element={<HelpPage />} />
          <Route path="dashboard/settings" element={<SettingsPage />} />
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}
