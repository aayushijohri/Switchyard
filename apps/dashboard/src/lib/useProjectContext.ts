import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from './api.js';
import type { ProjectSummary } from './types.js';

export function useProjectsList() {
  return useQuery({
    queryKey: ['projects'],
    queryFn: () => apiRequest<{ items: ProjectSummary[]; nextCursor?: string | null }>('/api/projects'),
  });
}

/**
 * Resolves the active project key from URL params first, falling back only to the
 * authenticated organization's real fetched project list (never a hardcoded slug).
 */
export function useResolvedProjectKey() {
  const { projectKey } = useParams<{ projectKey?: string }>();
  const { data, isLoading, isError, error, refetch } = useProjectsList();

  const projects = data?.items ?? [];
  const activeProject = projects.find((p) => p.key === projectKey) ?? projects[0] ?? null;
  const resolvedProjectKey = projectKey || activeProject?.key || '';

  return {
    projectKey: resolvedProjectKey,
    activeProject,
    projects,
    isLoadingProjects: isLoading && !projectKey,
    projectsError: isError ? error : null,
    refetchProjects: refetch,
  };
}
