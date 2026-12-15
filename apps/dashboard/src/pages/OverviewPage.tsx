import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Flag,
  Layers,
  ArrowRight,
  Lock,
  CheckCircle2,
  Circle,
  ShieldAlert,
  Clock,
  Activity,
} from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { useResolvedProjectKey } from '../lib/useProjectContext.js';
import { Badge } from '../components/ui/Badge.js';
import { Button } from '../components/ui/Button.js';
import { PageHeader } from '../components/ui/PageHeader.js';
import { StatStrip } from '../components/ui/StatStrip.js';
import { QueryErrorState } from '../components/ui/QueryState.js';

export const OverviewPage: React.FC = () => {
  const { projectKey } = useResolvedProjectKey();

  const {
    data: flagsData,
    isLoading: flagsLoading,
    isError: flagsError,
    error: flagsQueryError,
    refetch: refetchFlags,
  } = useQuery({
    queryKey: ['flags', projectKey, 'overview'],
    enabled: Boolean(projectKey),
    queryFn: () => apiRequest<{ items: any[] }>(`/api/projects/${projectKey}/flags?limit=100`),
  });

  const { data: envsData } = useQuery({
    queryKey: ['environments', projectKey],
    queryFn: () => apiRequest<{ items: any[] }>(`/api/projects/${projectKey}/environments`),
  });

  const { data: approvalsData } = useQuery({
    queryKey: ['approvals', projectKey, 'pending'],
    queryFn: () => apiRequest<{ items: any[] }>(`/api/projects/${projectKey}/approvals?status=pending`),
  });

  const { data: schedulesData } = useQuery({
    queryKey: ['schedules', projectKey, 'pending'],
    queryFn: () => apiRequest<{ items: any[] }>(`/api/projects/${projectKey}/schedules?status=pending`),
  });

  const { data: guardrailsData } = useQuery({
    queryKey: ['guardrails', projectKey],
    queryFn: () => apiRequest<{ items: any[] }>(`/api/projects/${projectKey}/guardrails`),
  });

  const { data: analyticsData } = useQuery({
    queryKey: ['analytics', projectKey, 24],
    queryFn: () => apiRequest<any>(`/api/projects/${projectKey}/analytics?hours=24`),
  });

  const { data: auditData } = useQuery({
    queryKey: ['audit-logs', 'overview'],
    queryFn: () => apiRequest<{ items: any[] }>('/api/audit?limit=8'),
  });

  const flags = flagsData?.items || [];
  const envs = envsData?.items || [];
  const pendingApprovals = approvalsData?.items || [];
  const pendingSchedules = schedulesData?.items || [];
  const guardrails = guardrailsData?.items || [];
  const recentAudit = auditData?.items || [];

  const totalKeys = envs.reduce((acc: number, e: any) => acc + (e.apiKeyCount || 0), 0);
  const triggeredGuardrails = guardrails.filter((g: any) => g.status === 'triggered').length;
  const armedGuardrails = guardrails.filter((g: any) => g.status === 'armed').length;

  const onboardingSteps = [
    {
      label: 'Create first feature flag',
      done: flags.length > 0,
      to: `/p/${projectKey}/flags`,
    },
    {
      label: 'Generate environment SDK key',
      done: totalKeys > 0,
      to: `/p/${projectKey}/sdk`,
    },
    {
      label: 'Toggle flag or ingest SDK events',
      done:
        (analyticsData?.totalEvaluations || 0) > 0 ||
        flags.some((f: any) => Object.values(f.environments || {}).some((e: any) => e.enabled)),
      to: `/p/${projectKey}/analytics`,
    },
  ];
  const showOnboarding = onboardingSteps.some((s) => !s.done);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Control Plane // Telemetry & Topology"
        title="Project Overview"
        description="Live release posture across isolated environments, pending approval gates, guardrail telemetry, and audit history."
        actions={
          <>
            <Link to={`/p/${projectKey}/flags`}>
              <Button variant="primary" size="sm" className="gap-1.5">
                <Flag size={13} />
                <span>Manage Flags</span>
              </Button>
            </Link>
            <Link to={`/p/${projectKey}/sdk`}>
              <Button variant="secondary" size="sm">
                SDK Integration
              </Button>
            </Link>
          </>
        }
      />

      {flagsError && (
        <QueryErrorState title="Failed to load overview metrics" error={flagsQueryError} onRetry={() => refetchFlags()} />
      )}

      {/* Unified Segmented Operational Strip */}
      <StatStrip
        items={[
          {
            label: 'Active Flags',
            value: flagsLoading ? '—' : flags.length,
            hint: `${envs.length} deployment targets`,
            tone: 'accent',
            to: `/p/${projectKey}/flags`,
          },
          {
            label: 'Pending Approvals',
            value: pendingApprovals.length,
            hint: pendingApprovals.length > 0 ? 'Awaiting peer sign-off' : 'Review queue clear',
            tone: pendingApprovals.length > 0 ? 'warning' : 'default',
            to: `/p/${projectKey}/approvals`,
          },
          {
            label: 'Scheduled Releases',
            value: pendingSchedules.length,
            hint: pendingSchedules.length > 0 ? 'Queued UTC executions' : 'No pending schedules',
            tone: 'default',
            to: `/p/${projectKey}/schedules`,
          },
          {
            label: 'Guardrail Shield',
            value: triggeredGuardrails > 0 ? `${triggeredGuardrails} Halted` : `${armedGuardrails} Armed`,
            hint: `${guardrails.length} total monitor${guardrails.length === 1 ? '' : 's'}`,
            tone: triggeredGuardrails > 0 ? 'danger' : armedGuardrails > 0 ? 'success' : 'default',
            to: `/p/${projectKey}/guardrails`,
          },
          {
            label: 'Evaluations (24h)',
            value: analyticsData ? analyticsData.totalEvaluations.toLocaleString() : '—',
            hint: analyticsData?.hasData ? 'Recorded via SDK / API' : 'Zero events recorded',
            tone: 'default',
            to: `/p/${projectKey}/analytics`,
          },
        ]}
      />

      {/* Onboarding Track (only when incomplete) */}
      {showOnboarding && !flagsLoading && (
        <div className="bg-bg-1 border border-accent/30 rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-mono uppercase tracking-wider text-accent font-semibold">
                Setup Progress
              </h2>
              <p className="text-xs text-text-2 mt-0.5">
                Complete the remaining control-plane steps to route live traffic through the SDK.
              </p>
            </div>
            <Badge variant="accent">
              {onboardingSteps.filter((s) => s.done).length} / {onboardingSteps.length} Complete
            </Badge>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {onboardingSteps.map((step, idx) => (
              <Link
                key={step.label}
                to={step.to}
                className="flex items-center justify-between px-3 py-2.5 rounded-md bg-bg-2 border border-border hover:border-border-strong transition text-xs"
              >
                <span className="flex items-center gap-2 text-text-1 font-medium min-w-0">
                  {step.done ? (
                    <CheckCircle2 size={14} className="text-success flex-shrink-0" />
                  ) : (
                    <Circle size={14} className="text-text-3 flex-shrink-0" />
                  )}
                  <span className={`truncate ${step.done ? 'line-through text-text-3' : ''}`}>
                    0{idx + 1}. {step.label}
                  </span>
                </span>
                <ArrowRight size={12} className="text-text-3 flex-shrink-0" />
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Asymmetric Control Plane Grid (8 / 4) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 8 Cols: Environment Topology + Recent Flag Matrix */}
        <div className="lg:col-span-8 space-y-6">
          {/* Environment Snapshot Pipeline */}
          <section className="bg-bg-1 border border-border rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-border bg-bg-2/40 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-text-2 font-semibold">
                <Layers size={13} className="text-accent" />
                <span>Environment Snapshot Matrix</span>
              </div>
              <Link to={`/p/${projectKey}/environments`} className="text-xs font-mono text-accent hover:underline">
                Policies →
              </Link>
            </div>

            <div className="divide-y divide-border">
              {envs.map((env: any) => (
                <div
                  key={env.id}
                  className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-bg-2/30 transition-colors text-xs"
                >
                  <div className="flex items-center gap-3 min-w-[160px]">
                    <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ backgroundColor: env.color }} />
                    <div>
                      <div className="font-semibold text-text-1">{env.name}</div>
                      <div className="font-mono text-[11px] text-text-3">{env.key}</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <Badge variant="accent">snap v{env.snapshotVersion}</Badge>
                    <Badge variant="neutral">{env.apiKeyCount} key{env.apiKeyCount === 1 ? '' : 's'}</Badge>
                  </div>

                  <div>
                    {env.requireApproval ? (
                      <Badge variant="warning" dot>
                        <Lock size={10} /> Peer Approval Required
                      </Badge>
                    ) : (
                      <Badge variant="neutral">Direct Commits</Badge>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Compact Live Flags Posture Table */}
          <section className="bg-bg-1 border border-border rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-border bg-bg-2/40 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-text-2 font-semibold">
                <Flag size={13} className="text-accent" />
                <span>Recent Flag Routing State</span>
              </div>
              <Link to={`/p/${projectKey}/flags`} className="text-xs font-mono text-accent hover:underline">
                All Flags ({flags.length}) →
              </Link>
            </div>

            {flags.length === 0 ? (
              <div className="p-8 text-center text-xs text-text-3">
                No flags configured yet. Create a flag to inspect environment routing status.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-bg-2/60 border-b border-border text-[11px] font-mono text-text-3">
                    <tr>
                      <th className="py-2 px-4 font-medium">Flag Key</th>
                      <th className="py-2 px-3 font-medium">Kind</th>
                      <th className="py-2 px-3 font-medium">Dev</th>
                      <th className="py-2 px-3 font-medium">Staging</th>
                      <th className="py-2 px-4 font-medium">Production</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {flags.slice(0, 6).map((flag: any) => (
                      <tr key={flag.id} className="hover:bg-bg-2/30 transition-colors">
                        <td className="py-2.5 px-4">
                          <Link
                            to={`/p/${projectKey}/flags/${flag.key}`}
                            className="font-mono font-semibold text-text-1 hover:text-accent transition-colors"
                          >
                            {flag.key}
                          </Link>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-text-3 capitalize">{flag.kind}</td>
                        {(['development', 'staging', 'production'] as const).map((envKey) => {
                          const st = flag.environments?.[envKey];
                          return (
                            <td key={envKey} className="py-2.5 px-3 font-mono text-[11px]">
                              <Badge variant={st?.enabled ? (envKey === 'production' ? 'accent' : 'success') : 'neutral'} dot>
                                {st?.enabled ? 'ON' : 'OFF'}
                              </Badge>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        {/* Right 4 Cols: Safety Alerts + Audit Stream Rail */}
        <div className="lg:col-span-4 space-y-6">
          {/* Attention Queue: Pending Approvals & Halted Guardrails */}
          <section className="bg-bg-1 border border-border rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-border bg-bg-2/40 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-text-2 font-semibold">
                <ShieldAlert size={13} className={triggeredGuardrails > 0 || pendingApprovals.length > 0 ? 'text-warning' : 'text-success'} />
                <span>Release Attention</span>
              </div>
              <Link to={`/p/${projectKey}/approvals`} className="text-xs font-mono text-accent hover:underline">
                Queue →
              </Link>
            </div>

            <div className="divide-y divide-border text-xs">
              {guardrails
                .filter((g: any) => g.status === 'triggered')
                .slice(0, 3)
                .map((g: any) => (
                  <Link
                    key={g.id}
                    to={`/p/${projectKey}/guardrails`}
                    className="p-3.5 block bg-danger/5 hover:bg-danger/10 transition-colors"
                  >
                    <div className="flex items-center justify-between mb-1">
                      <Badge variant="danger" dot>HALTED GUARDRAIL</Badge>
                      <span className="font-mono text-[10px] text-text-3">{g.envKey}</span>
                    </div>
                    <div className="font-mono text-text-1 font-medium">{g.flagKey}</div>
                    <p className="text-[11px] text-text-2 mt-0.5 truncate">{g.name}</p>
                  </Link>
                ))}

              {pendingApprovals.slice(0, 4).map((req: any) => (
                <Link
                  key={req.id}
                  to={`/p/${projectKey}/approvals`}
                  className="p-3.5 block hover:bg-bg-2/40 transition-colors"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-mono font-medium text-text-1">
                      {req.flagKey} <span className="text-text-3">→</span>{' '}
                      <span className="text-warning">{req.envKey}</span>
                    </span>
                    <Badge variant="warning">v{req.baseVersion}</Badge>
                  </div>
                  <p className="text-[11px] text-text-2 truncate">{req.comment}</p>
                </Link>
              ))}

              {pendingApprovals.length === 0 && triggeredGuardrails === 0 && (
                <div className="p-6 text-center text-xs text-text-3 space-y-1">
                  <p>No pending production gates or triggered guardrails.</p>
                  {pendingSchedules.length > 0 && (
                    <Link to={`/p/${projectKey}/schedules`} className="text-accent hover:underline inline-flex items-center gap-1 font-mono text-[11px]">
                      <Clock size={11} /> {pendingSchedules.length} scheduled rollout(s) queued
                    </Link>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Compact Monospace Audit Stream */}
          <section className="bg-bg-1 border border-border rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-border bg-bg-2/40 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-text-2 font-semibold">
                <Activity size={13} className="text-accent" />
                <span>Audit Stream</span>
              </div>
              <Link to={`/p/${projectKey}/audit`} className="text-xs font-mono text-accent hover:underline">
                Trail →
              </Link>
            </div>
            {recentAudit.length === 0 ? (
              <div className="p-6 text-center text-xs text-text-3">No audit events recorded yet.</div>
            ) : (
              <div className="divide-y divide-border text-xs">
                {recentAudit.map((log: any) => (
                  <div key={log.id} className="px-4 py-2.5 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-accent font-medium truncate">{log.action}</span>
                      <span className="text-[10px] font-mono text-text-3 flex-shrink-0">
                        {new Date(log.createdAt).toLocaleTimeString()}
                      </span>
                    </div>
                    {log.comment && <p className="text-[11px] text-text-2 truncate">{log.comment}</p>}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
