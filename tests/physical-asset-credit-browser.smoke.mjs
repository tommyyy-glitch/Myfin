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
  const resetLedger = () => page.evaluate(() => {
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

  await resetLedger();
  const tab = index => page.locator('.bottom-nav .tab-btn').nth(index);
  const assetModal = page.locator('#m-physical');
  const assetRow = name => page.locator('#physical-list .crow').filter({ hasText: name });
  const sellAsset = async (name, account, price) => {
    await assetRow(name).locator('button[onclick^="openPhysicalSale("]').click();
    await page.locator('#fa-sell-acct').selectOption(account);
    await page.locator('#fa-sell-value').fill(String(price));
    await page.locator('#fa-sell-btn').click();
    await page.locator('#m-physical-sell').waitFor({ state: 'hidden' });
  };
  const statement = async (label, inn, out) => {
    await tab(1).click();
    await page.locator('#wsub-acct').click();
    await page.locator('#pane-acct .crow[onclick^="openAcctTxns("]').filter({ hasText: label }).click();
    const modal = page.locator('#m-acct-txns');
    await modal.waitFor({ state: 'visible' });
    const sub = await modal.locator('#acct-txn-sub').innerText();
    const expected = await page.evaluate(([inn, out]) => [
      t('inflow') + ' ' + fmtCur(inn, 'HKD'), t('outflow') + ' ' + fmtCur(out, 'HKD')
    ], [inn, out]);
    for (const part of expected) assert.ok(sub.includes(part), label + ' expected ' + part + ' in ' + sub);
    const list = modal.locator('#acct-txn-list');
    const rows = await list.innerText();
    if (inn || out) assert.doesNotMatch(rows, /呢個戶口暫無交易記錄|No records for this account yet/);
    await modal.locator('.mclose').click();
    await tab(2).click();
    return rows;
  };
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
  const purchaseRows = await statement('Orchid Rewards', 0, 100);
  assert.equal(purchaseRows.split('Synthetic laptop').length - 1, 1);
  assert.match(purchaseRows, /HK\$100/);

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
  const cardRows = await statement('Orchid Rewards', 0, 100);
  assert.equal(cardRows.split('Synthetic laptop').length - 1, 1, 'revaluation keeps one funding row');
  assert.doesNotMatch(cardRows, /Synthetic opening asset|HK\$130/);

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
  assert.match(await statement('Test cash', 0, 10), /Funded cash purchase/);
  page.once('dialog', dialog => dialog.accept());
  const cashRow = assetRow('Funded cash purchase');
  await cashRow.locator('button[onclick^="deletePhysicalAsset("]').click();
  assert.deepEqual(await ledger(), settled, 'deleting the synthetic purchase reverses its funding');
  assert.doesNotMatch(await statement('Test cash', 0, 0), /Funded cash purchase/);

  await sellAsset('Synthetic laptop', 'test-bank', 120);
  const bankRows = await statement('Test bank', 120, 100);
  assert.equal(bankRows.split('Synthetic laptop').length - 1, 1);
  assert.match(bankRows, /HK\$120/);
  assert.equal((await statement('Orchid Rewards', 100, 100)).split('Synthetic laptop').length - 1, 1,
    'the card retains only the purchase after the sale to a different account');
  await sellAsset('Synthetic opening asset', 'test-cash', 55);
  assert.match(await statement('Test cash', 55, 0), /Synthetic opening asset/);
  const sold = { ...settled, bank: 520, cash: 75, fixedAsset: 0, assets: 595, netWorth: 595 };
  assert.deepEqual(await ledger(), sold, 'both sales credit only their recipients without extra transactions');
  assert.deepEqual(await page.evaluate(() => S.txns.map(tx => tx.type)), ['transfer']);

  // Simulate an imported purchase whose funding account no longer exists. Put the
  // credit card first so an implicit browser selection would create card debt.
  await addAsset('Orphaned asset', 'test-bank', { cost: 100 });
  await assetModal.waitFor({ state: 'hidden' });
  await page.evaluate(() => {
    const asset = S.physicalAssets.find(a => a.name === 'Orphaned asset');
    asset.acctId = 'former-bank';
    asset.acctLabel = 'Former bank';
    S.accounts.unshift(S.accounts.splice(S.accounts.findIndex(ac => ac.kind === 'credit'), 1)[0]);
    renderGamble();
  });
  const before = await ledger();
  const orphan = () => page.evaluate(() => S.physicalAssets.find(a => a.name === 'Orphaned asset'));
  const original = await orphan();
  await assetRow('Orphaned asset').locator('button[onclick^="openPhysicalAssetModal("]').click();
  const funding = page.locator('#fa-acct');
  assert.equal(await funding.inputValue(), '', 'a missing account must require an explicit choice');
  await page.locator('#fa-market').fill('130');
  await page.locator('#fa-save-btn').click();
  assert.equal(await assetModal.isVisible(), true);
  assert.deepEqual(await orphan(), original);
  assert.deepEqual(await ledger(), before, 'a valuation edit cannot silently charge the first card');

  // Also reject a nonempty selection if the account disappears while editing.
  await funding.selectOption('test-cash');
  await page.evaluate(() => { S.accounts = S.accounts.filter(ac => ac.id !== 'test-cash'); });
  await page.locator('#fa-save-btn').click();
  assert.equal(await assetModal.isVisible(), true);
  assert.deepEqual(await orphan(), original, 'a stale selection cannot be saved');
  await funding.selectOption('test-bank');
  await page.locator('#fa-save-btn').click();
  await assetModal.waitFor({ state: 'hidden' });
  assert.equal((await orphan()).acctId, 'test-bank');
  assert.equal((await ledger()).card, 0);
  assert.equal((await ledger()).bank, 420);
  assert.equal((await ledger()).transactionCount, 1);

  // Keep the browser on Hong Kong dates while advancing a fresh local profile.
  const setDay = async day => {
    await page.clock.setFixedTime(new Date('2099-01-0' + day + 'T00:00:00+08:00'));
    await page.evaluate(() => { renderHome(); renderGamble(); });
  };
  await resetLedger();
  await setDay(1);
  await tab(2).click();
  await page.locator('#sec-physical button[onclick="openPhysicalAssetModal()"]').click();
  await page.locator('#fa-name').fill('Scheduled camera');
  await page.locator('#fa-cost').fill('100');
  await page.locator('#fa-date').fill('2099-01-02');
  await page.locator('#fa-acct').selectOption('test-custom-card');
  await page.locator('#fa-save-btn').click();
  await assetModal.waitFor({ state: 'hidden' });
  const physical = () => page.evaluate(() => {
    const { worth, cost, pnl } = pnlBoardTotals(['physical']);
    const calendar = pnlCalendarEvents().filter(r => r.kind === 'physical').map(r => r.value);
    const moves = walletTxnRows().filter(r => r.type === 'physical_move');
    return { worth, cost, pnl, calendar, moves: moves.length, reportable: moves.some(txReportable) };
  });
  const pending = { worth: 0, cost: 0, pnl: 0, calendar: [], moves: 0, reportable: false };
  assert.deepEqual(await ledger(), { ...initial, assetCount: 1 });
  assert.deepEqual(await physical(), pending);
  await setDay(2);
  assert.deepEqual(await ledger(), purchased);
  const active = { ...pending, cost: 100, worth: 100, moves: 1 };
  assert.deepEqual(await physical(), active);

  await assetRow('Scheduled camera').locator('button[onclick^="openPhysicalSale("]').click();
  await page.locator('#fa-sell-acct').selectOption('test-bank');
  await page.locator('#fa-sell-value').fill('150');
  await page.locator('#fa-sell-date').fill('2099-01-01');
  await page.locator('#fa-sell-btn').click();
  assert.equal(await page.locator('#m-physical-sell').isVisible(), true);
  assert.deepEqual(await ledger(), purchased, 'sale before purchase is rejected');
  await page.locator('#fa-sell-date').fill('2099-01-03');
  await page.locator('#fa-sell-btn').click();
  await page.locator('#m-physical-sell').waitFor({ state: 'hidden' });
  await page.reload();
  assert.deepEqual(await ledger(), purchased, 'a future sale cannot inflate the current market price');
  assert.deepEqual(await physical(), active);
  await setDay(3);
  const completed = { ...purchased, bank: 650, fixedAsset: 0, assets: 670, netWorth: 570 };
  assert.deepEqual(await ledger(), completed);
  assert.deepEqual(await physical(), { ...pending, cost: 100, pnl: 50, calendar: [50], moves: 2 });
  await page.reload();
  assert.deepEqual(await ledger(), completed, 'reopening after settlement cannot post a second receipt');
  assert.deepEqual(pageErrors, []);
  console.log('Mobile fixed-asset funding, statements, sales, missing accounts, repayment, scheduled dates and reload passed.');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
