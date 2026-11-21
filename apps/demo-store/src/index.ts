import express, { Request, Response } from 'express';
import dotenv from 'dotenv';
import { SwitchyardClient } from '@switchyard/sdk-node';

dotenv.config();

const app = express();
const PORT = process.env.DEMO_PORT || 3001;

const sdkKey = process.env.SWITCHYARD_SERVER_KEY || 'sy_srv_demo1234567890abcdefghijklmnopqrstuvwxyz';
const baseUrl = process.env.SWITCHYARD_BASE_URL || 'http://localhost:4000';

const client = new SwitchyardClient({
  apiKey: sdkKey,
  baseUrl,
  pollIntervalMs: 5000,
  onError: (err) => console.warn('[Demo Store SDK Warning]:', err.message),
});

// Initialize SDK client
client.waitForReady({ timeoutMs: 2000 }).then((ready) => {
  console.log(`[Demo Store] Switchyard SDK Ready: ${ready}`);
});

app.use(express.urlencoded({ extended: true }));
app.use(express.json());

app.get('/', (req: Request, res: Response) => {
  const userId = (req.query.user as string) || 'customer-101';
  const userPlan = (req.query.plan as string) || 'free';
  const userCountry = (req.query.country as string) || 'US';
  const userEmail = (req.query.email as string) || `${userId}@example.com`;

  const context = {
    key: userId,
    plan: userPlan,
    country: userCountry,
    email: userEmail,
  };

  // Evaluate flags locally with SwitchyardClient
  const checkoutEvaluation = client.evaluate('new-checkout', context, false);
  const isNewCheckout = checkoutEvaluation.value === true;
  const bannerText = client.getValue(
    'checkout-banner',
    context,
    'Standard seasonal sale: Free delivery on orders over $50!'
  );
  const cartLimit = client.getValue('max-cart-items', context, 10);
  const shippingOptions = client.getValue('shipping-options', context, [
    { name: 'Standard Shipping', eta: '3-5 business days', price: '$4.99' },
    { name: 'Express Courier', eta: '1-2 business days', price: '$14.99' },
  ]);

  // Simulation: Evaluate for 100 random customers to demonstrate percentage rollout
  let newCheckoutCount = 0;
  for (let i = 1; i <= 100; i++) {
    const simCtx = { key: `sim-user-${i}`, plan: 'free', country: 'US' };
    if (client.isEnabled('new-checkout', simCtx, false)) {
      newCheckoutCount++;
    }
  }

  const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Parcel & Co. — Switchyard Live Demo</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    body { background-color: #0b0c0e; color: #eceef2; font-family: ui-sans-serif, system-ui, sans-serif; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
  </style>
</head>
<body class="min-h-screen p-6 max-w-5xl mx-auto">
  <!-- Header Bar -->
  <header class="flex items-center justify-between border-b border-[#23272e] pb-4 mb-6">
    <div class="flex items-center gap-3">
      <div class="w-8 h-8 rounded bg-cyan-500/20 border border-cyan-500/40 flex items-center justify-center font-bold text-cyan-400">P</div>
      <div>
        <h1 class="text-xl font-semibold">Parcel & Co. Store</h1>
        <p class="text-xs text-neutral-400">Demonstrating Switchyard Remote Configuration & Feature Flags</p>
      </div>
    </div>
    <div class="flex items-center gap-3">
      <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
        <span class="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span> Local SDK Active
      </span>
      <a href="http://localhost:5173" target="_blank" class="text-xs bg-[#171a1f] hover:bg-[#23272e] border border-[#23272e] text-neutral-200 px-3 py-1.5 rounded transition">Open Switchyard</a>
    </div>
  </header>

  <!-- Dynamic Banner Flag -->
  <div class="bg-cyan-950/40 border border-cyan-800/40 rounded-lg p-3 text-cyan-200 text-sm mb-6 flex items-center justify-between">
    <div class="flex items-center gap-2">
      <span class="text-xs font-mono bg-cyan-900/60 text-cyan-300 px-1.5 py-0.5 rounded">checkout-banner</span>
      <span>${bannerText}</span>
    </div>
    <span class="text-xs text-neutral-400">cart limit: <strong class="text-neutral-200">${cartLimit} items</strong></span>
  </div>

  <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
    <!-- Main Checkout Experience -->
    <div class="md:col-span-2 space-y-6">
      <div class="bg-[#111316] border border-[#23272e] rounded-xl p-6">
        <div class="flex items-center justify-between mb-4">
          <h2 class="text-lg font-medium">Checkout Flow</h2>
          <span class="text-xs mono px-2 py-0.5 rounded ${isNewCheckout ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30' : 'bg-neutral-800 text-neutral-400'}">
            new-checkout: ${isNewCheckout ? 'true' : 'false'}
          </span>
        </div>

        ${
          isNewCheckout
            ? `
          <!-- New 1-Click Checkout Experience -->
          <div class="border border-cyan-500/40 bg-gradient-to-b from-cyan-950/20 to-transparent rounded-lg p-6 text-center space-y-4">
            <div class="inline-flex items-center justify-center w-12 h-12 rounded-full bg-cyan-500/20 text-cyan-400 text-2xl mb-1">⚡</div>
            <h3 class="text-xl font-bold text-white">Express 1-Click Checkout</h3>
            <p class="text-sm text-neutral-300 max-w-md mx-auto">
              You are experiencing the high-speed checkout flow enabled via Switchyard targeting rules and rollouts.
            </p>
            <div class="pt-2">
              <button class="bg-cyan-500 hover:bg-cyan-400 text-black font-semibold px-6 py-2.5 rounded-lg shadow-lg shadow-cyan-500/20 transition">
                Complete Purchase with Express Pay ($129.00)
              </button>
            </div>
          </div>
        `
            : `
          <!-- Old Multi-Step Legacy Checkout -->
          <div class="border border-neutral-800 rounded-lg p-6 space-y-4 text-neutral-400">
            <h3 class="text-md font-semibold text-neutral-200">Standard Multi-Step Checkout</h3>
            <p class="text-xs">Step 1 of 4: Billing Address & Payment Information verification.</p>
            <div class="space-y-3">
              <input type="text" placeholder="Cardholder Name" class="w-full bg-[#171a1f] border border-[#23272e] px-3 py-2 rounded text-sm text-neutral-200" disabled />
              <input type="text" placeholder="Card Number •••• •••• •••• 4242" class="w-full bg-[#171a1f] border border-[#23272e] px-3 py-2 rounded text-sm text-neutral-200" disabled />
            </div>
            <button class="bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-sm font-medium px-4 py-2 rounded transition">
              Proceed to Shipping Step
            </button>
          </div>
        `
        }

        <!-- Shipping Options JSON Config Flag -->
        <div class="mt-6 pt-6 border-t border-[#23272e]">
          <div class="flex items-center justify-between mb-3">
            <h4 class="text-sm font-medium text-neutral-300">Available Shipping Options</h4>
            <span class="text-xs mono text-neutral-500">shipping-options (JSON)</span>
          </div>
          <div class="space-y-2">
            ${(Array.isArray(shippingOptions) ? shippingOptions : [])
              .map(
                (opt: any) => `
              <div class="flex items-center justify-between bg-[#171a1f] border border-[#23272e] px-3 py-2 rounded text-xs">
                <span class="font-medium text-neutral-200">${opt.name || opt.method || 'Standard'}</span>
                <span class="text-neutral-400">${opt.eta || '3-5 days'}</span>
                <span class="font-mono text-cyan-400">${opt.price || '$0.00'}</span>
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      </div>
    </div>

    <!-- Right Side: User Simulator & Hashing Inspection -->
    <div class="space-y-6">
      <!-- Active Evaluation Context -->
      <div class="bg-[#111316] border border-[#23272e] rounded-xl p-5 space-y-4">
        <h3 class="text-sm font-semibold text-neutral-200">Current Evaluation Context</h3>
        <form method="GET" class="space-y-3">
          <div>
            <label class="text-xs text-neutral-400 block mb-1">User Identifier (key)</label>
            <input type="text" name="user" value="${userId}" class="w-full bg-[#171a1f] border border-[#23272e] px-3 py-1.5 rounded text-sm text-neutral-200 font-mono" />
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="text-xs text-neutral-400 block mb-1">Plan</label>
              <select name="plan" class="w-full bg-[#171a1f] border border-[#23272e] px-2 py-1.5 rounded text-xs text-neutral-200">
                <option value="free" ${userPlan === 'free' ? 'selected' : ''}>free</option>
                <option value="pro" ${userPlan === 'pro' ? 'selected' : ''}>pro</option>
                <option value="enterprise" ${userPlan === 'enterprise' ? 'selected' : ''}>enterprise</option>
              </select>
            </div>
            <div>
              <label class="text-xs text-neutral-400 block mb-1">Country</label>
              <input type="text" name="country" value="${userCountry}" class="w-full bg-[#171a1f] border border-[#23272e] px-2 py-1.5 rounded text-xs text-neutral-200 font-mono" />
            </div>
          </div>
          <div>
            <label class="text-xs text-neutral-400 block mb-1">Email</label>
            <input type="text" name="email" value="${userEmail}" class="w-full bg-[#171a1f] border border-[#23272e] px-2 py-1.5 rounded text-xs text-neutral-200 font-mono" />
          </div>
          <button type="submit" class="w-full bg-cyan-600 hover:bg-cyan-500 text-white font-medium text-xs py-2 rounded transition">
            Evaluate with New Context
          </button>
        </form>

        <div class="bg-[#171a1f] p-3 rounded border border-[#23272e] text-xs font-mono space-y-1">
          <div class="text-neutral-400">Reason: <span class="text-cyan-300">${checkoutEvaluation.reason.kind} ${checkoutEvaluation.reason.ruleId ? '(' + checkoutEvaluation.reason.ruleId + ')' : ''}</span></div>
          <div class="text-neutral-400">Variant: <span class="text-cyan-300">${checkoutEvaluation.variant}</span></div>
        </div>
      </div>

      <!-- Percentage Rollout Simulator -->
      <div class="bg-[#111316] border border-[#23272e] rounded-xl p-5 space-y-3">
        <h3 class="text-sm font-semibold text-neutral-200">Rollout Distribution Test</h3>
        <p class="text-xs text-neutral-400">Evaluates 100 simulated visitors locally via deterministic hashing to verify cohort split.</p>
        
        <div class="space-y-1.5 pt-2">
          <div class="flex justify-between text-xs mono">
            <span class="text-cyan-400">New Checkout: ${newCheckoutCount}%</span>
            <span class="text-neutral-400">Standard: ${100 - newCheckoutCount}%</span>
          </div>
          <div class="h-3 w-full bg-neutral-800 rounded-full overflow-hidden flex">
            <div class="bg-cyan-500 h-full transition-all duration-500" style="width: ${newCheckoutCount}%"></div>
            <div class="bg-neutral-700 h-full transition-all duration-500" style="width: ${100 - newCheckoutCount}%"></div>
          </div>
        </div>
        <p class="text-[11px] text-neutral-500 pt-1">
          Changing flag rollout in Switchyard dashboard instantly updates this split without app redeployment.
        </p>
      </div>
    </div>
  </div>
</body>
</html>
  `;

  res.send(html);
});

app.listen(PORT, () => {
  console.log(`[Demo Store] Parcel & Co. running at http://localhost:${PORT}`);
});
