# @switchyard/sdk-react

React 18+ provider and hooks for client-safe remote feature flag evaluation with Switchyard.

> Only use publishable **client SDK keys** (`sy_cli_*`) in browser code. Client keys evaluate server-side via `POST /sdk/v1/evaluate` and only expose flags marked `clientVisible = true`.

## Installation

```bash
npm install @switchyard/sdk-react
```

## Quick Start

```tsx
import { SwitchyardProvider, useFlag, useFlagValue, useSwitchyard } from '@switchyard/sdk-react';

function CheckoutBanner() {
  const isNewCheckout = useFlag('new-checkout', false);
  const bannerCopy = useFlagValue('promo-banner', 'Standard Shipping');
  const { isReady, isStale, error, refresh } = useSwitchyard();

  return (
    <div>
      {isStale && <span>Serving last known configuration</span>}
      {error && <button onClick={() => refresh()}>Retry Sync</button>}
      <p>{isNewCheckout ? 'New Checkout' : 'Legacy Checkout'}: {bannerCopy}</p>
    </div>
  );
}

export function App({ userId }: { userId: string }) {
  return (
    <SwitchyardProvider
      clientKey={import.meta.env.VITE_SWITCHYARD_CLIENT_KEY}
      baseUrl={import.meta.env.VITE_SWITCHYARD_API_URL || 'http://localhost:4000'}
      context={{ key: userId }}
      pollIntervalMs={30_000}
    >
      <CheckoutBanner />
    </SwitchyardProvider>
  );
}
```

## Features

- React 18 `StrictMode` safe session lifecycle (never reuses destroyed sessions)
- Immediate flag reset and in-flight request abort when `clientKey` or `context` changes (prevents leaking previous-user values)
- Bounded exponential backoff on transient evaluation errors, resetting upon recovery
- Explicit `isReady`, `isLoading`, `isStale`, `error`, `version`, and `refresh()` controls
