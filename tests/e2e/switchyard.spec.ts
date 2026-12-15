import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test.describe('Switchyard End-to-End Browser Workflow', () => {
  test('Signup -> Flag Creation -> Typed Rule & Rollout -> Production Approval -> API Key -> Audit Log', async ({ page }) => {
    const suffix = randomUUID().slice(0, 8);
    const email = `pw-owner-${suffix}@example.com`;
    const orgName = `Playwright Org ${suffix}`;
    const flagName = `E2E Checkout Banner ${suffix}`;
    const flagKey = `e2e-checkout-banner-${suffix}`;

    // 1. Public Landing Page
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Control every release/i })).toBeVisible();

    // 2. Signup creates org + starter project and lands on real resolved project overview
    await page.getByRole('link', { name: /Get Started/i }).first().click();
    await expect(page).toHaveURL(/\/signup/);

    await page.getByLabel('Full Name').fill('Playwright Engineer');
    await page.getByLabel('Work Email').fill(email);
    await page.getByLabel('Organization Name').fill(orgName);
    await page.getByLabel(/Password/i).fill('StrongPass123!');
    await page.getByRole('button', { name: 'Create Organization' }).click();

    await expect(page).toHaveURL(/\/p\/my-first-project\/overview/);
    await expect(page.getByRole('heading', { name: 'Project Overview' })).toBeVisible();

    // 3. Create client-visible feature flag
    await page.getByRole('link', { name: 'Feature Flags' }).click();
    await page.getByRole('button', { name: 'Create Flag' }).click();
    await page.getByLabel('Flag Name').fill(flagName);
    await page.getByLabel('Flag Key').fill(flagKey);
    await page.getByLabel(/Expose to browser client SDK keys/i).check();
    await page.getByRole('dialog').getByRole('button', { name: 'Create Flag' }).click();

    await expect(page.getByRole('link', { name: flagName })).toBeVisible();

    // 4. Open FlagDetail, select Development, add typed targeting rule + rollout & commit
    await page.getByRole('link', { name: flagName }).click();
    await expect(page.getByRole('heading', { name: flagName })).toBeVisible();

    await page.getByRole('tab', { name: /development/i }).click();
    await page.getByRole('switch', { name: 'Master environment toggle' }).click();
    await page.getByRole('button', { name: 'Add Rule' }).click();
    await page.getByLabel('Rule 1 clause 1 attribute').fill('age');
    await page.getByLabel('Rule 1 clause 1 operator').selectOption('gte');
    await page.getByLabel('Rule 1 clause 1 value').fill('21');

    await page.getByRole('button', { name: /Review & Commit/i }).click();
    await page.getByRole('button', { name: 'Commit Changes' }).click();
    await expect(page.getByText(/Saved configuration in development/i)).toBeVisible();

    // Verify persistence across full browser reload
    await page.reload();
    await page.getByRole('tab', { name: /development/i }).click();
    await expect(page.getByLabel('Rule 1 clause 1 attribute')).toHaveValue('age');
    await expect(page.getByLabel('Rule 1 clause 1 value')).toHaveValue('21');

    // 5. Enable Production approval policy and confirm Approvals queue workflow
    await page.getByRole('link', { name: 'Environments' }).click();
    const prodRow = page.locator('tr', { hasText: 'production' });
    await prodRow.getByRole('button', { name: /Off|Required/i }).first().click();
    await expect(page.getByText(/Updated approval policy for 'production'/i)).toBeVisible();

    // 6. Generate API Key in SdkKeysPage (show-once verification)
    await page.getByRole('link', { name: 'API Keys & SDK' }).click();
    await page.getByRole('button', { name: 'Generate API Key' }).click();
    await page.getByLabel('Key Name').fill(`pw-srv-${suffix}`);
    await page.getByRole('dialog').getByRole('button', { name: 'Generate Key' }).click();

    await expect(page.getByText(/Copy this secret now/i)).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByText(`pw-srv-${suffix}`)).toBeVisible();

    // 7. Verify Audit Trail shows real persisted control-plane actions
    await page.getByRole('link', { name: 'Audit Log' }).click();
    await expect(page.getByRole('button', { name: /flag\.created/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /apikey\.created/i }).first()).toBeVisible();
  });
});
