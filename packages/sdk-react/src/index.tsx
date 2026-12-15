import React, { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  canonicalContextKey,
  EvaluatedFlagEntry,
  SwitchyardBrowserSession,
  SwitchyardSessionState,
} from './session.js';

export { canonicalContextKey, SwitchyardBrowserSession };
export type { EvaluatedFlagEntry, SwitchyardSessionState };

export interface SwitchyardContextValue {
  isReady: boolean;
  isLoading: boolean;
  isStale: boolean;
  error: Error | null;
  version: number | null;
  flags: Record<string, EvaluatedFlagEntry>;
  clientKey: string;
  baseUrl: string;
  refresh: () => Promise<void>;
}

const SwitchyardContext = createContext<SwitchyardContextValue | null>(null);

export interface SwitchyardProviderProps {
  clientKey: string;
  baseUrl?: string;
  context?: Record<string, unknown>;
  pollIntervalMs?: number;
  requestTimeoutMs?: number;
  children: React.ReactNode;
}

export const SwitchyardProvider: React.FC<SwitchyardProviderProps> = ({
  clientKey,
  baseUrl = 'http://localhost:4000',
  context = {},
  pollIntervalMs = 30000,
  requestTimeoutMs = 5000,
  children,
}) => {
  const latestOptionsRef = useRef({
    clientKey,
    baseUrl,
    context,
    pollIntervalMs,
    requestTimeoutMs,
  });
  latestOptionsRef.current = {
    clientKey,
    baseUrl,
    context,
    pollIntervalMs,
    requestTimeoutMs,
  };

  const sessionRef = useRef<SwitchyardBrowserSession | null>(null);
  if (!sessionRef.current || sessionRef.current.isDestroyed()) {
    sessionRef.current = new SwitchyardBrowserSession({
      clientKey,
      baseUrl,
      context,
      pollIntervalMs,
      requestTimeoutMs,
    });
  }
  const session = sessionRef.current;

  const state = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const contextKey = canonicalContextKey(context);
  const [, forceSessionRebind] = useState(0);

  useEffect(() => {
    // Under React StrictMode (mount -> simulated unmount destroy() -> remount),
    // never reuse a destroyed session instance: create a fresh session and rebind subscription.
    if (!sessionRef.current || sessionRef.current.isDestroyed()) {
      sessionRef.current = new SwitchyardBrowserSession(latestOptionsRef.current);
      forceSessionRebind((n) => n + 1);
    }
    const active = sessionRef.current;
    active.start();
    return () => {
      active.destroy();
    };
  }, []);

  useEffect(() => {
    const active = sessionRef.current;
    if (!active || active.isDestroyed()) return;
    active.updateConfig({
      clientKey,
      baseUrl,
      context,
      pollIntervalMs,
      requestTimeoutMs,
    });
  }, [clientKey, baseUrl, contextKey, pollIntervalMs, requestTimeoutMs]);

  const value = useMemo<SwitchyardContextValue>(
    () => ({
      isReady: state.isReady,
      isLoading: state.isLoading,
      isStale: state.isStale,
      error: state.error,
      version: state.version,
      flags: state.flags,
      clientKey,
      baseUrl,
      refresh: () => session.refresh(),
    }),
    [state, clientKey, baseUrl, session]
  );

  return <SwitchyardContext.Provider value={value}>{children}</SwitchyardContext.Provider>;
};

export function useSwitchyard(): SwitchyardContextValue {
  const ctx = useContext(SwitchyardContext);
  if (!ctx) {
    throw new Error('useSwitchyard must be used within a SwitchyardProvider');
  }
  return ctx;
}

export function useFlag<T = boolean>(flagKey: string, defaultValue: T): T {
  const ctx = useContext(SwitchyardContext);
  if (!ctx || !ctx.isReady || !(flagKey in ctx.flags)) {
    return defaultValue;
  }
  const flagEntry = ctx.flags[flagKey];
  if (!flagEntry || flagEntry.value === undefined) {
    return defaultValue;
  }
  return flagEntry.value as T;
}

export function useFlagDetail<T = unknown>(
  flagKey: string,
  defaultValue: T
): { value: T; variant: string; reason: unknown; isReady: boolean; isLoading: boolean; isStale: boolean } {
  const ctx = useSwitchyard();
  const entry = ctx.isReady ? ctx.flags[flagKey] : undefined;
  const value = entry && entry.value !== undefined ? (entry.value as T) : defaultValue;

  return {
    value,
    variant: entry?.variant ?? '',
    reason: entry?.reason ?? { kind: 'ERROR', error: ctx.isReady ? 'FLAG_NOT_FOUND' : 'NOT_READY' },
    isReady: ctx.isReady,
    isLoading: ctx.isLoading,
    isStale: ctx.isStale,
  };
}
