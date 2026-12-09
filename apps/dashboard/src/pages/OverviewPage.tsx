import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Flag,
  Layers,
  CheckSquare,
  Clock,
  ShieldAlert,
  BarChart3,
  ArrowRight,
  Lock,
  CheckCircle2,
  Circle,
} from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { Badge } from '../components/ui/Badge.js';
import { Button } from '../components/ui/Button.js';

export const OverviewPage: React.FC = () => {
  const { projectKey = 'my-first-project' } = useParams();

  const { data: flagsData, isLoading: flagsLoading } = useQuery({
    queryKey: ['flags', projectKey, 'overview'],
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
    queryFn: () => apiRequest<{ items: any[] }>('/api/audit?limit=6'),
  });

  const flags = flagsData?.items || [];
  const envs = envsData?.items || [];
  const pendingApprovals = approvalsData?.items || [];
  const pendingSchedules = schedulesData?.items || [];
  const guardrails = guardrailsData?.items || [];
  const recentAudit = auditData?.items || [];

  const totalKeys = envs.reduce((acc: number, e: any) => acc + (e.apiKeyCount || 0), 0);
  const triggeredGuardrails = guardrails.filter((g: any) => g.status === 'triggered').length;

  const onboardingSteps = [
    {
      label: 'Create your first feature flag',
      done: flags.length > 0,
      to: `/p/${projectKey}/flags`,
    },
    {
      label: 'Generate an environment SDK key',
      done: totalKeys > 0,
      to: `/p/${projectKey}/sdk`,
    },
    {
      label: 'Enable a flag or record SDK evaluations',
      done: (analyticsData?.totalEvaluations || 0) > 0 || flags.some((f: any) => Object.values(f.environments || {}).some((e: any) => e.enabled)),
      to: `/p/${projectKey}/analytics`,
    },
  ];
  const showOnboarding = onboardingSteps.some((s) => !s.done);

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-text-1">Project Overview</h1>
          <p className="text-xs text-text-2 mt-0.5">
            Live control-plane state, environment snapshot versions, safety workflows, and evaluation activity.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link to={`/p/${projectKey}/flags`}>
            <Button variant="primary" size="sm" className="gap-1.5">
              <Flag size={13} />
              <span>Manage Flags</span>
            </Button>
          </Link>
          <Link to={`/p/${projectKey}/sdk`}>
            <Button variant="secondary" size="sm">
              SDK Setup
            </Button>
          </Link>
        </div>
      </div>

      {/* Onboarding Checklist (only shown until basic setup steps complete) */}
      {showOnboarding && !flagsLoading && (
        <div className="bg-bg-1 border border-accent/30 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-text-1">Workspace Setup Checklist</h2>
              <p className="text-xs text-text-2 mt-0.5">
                Complete these steps to start evaluating flags from your application.
              </p>
            </div>
            <Badge variant="accent">
              {onboardingSteps.filter((s) => s.done).length} / {onboardingSteps.length} complete
            </Badge>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
            {onboardingSteps.map((step) => (
              <Link
                key={step.label}
                to={step.to}
                className="flex items-center justify-between p-3 rounded-lg bg-bg-2 border border-border hover:border-border-strong transition text-xs"
              >
                <span className="flex items-center gap-2 text-text-1 font-medium">
                  {step.done ? (
                    <CheckCircle2 size={15} className="text-success flex-shrink-0" />
                  ) : (
                    <Circle size={15} className="text-text-3 flex-shrink-0" />
                  )}
                  <span className={step.done ? 'line-through text-text-3' : ''}>{step.label}</span>
                </span>
                <ArrowRight size={13} className="text-text-3" />
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Key Operational Counters */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Link
          to={`/p/${projectKey}/flags`}
          className="bg-bg-1 border border-border hover:border-border-strong rounded-xl p-4 transition"
        >
          <div className="flex items-center justify-between text-xs text-text-3 mb-2">
            <span>Active Flags</span>
            <Flag size={14} className="text-accent" />
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-text-1">
            {flagsLoading ? '—' : flags.length}
          </div>
          <div className="text-[11px] text-text-3 mt-1">Across {envs.length} environments</div>
        </Link>

        <Link
          to={`/p/${projectKey}/approvals`}
          className="bg-bg-1 border border-border hover:border-border-strong rounded-xl p-4 transition"
        >
          <div className="flex items-center justify-between text-xs text-text-3 mb-2">
            <span>Pending Approvals</span>
            <CheckSquare size={14} className={pendingApprovals.length > 0 ? 'text-warning' : 'text-text-3'} />
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-text-1">
            {pendingApprovals.length}
          </div>
          <div className="text-[11px] text-text-3 mt-1">
            {pendingApprovals.length > 0 ? 'Awaiting peer review' : 'Queue clear'}
          </div>
        </Link>

        <Link
          to={`/p/${projectKey}/schedules`}
          className="bg-bg-1 border border-border hover:border-border-strong rounded-xl p-4 transition"
        >
          <div className="flex items-center justify-between text-xs text-text-3 mb-2">
            <span>Scheduled Changes</span>
            <Clock size={14} className="text-accent" />
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-text-1">
            {pendingSchedules.length}
          </div>
          <div className="text-[11px] text-text-3 mt-1">Pending future execution</div>
        </Link>

        <Link
          to={`/p/${projectKey}/guardrails`}
          className="bg-bg-1 border border-border hover:border-border-strong rounded-xl p-4 transition"
        >
          <div className="flex items-center justify-between text-xs text-text-3 mb-2">
            <span>Guardrails</span>
            <ShieldAlert size={14} className={triggeredGuardrails > 0 ? 'text-danger' : 'text-success'} />
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-text-1">
            {guardrails.length}
          </div>
          <div className="text-[11px] text-text-3 mt-1">
            {triggeredGuardrails > 0 ? `${triggeredGuardrails} triggered` : 'Telemetry-gated'}
          </div>
        </Link>

        <Link
          to={`/p/${projectKey}/analytics`}
          className="bg-bg-1 border border-border hover:border-border-strong rounded-xl p-4 transition col-span-2 lg:col-span-1"
        >
          <div className="flex items-center justify-between text-xs text-text-3 mb-2">
            <span>Evaluations (24h)</span>
            <BarChart3 size={14} className="text-accent" />
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-text-1">
            {analyticsData ? analyticsData.totalEvaluations.toLocaleString() : '—'}
          </div>
          <div className="text-[11px] text-text-3 mt-1">
            {analyticsData?.hasData ? 'Collected from SDK/API' : 'Zero events recorded'}
          </div>
        </Link>
      </div>

      {/* Environments Pipeline Matrix */}
      <div className="bg-bg-1 border border-border rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers size={14} className="text-accent" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-text-2">
              Environment Snapshot State
            </h2>
          </div>
          <Link to={`/p/${projectKey}/environments`} className="text-xs text-accent hover:underline">
            Configure Policies →
          </Link>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-border">
          {envs.map((env: any) => (
            <div key={env.id} className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-xs font-semibold text-text-1">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: env.color }} />
                  {env.name}
                </span>
                <Badge variant="accent">snap v{env.snapshotVersion}</Badge>
              </div>
              <div className="flex items-center justify-between text-[11px] text-text-3 font-mono">
                <span>Key: {env.key}</span>
                <span>{env.apiKeyCount} active key{env.apiKeyCount === 1 ? '' : 's'}</span>
              </div>
              <div className="pt-1 flex items-center gap-1.5 text-[11px]">
                {env.requireApproval ? (
                  <Badge variant="warning" dot>
                    <Lock size={10} /> Approval Required
                  </Badge>
                ) : (
                  <Badge variant="neutral">Direct Updates Enabled</Badge>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Lower Two-Column Grid: Pending Approvals + Recent Audit Events */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-bg-1 border border-border rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-text-2">
              Pending Approval Queue
            </h2>
            <Link to={`/p/${projectKey}/approvals`} className="text-xs text-accent hover:underline">
              View All →
            </Link>
          </div>
          {pendingApprovals.length === 0 ? (
            <div className="p-8 text-center text-xs text-text-3">
              No pending production change requests.
            </div>
          ) : (
            <div className="divide-y divide-border text-xs">
              {pendingApprovals.slice(0, 5).map((req: any) => (
                <Link
                  key={req.id}
                  to={`/p/${projectKey}/approvals`}
                  className="p-3.5 flex items-center justify-between hover:bg-bg-2/50 transition"
                >
                  <div>
                    <div className="font-mono text-text-1 font-medium">
                      {req.flagKey} <span className="text-text-3">→</span>{' '}
                      <span className="text-warning">{req.envKey}</span>
                    </div>
                    <p className="text-text-2 mt-0.5 truncate max-w-sm">{req.comment}</p>
                  </div>
                  <Badge variant="warning">v{req.baseVersion}</Badge>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="bg-bg-1 border border-border rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-text-2">
              Recent Audit Events
            </h2>
            <Link to={`/p/${projectKey}/audit`} className="text-xs text-accent hover:underline">
              Full Trail →
            </Link>
          </div>
          {recentAudit.length === 0 ? (
            <div className="p-8 text-center text-xs text-text-3">No audit events recorded yet.</div>
          ) : (
            <div className="divide-y divide-border text-xs">
              {recentAudit.map((log: any) => (
                <div key={log.id} className="p-3.5 flex items-center justify-between">
                  <div className="min-w-0 pr-3">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-accent font-medium">{log.action}</span>
                      <span className="text-text-3 font-mono text-[11px]">{log.entityType}</span>
                    </div>
                    {log.comment && <p className="text-text-2 text-[11px] truncate mt-0.5">{log.comment}</p>}
                  </div>
                  <span className="text-[11px] font-mono text-text-3 flex-shrink-0">
                    {new Date(log.createdAt).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
