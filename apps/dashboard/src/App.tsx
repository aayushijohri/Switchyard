import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './lib/authContext.js';
import { useProjectsList } from './lib/useProjectContext.js';
import { AppShell } from './components/layout/AppShell.js';
import { QueryErrorState } from './components/ui/QueryState.js';
import { LandingPage } from './pages/Landing.js';
import { LoginPage } from './pages/Login.js';
import { SignupPage } from './pages/Signup.js';
import { AcceptInvitePage } from './pages/AcceptInvitePage.js';
import { OverviewPage } from './pages/OverviewPage.js';
import { FlagsListPage } from './pages/FlagsList.js';
import { FlagDetailPage } from './pages/FlagDetail.js';
import { SegmentsPage } from './pages/SegmentsPage.js';
import { ApprovalsPage } from './pages/ApprovalsPage.js';
import { SchedulesPage } from './pages/SchedulesPage.js';
import { GuardrailsPage } from './pages/GuardrailsPage.js';
import { LifecyclePage } from './pages/LifecyclePage.js';
import { AnalyticsPage } from './pages/AnalyticsPage.js';
import { EnvironmentsPage } from './pages/Environments.js';
import { SdkKeysPage } from './pages/SdkKeys.js';
import { AuditLogPage } from './pages/AuditLogPage.js';
import { TeamSettingsPage } from './pages/TeamSettings.js';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

const DefaultProjectRedirect: React.FC = () => {
  const { data, isLoading, isError, error, refetch } = useProjectsList();
  const firstProject = data?.items?.[0];

  if (isLoading) {
    return (
      <div className="p-12 text-center text-xs font-mono text-text-3">
        Resolving active project...
      </div>
    );
  }
  if (isError) {
    return (
      <div className="max-w-xl mx-auto mt-12">
        <QueryErrorState title="Failed to load workspace projects" error={error} onRetry={() => refetch()} />
      </div>
    );
  }
  if (!firstProject) {
    return (
      <div className="p-12 text-center text-xs text-text-2">
        No projects exist in this organization yet. Use the project switcher on the left to create one.
      </div>
    );
  }
  return <Navigate to={`/p/${firstProject.key}/overview`} replace />;
};

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="h-screen w-screen bg-bg-0 flex items-center justify-center text-xs font-mono text-text-3">
        Loading workspace session...
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
};

export const App: React.FC = () => {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            {/* Public Pages (Landing Page preserved) */}
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/accept-invite" element={<AcceptInvitePage />} />

            {/* Authenticated Control Plane Shell */}
            <Route
              element={
                <ProtectedRoute>
                  <AppShell />
                </ProtectedRoute>
              }
            >
              <Route path="/app" element={<DefaultProjectRedirect />} />
              <Route path="/p/:projectKey/overview" element={<OverviewPage />} />
              <Route path="/p/:projectKey/flags" element={<FlagsListPage />} />
              <Route path="/p/:projectKey/flags/:flagKey" element={<FlagDetailPage />} />
              <Route path="/p/:projectKey/segments" element={<SegmentsPage />} />
              <Route path="/p/:projectKey/approvals" element={<ApprovalsPage />} />
              <Route path="/p/:projectKey/schedules" element={<SchedulesPage />} />
              <Route path="/p/:projectKey/guardrails" element={<GuardrailsPage />} />
              <Route path="/p/:projectKey/lifecycle" element={<LifecyclePage />} />
              <Route path="/p/:projectKey/analytics" element={<AnalyticsPage />} />
              <Route path="/p/:projectKey/environments" element={<EnvironmentsPage />} />
              <Route path="/p/:projectKey/sdk" element={<SdkKeysPage />} />
              <Route path="/p/:projectKey/audit" element={<AuditLogPage />} />
              <Route path="/team" element={<TeamSettingsPage />} />
            </Route>

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
};
