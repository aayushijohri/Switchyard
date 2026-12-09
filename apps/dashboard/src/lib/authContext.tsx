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

export interface AuthContextType {
  user: User | null;
  organization: Organization | null;
  role: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (data: any) => Promise<void>;
  signup: (data: any) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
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

  const login = async (data: any) => {
    const res = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    setAccessToken(res.accessToken);
    setUser(res.user);
    setOrganization(res.organization);
    setRole(res.role);
  };

  const signup = async (data: any) => {
    const res = await apiRequest('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    setAccessToken(res.accessToken);
    setUser(res.user);
    setOrganization(res.organization);
    setRole(res.role || 'owner');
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
      setRole(null);
      window.location.href = '/login';
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        organization,
        role,
        isAuthenticated: !!user,
        isLoading,
        login,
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
