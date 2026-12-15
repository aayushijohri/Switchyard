import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Building2, ChevronRight } from 'lucide-react';
import { OrganizationSummary, useAuth } from '../lib/authContext.js';
import { sanitizeReturnToPath } from '../lib/navigation.js';
import { Input } from '../components/ui/Input.js';
import { Button } from '../components/ui/Button.js';
import { SwitchyardMark } from '../components/ui/SwitchyardMark.js';

export const LoginPage: React.FC = () => {
  const { login, selectOrg } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [orgChoice, setOrgChoice] = useState<{
    selectionToken: string;
    organizations: OrganizationSummary[];
  } | null>(null);

  const safeTarget = sanitizeReturnToPath(searchParams.get('returnTo'));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const outcome = await login({ email, password });
      if (outcome.requiresOrgSelection) {
        setOrgChoice({
          selectionToken: outcome.selectionToken,
          organizations: outcome.organizations,
        });
        return;
      }
      navigate(safeTarget);
    } catch (err: any) {
      setError(err.message || 'Incorrect email or password');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectOrg = async (orgId: string) => {
    if (!orgChoice) return;
    setLoading(true);
    setError('');
    try {
      await selectOrg(orgChoice.selectionToken, orgId);
      navigate(safeTarget);
    } catch (err: any) {
      setError(err.message || 'Failed to enter organization');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-bg-0 sy-grid-surface flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-5">
        <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-mono text-text-3 hover:text-text-1 transition">
          <ArrowLeft size={13} /> Back to Switchyard
        </Link>

        <div className="bg-bg-1 border border-border rounded-lg p-6 shadow-xl space-y-6">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2.5 mb-3">
              <SwitchyardMark size={28} />
              <div>
                <span className="font-semibold text-sm text-text-1 tracking-tight block leading-none">
                  Switchyard
                </span>
                <span className="text-[10px] font-mono uppercase tracking-wider text-text-3">
                  Control Plane
                </span>
              </div>
            </div>
            <h1 className="text-lg font-semibold text-text-1 tracking-tight">
              {orgChoice ? 'Select organization' : 'Sign in to workspace'}
            </h1>
            <p className="text-xs text-text-2">
              {orgChoice
                ? 'Choose which workspace context to open for this session.'
                : 'Manage feature flags, deterministic rollouts, and environment safety.'}
            </p>
          </div>

          {orgChoice ? (
            <div className="space-y-3">
              <div className="space-y-2">
                {orgChoice.organizations.map((org) => (
                  <button
                    key={org.id}
                    type="button"
                    disabled={loading}
                    onClick={() => handleSelectOrg(org.id)}
                    className="w-full flex items-center justify-between gap-3 p-3 rounded-md bg-bg-2 border border-border hover:border-accent text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Building2 size={16} className="text-accent flex-shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-text-1 truncate">{org.name}</div>
                        <div className="text-[10px] font-mono text-text-3 truncate">{org.slug}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-bg-1 border border-border text-text-2">
                        {org.role}
                      </span>
                      <ChevronRight size={14} className="text-text-3" />
                    </div>
                  </button>
                ))}
              </div>

              {error && (
                <div className="p-2.5 rounded-md bg-danger/10 border border-danger/25 text-danger text-xs">
                  {error}
                </div>
              )}

              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full"
                onClick={() => {
                  setOrgChoice(null);
                  setError('');
                }}
              >
                Use a different account
              </Button>
            </div>
          ) : (
            <>
              <form onSubmit={handleSubmit} className="space-y-4">
                <Input
                  label="Work Email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="engineer@company.com"
                  required
                />
                <Input
                  label="Password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  required
                />

                {error && (
                  <div className="p-2.5 rounded-md bg-danger/10 border border-danger/25 text-danger text-xs">
                    {error}
                  </div>
                )}

                <Button type="submit" variant="primary" className="w-full" loading={loading}>
                  Sign In
                </Button>
              </form>

              <p className="text-center text-xs text-text-3 pt-3 border-t border-border">
                Need a workspace?{' '}
                <Link to="/signup" className="text-accent hover:underline font-medium">
                  Create an organization
                </Link>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
