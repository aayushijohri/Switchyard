import React, { createContext, useContext, useEffect, useState, useMemo, useRef } from 'react';

export interface SwitchyardContextValue {
  isReady: boolean;
  flags: Record<string, { value: any; variant: string; reason: any }>;
  clientKey: string;
  baseUrl: string;
  refresh: () => Promise<void>;
}

const SwitchyardContext = createContext<SwitchyardContextValue | null>(null);

export interface SwitchyardProviderProps {
  clientKey: string;
  baseUrl?: string;
  context?: Record<string, unknown>;
  children: React.ReactNode;
}

export const SwitchyardProvider: React.FC<SwitchyardProviderProps> = ({
  clientKey,
  baseUrl = 'http://localhost:4000',
  context = {},
  children,
}) => {
  const [flags, setFlags] = useState<Record<string, { value: any; variant: string; reason: any }>>({});
  const [isReady, setIsReady] = useState(false);
  const contextStr = JSON.stringify(context);
  const contextRef = useRef(context);
  contextRef.current = context;

  const fetchEvaluations = async () => {
    try {
      const res = await fetch(`${baseUrl.replace(/\/$/, '')}/sdk/v1/evaluate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${clientKey}`,
        },
        body: JSON.stringify({
          context: contextRef.current,
        }),
      });

      if (!res.ok) return;

      const data = (await res.json()) as { flags?: Record<string, { value: any; variant: string; reason: any }> };
      if (data && data.flags) {
        setFlags(data.flags);
        setIsReady(true);
      }
    } catch {
      // Graceful fallback to cached or default
    }
  };

  useEffect(() => {
    fetchEvaluations();
    const interval = setInterval(fetchEvaluations, 30000);
    return () => clearInterval(interval);
  }, [clientKey, baseUrl, contextStr]);

  const value = useMemo(
    () => ({
      isReady,
      flags,
      clientKey,
      baseUrl,
      refresh: fetchEvaluations,
    }),
    [isReady, flags, clientKey, baseUrl]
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
  return flagEntry ? (flagEntry.value as T) : defaultValue;
}
