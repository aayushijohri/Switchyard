import dotenv from 'dotenv';
import { SwitchyardClient } from '@switchyard/sdk-node';
import { createDemoApp } from './app.js';

dotenv.config();

const PORT = process.env.DEMO_PORT || 3001;
const sdkKey = process.env.SWITCHYARD_SERVER_KEY?.trim() || '';
const baseUrl = process.env.SWITCHYARD_BASE_URL || 'http://localhost:4000';

let client: SwitchyardClient | null = null;

if (sdkKey) {
  client = new SwitchyardClient({
    apiKey: sdkKey,
    baseUrl,
    pollIntervalMs: 5000,
    analytics: { enabled: true, flushIntervalMs: 10000 },
    onError: (err) => console.warn('[Demo Store SDK Warning]:', err.message),
  });

  client.waitForReady({ timeoutMs: 2000 }).then((ready) => {
    console.log(`[Demo Store] Switchyard SDK Ready: ${ready}`);
  });
} else {
  console.warn('[Demo Store] SWITCHYARD_SERVER_KEY is not set; running with safe code defaults.');
}

const app = createDemoApp(client, Boolean(sdkKey));

app.listen(PORT, () => {
  console.log(`[Demo Store] Parcel & Co. running at http://localhost:${PORT}`);
});
