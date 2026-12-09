import express, { Express, Request, Response } from 'express';
import { EvaluationResult, EvaluationContext } from '@switchyard/eval-core';
import { SdkStatus } from '@switchyard/sdk-node';

export interface DemoFlagClient {
  isEnabled(flagKey: string, context?: EvaluationContext, defaultValue?: boolean): boolean;
  getValue<T = unknown>(flagKey: string, context?: EvaluationContext, defaultValue?: T): T;
  evaluate(flagKey: string, context?: EvaluationContext, defaultValue?: unknown): EvaluationResult;
  getStatus(): SdkStatus;
}

const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '/': '&#x2F;',
};

export function escapeHtml(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  return str.replace(/[&<>"'/]/g, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

export function createDemoApp(client: DemoFlagClient | null, sdkConfigured = true): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.urlencoded({ extended: true }));
  app.use(express.json());

  app.use((_req, res, next) => {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'self'"
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    next();
  });

  const safeEval = (flagKey: string, context: EvaluationContext, defaultValue: unknown): EvaluationResult => {
    if (!client) {
      return {
        variant: '',
        value: defaultValue,
        reason: { kind: 'ERROR', error: 'NOT_READY' },
      };
    }
    return client.evaluate(flagKey, context, defaultValue);
  };

  const safeValue = <T>(flagKey: string, context: EvaluationContext, defaultValue: T): T => {
    if (!client) return defaultValue;
    return client.getValue(flagKey, context, defaultValue);
  };

  const safeEnabled = (flagKey: string, context: EvaluationContext, defaultValue: boolean): boolean => {
    if (!client) return defaultValue;
    return client.isEnabled(flagKey, context, defaultValue);
  };

  const renderPage = (req: Request, simulationNotice?: string): string => {
    const userId = typeof req.query.user === 'string' && req.query.user.trim() ? req.query.user.slice(0, 80) : 'customer-101';
    const userPlanRaw = typeof req.query.plan === 'string' ? req.query.plan : 'free';
    const userPlan = ['free', 'pro', 'enterprise'].includes(userPlanRaw) ? userPlanRaw : 'free';
    const userCountry = typeof req.query.country === 'string' && req.query.country.trim() ? req.query.country.slice(0, 16) : 'US';
    const userEmail =
      typeof req.query.email === 'string' && req.query.email.trim()
        ? req.query.email.slice(0, 120)
        : `${userId}@example.com`;

    const context: EvaluationContext = {
      key: userId,
      plan: userPlan,
      country: userCountry,
      email: userEmail,
    };

    const checkoutEvaluation = safeEval('new-checkout', context, false);
    const isNewCheckout = checkoutEvaluation.value === true;
    const bannerText = safeValue(
      'checkout-banner',
      context,
      'Standard seasonal sale: Free delivery on orders over $50!'
    );
    const cartLimit = safeValue('max-cart-items', context, 10);
    const shippingOptions = safeValue('shipping-options', context, [
      { name: 'Standard Shipping', eta: '3-5 business days', price: '$4.99' },
      { name: 'Express Courier', eta: '1-2 business days', price: '$14.99' },
    ]);

    let newCheckoutCount = 0;
    for (let i = 1; i <= 100; i++) {
      const simCtx = { key: `sim-user-${i}`, plan: 'free', country: 'US' };
      if (safeEnabled('new-checkout', simCtx, false)) {
        newCheckoutCount++;
      }
    }

    const status: SdkStatus = client
      ? client.getStatus()
      : { isReady: false, isStale: false, version: 0, lastSyncAt: null, lastError: null };

    let statusBadgeClass = 'badge-error';
    let statusLabel = 'SDK Unavailable — Using Code Defaults';
    if (!sdkConfigured) {
      statusBadgeClass = 'badge-warn';
      statusLabel = 'SDK Key Not Configured — Using Code Defaults';
    } else if (status.isReady && !status.isStale) {
      statusBadgeClass = 'badge-ok';
      statusLabel = `Local SDK Connected (v${status.version})`;
    } else if (status.isReady && status.isStale) {
      statusBadgeClass = 'badge-warn';
      statusLabel = `Local SDK Stale Fallback (v${status.version})`;
    }

    const shippingRowsHtml = (Array.isArray(shippingOptions) ? shippingOptions : [])
      .map((opt: any) => {
        const name = escapeHtml(opt?.name || opt?.method || 'Standard');
        const eta = escapeHtml(opt?.eta || '3-5 days');
        const price = escapeHtml(opt?.price || '$0.00');
        return `
          <div class="shipping-row">
            <span class="shipping-name">${name}</span>
            <span class="shipping-eta">${eta}</span>
            <span class="shipping-price">${price}</span>
          </div>`;
      })
      .join('');

    const reasonText = escapeHtml(
      `${checkoutEvaluation.reason.kind}${checkoutEvaluation.reason.ruleId ? ` (${checkoutEvaluation.reason.ruleId})` : ''}${checkoutEvaluation.reason.error ? ` [${checkoutEvaluation.reason.error}]` : ''}`
    );

    const dashboardUrl = escapeHtml(process.env.SWITCHYARD_DASHBOARD_URL || 'http://localhost:5173');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Parcel &amp; Co. — Switchyard Demo Simulation</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body { margin: 0; padding: 24px; background: #0b0c0e; color: #eceef2; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; }
    .container { max-width: 1024px; margin: 0 auto; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
    header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; border-bottom: 1px solid #23272e; padding-bottom: 16px; margin-bottom: 20px; }
    .brand { display: flex; align-items: center; gap: 12px; }
    .logo { width: 34px; height: 34px; border-radius: 6px; background: rgba(6, 182, 212, 0.16); border: 1px solid rgba(6, 182, 212, 0.4); color: #22d3ee; font-weight: 700; display: flex; align-items: center; justify-content: center; }
    h1 { margin: 0; font-size: 18px; font-weight: 600; }
    .subtitle { margin: 2px 0 0; font-size: 12px; color: #9ca3af; }
    .header-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .badge { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; font-size: 12px; border: 1px solid; }
    .badge-ok { background: rgba(16, 185, 129, 0.12); color: #34d399; border-color: rgba(16, 185, 129, 0.3); }
    .badge-warn { background: rgba(245, 158, 11, 0.12); color: #fbbf24; border-color: rgba(245, 158, 11, 0.3); }
    .badge-error { background: rgba(239, 68, 68, 0.12); color: #f87171; border-color: rgba(239, 68, 68, 0.3); }
    .btn-link { font-size: 12px; background: #171a1f; border: 1px solid #23272e; color: #e5e7eb; padding: 6px 12px; border-radius: 6px; text-decoration: none; }
    .banner { background: rgba(8, 51, 68, 0.45); border: 1px solid rgba(21, 94, 117, 0.5); border-radius: 8px; padding: 12px 14px; color: #a5f3fc; font-size: 13px; margin-bottom: 20px; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; }
    .tag { font-size: 11px; background: rgba(22, 78, 99, 0.7); color: #67e8f9; padding: 2px 6px; border-radius: 4px; margin-right: 8px; }
    .notice { background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.3); color: #6ee7b7; border-radius: 8px; padding: 10px 14px; font-size: 13px; margin-bottom: 18px; }
    .grid { display: grid; grid-template-columns: 2fr 1fr; gap: 20px; }
    @media (max-width: 768px) { .grid { grid-template-columns: 1fr; } }
    .card { background: #111316; border: 1px solid #23272e; border-radius: 10px; padding: 20px; margin-bottom: 20px; }
    .card-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; }
    .card-title { margin: 0; font-size: 16px; font-weight: 600; }
    .pill-true { background: rgba(6, 182, 212, 0.16); color: #67e8f9; border: 1px solid rgba(6, 182, 212, 0.35); padding: 2px 8px; border-radius: 4px; font-size: 12px; }
    .pill-false { background: #1f2937; color: #9ca3af; padding: 2px 8px; border-radius: 4px; font-size: 12px; }
    .checkout-express { border: 1px solid rgba(6, 182, 212, 0.4); border-radius: 8px; padding: 20px; text-align: center; background: rgba(8, 51, 68, 0.16); }
    .checkout-legacy { border: 1px solid #262626; border-radius: 8px; padding: 20px; color: #9ca3af; }
    .sim-label { display: inline-block; font-size: 11px; color: #fbbf24; background: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.25); padding: 2px 8px; border-radius: 999px; margin-bottom: 10px; }
    .btn-primary { background: #06b6d4; color: #000; font-weight: 600; border: none; padding: 10px 18px; border-radius: 8px; cursor: pointer; font-size: 13px; }
    .btn-secondary { background: #262626; color: #e5e7eb; font-weight: 500; border: 1px solid #374151; padding: 8px 14px; border-radius: 6px; cursor: pointer; font-size: 13px; }
    .shipping-row { display: flex; justify-content: space-between; align-items: center; background: #171a1f; border: 1px solid #23272e; padding: 8px 12px; border-radius: 6px; font-size: 12px; margin-top: 8px; }
    .shipping-name { font-weight: 500; color: #e5e7eb; }
    .shipping-eta { color: #9ca3af; }
    .shipping-price { color: #22d3ee; }
    label { display: block; font-size: 12px; color: #9ca3af; margin-bottom: 4px; }
    input, select { width: 100%; background: #171a1f; border: 1px solid #23272e; padding: 7px 10px; border-radius: 6px; color: #eceef2; font-size: 12px; margin-bottom: 10px; }
    .row-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .meta-box { background: #171a1f; border: 1px solid #23272e; padding: 10px; border-radius: 6px; font-size: 12px; margin-top: 12px; color: #9ca3af; }
    .bar-wrap { height: 10px; width: 100%; background: #1f2937; border-radius: 999px; overflow: hidden; display: flex; margin: 8px 0; }
    .bar-on { background: #06b6d4; height: 100%; }
    .bar-off { background: #374151; height: 100%; }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div class="brand">
        <div class="logo">P</div>
        <div>
          <h1>Parcel &amp; Co. Demo Store</h1>
          <p class="subtitle">Sandbox Demo Application for Switchyard Feature Flags (Simulated Checkout)</p>
        </div>
      </div>
      <div class="header-actions">
        <span class="badge ${statusBadgeClass} mono" data-testid="sdk-status-badge">${escapeHtml(statusLabel)}</span>
        <a href="${dashboardUrl}" target="_blank" rel="noreferrer" class="btn-link">Open Switchyard</a>
      </div>
    </header>

    ${simulationNotice ? `<div class="notice mono">${escapeHtml(simulationNotice)}</div>` : ''}

    <div class="banner">
      <div>
        <span class="tag mono">checkout-banner</span>
        <span>${escapeHtml(bannerText)}</span>
      </div>
      <span style="font-size:12px;color:#9ca3af;">cart limit: <strong style="color:#eceef2;">${escapeHtml(cartLimit)} items</strong></span>
    </div>

    <div class="grid">
      <div>
        <div class="card">
          <div class="card-head">
            <h2 class="card-title">Checkout Flow (Demo Simulation)</h2>
            <span class="mono ${isNewCheckout ? 'pill-true' : 'pill-false'}">
              new-checkout: ${isNewCheckout ? 'true' : 'false'}
            </span>
          </div>

          <form method="POST" action="/simulate-checkout">
            <input type="hidden" name="user" value="${escapeHtml(userId)}" />
            <input type="hidden" name="plan" value="${escapeHtml(userPlan)}" />
            <input type="hidden" name="country" value="${escapeHtml(userCountry)}" />
            <input type="hidden" name="email" value="${escapeHtml(userEmail)}" />
            <input type="hidden" name="flow" value="${isNewCheckout ? 'express' : 'standard'}" />
            ${
              isNewCheckout
                ? `
              <div class="checkout-express">
                <span class="sim-label mono">SIMULATED CHECKOUT — NO REAL PAYMENT</span>
                <h3 style="margin:4px 0 8px;color:#fff;">Express 1-Click Checkout</h3>
                <p style="font-size:13px;color:#d1d5db;margin:0 0 14px;">
                  Served via Switchyard targeting rules and deterministic rollout evaluation.
                </p>
                <button type="submit" class="btn-primary">Run Simulated Express Checkout ($129.00)</button>
              </div>`
                : `
              <div class="checkout-legacy">
                <span class="sim-label mono">SIMULATED CHECKOUT — NO REAL PAYMENT</span>
                <h3 style="margin:4px 0 8px;color:#e5e7eb;">Standard Multi-Step Checkout</h3>
                <p style="font-size:12px;margin:0 0 12px;">Default fallback checkout flow when <code>new-checkout</code> evaluates to false.</p>
                <button type="submit" class="btn-secondary">Run Simulated Standard Checkout</button>
              </div>`
            }
          </form>

          <div style="margin-top:20px;padding-top:16px;border-top:1px solid #23272e;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
              <strong style="font-size:13px;color:#d1d5db;">Available Shipping Options</strong>
              <span class="mono" style="font-size:11px;color:#6b7280;">shipping-options (JSON)</span>
            </div>
            ${shippingRowsHtml}
          </div>
        </div>
      </div>

      <div>
        <div class="card">
          <h3 style="margin:0 0 12px;font-size:14px;">Current Evaluation Context</h3>
          <form method="GET" action="/">
            <label>User Identifier (key)</label>
            <input type="text" name="user" value="${escapeHtml(userId)}" class="mono" />
            <div class="row-2">
              <div>
                <label>Plan</label>
                <select name="plan">
                  <option value="free" ${userPlan === 'free' ? 'selected' : ''}>free</option>
                  <option value="pro" ${userPlan === 'pro' ? 'selected' : ''}>pro</option>
                  <option value="enterprise" ${userPlan === 'enterprise' ? 'selected' : ''}>enterprise</option>
                </select>
              </div>
              <div>
                <label>Country</label>
                <input type="text" name="country" value="${escapeHtml(userCountry)}" class="mono" />
              </div>
            </div>
            <label>Email</label>
            <input type="text" name="email" value="${escapeHtml(userEmail)}" class="mono" />
            <button type="submit" class="btn-primary" style="width:100%;">Evaluate with New Context</button>
          </form>

          <div class="meta-box mono">
            <div>Reason: <span style="color:#67e8f9;">${reasonText}</span></div>
            <div>Variant: <span style="color:#67e8f9;">${escapeHtml(checkoutEvaluation.variant || 'default')}</span></div>
            <div>Ready: <span style="color:#e5e7eb;">${status.isReady}</span> | Stale: <span style="color:#e5e7eb;">${status.isStale}</span></div>
          </div>
        </div>

        <div class="card">
          <h3 style="margin:0 0 8px;font-size:14px;">Rollout Distribution Simulation</h3>
          <p style="font-size:12px;color:#9ca3af;margin:0 0 10px;">Evaluates 100 synthetic keys locally against current snapshot.</p>
          <div style="display:flex;justify-content:space-between;font-size:12px;" class="mono">
            <span style="color:#22d3ee;">New Checkout: ${newCheckoutCount}%</span>
            <span style="color:#9ca3af;">Standard: ${100 - newCheckoutCount}%</span>
          </div>
          <div class="bar-wrap">
            <div class="bar-on" style="width:${newCheckoutCount}%"></div>
            <div class="bar-off" style="width:${100 - newCheckoutCount}%"></div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
  };

  app.get('/', (req: Request, res: Response) => {
    res.status(200).type('html').send(renderPage(req));
  });

  app.post('/simulate-checkout', (req: Request, res: Response) => {
    const user = typeof req.body?.user === 'string' ? req.body.user.slice(0, 80) : 'customer-101';
    const flow = req.body?.flow === 'express' ? 'Express 1-Click Checkout' : 'Standard Multi-Step Checkout';
    const notice = `Simulated checkout completed for "${user}" using ${flow}. No order or charge was created.`;
    req.query.user = typeof req.body?.user === 'string' ? req.body.user : 'customer-101';
    req.query.plan = typeof req.body?.plan === 'string' ? req.body.plan : 'free';
    req.query.country = typeof req.body?.country === 'string' ? req.body.country : 'US';
    req.query.email = typeof req.body?.email === 'string' ? req.body.email : `${user}@example.com`;
    res.status(200).type('html').send(renderPage(req, notice));
  });

  return app;
}
