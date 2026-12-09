import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useAuth } from '../lib/authContext.js';
import { Input } from '../components/ui/Input.js';
import { Button } from '../components/ui/Button.js';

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
      const returnTo = searchParams.get('returnTo');
      navigate(returnTo ? decodeURIComponent(returnTo) : '/p/my-first-project/overview');
    } catch (err: any) {
      setError(err.message || 'Incorrect email or password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-bg-0 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-5">
        <Link to="/" className="inline-flex items-center gap-1.5 text-xs text-text-3 hover:text-text-1 transition">
          <ArrowLeft size={13} /> Back to Switchyard
        </Link>

        <div className="bg-bg-1 border border-border rounded-xl p-6 shadow-xl space-y-6">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2.5 mb-3">
              <div className="w-7 h-7 rounded-md bg-[#C5FF45] text-black flex items-center justify-center font-black text-sm">
                S
              </div>
              <span className="font-bold text-sm text-text-1 tracking-tight">Switchyard</span>
            </div>
            <h1 className="text-lg font-semibold text-text-1 tracking-tight">Sign in to Control Plane</h1>
            <p className="text-xs text-text-2">Manage feature flags, progressive rollouts, and environments.</p>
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

          <p className="text-center text-xs text-text-3 pt-2 border-t border-border">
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
