import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../lib/authContext.js';
import { apiRequest } from '../lib/api.js';
import { Button } from '../components/ui/Button.js';
import { NoticeBanner } from '../components/ui/NoticeBanner.js';
import { SwitchyardMark } from '../components/ui/SwitchyardMark.js';

export const AcceptInvitePage: React.FC = () => {
  const { isAuthenticated, isLoading, user, switchOrg } = useAuth();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const token = searchParams.get('token') || '';
  const [submitting, setSubmitting] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState('');
  const [acceptedOrg, setAcceptedOrg] = useState<{ id: string; name: string; role: string } | null>(null);

  const handleAccept = async () => {
    setSubmitting(true);
    setError('');
    try {
      const res = await apiRequest<{ organization: { id: string; name: string }; role: string }>(
        '/api/auth/accept-invite',
        {
          method: 'POST',
          body: JSON.stringify({ token }),
        }
      );
      setAcceptedOrg({ id: res.organization.id, name: res.organization.name, role: res.role });
    } catch (err: any) {
      setError(err.message || 'Unable to accept invitation');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEnterOrg = async () => {
    if (!acceptedOrg) return;
    setSwitching(true);
    setError('');
    try {
      await switchOrg(acceptedOrg.id);
      navigate('/app');
    } catch (err: any) {
      setError(err.message || 'Failed to switch into organization');
    } finally {
      setSwitching(false);
    }
  };

  const loginReturnUrl = `/login?returnTo=${encodeURIComponent(`/accept-invite?token=${token}`)}`;

  return (
    <div className="min-h-screen bg-bg-0 sy-grid-surface flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md space-y-5">
        <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-mono text-text-3 hover:text-text-1 transition">
          <ArrowLeft size={13} /> Back to Switchyard
        </Link>

        <div className="bg-bg-1 border border-border rounded-lg p-6 shadow-xl space-y-5">
          <div className="flex items-center gap-2.5">
            <SwitchyardMark size={28} />
            <div>
              <span className="font-semibold text-sm text-text-1 block leading-none">Switchyard</span>
              <span className="text-[10px] font-mono uppercase tracking-wider text-text-3">Organization Invite</span>
            </div>
          </div>

          {!token ? (
            <NoticeBanner variant="danger">Invitation token is missing from the link.</NoticeBanner>
          ) : acceptedOrg ? (
            <div className="space-y-4">
              <div className="p-3 rounded-md bg-success/10 border border-success/30 text-success text-xs flex items-center gap-2">
                <CheckCircle2 size={15} />
                Joined <strong>{acceptedOrg.name}</strong> as <span className="font-mono">{acceptedOrg.role}</span>.
              </div>
              {error && <NoticeBanner variant="danger">{error}</NoticeBanner>}
              <div className="flex gap-2">
                <Button variant="primary" className="flex-1" loading={switching} onClick={handleEnterOrg}>
                  Switch to {acceptedOrg.name}
                </Button>
                <Button variant="secondary" onClick={() => navigate('/team')}>
                  Team Settings
                </Button>
              </div>
            </div>
          ) : isLoading ? (
            <p className="text-xs font-mono text-text-3">Checking session...</p>
          ) : isAuthenticated ? (
            <div className="space-y-4">
              <p className="text-xs text-text-2">
                Signed in as <strong className="text-text-1">{user?.email}</strong>. Accept this invitation to join the organization workspace.
              </p>
              {error && <NoticeBanner variant="danger">{error}</NoticeBanner>}
              <Button variant="primary" className="w-full" loading={submitting} onClick={handleAccept}>
                Accept Organization Invitation
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-text-2">
                Sign in with the invited email address to accept this organization invitation, or create a new account with the token.
              </p>
              <div className="flex gap-2">
                <Link to={loginReturnUrl} className="flex-1">
                  <Button variant="primary" className="w-full">Sign In to Accept</Button>
                </Link>
                <Link to={`/signup?inviteToken=${encodeURIComponent(token)}`} className="flex-1">
                  <Button variant="secondary" className="w-full">Sign Up</Button>
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
