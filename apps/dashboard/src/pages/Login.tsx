import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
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
      navigate(returnTo ? decodeURIComponent(returnTo) : '/p/my-first-project/flags');
    } catch (err: any) {
      setError(err.message || 'Incorrect email or password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-bg-0 flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-bg-1 border border-border rounded-xl p-6 shadow-xl space-y-6">
        <div className="text-center space-y-1">
          <div className="w-9 h-9 rounded bg-accent/20 border border-accent/40 flex items-center justify-center font-bold text-accent mx-auto mb-2 text-lg">
            S
          </div>
          <h2 className="text-lg font-semibold text-text-1">Welcome back to Switchyard</h2>
          <p className="text-xs text-text-2">Sign in to control your feature flags and environments</p>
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

          {error && <div className="p-2.5 rounded bg-danger/10 border border-danger/20 text-danger text-xs">{error}</div>}

          <Button type="submit" variant="primary" className="w-full" loading={loading}>
            Sign In
          </Button>
        </form>

        <p className="text-center text-xs text-text-3">
          Don't have an account?{' '}
          <Link to="/signup" className="text-accent hover:underline">
            Create an organization
          </Link>
        </p>
      </div>
    </div>
  );
};
