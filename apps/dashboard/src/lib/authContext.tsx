import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiRequest, getAccessToken, performRefresh, setAccessToken } from './api.js';

export interface User {
  id: string;
  name: string;
  email: string;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
}

export interface OrganizationSummary extends Organization {
  role: string;
}

export type LoginFlowOutcome =
  | {
      requiresOrgSelection: true;
      selectionToken: string;
      organizations: OrganizationSummary[];
    }
  | {
      requiresOrgSelection: false;
    };

export interface AuthContextType {
  user: User | null;
  organization: Organization | null;
  organizations: OrganizationSummary[];
  role: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (data: { email: string; password: string; orgId?: string }) => Promise<LoginFlowOutcome>;
  selectOrg: (selectionToken: string, orgId: string) => Promise<void>;
  switchOrg: (orgId: string) => Promise<void>;
  signup: (data: any) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [role, setRole] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    // Attempt single-flight silent session restoration via refresh cookie (safe under StrictMode double-mount)
    const initAuth = async () => {
      try {
        const token = getAccessToken() || (await performRefresh());
        if (token && active) {
          const me = await apiRequest('/api/auth/me');
          if (!active) return;
          setUser(me.user);
          setOrganization(me.organization);
          setOrganizations(
            Array.isArray(me.organizations)
              ? me.organizations
              : me.organization
              ? [{ ...me.organization, role: me.role }]
              : []
          );
          setRole(me.role);
        }
      } catch {
        // Not logged in, fine
      } finally {
        if (active) setIsLoading(false);
      }
    };

    initAuth();
    return () => {
      active = false;
    };
  }, []);

  const applySessionPayload = (res: any) => {
    setAccessToken(res.accessToken);
    setUser(res.user);
    setOrganization(res.organization);
    setOrganizations(
      Array.isArray(res.organizations)
        ? res.organizations
        : res.organization
        ? [{ ...res.organization, role: res.role || 'owner' }]
        : []
    );
    setRole(res.role || 'owner');
  };

  const login = async (data: { email: string; password: string; orgId?: string }): Promise<LoginFlowOutcome> => {
    const res = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    if (res.requiresOrgSelection) {
      return {
        requiresOrgSelection: true,
        selectionToken: res.selectionToken,
        organizations: res.organizations || [],
      };
    }
    applySessionPayload(res);
    return { requiresOrgSelection: false };
  };

  const selectOrg = async (selectionToken: string, orgId: string): Promise<void> => {
    const res = await apiRequest('/api/auth/select-org', {
      method: 'POST',
      body: JSON.stringify({ selectionToken, orgId }),
    });
    applySessionPayload(res);
  };

  const switchOrg = async (orgId: string): Promise<void> => {
    const res = await apiRequest('/api/auth/switch-org', {
      method: 'POST',
      body: JSON.stringify({ orgId }),
    });
    applySessionPayload(res);
  };

  const signup = async (data: any) => {
    const res = await apiRequest('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    applySessionPayload(res);
  };

  const logout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    } finally {
      setAccessToken(null);
      setUser(null);
      setOrganization(null);
      setOrganizations([]);
      setRole(null);
      window.location.href = '/login';
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        organization,
        organizations,
        role,
        isAuthenticated: !!user,
        isLoading,
        login,
        selectOrg,
        switchOrg,
        signup,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
