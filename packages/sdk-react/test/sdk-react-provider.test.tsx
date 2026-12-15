// @vitest-environment jsdom
import React, { StrictMode } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { SwitchyardProvider, useFlag, useSwitchyard } from '../src/index.js';

const FlagProbe: React.FC = () => {
  const { isReady } = useSwitchyard();
  const value = useFlag('strict-flag', 'fallback');
  return (
    <div data-testid="probe">
      {isReady ? 'ready' : 'loading'}:{value}
    </div>
  );
};

describe('SwitchyardProvider StrictMode DOM Lifecycle (Item F)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('Becomes ready under React.StrictMode mount/unmount/remount and switches user context safely', async () => {
    global.fetch = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body || '{}'));
      const key = body?.context?.key;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          version: 1,
          stale: false,
          flags: {
            'strict-flag': {
              value: key === 'user-a' ? 'variant-a' : 'variant-b',
              variant: key === 'user-a' ? 'a' : 'b',
              reason: { kind: 'TARGETING_MATCH' },
            },
          },
        }),
      } as Response;
    });

    const { rerender } = render(
      <StrictMode>
        <SwitchyardProvider
          clientKey="sy_cli_strict"
          baseUrl="http://localhost:4000"
          context={{ key: 'user-a' }}
          pollIntervalMs={60000}
        >
          <FlagProbe />
        </SwitchyardProvider>
      </StrictMode>
    );

    await waitFor(() => {
      expect(screen.getByTestId('probe').textContent).toBe('ready:variant-a');
    });

    // Switch user context -> must not leak 'variant-a' when 'user-b' finishes
    rerender(
      <StrictMode>
        <SwitchyardProvider
          clientKey="sy_cli_strict"
          baseUrl="http://localhost:4000"
          context={{ key: 'user-b' }}
          pollIntervalMs={60000}
        >
          <FlagProbe />
        </SwitchyardProvider>
      </StrictMode>
    );

    await waitFor(() => {
      expect(screen.getByTestId('probe').textContent).toBe('ready:variant-b');
    });
  });
});
