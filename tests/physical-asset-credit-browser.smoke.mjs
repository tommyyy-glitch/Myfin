import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

// Serve only app files. This test creates a fresh ledger with no network access beyond localhost.
const files = new Set(['index.html', 'cloud-auth.js', 'cloud-ui.js', 'browser-chrome.js']);
const root = new URL('../', import.meta.url);
const server = createServer((request, response) => {
  const file = new URL(request.url, 'http://localhost').pathname.slice(1) || 'index.html';
  if (!files.has(file)) return response.writeHead(404).end();
  const type = file.endsWith('.js') ? 'text/javascript' : 'text/html';
  response.writeHead(200, { 'Content-Type': type });
  response.end(readFileSync(new URL(file, root)));
});
const { chromium } = await import(process.env.MYFIN_PLAYWRIGHT_PATH || 'playwright');
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.MYFIN_BROWSER_EXECUTABLE,
});
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const context = await browser.newContext({
    viewport: { width: 393, height: 852 },
    isMobile: true,
    hasTouch: true,
    timezoneId: 'Asia/Hong_Kong',
    serviceWorkers: 'block',
  });
  await context.route('**/*', route =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
  );
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto(origin);
  await page.evaluate(() => {
    S = createAppState();
    S.automationPaused = true;
    S.fx = { ...DEFAULT_FX, updated: Date.now() };
    S.accounts = [
      { id: 'test-bank', kind: 'bank', label: 'Test bank', cur: 'HKD', opening: 500 },
      { id: 'test-custom-card', kind: 'credit', label: 'Orchid Rewards', cur: 'HKD', opening: 0 },
      { id: 'test-cash', kind: 'cash', label: 'Test cash', cur: 'HKD', opening: 20 },
    ];
    saveS({ skipCloud: true });
    renderHome();
  });

  const tab = index => page.locator('.bottom-nav .tab-btn').nth(index);
  const assetModal = page.locator('#m-physical');
  const addAsset = async (name, account, { cost, market, funding = 'purchase' }) => {
    await page.locator('#sec-physical button[onclick="openPhysicalAssetModal()"]').click();
    await page.locator('#fa-name').fill(name);
    await page.locator('#fa-funding-mode').selectOption(funding);
    await page.locator('#fa-acct').selectOption(account);
    if (cost != null) await page.locator('#fa-cost').fill(String(cost));
    if (market != null) await page.locator('#fa-market').fill(String(market));
    await page.locator('#fa-save-btn').click();
  };
  const ledger = () => page.evaluate(() => {
    const { fixedAsset, assets, debt, netWorth } = balanceSheetBreakdown();
    return {
      card: acctCash('test-custom-card'),
      bank: acctCash('test-bank'),
      cash: acctCash('test-cash'),
      fixedAsset, assets, debt, netWorth,
      assetCount: S.physicalAssets.length,
      transactionCount: S.txns.length,
    };
  });
  const initial = {
    card: 0, bank: 500, cash: 20, fixedAsset: 0, assets: 520, debt: 0, netWorth: 520,
    assetCount: 0, transactionCount: 0,
  };
  assert.deepEqual(await ledger(), initial);
  await tab(2).click();

  await addAsset('Synthetic laptop', 'test-custom-card', { cost: 100 });
  const purchased = {
    ...initial, card: -100, fixedAsset: 100, assets: 620, debt: 100, assetCount: 1,
  };
  assert.deepEqual(await ledger(), purchased, 'a zero-balance credit card funds the purchase once');
  await assetModal.waitFor({ state: 'hidden' });
  await page.reload();
  assert.deepEqual(await ledger(), purchased, 'the purchase and card debt survive reload');

  await tab(2).click();
  await page.locator('#physical-list button[onclick^="openPhysicalAssetModal("]').click();
  await page.locator('#fa-market').fill('130');
  await page.locator('#fa-save-btn').click();
  await assetModal.waitFor({ state: 'hidden' });
  const revalued = { ...purchased, fixedAsset: 130, assets: 650, netWorth: 550 };
  assert.deepEqual(await ledger(), revalued, 'a valuation edit changes the asset only');

  await addAsset('Synthetic opening asset', 'test-custom-card', { market: 40, funding: 'existing' });
  await assetModal.waitFor({ state: 'hidden' });
  const withOpening = { ...revalued, fixedAsset: 170, assets: 690, netWorth: 590, assetCount: 2 };
  assert.deepEqual(await ledger(), withOpening, 'an existing asset linked to a card does not charge it');

  for (const [account, cost] of [['test-cash', 21], ['test-bank', 501]]) {
    await addAsset('Unaffordable synthetic asset', account, { cost });
    assert.equal(await assetModal.isVisible(), true);
    assert.equal(await page.locator('#app-toast').textContent(), await page.evaluate(() => t('insufficient')));
    assert.deepEqual(await ledger(), withOpening, 'a rejected purchase has no impact');
    await assetModal.locator('.mclose').click();
  }

  await tab(0).click();
  await page.locator('#home-add-record').click();
  await page.locator('#tt-xfer').click();
  await page.locator('#acct-chips .cat-chip').filter({ hasText: 'Test bank' }).click();
  await page.locator('#acct-to-chips .cat-chip').filter({ hasText: 'Orchid Rewards' }).click();
  for (const digit of ['1', '0', '0']) {
    await page.locator('#m-txn .numpad').getByRole('button', { name: digit, exact: true }).click();
  }
  await page.locator('#m-txn button[onclick="saveTxn()"]').click();
  const settled = { ...withOpening, bank: 400, card: 0, assets: 590, debt: 0, transactionCount: 1 };
  assert.deepEqual(await ledger(), settled, 'repayment debits the bank once and clears card debt');
  await page.reload();
  assert.deepEqual(await ledger(), settled, 'repayment persists without replay');

  await tab(2).click();
  await addAsset('Funded cash purchase', 'test-cash', { cost: 10 });
  await assetModal.waitFor({ state: 'hidden' });
  const withCashPurchase = { ...settled, cash: 10, fixedAsset: 180, assetCount: 3 };
  assert.deepEqual(await ledger(), withCashPurchase, 'a funded cash purchase still deducts its cost');
  page.once('dialog', dialog => dialog.accept());
  const cashRow = page.locator('#physical-list .crow').filter({ hasText: 'Funded cash purchase' });
  await cashRow.locator('button[onclick^="deletePhysicalAsset("]').click();
  assert.deepEqual(await ledger(), settled, 'deleting the synthetic purchase reverses its funding');
  assert.deepEqual(pageErrors, []);
  console.log('Mobile fixed-asset purchase, revaluation, opening asset, cash checks, repayment and reload passed.');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
