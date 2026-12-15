import React, { useState, useEffect } from 'react';
import { NavLink, Outlet, useNavigate, useLocation, Link } from 'react-router-dom';
import {
  LayoutDashboard,
  Flag,
  Layers,
  Key,
  History,
  Users,
  LogOut,
  Sun,
  Moon,
  ChevronDown,
  Plus,
  ExternalLink,
  Target,
  Clock,
  CheckSquare,
  ShieldAlert,
  BarChart3,
  ArchiveRestore,
  Menu,
  X,
} from 'lucide-react';
import { useAuth } from '../../lib/authContext.js';
import { useResolvedProjectKey } from '../../lib/useProjectContext.js';
import { DEMO_URL } from '../../lib/env.js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../../lib/api.js';
import { Modal } from '../ui/Modal.js';
import { Input } from '../ui/Input.js';
import { Button } from '../ui/Button.js';
import { SwitchyardMark } from '../ui/SwitchyardMark.js';
import { QueryErrorState } from '../ui/QueryState.js';

export const AppShell: React.FC = () => {
  const { user, organization, organizations, role, switchOrg, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('switchyard_theme');
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isNewProjectModalOpen, setIsNewProjectModalOpen] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [projectSlug, setProjectSlug] = useState('');
  const [creatingProject, setCreatingProject] = useState(false);
  const [projectError, setProjectError] = useState('');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('switchyard_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const {
    projectKey: currentProjectKey,
    projects,
    projectsError,
    refetchProjects,
  } = useResolvedProjectKey();

  const { data: pendingApprovalsData } = useQuery({
    queryKey: ['approvals', currentProjectKey, 'pending-count'],
    queryFn: () =>
      apiRequest<{ items: any[] }>(`/api/projects/${currentProjectKey}/approvals?status=pending`),
    enabled: Boolean(currentProjectKey),
  });
  const pendingApprovalCount = pendingApprovalsData?.items?.length || 0;

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingProject(true);
    setProjectError('');
    try {
      await apiRequest('/api/projects', {
        method: 'POST',
        body: JSON.stringify({ name: projectName, key: projectSlug }),
      });
      await refetchProjects();
      setIsNewProjectModalOpen(false);
      setProjectName('');
      setProjectSlug('');
      navigate(`/p/${projectSlug}/overview`);
    } catch (err: any) {
      setProjectError(err.message || 'Failed to create project');
    } finally {
      setCreatingProject(false);
    }
  };

  const navGroups = [
    {
      label: 'Control Plane',
      items: [
        { label: 'Overview', icon: LayoutDashboard, path: `/p/${currentProjectKey}/overview` },
        { label: 'Feature Flags', icon: Flag, path: `/p/${currentProjectKey}/flags` },
        { label: 'Segments', icon: Target, path: `/p/${currentProjectKey}/segments` },
        { label: 'Lifecycle', icon: ArchiveRestore, path: `/p/${currentProjectKey}/lifecycle` },
      ],
    },
    {
      label: 'Release Safety',
      items: [
        {
          label: 'Approvals',
          icon: CheckSquare,
          path: `/p/${currentProjectKey}/approvals`,
          badge: pendingApprovalCount > 0 ? pendingApprovalCount : undefined,
        },
        { label: 'Schedules', icon: Clock, path: `/p/${currentProjectKey}/schedules` },
        { label: 'Guardrails', icon: ShieldAlert, path: `/p/${currentProjectKey}/guardrails` },
      ],
    },
    {
      label: 'Runtime & Audit',
      items: [
        { label: 'Analytics', icon: BarChart3, path: `/p/${currentProjectKey}/analytics` },
        { label: 'Environments', icon: Layers, path: `/p/${currentProjectKey}/environments` },
        { label: 'API Keys & SDK', icon: Key, path: `/p/${currentProjectKey}/sdk` },
        { label: 'Audit Log', icon: History, path: `/p/${currentProjectKey}/audit` },
      ],
    },
  ];

  const pathSection = location.pathname.startsWith('/team')
    ? 'team'
    : location.pathname.split('/').slice(3).join(' / ') || 'overview';

  const sidebarContent = (
    <>
      <div className="flex-1 overflow-y-auto">
        {/* Organization Header */}
        <div className="border-b border-border px-3.5 py-2.5 pr-10 lg:pr-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Link to={`/p/${currentProjectKey}/overview`} className="flex items-center gap-2.5 overflow-hidden">
              <SwitchyardMark size={24} />
              <div className="flex flex-col min-w-0">
                <span className="font-semibold text-xs tracking-tight truncate text-text-1 leading-tight">
                  {organization?.name || 'Switchyard'}
                </span>
                <span className="text-[10px] font-mono text-text-3 leading-none">control-plane</span>
              </div>
            </Link>
            <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-bg-2 border border-border text-text-3 flex-shrink-0">
              {role}
            </span>
          </div>

          {organizations.length > 1 && organization && (
            <div className="relative">
              <select
                aria-label="Select active organization"
                value={organization.id}
                onChange={async (e) => {
                  const nextOrgId = e.target.value;
                  if (!nextOrgId || nextOrgId === organization.id) return;
                  await switchOrg(nextOrgId);
                  queryClient.clear();
                  setMobileMenuOpen(false);
                  navigate('/app');
                }}
                className="w-full h-7 pl-2 pr-6 bg-bg-2 border border-border rounded text-[11px] text-text-1 font-medium focus:outline-none focus:border-accent appearance-none cursor-pointer"
              >
                {organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name} ({org.role})
                  </option>
                ))}
              </select>
              <ChevronDown size={12} className="absolute right-2 top-2 text-text-3 pointer-events-none" />
            </div>
          )}
        </div>

        {/* Project Switcher */}
        <div className="p-3 border-b border-border">
          <div className="flex items-center justify-between text-[10px] mb-1.5 text-text-3 font-mono font-medium uppercase tracking-wider">
            <span>Active Project</span>
            <button
              type="button"
              onClick={() => setIsNewProjectModalOpen(true)}
              className="hover:text-text-1 p-0.5 rounded hover:bg-bg-2 transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
              title="New Project"
              aria-label="Create new project"
            >
              <Plus size={13} />
            </button>
          </div>
          <div className="relative">
            {projectsError ? (
              <QueryErrorState compact title="Projects unavailable" error={projectsError} onRetry={() => refetchProjects()} />
            ) : (
              <>
                <select
                  aria-label="Select active project"
                  value={currentProjectKey}
                  onChange={(e) => {
                    navigate(`/p/${e.target.value}/overview`);
                    setMobileMenuOpen(false);
                  }}
                  className="w-full h-8 pl-2.5 pr-7 bg-bg-2 border border-border rounded-md text-xs text-text-1 font-medium focus:outline-none focus:border-accent appearance-none cursor-pointer"
                >
                  {projects.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <ChevronDown size={13} className="absolute right-2.5 top-2.5 text-text-3 pointer-events-none" />
              </>
            )}
          </div>
        </div>

        {/* Grouped Navigation */}
        <nav className="py-3 px-2 space-y-4" aria-label="Primary navigation">
          {navGroups.map((group) => (
            <div key={group.label}>
              <div className="px-2.5 mb-1.5 text-[10px] font-mono font-medium uppercase tracking-[0.12em] text-text-3">
                {group.label}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = location.pathname.startsWith(item.path);
                  return (
                    <NavLink
                      key={item.label}
                      to={item.path}
                      onClick={() => setMobileMenuOpen(false)}
                      className={`flex items-center justify-between pl-2.5 pr-2 py-1.5 rounded-r-md text-xs transition-colors border-l-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                        isActive
                          ? 'border-accent bg-bg-2 text-text-1 font-medium'
                          : 'border-transparent text-text-2 hover:text-text-1 hover:bg-bg-2/50'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon size={14} className={isActive ? 'text-accent' : 'text-text-3'} />
                        <span>{item.label}</span>
                      </span>
                      {item.badge !== undefined && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-warning/15 text-warning border border-warning/30">
                          {item.badge}
                        </span>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      {/* Bottom Utility Area */}
      <div className="p-2.5 border-t border-border space-y-1 bg-bg-1">
        <NavLink
          to="/team"
          onClick={() => setMobileMenuOpen(false)}
          className={({ isActive }) =>
            `flex items-center gap-2.5 pl-2.5 pr-2 py-1.5 rounded-r-md text-xs border-l-2 transition-colors ${
              isActive
                ? 'border-accent bg-bg-2 text-text-1 font-medium'
                : 'border-transparent text-text-2 hover:text-text-1 hover:bg-bg-2/50'
            }`
          }
        >
          <Users size={14} className="text-text-3" />
          <span>Team & Roles</span>
        </NavLink>

        {DEMO_URL && (
          <a
            href={DEMO_URL}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium text-accent hover:bg-bg-2/50 transition-colors"
          >
            <span>Parcel & Co. Demo</span>
            <ExternalLink size={12} />
          </a>
        )}

        <div className="pt-2 mt-1 border-t border-border flex items-center justify-between px-2 py-1">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-5 h-5 rounded bg-bg-2 border border-border text-[10px] font-mono text-text-2 flex items-center justify-center flex-shrink-0">
              {user?.name?.charAt(0)?.toUpperCase() || 'U'}
            </span>
            <span className="text-xs text-text-2 truncate max-w-[115px]">{user?.name}</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={toggleTheme}
              className="text-text-3 hover:text-text-1 p-1.5 rounded hover:bg-bg-2 transition"
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              aria-label="Toggle color theme"
            >
              {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
            </button>
            <button
              type="button"
              onClick={logout}
              className="text-text-3 hover:text-danger p-1.5 rounded hover:bg-bg-2 transition"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut size={14} />
            </button>
          </div>
        </div>
      </div>
    </>
  );

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-bg-0 text-text-1">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-[236px] flex-shrink-0 bg-bg-1 border-r border-border flex-col justify-between select-none">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/60" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-[250px] bg-bg-1 border-r border-border flex flex-col justify-between z-10 h-full">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute right-2 top-3 z-20 p-1 text-text-3 hover:text-text-1 rounded hover:bg-bg-2"
              aria-label="Close navigation"
            >
              <X size={16} />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Viewport */}
      <div className="flex-1 flex flex-col h-full overflow-hidden min-w-0">
        {/* Top Bar (48px) */}
        <header className="h-12 border-b border-border bg-bg-1 flex items-center justify-between px-4 sm:px-6 flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded border border-border text-text-2 hover:text-text-1"
              aria-label="Open navigation"
            >
              <Menu size={15} />
            </button>
            <div className="flex items-center gap-1.5 text-xs text-text-2 font-mono truncate">
              <span className="text-text-3 hidden sm:inline">{organization?.slug || 'org'}</span>
              <span className="hidden sm:inline text-text-3">/</span>
              <span className="text-text-1 font-medium">{currentProjectKey}</span>
              <span className="text-text-3">/</span>
              <span className="text-accent truncate">{pathSection}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {pendingApprovalCount > 0 && (
              <Link
                to={`/p/${currentProjectKey}/approvals`}
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-warning/10 border border-warning/30 text-warning text-[11px] font-mono hover:bg-warning/15 transition"
              >
                <CheckSquare size={12} />
                <span>{pendingApprovalCount} pending</span>
              </Link>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              className="hidden sm:inline-flex items-center gap-1.5 px-2 py-1 rounded bg-bg-2 border border-border text-[11px] font-mono text-text-2 hover:text-text-1 transition"
              title="Toggle color theme"
            >
              {theme === 'dark' ? <Sun size={12} /> : <Moon size={12} />}
              <span>{theme === 'dark' ? 'Dark' : 'Light'}</span>
            </button>
            <Link
              to={`/p/${currentProjectKey}/sdk`}
              className="text-[11px] font-mono px-2.5 py-1 rounded bg-bg-2 border border-border text-text-2 hover:text-text-1 transition"
            >
              SDK Setup
            </Link>
          </div>
        </header>

        {/* Scrollable Content Canvas */}
        <main className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 lg:px-8 bg-bg-0">
          <div className="max-w-7xl mx-auto">
            <Outlet />
          </div>
        </main>
      </div>

      {/* Create Project Modal */}
      <Modal
        isOpen={isNewProjectModalOpen}
        onClose={() => setIsNewProjectModalOpen(false)}
        title="Create Project"
        description="Projects isolate flags, targeting segments, environments, and SDK keys for an application."
      >
        <form onSubmit={handleCreateProject} className="space-y-4">
          <Input
            label="Project Name"
            placeholder="e.g. Checkout Service"
            value={projectName}
            onChange={(e) => {
              setProjectName(e.target.value);
              setProjectSlug(
                e.target.value
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, '-')
                  .replace(/^-|-$/g, '')
              );
            }}
            required
          />
          <Input
            label="Project Key (Slug)"
            placeholder="e.g. checkout-service"
            value={projectSlug}
            onChange={(e) => setProjectSlug(e.target.value)}
            required
          />
          {projectError && (
            <div className="p-2.5 rounded-md bg-danger/10 border border-danger/25 text-danger text-xs">
              {projectError}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button type="button" variant="ghost" onClick={() => setIsNewProjectModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={creatingProject}>
              Create Project
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
