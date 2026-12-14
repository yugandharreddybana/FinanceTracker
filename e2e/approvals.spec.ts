import { test, expect } from '@playwright/test';
import { loginAsDemo } from './helpers/demo-session';

test.describe.configure({ mode: 'serial' });

async function openApprovals(page: Parameters<typeof loginAsDemo>[0]) {
  await page.goto('/app/approvals');
  await expect(page.getByTestId('page-approvals')).toBeVisible({ timeout: 30_000 });
}

async function createProposal(page: Parameters<typeof loginAsDemo>[0], title: string, note: string) {
  await page.getByTestId('proposal-title').fill(title);
  await page.getByTestId('proposal-note').fill(note);
  await page.getByTestId('create-approval').click();
  await expect(page.getByText('Proposal queued for approval')).toBeVisible({ timeout: 15_000 });
  const card = page.locator('[data-testid^="approval-"]').filter({ hasText: title }).first();
  await expect(card).toBeVisible({ timeout: 15_000 });
  return card;
}

test.describe('Approvals inbox', () => {
  test('fresh account starts with an empty inbox', async ({ page }) => {
    const email = `approvals-${Date.now()}@example.com`;
    await page.goto('/signup');
    await expect(page.getByTestId('page-signup')).toBeVisible({ timeout: 30_000 });
    await page.getByPlaceholder('Yugandhar Reddy').fill('Approvals Fresh');
    await page.getByPlaceholder('you@example.com').fill(email);
    await page.getByPlaceholder('Min 8 characters').fill('correct-horse-battery-staple');
    await page.getByPlaceholder('Confirm your password').fill('correct-horse-battery-staple');
    await page.getByRole('button', { name: /create account/i }).click();
    await page.waitForURL(/\/app\//, { timeout: 120_000 });

    await openApprovals(page);
    await expect(page.getByTestId('empty-approvals')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('No approvals')).toBeVisible();
    await expect(page.getByText('Nothing is applied to your accounts until you approve it.')).toBeVisible();
  });

  test('a real proposal leaves Pending and appears in Approved without touching transactions', async ({ page }) => {
    await loginAsDemo(page);
    await openApprovals(page);

    const title = `BUILD_EXECUTION approval ${Date.now()}`;
    const note = `approval note ${Date.now()}`;
    const card = await createProposal(page, title, note);

    await card.getByTestId(/^details-/).click();
    await expect(card.getByText(note)).toBeVisible();
    await expect(card.getByText('No calculation cited')).toBeVisible();
    await expect(card.getByText('Audit history')).toBeVisible();

    await card.getByTestId(/^approve-/).click();
    await expect(page.getByText('Proposal approved')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[data-testid^="approval-"]').filter({ hasText: title })).toHaveCount(0);

    await page.getByTestId('filter-APPROVED').click();
    await expect(page.locator('[data-testid^="approval-"]').filter({ hasText: title })).toBeVisible({ timeout: 15_000 });

    await page.goto('/app/transactions');
    await expect(page.getByText(note)).toHaveCount(0);
  });

  test('invalid edit JSON is rejected and a single-leaf edit reports one path', async ({ page }) => {
    await loginAsDemo(page);
    await openApprovals(page);

    const title = `BUILD_EXECUTION edit ${Date.now()}`;
    const card = await createProposal(page, title, 'original note');
    await card.getByTestId(/^edit-/).click();

    await page.getByTestId('edit-proposal-json').fill('{ not valid json');
    await expect(page.getByTestId('edit-error')).toContainText('That edit is not valid JSON');

    const replacement = JSON.stringify({ note: 'replacement note' }, null, 2);
    await page.getByTestId('edit-proposal-json').fill(replacement);
    await page.getByTestId('save-edit').click();
    await expect(page.getByText('Proposal edited and approved')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Edit approved. Computed diff:')).toBeVisible();
    await expect(page.locator('pre').filter({ hasText: '"after": "replacement note"' }).first()).toBeVisible();

    await page.getByTestId('filter-EDITED_APPROVED').click();
    await expect(page.locator('[data-testid^="approval-"]').filter({ hasText: title })).toBeVisible({ timeout: 15_000 });
  });

  test('a proposal can be rejected with a reason', async ({ page }) => {
    await loginAsDemo(page);
    await openApprovals(page);

    const title = `BUILD_EXECUTION reject ${Date.now()}`;
    const card = await createProposal(page, title, 'reject this note');
    await card.getByTestId(/^reject-/).click();
    await page.getByTestId('reject-reason').fill('Rejected during automated verification');
    await page.getByTestId('confirm-reject').click();
    await expect(page.getByText('Proposal rejected')).toBeVisible({ timeout: 15_000 });

    await page.getByTestId('filter-REJECTED').click();
    await expect(page.locator('[data-testid^="approval-"]').filter({ hasText: title })).toBeVisible({ timeout: 15_000 });
  });
});
