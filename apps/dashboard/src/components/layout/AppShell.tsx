import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate, useParams, useLocation } from 'react-router-dom';
import {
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
  Compass,
} from 'lucide-react';
import { useAuth } from '../../lib/authContext.js';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '../../lib/api.js';
import { Modal } from '../ui/Modal.js';
import { Input } from '../ui/Input.js';
import { Button } from '../ui/Button.js';

export const AppShell: React.FC = () => {
  const { user, organization, role, logout } = useAuth();
  const navigate = useNavigate();
  const { projectKey } = useParams();
  const location = useLocation();

  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [isNewProjectModalOpen, setIsNewProjectModalOpen] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [projectSlug, setProjectSlug] = useState('');
  const [creatingProject, setCreatingProject] = useState(false);
  const [projectError, setProjectError] = useState('');

  // Fetch list of projects
  const { data: projectsData, refetch: refetchProjects } = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiRequest<{ items: any[] }>('/api/projects'),
  });

  const projects = projectsData?.items || [];
  const activeProject = projects.find((p) => p.key === projectKey) || projects[0];

  const toggleTheme = () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    document.documentElement.setAttribute('data-theme', nextTheme);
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
      navigate(`/p/${projectSlug}/flags`);
    } catch (err: any) {
      setProjectError(err.message || 'Failed to create project');
    } finally {
      setCreatingProject(false);
    }
  };

  const currentProjectKey = projectKey || activeProject?.key || 'my-first-project';

  const navItems = [
    { label: 'Flags', icon: Flag, path: `/p/${currentProjectKey}/flags` },
    { label: 'Environments', icon: Layers, path: `/p/${currentProjectKey}/environments` },
    { label: 'API Keys & SDK', icon: Key, path: `/p/${currentProjectKey}/sdk` },
    { label: 'Audit Log', icon: History, path: `/p/${currentProjectKey}/audit` },
  ];

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-bg-0 text-text-1">
      {/* Sidebar (232px) */}
      <aside className="w-[232px] flex-shrink-0 bg-bg-1 border-r border-border flex flex-col justify-between select-none">
        <div>
          {/* Organization Switcher */}
          <div className="h-12 border-b border-border flex items-center justify-between px-4">
            <div className="flex items-center gap-2 overflow-hidden">
              <div className="w-6 h-6 rounded bg-accent/20 border border-accent/40 flex items-center justify-center font-bold text-xs text-accent">
                S
              </div>
              <span className="font-semibold text-xs tracking-tight truncate">
                {organization?.name || 'Switchyard'}
              </span>
            </div>
            <span className="text-[10px] mono px-1.5 py-0.5 rounded bg-bg-2 border border-border text-text-3">
              {role}
            </span>
          </div>

          {/* Project Switcher */}
          <div className="p-3 border-b border-border">
            <div className="flex items-center justify-between text-xs mb-1.5 text-text-3 font-medium">
              <span>PROJECT</span>
              <button
                onClick={() => setIsNewProjectModalOpen(true)}
                className="hover:text-text-1 p-0.5 rounded hover:bg-bg-2 transition"
                title="New Project"
              >
                <Plus size={14} />
              </button>
            </div>
            <div className="relative">
              <select
                value={currentProjectKey}
                onChange={(e) => navigate(`/p/${e.target.value}/flags`)}
                className="w-full h-8 px-2.5 bg-bg-2 border border-border rounded text-xs text-text-1 focus:outline-none focus:border-accent appearance-none cursor-pointer"
              >
                {projects.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.name}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={14}
                className="absolute right-2.5 top-2.5 text-text-3 pointer-events-none"
              />
            </div>
          </div>

          {/* Nav Items */}
          <nav className="p-2 space-y-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = location.pathname.startsWith(item.path);
              return (
                <NavLink
                  key={item.label}
                  to={item.path}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded text-xs font-medium transition-colors ${
                    isActive
                      ? 'bg-bg-2 text-text-1 border-l-2 border-accent'
                      : 'text-text-2 hover:text-text-1 hover:bg-bg-2/50'
                  }`}
                >
                  <Icon size={15} />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>
        </div>

        {/* Bottom Section */}
        <div className="p-2 border-t border-border space-y-1">
          <NavLink
            to="/team"
            className={({ isActive }) =>
              `flex items-center gap-2.5 px-3 py-2 rounded text-xs font-medium transition-colors ${
                isActive ? 'bg-bg-2 text-text-1' : 'text-text-2 hover:text-text-1 hover:bg-bg-2/50'
              }`
            }
          >
            <Users size={15} />
            <span>Team & Settings</span>
          </NavLink>

          <a
            href="http://localhost:3001"
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2.5 px-3 py-2 rounded text-xs font-medium text-cyan-400 hover:text-cyan-300 hover:bg-bg-2/50 transition-colors"
          >
            <Compass size={15} />
            <span>Open Demo Store</span>
          </a>

          <div className="pt-2 border-t border-border/50 flex items-center justify-between px-3 py-1">
            <button
              onClick={toggleTheme}
              className="text-text-3 hover:text-text-1 p-1 rounded hover:bg-bg-2 transition"
              title="Toggle theme"
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <div className="flex items-center gap-2">
              <span className="text-xs text-text-2 truncate max-w-[90px]">{user?.name}</span>
              <button
                onClick={logout}
                className="text-text-3 hover:text-danger p-1 rounded hover:bg-bg-2 transition"
                title="Log out"
              >
                <LogOut size={15} />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col h-full overflow-hidden">
        {/* Header (48px) */}
        <header className="h-12 border-b border-border bg-bg-1 flex items-center justify-between px-6 flex-shrink-0 select-none">
          <div className="flex items-center gap-2 text-xs text-text-2 font-mono">
            <span className="text-text-3">{organization?.name || 'switchyard'}</span>
            <span>/</span>
            <span className="text-text-1 font-medium">{currentProjectKey}</span>
            {location.pathname.includes('/flags') && (
              <>
                <span>/</span>
                <span className="text-accent">flags</span>
              </>
            )}
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 overflow-y-auto p-6 bg-bg-0">
          <Outlet />
        </main>
      </div>

      {/* New Project Modal */}
      <Modal
        isOpen={isNewProjectModalOpen}
        onClose={() => setIsNewProjectModalOpen(false)}
        title="Create New Project"
        description="Projects group feature flags and environments together for one application."
      >
        <form onSubmit={handleCreateProject} className="space-y-4">
          <Input
            label="Project Name"
            placeholder="e.g. E-Commerce Web"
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
            placeholder="e.g. ecommerce-web"
            value={projectSlug}
            onChange={(e) => setProjectSlug(e.target.value)}
            helperText="Immutable lowercase identifier used in API requests and SDK config."
            required
          />
          {projectError && <p className="text-xs text-danger">{projectError}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setIsNewProjectModalOpen(false)}
            >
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
