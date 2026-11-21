import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/authContext.js';
import { Input } from '../components/ui/Input.js';
import { Button } from '../components/ui/Button.js';

export const SignupPage: React.FC = () => {
  const { signup } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [orgName, setOrgName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 10) {
      setError('Password must be at least 10 characters long');
      return;
    }

    setLoading(true);
    setError('');

    try {
      await signup({ name, email, password, orgName });
      navigate('/p/my-first-project/flags');
    } catch (err: any) {
      setError(err.message || 'Failed to create account');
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
          <h2 className="text-lg font-semibold text-text-1">Create your Switchyard account</h2>
          <p className="text-xs text-text-2">Setup your organization and default environments</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <Input
            label="Your Name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Aayushi Johri"
            required
          />
          <Input
            label="Work Email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="aayu@company.com"
            required
          />
          <Input
            label="Organization Name"
            type="text"
            value={orgName}
            onChange={(e) => setOrgName(e.target.value)}
            placeholder="Acme Labs"
            helperText="Creates your dedicated tenant with development, staging & production"
            required
          />
          <Input
            label="Password (min 10 characters)"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••••••"
            required
          />

          {error && <div className="p-2.5 rounded bg-danger/10 border border-danger/20 text-danger text-xs">{error}</div>}

          <Button type="submit" variant="primary" className="w-full" loading={loading}>
            Create Organization & Account
          </Button>
        </form>

        <p className="text-center text-xs text-text-3">
          Already have an account?{' '}
          <Link to="/login" className="text-accent hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
};
