import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useAuth } from '../lib/authContext.js';
import { sanitizeReturnToPath } from '../lib/navigation.js';
import { Input } from '../components/ui/Input.js';
import { Button } from '../components/ui/Button.js';
import { SwitchyardMark } from '../components/ui/SwitchyardMark.js';

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      await login({ email, password });
      const safeTarget = sanitizeReturnToPath(searchParams.get('returnTo'));
      navigate(safeTarget);
    } catch (err: any) {
      setError(err.message || 'Incorrect email or password');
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
            <h1 className="text-lg font-semibold text-text-1 tracking-tight">Sign in to workspace</h1>
            <p className="text-xs text-text-2">Manage feature flags, deterministic rollouts, and environment safety.</p>
          </div>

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
        </div>
      </div>
    </div>
  );
};
